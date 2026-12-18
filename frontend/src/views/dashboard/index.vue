<template>
  <div class="dashboard">
    <div class="toolbar">
      <h1>工作台</h1>
      <div class="controls">
        <el-button aria-label="刷新工作台" title="刷新工作台" :loading="busy" @click="load">
          <el-icon v-if="!busy"><Refresh /></el-icon>
        </el-button>
        <el-button class="entry" type="primary" @click="$router.push('/parking/in')">
          <el-icon><Right /></el-icon>车辆入场
        </el-button>
        <el-button class="exit" @click="$router.push('/parking/out')">
          <el-icon><Back /></el-icon>车辆出场
        </el-button>
      </div>
    </div>
    <el-alert v-if="failed" type="error" :closable="false" title="数据更新失败，请点击刷新重试" />
    <section class="hero">
      <ParkingScene class="scene" />
      <div class="overview-title"><el-icon><DataBoard /></el-icon>车位总览</div>
      <div class="stats">
        <div v-for="item in stats" :key="item.label">
          <div>{{ item.label }}</div>
          <strong>{{ item.value ?? '—' }}</strong><small>{{ item.unit }}</small>
        </div>
      </div>
    </section>
    <div class="panels">
      <section class="panel">
        <div class="heading"><h2>车位状态</h2>
          <router-link to="/space/space">车位管理 <el-icon><ArrowRight /></el-icon></router-link>
        </div>
        <div class="distribution">
          <div class="donut" :style="{ background: ring }">
            <div><b>{{ percent(overview) }}</b>占用率</div>
          </div>
          <ul>
            <li v-for="item in segments" :key="item.name">
              <i :style="{background:item.color}"></i>{{ item.name }}<b>{{ item.count ?? '—' }}</b>
            </li>
          </ul>
        </div>
      </section>
      <section class="panel areas">
        <div class="heading"><h2>各停车场占用情况</h2>
          <router-link v-if="user.isAdmin" to="/report/index">统计报表 <el-icon><ArrowRight /></el-icon></router-link>
        </div>
        <div class="area-list">
          <div class="area labels"><span>停车场</span><span>空闲 / 总数</span><span>占用率</span></div>
          <div v-for="area in overview.byArea" :key="area.areaId" class="area">
            <strong>{{ area.areaName }}</strong>
            <span><b>{{ area.free }}</b> / {{ area.total }}</span>
            <div class="bar"><div><i :style="{width: percent(area)}"></i></div>{{ percent(area) }}</div>
          </div>
          <p v-if="!overview.byArea?.length" class="empty">{{ busy ? '正在加载…' : '暂无停车场数据' }}</p>
        </div>
      </section>
    </div>
    <section class="panel recent">
      <div class="heading">
        <h2>最近入场车辆</h2>
        <router-link to="/parking/current">查看全部 <el-icon><ArrowRight /></el-icon></router-link>
      </div>
      <el-table :data="records.records || []" :empty-text="busy ? '正在加载…' : '暂无在场车辆'">
        <el-table-column label="车牌号" min-width="120"><template #default="{row}"><strong>{{ row.plateNo }}</strong></template></el-table-column>
        <el-table-column prop="areaName" label="停车场" min-width="100" />
        <el-table-column prop="spaceNo" label="车位号" min-width="100" />
        <el-table-column label="入场时间" min-width="176">
          <template #default="{row}">{{ row.inTime?.replace('T',' ') }}</template>
        </el-table-column>
        <el-table-column label="车辆类型" min-width="100">
          <template #default="{row}"><el-tag :type="row.isMember ? 'success' : 'info'" size="small">{{ row.isMember ? '月卡车' : '临时车' }}</el-tag></template>
        </el-table-column>
        <el-table-column label="操作" width="74" fixed="right" align="center">
          <template #default="{row}">
            <router-link :to="{path:'/parking/out',query:{plateNo:row.plateNo}}">出场</router-link>
          </template>
        </el-table-column>
      </el-table>
    </section>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { getSpaceOverview, getCurrentRecords } from '@/api'
import { useUserStore } from '@/stores/user'
import ParkingScene from './ParkingScene.vue'

defineOptions({ name: 'Dashboard' })
const user = useUserStore()
const overview = ref({})
const records = ref({})
const busy = ref(false)
const failed = ref(false)
const stats = computed(() => [
  { label: '总车位', value: overview.value.total, unit: '个' },
  { label: '空闲车位', value: overview.value.free, unit: '个' },
  { label: '占用车位', value: overview.value.occupied, unit: '个' },
  { label: '在场车辆', value: records.value.total, unit: '辆' }
])
const segments = computed(() => [
  { name: '空闲', count: overview.value.free, color: '#18b696' },
  { name: '占用', count: overview.value.occupied, color: '#3972f6' },
  { name: '维护', count: overview.value.maintaining, color: '#ffb44b' },
  { name: '禁用', count: overview.value.disabled, color: '#c9d3e3' }
])
const percent = area => area.total ? Math.round(area.occupied * 100 / area.total) + '%' : '—'
const ring = computed(() => {
  if (!overview.value.total) return '#ecf0f7'
  let end = 0
  const stops = segments.value.map(item => {
    const start = end
    end += item.count * 100 / overview.value.total
    return item.color + ' ' + start + '% ' + end + '%'
  })
  return 'conic-gradient(' + stops.join(',') + ')'
})
async function load() {
  if (busy.value) return
  busy.value = true
  try {
    const [spaces, vehicles] = await Promise.all([getSpaceOverview(), getCurrentRecords({page:1, size:6})])
    overview.value = spaces
    records.value = vehicles
    failed.value = false
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
onMounted(load)
</script>

<style scoped>
.dashboard {display:grid;gap:18px;grid-template-columns:minmax(0,1fr);max-width:1600px;margin:auto}
.toolbar,.heading,.overview-title,.controls,.bar,.distribution,li,a {display:flex;align-items:center}
.toolbar,.heading {justify-content:space-between;gap:10px}
h1 {font-size:24px;letter-spacing:.5px}
h2,.overview-title {font-size:16px;font-weight:600}
.controls .el-button {height:38px;padding:0 16px}
.controls .el-button:first-child {padding:0;width:38px}
.controls .el-icon {font-size:17px}
.entry .el-icon,.exit .el-icon {margin-right:7px}
.exit {color:var(--el-color-primary);border-color:#baceff}
.hero {position:relative;isolation:isolate;overflow:hidden;border-radius:16px;padding:25px 30px;color:white;background:linear-gradient(110deg,#2455d6,#3878f7 60%,#619eff)}
.scene {position:absolute;right:0;top:0;height:100%;width:37%;z-index:-1}
.overview-title {gap:9px;font-size:17px}
.overview-title .el-icon {font-size:21px}
.stats {display:grid;grid-template-columns:repeat(4,1fr);max-width:67%;margin-top:22px;font-size:14px;color:#e2edff}
.stats>div+div {border-left:1px solid #ffffff40;padding-left:clamp(14px,2.4vw,52px)}
.stats strong {display:inline-block;color:white;font:600 34px/1.1 Arial;margin:7px 7px 0 0}
.panels {display:grid;grid-template-columns:minmax(325px,2fr) minmax(0,3fr);gap:18px}
.panel {min-width:0;border:1px solid var(--line);border-radius:14px;background:#fff;padding:21px 23px}
.heading {margin-bottom:18px}
a {color:var(--el-color-primary);font-size:13px;gap:4px;text-decoration:none}
a:hover {text-decoration:underline}
.distribution {justify-content:space-evenly;gap:10%;padding:9px 0;min-height:160px}
.donut {width:clamp(130px,11vw,168px);aspect-ratio:1;border-radius:50%;padding:15px}
.donut div {background:white;border-radius:50%;height:100%;display:grid;place-content:center;text-align:center;color:#7c8ba1;font-size:13px}
.donut b {font:600 27px Arial;color:#172944;margin-bottom:4px}
ul {width:38%;max-width:170px}
li {gap:10px;font-size:14px;color:#62738c;line-height:34px}
li i {width:9px;height:9px;border-radius:50%}
li b {margin-left:auto;color:#23344d}
.area-list {max-height:230px;overflow:auto}
.area {display:grid;grid-template-columns:28% 26% 46%;align-items:center;min-height:45px;font-size:14px;color:#64748b;padding:5px 14px;overflow-wrap:anywhere}
.area strong,.area b,.bar {color:#243552;font-weight:500}
.area.labels {min-height:36px;font-size:13px;background:#f6f8fc;border-radius:6px}
.bar {gap:10px;justify-content:space-between;font-variant-numeric:tabular-nums}
.bar div,.bar i {display:block;height:8px;background:#e9eff8;border-radius:9px}
.bar div {width:calc(100% - 50px)}
.bar i {background:#3972f6}
.empty {color:#8290a5;text-align:center;padding:35px}
.recent a {justify-content:center}
@media(max-width:1120px){.panel{padding:18px}.stats{max-width:72%}.scene{width:30%}}
@media(max-width:800px){.panels{grid-template-columns:100%}.scene{display:none}.stats{max-width:none}.hero{padding:20px}.dashboard,.panels{gap:14px}}
@media(max-width:560px){
 h1{font-size:19px}.controls .el-button{padding:0 10px;margin-left:6px;height:34px;font-size:13px}
 .dashboard{gap:12px}.panel{padding:16px 12px}.hero{padding:18px}
 .stats{grid-template-columns:repeat(2,1fr);row-gap:18px;margin-top:16px}.stats strong{font-size:27px}
 .stats>div:nth-child(3){padding-left:0;border:0}.stats>div:nth-child(even){padding-left:22px}
 .area{padding-inline:4px;font-size:13px}.area.labels{font-size:12px}.distribution{gap:6%}
}
</style>
