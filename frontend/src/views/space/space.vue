<template>
  <div>
    <div class="stats">
      <el-card v-for="s in stats" :key="s.label" shadow="hover" class="stat-card">
        <div class="stat-title">{{ s.label }}</div>
        <div class="stat-value" :style="{ color: s.color }">{{ s.value }}</div>
      </el-card>
    </div>

    <el-card shadow="never" style="margin-top: 16px">
      <template #header>
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px">
          <span class="card-title">车位列表</span>
          <div style="display: flex; gap: 8px; flex-wrap: wrap">
            <el-select v-model="query.areaId" placeholder="全部停车场" clearable style="width: 130px" @change="filterSpaces">
              <el-option v-for="a in areas" :key="a.id" :label="a.name" :value="a.id" />
            </el-select>
            <el-select v-model="query.type" placeholder="全部类型" clearable style="width: 130px" @change="filterSpaces">
              <el-option label="普通" :value="0" />
              <el-option label="充电" :value="1" />
              <el-option label="无障碍" :value="2" />
              <el-option label="VIP" :value="3" />
            </el-select>
            <el-select v-model="query.status" placeholder="全部状态" clearable style="width: 130px" @change="filterSpaces">
              <el-option label="空闲" :value="0" />
              <el-option label="占用" :value="1" />
              <el-option label="禁用" :value="2" />
              <el-option label="维护" :value="3" />
            </el-select>
            <el-button v-if="userStore.isAdmin" type="primary" @click="creator.open(query.areaId, query.type)">＋ 新增车位</el-button>
          </div>
        </div>
      </template>

      <el-table ref="table" :data="records" v-loading="loading" :row-class-name="rowClass">
        <el-table-column prop="spaceNo" label="车位编号" width="110" />
        <el-table-column prop="areaName" label="停车场" width="100" />
        <el-table-column label="类型" width="90">
          <template #default="{ row }">{{ typeText(row.type) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="140">
          <template #default="{ row }">
            <el-tag :type="statusTag(row.status)" size="small">{{ row.areaStatus === 0 && row.storedStatus === 0 ? '禁用（停车场停用）' : statusText(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="remark" label="备注" />
        <el-table-column label="操作" width="190" fixed="right" v-if="userStore.isAdmin">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
            <el-dropdown v-if="row.status !== 1" @command="(cmd) => onStatus(row, cmd)">
              <el-button link type="warning">状态调整</el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="2" v-if="row.storedStatus !== 2">禁用</el-dropdown-item>
                  <el-dropdown-item command="3" v-if="row.storedStatus !== 3">维护</el-dropdown-item>
                  <el-dropdown-item command="0" v-if="row.storedStatus !== 0">恢复正常</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
            <el-button link type="danger" @click="onDelete(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>

      <el-pagination
        :current-page="query.page"
        :page-size="query.size"
        :total="total"
        layout="total, prev, pager, next"
        style="margin-top: 12px; justify-content: flex-end"
        @current-change="changePage"
      />
    </el-card>

    <!-- 新增/编辑单个车位 -->
    <el-dialog v-model="dialogVisible" title="编辑车位" width="460px">
      <el-form ref="formRef" :model="form" :rules="rules" label-width="80px">
        <el-form-item label="停车场" prop="areaId">
          <el-select v-model="form.areaId" :disabled="occupied" style="width: 100%">
            <el-option v-for="a in areas" :key="a.id" :label="a.name" :value="a.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="车位编号" prop="spaceNo">
          <el-input v-model="form.spaceNo" :disabled="occupied" placeholder="如：A-101" />
        </el-form-item>
        <el-form-item label="类型">
          <el-select v-model="form.type" style="width: 100%">
            <el-option label="普通" :value="0" />
            <el-option label="充电" :value="1" />
            <el-option label="无障碍" :value="2" />
            <el-option label="VIP" :value="3" />
          </el-select>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="form.remark" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="onSave">保存</el-button>
      </template>
    </el-dialog>

    <SpaceCreator v-if="userStore.isAdmin" ref="creator" :areas="areas" @created="locateCreated" @closed="onCreatorClosed" />
  </div>
</template>

<script setup>
defineOptions({ name: 'SpaceSpace' })
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import SpaceCreator from './SpaceCreator.vue'
import { useUserStore } from '@/stores/user'
import {
  getSpaces, getSpaceOverview, getAreas,
  updateSpace, deleteSpace, changeSpaceStatus
} from '@/api'

const userStore = useUserStore()
const records = ref([])
const areas = ref([])
const total = ref(0)
const loading = ref(false)
const saving = ref(false)
const dialogVisible = ref(false)
const creator = ref()
const overview = ref({})
const formRef = ref()

const query = reactive({ page: 1, size: 20, areaId: null, type: null, status: null })
const form = reactive({ id: null, areaId: null, spaceNo: '', type: 0, remark: '' })

const rules = {
  areaId: [{ required: true, message: '请选择停车场', trigger: 'change' }],
  spaceNo: [{ required: true, message: '请输入车位编号', trigger: 'blur' }]
}

const stats = computed(() => [
  { label: '总车位', value: overview.value.total || 0, color: '#303133' },
  { label: '空闲', value: overview.value.free || 0, color: '#67c23a' },
  { label: '占用', value: overview.value.occupied || 0, color: '#e6a23c' },
  { label: '禁用', value: overview.value.disabled || 0, color: '#909399' },
  { label: '维护', value: overview.value.maintaining || 0, color: '#f56c6c' }
])

const typeText = (t) => ({ 0: '普通', 1: '充电', 2: '无障碍', 3: 'VIP' }[t] || '-')
const statusText = (s) => ({ 0: '空闲', 1: '占用', 2: '禁用', 3: '维护' }[s] || '-')
const statusTag = (s) => ({ 0: 'success', 1: 'warning', 2: 'info', 3: 'danger' }[s] || 'info')

const table = ref()
const createdIds = ref(new Set())
const rowClass = ({ row }) => createdIds.value.has(row.id) ? 'created-space' : ''
let loadId = 0
let pendingScroll = false
let creatorClosed = true

const load = async (page = query.page, focusId) => {
  const id = ++loadId
  loading.value = true
  try {
    const [data, stats] = await Promise.all([getSpaces({ ...query, page, focusId }), getSpaceOverview()])
    if (id !== loadId) return
    if (data.current > Math.max(1, data.pages)) return await load(Math.max(1, data.pages))
    records.value = data.records
    total.value = data.total
    query.page = data.current
    overview.value = stats
  } finally {
    if (id === loadId) loading.value = false
  }
}

function changePage(page) {
  if (page !== query.page) load(page)
}

function filterSpaces() {
  createdIds.value = new Set()
  load(1)
}

function onCreatorClosed() {
  creatorClosed = true
  scrollToCreated()
}

async function scrollToCreated() {
  await nextTick()
  if (!pendingScroll || loading.value || !creatorClosed) return
  const row = table.value?.$el.querySelector('.created-space')
  row?.scrollIntoView({ block: 'nearest' })
  pendingScroll = false
}

async function locateCreated({ areaId, ids, firstOffset, firstId }) {
  Object.assign(query, { areaId, type: null, status: null })
  createdIds.value = new Set(ids)
  pendingScroll = true
  creatorClosed = false
  await load(Math.floor(firstOffset / query.size) + 1, firstId)
  await scrollToCreated()
}

const occupied = ref(false)
const snapshot = ({ id, areaId, areaName, areaStatus, spaceNo, storedStatus, type, remark }) =>
  ({ id, areaId, areaName, areaStatus, spaceNo, storedStatus, type, remark })
let original
async function refreshOnConflict(error) {
  if ([404, 409].includes(error.response?.status)) {
    await Promise.all([load(), getAreas().then(data => { areas.value = data })])
  }
}
const openEdit = (row) => {
  original = snapshot(row)
  occupied.value = row.status === 1
  Object.assign(form, { id: row.id, areaId: row.areaId, spaceNo: row.spaceNo, type: row.type, remark: row.remark })
  dialogVisible.value = true
}

const onSave = async () => {
  await formRef.value.validate()
  saving.value = true
  try {
    await updateSpace(form.id, { ...form, expected: original })
    ElMessage.success('修改成功')
    dialogVisible.value = false
    load()
  } catch (error) {
    if (error.response?.status === 404 || error.response?.data?.message?.includes('信息已变化')) {
      dialogVisible.value = false
    }
    await refreshOnConflict(error)
  } finally {
    saving.value = false
  }
}

const onStatus = async (row, cmd) => {
  try {
    await changeSpaceStatus(row.id, { status: Number(cmd), expected: snapshot(row) })
    ElMessage.success('状态已调整')
    load()
  } catch (error) {
    await refreshOnConflict(error)
  }
}

const onDelete = (row) => {
  const expected = snapshot(row)
  ElMessageBox.confirm(`确定删除${row.areaName}的车位「${row.spaceNo}」吗？`, '提示', { type: 'warning' })
    .then(async () => {
      await deleteSpace(row.id, expected)
      ElMessage.success('删除成功')
      load()
    })
    .catch(refreshOnConflict)
}

onMounted(async () => {
  areas.value = await getAreas()
  await load()
})
</script>

<style scoped>
:deep(.created-space) {
  --el-table-tr-bg-color: var(--el-color-success-light-9);
}
:deep(.created-space td:first-child) {
  box-shadow: inset 3px 0 var(--el-color-success);
}
.stats {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
}
@media (max-width: 720px) {
  .stats { gap: 4px; }
  .stats :deep(.el-card__body) { padding: 10px 0; }
  .stats .stat-value { font-size: 19px; }
}

.stat-card {
  text-align: center;
}

.stat-title {
  color: #909399;
  font-size: 13px;
}

.stat-value {
  font-size: 26px;
  font-weight: bold;
  margin-top: 6px;
}

.card-title {
  font-weight: 600;
}
</style>
