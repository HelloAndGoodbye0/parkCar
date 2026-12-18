<template>
  <el-row :gutter="18" class="parking-flow">
    <el-col :span="24" :md="10">
      <el-card shadow="never">
        <template #header>
          <span class="card-title">车辆入场</span>
        </template>
        <el-form ref="formRef" :model="form" :rules="rules" label-width="90px">
          <el-form-item label="车牌号" prop="plateNo">
            <el-input
              v-model="form.plateNo"
              placeholder="如：京A12345"
              size="large"
              maxlength="20"
              @keyup.enter="onSubmit"
            />
          </el-form-item>
          <el-form-item label="停车场" prop="areaId">
            <el-select v-model="form.areaId" placeholder="请选择停车场" style="width: 100%">
              <el-option v-for="a in areas" :key="a.id" :label="a.name" :value="a.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="指定车位">
            <el-select
              v-model="form.spaceId"
              placeholder="自动分配空闲车位"
              clearable
              filterable
              style="width: 100%"
            >
              <el-option v-for="s in freeSpaces" :key="s.id" :label="s.spaceNo" :value="s.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="备注">
            <el-input v-model="form.remark" placeholder="选填" />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="loading" @click="onSubmit">入场登记</el-button>
            <el-button @click="reset">重置</el-button>
          </el-form-item>
        </el-form>

        <el-alert v-if="result" type="success" :closable="false" style="margin-top: 12px">
          <template #title>
            车牌 <b>{{ result.plateNo }}</b> 已入场，车位 <b>{{ result.spaceNo }}</b>
            <span v-if="result.isMember">（月卡车辆）</span>
          </template>
        </el-alert>
      </el-card>
    </el-col>

    <el-col :span="24" :md="14">
      <el-card shadow="never">
        <template #header>
          <span class="card-title">当前在场车辆</span>
        </template>
        <div style="margin-bottom: 12px; display: flex; gap: 8px; flex-wrap: wrap">
          <el-input
            v-model="query.plateNo"
            placeholder="按车牌查询"
            clearable
            style="width: 220px"
            @keyup.enter="load"
          />
          <el-button type="primary" @click="load">查询</el-button>
          <el-button @click="load">刷新</el-button>
        </div>
        <el-table :data="records" v-loading="tableLoading" size="small">
          <el-table-column prop="plateNo" label="车牌" width="110" />
          <el-table-column prop="spaceNo" label="车位" width="80" />
          <el-table-column prop="areaName" label="停车场" width="90" />
          <el-table-column prop="inTime" label="入场时间" />
          <el-table-column label="时长" width="100">
            <template #default="{ row }">{{ formatDuration(row.durationMinutes) }}</template>
          </el-table-column>
          <el-table-column label="月卡" width="70">
            <template #default="{ row }">
              <el-tag v-if="row.isMember === 1" type="success" size="small">月卡</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="80">
            <template #default="{ row }">
              <el-button link type="primary" @click="goOut(row.plateNo)">出场</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-pagination
          v-model:current-page="query.page"
          v-model:page-size="query.size"
          :total="total"
          layout="total, prev, pager, next"
          style="margin-top: 12px; justify-content: flex-end"
          @current-change="load"
        />
      </el-card>
    </el-col>
  </el-row>
</template>

<script setup>
defineOptions({ name: 'ParkingIn' })
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { vehicleIn, getAreas, getSpaces, getCurrentRecords } from '@/api'

const router = useRouter()
const formRef = ref()
const loading = ref(false)
const tableLoading = ref(false)
const areas = ref([])
const spaces = ref([])
const records = ref([])
const total = ref(0)
const result = ref(null)

const form = reactive({ plateNo: '', areaId: null, spaceId: null, remark: '' })
const query = reactive({ page: 1, size: 10, plateNo: '' })

const rules = {
  plateNo: [{ required: true, message: '请输入车牌号', trigger: 'blur' }],
  areaId: [{ required: true, message: '请选择停车场', trigger: 'change' }]
}

const freeSpaces = computed(() =>
  spaces.value.filter((s) => s.status === 0 && (!form.areaId || s.areaId === form.areaId))
)

const formatDuration = (minutes) => {
  if (minutes == null) return '-'
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h > 0 ? `${h}小时${m}分` : `${m}分钟`
}

const load = async () => {
  tableLoading.value = true
  try {
    const data = await getCurrentRecords(query)
    records.value = data.records
    total.value = data.total
  } finally {
    tableLoading.value = false
  }
}

const loadAreas = async () => {
  areas.value = (await getAreas()).filter(area => area.status === 1)
  // 只有一个停车场时默认选中
  if (areas.value.length === 1) form.areaId = areas.value[0].id
}

let spaceRequest = 0
const loadSpaces = async () => {
  const id = ++spaceRequest
  const areaId = form.areaId
  spaces.value = []
  if (!areaId) return
  const available = []
  for (let page = 1; ; page++) {
    const data = await getSpaces({ areaId, status: 0, page, size: 100 })
    if (id !== spaceRequest) return
    available.push(...data.records)
    if (!data.records.length || available.length >= data.total) break
  }
  spaces.value = available
}

watch(() => form.areaId, () => {
  form.spaceId = null
  loadSpaces()
}, { flush: 'sync' })

const onSubmit = async () => {
  await formRef.value.validate()
  loading.value = true
  try {
    result.value = await vehicleIn({
      plateNo: form.plateNo,
      spaceId: form.spaceId,
      areaId: form.areaId,
      remark: form.remark
    })
    ElMessage.success('入场成功')
    await Promise.all([load(), loadSpaces()])
    form.plateNo = ''
    form.spaceId = null
    form.remark = ''
  } catch (e) {
    /* 提示由拦截器处理 */
  } finally {
    loading.value = false
  }
}

const reset = () => {
  form.plateNo = ''
  form.areaId = null
  form.spaceId = null
  form.remark = ''
  result.value = null
}

const goOut = (plateNo) => {
  router.push({ path: '/parking/out', query: { plateNo } })
}

onMounted(async () => {
  await loadAreas()
  await load()
})
</script>

<style scoped>
.parking-flow {row-gap:18px}
.parking-flow :deep(.el-form-item) {margin-bottom:21px}
.parking-flow :deep(.el-input--large input) {font-size:17px;font-weight:600;letter-spacing:1px}
.parking-flow :deep(.el-input--large input::placeholder) {font-size:14px;font-weight:400;letter-spacing:0}
.parking-flow :deep(.el-form-item__content) {row-gap:8px}

.card-title {
  font-weight: 600;
}
</style>
