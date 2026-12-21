<template>
  <el-dialog v-model="visible" title="新增车位" width="min(610px, 94vw)" top="6vh"
    :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving" destroy-on-close @closed="emit('closed')">
    <el-form class="creator" label-position="top" :disabled="saving" @submit.prevent>
      <el-form-item label="所属停车场">
        <el-select v-model="form.areaId" placeholder="请选择停车场" @change="suggest()">
          <el-option v-for="area in areas" :key="area.id" :value="area.id"
            :label="area.name + (area.status === 0 ? '（已停用）' : '')" />
        </el-select>
      </el-form-item>
      <el-form-item label="车位类型">
        <el-radio-group v-model="form.type">
          <el-radio-button v-for="(label, index) in types" :key="label" :value="index">{{ label }}</el-radio-button>
        </el-radio-group>
      </el-form-item>

      <el-segmented v-model="mode" :options="modes" block />
      <template v-if="mode === 'auto'">
        <div class="fields">
          <el-form-item label="编号前缀">
            <el-input v-model="form.prefix" :disabled="loading" placeholder="可留空" maxlength="49" />
          </el-form-item>
          <el-form-item label="起始编号">
            <el-input v-model="form.start" inputmode="numeric" :disabled="loading" placeholder="0 至 9999999999" />
          </el-form-item>
          <el-form-item label="新增数量">
            <el-input v-model="form.count" inputmode="numeric" class="quantity">
              <template #prepend>
                <el-button aria-label="减少数量" :disabled="!quantity || quantity <= 1" @click="form.count = String(quantity - 1)">−</el-button>
              </template>
              <template #append>
                <el-button aria-label="增加数量" :disabled="!quantity || quantity >= 5000" @click="form.count = String(quantity + 1)">＋</el-button>
              </template>
            </el-input>
          </el-form-item>
        </div>
        <div class="digits">
          <span>最少位数</span>
          <el-radio-group v-model="form.width" :disabled="loading">
            <el-radio v-for="n in Math.max(4, form.width)" :key="n" :value="n">{{ String(1).padStart(n, '0') }}</el-radio>
          </el-radio-group>
        </div>
      </template>
      <el-input v-else v-model="manual" type="textarea" :rows="4"
        placeholder="粘贴 Excel 单元格，或用换行、逗号、制表符分隔编号" />

      <section class="preview" aria-live="polite">
        <header>
          <strong>编号预览</strong>
          <span>共 {{ numbers.length }} 个</span>
          <el-button v-if="form.areaId && ready" link type="primary" @click="suggest(false)">刷新编号</el-button>
        </header>
        <div v-if="!form.areaId">选择停车场后自动检查编号</div>
        <div v-else-if="loading">正在获取编号…</div>
        <div v-else-if="!ready">编号加载失败 <el-button link type="primary" @click="suggest(retryReset)">重试</el-button></div>
        <div v-else-if="error" class="bad">{{ error }}</div>
        <template v-else>
          <div class="chips">
            <span v-for="item in shown" :key="item.index" :class="{ conflict: item.reason }"
              :title="item.reason || item.no">{{ item.no }}<small v-if="item.reason"> · {{ item.reason }}</small></span>
          </div>
          <el-pagination v-if="ordered.length > 18" v-model:current-page="page" small layout="prev, pager, next"
            :page-size="18" :total="ordered.length" :pager-count="5" />
          <div v-if="conflicts.length" class="warning">
            <span class="bad">{{ conflicts.length }} 个重复，可新增 {{ valid.length }} 个</span>
            <el-checkbox v-model="skip">跳过重复编号</el-checkbox>
          </div>
          <span v-else-if="mode === 'auto' && generated.skipped" class="good">
            已跳过 {{ generated.skipped }} 个已有编号，补足至 {{ valid.length }} 个
          </span>
          <span v-else class="good">✓ 编号可用，无重复</span>
        </template>
      </section>

      <details>
        <summary>更多设置{{ mode === 'auto' ? ' · 后缀、跳号、备注' : ' · 备注' }}</summary>
        <template v-if="mode === 'auto'">
          <div class="extras">
            <el-input v-model="form.suffix" placeholder="编号后缀（可选）" maxlength="49" />
            <el-input v-model="form.exclude" placeholder="跳过序号，如 3, 8, 13" />
          </div>
          <el-checkbox v-model="form.noFour">跳过含 4 的序号</el-checkbox>
        </template>
        <el-input v-model="form.remark" placeholder="统一备注（可选）" maxlength="200" show-word-limit />
      </details>
    </el-form>
    <template #footer>
      <div class="actions">
        <el-checkbox v-model="keep" :disabled="saving">保存后继续新增</el-checkbox>
        <el-button :disabled="saving" @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" :disabled="!canSave" @click="submit">
          确认新增 {{ canSave ? valid.length : 0 }} 个
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, onMounted, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { batchCreateSpace, getSpaceNumbering } from '@/api'

const props = defineProps({ areas: { type: Array, required: true } })
const emit = defineEmits(['created', 'closed'])
const types = ['普通', '充电', '无障碍', 'VIP']
const modes = [{ label: '自动生成', value: 'auto' }, { label: '手动输入', value: 'manual' }]
const visible = ref(false)
const mode = ref('auto')
const manual = ref('')
const keep = ref(false)
const skip = ref(false)
const loading = ref(false)
const ready = ref(false)
const saving = ref(false)
const page = ref(1)
const taken = ref(new Set())
const defaults = () => ({
  areaId: null, type: 0, prefix: '', start: 1, width: 3, count: '1',
  suffix: '', exclude: '', noFour: false, remark: ''
})
const form = reactive(defaults())
// SQLite NOCASE folds ASCII letters only.
const key = no => no.replace(/[a-z]/g, c => c.toUpperCase())
const split = text => text.split(/[\r\n\t,，]+/).map(s => s.trim()).filter(Boolean)
let request = 0
let retryReset = true
async function suggest(reset = true) {
  retryReset = reset
  const id = ++request
  ready.value = false
  loading.value = true
  try {
    const data = await getSpaceNumbering(form.areaId)
    if (id !== request) return
    const updated = new Set(data.taken.map(key))
    if (updated.size !== taken.value.size || data.taken.some(no => !taken.value.has(key(no)))) {
      taken.value = updated
    }
    if (reset) Object.assign(form, { prefix: data.prefix, suffix: data.suffix, start: data.start, width: data.width })
    ready.value = true
  } catch {
    // The request interceptor displays the error. Keep the form available for retry.
  } finally {
    if (id === request) loading.value = false
  }
}

function refreshOnFocus() {
  if (visible.value && ready.value && !saving.value) suggest(false)
}
onMounted(() => window.addEventListener('focus', refreshOnFocus))
onBeforeUnmount(() => window.removeEventListener('focus', refreshOnFocus))

function open(areaId, type) {
  if (!props.areas.length) return ElMessage.warning('请先创建停车场')
  request++
  ready.value = loading.value = keep.value = skip.value = false
  manual.value = ''
  mode.value = 'auto'
  Object.assign(form, defaults(), {
    areaId: areaId || (props.areas.length === 1 ? props.areas[0].id : null),
    type: type ?? 0
  })
  visible.value = true
  if (form.areaId) suggest()
}
defineExpose({ open })

const excluded = computed(() => split(form.exclude))
function formatNumber(n) {
  return (form.prefix + String(n).padStart(form.width, '0') + form.suffix).trim()
}

const startNumber = computed(() => /^\d{1,10}$/.test(String(form.start)) ? Number(form.start) : null)

function advanceStart() {
  let next = startNumber.value
  if (next == null) return
  while (next <= 9999999999 && taken.value.has(key(formatNumber(next)))) next++
  form.start = next <= 9999999999 ? next : null
}

watch(mode, value => {
  if (value === 'auto' && ready.value) advanceStart()
})

const quantity = computed(() => {
  const n = Number(form.count)
  return /^\d+$/.test(form.count) && n >= 1 && n <= 5000 ? n : 0
})
const generated = computed(() => {
  const list = []
  let next = startNumber.value
  let skipped = 0
  if (mode.value !== 'auto' || next == null || !quantity.value) return { list, next, skipped }
  const omit = new Set(excluded.value.map(Number))
  while (list.length < quantity.value && next <= 9999999999) {
    const n = next++
    if (omit.has(n)) continue
    const digits = String(n)
    if (form.noFour && digits.includes('4')) {
      // Jump past the entire range sharing the first forbidden digit.
      const step = 10 ** (digits.length - digits.indexOf('4') - 1)
      next = (Math.floor(n / step) + 1) * step
      continue
    }
    const no = formatNumber(n)
    if (taken.value.has(key(no))) skipped++
    else list.push(no)
  }
  return { list, next, skipped }
})
const numbers = computed(() => mode.value === 'auto' ? generated.value.list : split(manual.value))
const error = computed(() => {
  if (mode.value === 'auto') {
    if (excluded.value.some(n => !/^\d{1,10}$/.test(n))) return '跳过序号请填写整数，用逗号分隔'
    if (!quantity.value) return '新增数量必须为 1 至 5000 的正整数'
    if (startNumber.value == null) return '起始编号须为 0 至 9999999999 的整数，最多 10 位'
    if (numbers.value.length !== quantity.value) return '序号超出范围，请调整起始编号'
  }
  if (!numbers.value.length) return '请输入车位编号'
  if (numbers.value.length > 5000) return '每次最多新增 5000 个车位'
  if (numbers.value.some(no => no.length > 50)) return '每个编号最多 50 个字符'
  return ''
})
const items = computed(() => {
  if (error.value) return []
  const seen = new Set()
  return numbers.value.map((no, index) => {
    const id = key(no)
    const reason = taken.value.has(id) ? '已存在' : seen.has(id) ? '本次重复' : ''
    seen.add(id)
    return { no, index, reason }
  })
})
const conflicts = computed(() => items.value.filter(item => item.reason))
const valid = computed(() => items.value.filter(item => !item.reason))
const ordered = computed(() => [...conflicts.value, ...valid.value])
const shown = computed(() => ordered.value.slice((page.value - 1) * 18, page.value * 18))
watch(numbers, () => { page.value = 1 })
watch(() => JSON.stringify(conflicts.value), () => {
  skip.value = false
  page.value = 1
})
const canSave = computed(() => ready.value && valid.value.length > 0 && (!conflicts.value.length || skip.value))

async function submit() {
  if (saving.value || !canSave.value) return
  saving.value = true
  const spaceNos = valid.value.map(item => item.no)
  try {
    // Do not silently create a different set if availability changed after preview.
    await suggest(false)
    if (!ready.value) return
    if (spaceNos.length !== valid.value.length || valid.value.some((item, i) => item.no !== spaceNos[i])) {
      ElMessage.warning('可用编号已变化，请核对新预览后再提交')
      return
    }
    const { count, ids, firstOffset, firstId } = await batchCreateSpace({ areaId: form.areaId, type: form.type, remark: form.remark, spaceNos })
    ElMessage.success('成功新增 ' + count + ' 个车位')
    emit('created', { areaId: form.areaId, ids, firstOffset, firstId })
    if (!keep.value) visible.value = false
    else {
      const next = generated.value.next
      for (const no of spaceNos) taken.value.add(key(no))
      if (mode.value === 'manual') manual.value = ''
      else if (next <= 9999999999) form.start = next
      else form.start = null
      if (mode.value === 'auto') advanceStart()
    }
  } catch (e) {
    if (e.response?.status === 409) await suggest(false)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.creator { max-height: 68vh; overflow-y: auto; padding: 0 6px 2px 2px; }
.creator :deep(.el-form-item) { margin-bottom: 14px; }
.creator :deep(.el-segmented) { width: 100%; margin-bottom: 16px; padding: 4px; }
.quantity :deep(.el-input__inner) { text-align: center; }
.quantity :deep(.el-button) { padding-inline: 9px; }
.creator :deep(.el-input-number) { width: 100%; }
.fields, .extras { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 12px; }
.extras { grid-template-columns: 1fr 1.5fr; margin-top: 12px; }
.digits, .actions, .warning, header { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.digits { margin: -4px 0 10px; }
.digits :deep(.el-radio) { margin-right: 15px; }
.preview { border: 1px solid var(--el-border-color-light); border-radius: 10px; background: var(--el-fill-color-lighter); padding: 14px; font-size: 13px; }
header, .warning { justify-content: space-between; }
header { margin-bottom: 10px; color: var(--el-text-color-secondary); }
strong { color: var(--el-text-color-primary); font-size: 14px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.chips span { border-radius: 5px; background: var(--el-color-primary-light-9); color: var(--el-color-primary); padding: 5px 9px; overflow-wrap: anywhere; }
.chips .conflict { color: var(--el-color-danger); background: var(--el-color-danger-light-9); }
.good { color: var(--el-color-success); }
.bad { color: var(--el-color-danger); }
summary { cursor: pointer; margin: 14px 0 4px; color: var(--el-text-color-regular); }
.actions { gap: 8px; justify-content: flex-end; }
.actions :deep(.el-checkbox) { margin-right: auto; }
.actions :deep(.el-button) { margin: 0; }
@media (max-width: 480px) {
  .fields { grid-template-columns: repeat(2,minmax(0,1fr)); }
  .fields :deep(.el-form-item:first-child) { grid-column: span 2; }
}
</style>
