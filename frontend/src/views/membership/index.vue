<template>
  <el-row :gutter="16">
    <!-- 套餐 -->
    <el-col :span="8">
      <el-card shadow="never">
        <template #header>
          <div style="display: flex; justify-content: space-between; align-items: center">
            <span class="card-title">会员套餐</span>
            <el-button v-if="userStore.isAdmin" type="primary" size="small" @click="openPackage">新增套餐</el-button>
          </div>
        </template>
        <el-table :data="packages" v-loading="packageLoading">
          <el-table-column prop="name" label="套餐名" width="76" />
          <el-table-column prop="durationDays" label="天数" width="56" />
          <el-table-column label="价格" width="76">
            <template #default="{ row }">
              <span style="color: #f56c6c; font-weight: bold">¥{{ row.price }}</span>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="70">
            <template #default="{ row }">
              <el-tag :type="row.status === 1 ? 'success' : 'info'" size="small">
                {{ row.status === 1 ? '上架' : '禁用' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="活动时间" min-width="120">
            <template #default="{ row }">
              <span :style="{ fontSize: '12px', color: isPkgAvailable(row) ? '#e6a23c' : '#c0c4cc' }">
                {{ row.startTime || '长期' }} ~ {{ row.endTime || '长期' }}
              </span>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="130" v-if="userStore.isAdmin">
            <template #default="{ row }">
              <el-button link type="primary" @click="openPackage(row)">编辑</el-button>
              <el-button link type="danger" @click="onDeletePackage(row)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-card>

      <el-card shadow="never" style="margin-top: 16px">
        <template #header>
          <span class="card-title">办理 / 续费月卡</span>
        </template>
        <el-form label-width="80px">
          <el-form-item label="车牌号">
            <el-input v-model="cardForm.plateNo" @input="existingCard = null" placeholder="如：京B88888" @blur="queryCard" />
          </el-form-item>
          <el-form-item label="车主姓名">
            <el-input v-model="cardForm.ownerName" />
          </el-form-item>
          <el-form-item label="联系电话">
            <el-input v-model="cardForm.ownerPhone" />
          </el-form-item>
          <el-form-item label="选择套餐">
            <el-select v-model="cardForm.packageId" style="width: 100%">
              <el-option v-for="p in enabledPackages" :key="p.id" :label="`${p.name} ${p.durationDays}天 ¥${p.price}`" :value="p.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="所属停车场">
            <el-select v-model="cardForm.areaId" style="width: 100%" placeholder="选择停车场" clearable>
              <el-option v-for="a in activeAreas" :key="a.id" :label="a.name" :value="a.id" />
            </el-select>
            <div class="form-tip">月卡仅在该停车场有效<span v-if="userStore.isAdmin">；不选表示全场通用</span></div>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="cardSaving" @click="onCreateCard">
              {{ existingCard ? '续费月卡' : '办理月卡' }}
            </el-button>
          </el-form-item>
        </el-form>
        <el-alert
          v-if="existingCard"
          type="success"
          :closable="false"
          :title="`该车现有有效月卡${existingCard.areaName ? '（' + existingCard.areaName + '）' : '（全场通用）'}，到期时间：${existingCard.endTime}`"
          style="margin-top: 8px"
        />
      </el-card>
    </el-col>

    <!-- 月卡列表 -->
    <el-col :span="16">
      <el-card shadow="never">
        <template #header>
          <div style="display: flex; justify-content: space-between; align-items: center">
            <span class="card-title">月卡列表</span>
            <div style="display: flex; gap: 8px">
              <el-select v-model="cardQuery.areaId" placeholder="停车场" clearable style="width: 140px" @change="loadCards">
                <el-option v-for="a in areas" :key="a.id" :label="a.name" :value="a.id" />
              </el-select>
              <el-input v-model="cardQuery.plateNo" placeholder="按车牌查询" clearable style="width: 180px" @keyup.enter="loadCards" />
              <el-button type="primary" @click="loadCards">查询</el-button>
            </div>
          </div>
        </template>
        <el-table :data="cards" v-loading="cardLoading">
          <el-table-column prop="areaName" label="停车场" width="110" />
          <el-table-column prop="plateNo" label="车牌" width="110" />
          <el-table-column prop="ownerName" label="车主" width="90" />
          <el-table-column prop="ownerPhone" label="电话" width="120" />
          <el-table-column prop="packageName" label="套餐" width="80" />
          <el-table-column prop="startTime" label="生效" />
          <el-table-column prop="endTime" label="到期" />
          <el-table-column label="状态" width="80">
            <template #default="{ row }">
              <el-tag :type="row.status === 1 ? 'success' : 'info'" size="small">
                {{ row.status === 1 ? '有效' : row.status === 2 ? '退订' : '过期' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="140">
            <template #default="{ row }">
              <el-button
                v-if="row.status === 1 || row.status === 0"
                link
                type="primary"
                :disabled="!canRenew(row)"
                @click="onRenewCard(row)"
              >
                续费
              </el-button>
              <el-button
                v-if="row.status === 1 && userStore.isAdmin"
                link
                type="danger"
                @click="onCancelCard(row)"
              >
                退订
              </el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-pagination
          v-model:current-page="cardQuery.page"
          :page-size="cardQuery.size"
          :total="cardTotal"
          layout="total, prev, pager, next"
          style="margin-top: 12px; justify-content: flex-end"
          @current-change="loadCards"
        />
      </el-card>
    </el-col>
  </el-row>

  <!-- 套餐编辑 -->
  <el-dialog v-model="packageVisible" :title="pkgForm.id ? '编辑套餐' : '新增套餐'" width="460px">
    <el-form label-width="90px">
      <el-form-item label="套餐名">
        <el-input v-model="pkgForm.name" />
      </el-form-item>
      <el-form-item label="有效期(天)">
        <el-input-number v-model="pkgForm.durationDays" :min="1" style="width: 100%" />
      </el-form-item>
      <el-form-item label="价格(元)">
        <el-input-number v-model="pkgForm.price" :min="0" :precision="2" style="width: 100%" />
      </el-form-item>
      <el-form-item label="活动开始">
        <el-date-picker
          v-model="pkgForm.startTime"
          type="datetime"
          value-format="YYYY-MM-DD HH:mm:ss"
          placeholder="留空=长期有效"
          clearable
          style="width: 100%"
        />
      </el-form-item>
      <el-form-item label="活动结束">
        <el-date-picker
          v-model="pkgForm.endTime"
          type="datetime"
          value-format="YYYY-MM-DD HH:mm:ss"
          placeholder="留空=长期有效"
          clearable
          style="width: 100%"
        />
      </el-form-item>
      <el-form-item label="状态">
        <el-switch v-model="pkgForm.status" :active-value="1" :inactive-value="0" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="packageVisible = false">取消</el-button>
      <el-button type="primary" @click="onSavePackage">保存</el-button>
    </template>
  </el-dialog>

  <!-- 续费弹窗 -->
  <el-dialog v-model="renewVisible" title="月卡续费" width="420px">
    <el-form label-width="90px">
      <el-form-item label="车牌号">
        <el-input :model-value="renewRow?.plateNo" disabled />
      </el-form-item>
      <el-form-item label="所属停车场">
        <el-input :model-value="renewRow?.areaName || '全场通用'" disabled />
      </el-form-item>
      <el-form-item label="当前到期">
        <el-input :model-value="renewRow?.endTime" disabled />
      </el-form-item>
      <el-form-item label="选择套餐">
        <el-select v-model="renewForm.packageId" style="width: 100%" placeholder="请选择续费套餐">
          <el-option
            v-for="p in enabledPackages"
            :key="p.id"
            :label="`${p.name} ${p.durationDays}天 ¥${p.price}`"
            :value="p.id"
          />
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="renewVisible = false">取消</el-button>
      <el-button type="primary" :loading="renewSaving" @click="onConfirmRenew">确认续费</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
defineOptions({ name: 'Membership' })
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useUserStore } from '@/stores/user'
import {
  getPackages, createPackage, updatePackage, deletePackage,
  getCards, getCardByPlate, createCard, renewCard, cancelCard,
  getAreas
} from '@/api'

const userStore = useUserStore()
const packages = ref([])
const packageLoading = ref(false)
const areas = ref([])
const activeAreas = computed(() => areas.value.filter(a => a.status === 1))
const canRenew = row => row.areaId == null || activeAreas.value.some(a => a.id === row.areaId)

// 套餐是否当前可办理（上架且在活动时间内）
const parseTime = (s) => (s ? new Date(s.replace(/-/g, '/')).getTime() : null)
const isPkgAvailable = (p) => {
  if (p.status !== 1) return false
  const now = Date.now()
  if (p.startTime && parseTime(p.startTime) > now) return false
  if (p.endTime && parseTime(p.endTime) < now) return false
  return true
}
// 办理/续费下拉仅展示可办理套餐（上架 + 活动时间内）
const enabledPackages = computed(() => packages.value.filter(isPkgAvailable))
const cards = ref([])
const cardTotal = ref(0)
const cardLoading = ref(false)
const cardSaving = ref(false)
const packageVisible = ref(false)
const existingCard = ref(null)

const cardForm = reactive({ plateNo: '', ownerName: '', ownerPhone: '', packageId: null, areaId: null })
const cardQuery = reactive({ page: 1, size: 10, plateNo: '', areaId: null })
const pkgForm = reactive({ id: null, name: '', durationDays: 30, price: 300, status: 1, startTime: null, endTime: null })

const loadPackages = async () => {
  packageLoading.value = true
  try {
    packages.value = await getPackages({ all: true })
  } finally {
    packageLoading.value = false
  }
}

const loadAreas = async () => {
  areas.value = await getAreas()
  // 收费员仅负责一个停车场时默认选中，减少操作
  if (activeAreas.value.length === 1 && !cardForm.areaId) {
    cardForm.areaId = activeAreas.value[0].id
  }
}

const loadCards = async () => {
  cardLoading.value = true
  try {
    const data = await getCards(cardQuery)
    cards.value = data.records
    cardTotal.value = data.total
  } finally {
    cardLoading.value = false
  }
}

const queryCard = async () => {
  if (!cardForm.plateNo.trim()) {
    existingCard.value = null
    return
  }
  const plate = cardForm.plateNo.trim()
  const card = await getCardByPlate(plate)
  if (cardForm.plateNo.trim() === plate) existingCard.value = card
}

const packageTerms = id => {
  const pkg = enabledPackages.value.find(p => p.id === id)
  if (!pkg) {
    ElMessage.warning('套餐不可用，请刷新后重新选择')
    return null
  }
  return { packageId: id, expectedPrice: pkg.price, expectedDurationDays: pkg.durationDays }
}

const onCreateCard = async () => {
  if (cardSaving.value) return
  if (!cardForm.plateNo.trim()) {
    ElMessage.warning('请输入车牌号')
    return
  }
  if (!cardForm.packageId) {
    ElMessage.warning('请选择套餐')
    return
  }
  if (existingCard.value) {
    onRenewCard(existingCard.value)
    renewForm.packageId = cardForm.packageId
    return
  }
  if (!userStore.isAdmin && !cardForm.areaId) {
    ElMessage.warning('请选择负责的停车场')
    return
  }
  const terms = packageTerms(cardForm.packageId)
  if (!terms) return
  cardSaving.value = true
  try {
    const data = await createCard({
      plateNo: cardForm.plateNo,
      ...terms,
      ownerName: cardForm.ownerName,
      ownerPhone: cardForm.ownerPhone,
      areaId: cardForm.areaId
    })
    ElMessage.success(`月卡办理成功，到期时间：${data.endTime}，金额 ¥${data.amount}`)
    cardForm.plateNo = ''
    cardForm.ownerName = ''
    cardForm.ownerPhone = ''
    cardForm.packageId = null
    cardForm.areaId = activeAreas.value.length === 1 ? activeAreas.value[0].id : null
    existingCard.value = null
    loadCards()
  } finally {
    cardSaving.value = false
  }
}

const renewVisible = ref(false)
const renewSaving = ref(false)
const renewRow = ref(null)
const renewForm = reactive({ packageId: null })

const onRenewCard = (row) => {
  if (!canRenew(row)) {
    ElMessage.warning('该月卡所属停车场不可用，无法续费')
    return
  }
  if (!enabledPackages.value.length) {
    ElMessage.warning('请先创建并启用套餐')
    return
  }
  renewRow.value = { ...row }
  renewForm.packageId = null
  renewVisible.value = true
}

const onConfirmRenew = async () => {
  if (renewSaving.value) return
  if (!renewForm.packageId) {
    ElMessage.warning('请选择续费套餐')
    return
  }
  const terms = packageTerms(renewForm.packageId)
  if (!terms) return
  renewSaving.value = true
  try {
    const data = await renewCard(renewRow.value.id, {
      ...terms,
      expectedEndTime: renewRow.value.endTime
    })
    ElMessage.success(`续费成功，新到期时间：${data.endTime}`)
    renewVisible.value = false
    if (existingCard.value?.id === renewRow.value.id) existingCard.value.endTime = data.endTime
    loadCards()
  } finally {
    renewSaving.value = false
  }
}

const onCancelCard = (row) => {
  ElMessageBox.confirm(`确定退订车牌 ${row.plateNo} 的月卡吗？`, '提示', { type: 'warning' })
    .then(async () => {
      await cancelCard(row.id)
      ElMessage.success('已退订')
      loadCards()
    })
    .catch(() => {})
}

const openPackage = (row) => {
  if (row) {
    Object.assign(pkgForm, {
      id: row.id, name: row.name, durationDays: row.durationDays, price: row.price,
      status: row.status, startTime: row.startTime, endTime: row.endTime
    })
  } else {
    Object.assign(pkgForm, { id: null, name: '', durationDays: 30, price: 300, status: 1, startTime: null, endTime: null })
  }
  packageVisible.value = true
}

const onSavePackage = async () => {
  if (!pkgForm.name.trim()) {
    ElMessage.warning('请输入套餐名')
    return
  }
  if (pkgForm.id) {
    await updatePackage(pkgForm.id, pkgForm)
    ElMessage.success('修改成功')
  } else {
    await createPackage(pkgForm)
    ElMessage.success('新增成功')
  }
  packageVisible.value = false
  loadPackages()
}

const onDeletePackage = (row) => {
  ElMessageBox.confirm(`确定删除套餐【${row.name}】吗？删除后不可恢复`, '删除确认', {
    confirmButtonText: '删除',
    cancelButtonText: '取消',
    type: 'warning'
  })
    .then(async () => {
      await deletePackage(row.id)
      ElMessage.success('删除成功')
      loadPackages()
    })
    .catch(() => {})
}

onMounted(async () => {
  await loadPackages()
  await loadAreas()
  await loadCards()
})
</script>

<style scoped>
.card-title {
  font-weight: 600;
}
.form-tip {
  font-size: 12px;
  color: #909399;
  line-height: 1.4;
}
</style>
