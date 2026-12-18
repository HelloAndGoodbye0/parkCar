<template>
  <el-container class="layout">
    <div v-if="open" class="mask" @click="open = false"></div>
    <el-aside width="208px" class="aside" :class="{ open }">
      <div class="brand"><b>P</b>ParkCar</div>
      <nav aria-label="主导航">
        <template v-for="group in groups" :key="group.title">
          <template v-if="group.items.length">
            <p v-if="group.title">{{ group.title }}</p>
            <router-link v-for="item in group.items" :key="item.path" :to="'/' + item.path" @click="open = false">
              <el-icon><component :is="icons[item.path] || item.meta.icon" /></el-icon>{{ item.meta.title }}
            </router-link>
          </template>
        </template>
      </nav>
    </el-aside>
    <el-container direction="vertical" class="workspace">
      <el-header class="header">
        <button class="menu-toggle" aria-label="打开导航" @click="open = true"><el-icon><Expand /></el-icon></button>
        <div class="tabs-scroll">
          <div v-for="tab in tabsStore.visitedViews" :key="tab.path" class="tab-item"
               :class="{ active: route.path === tab.path }">
            <button @click="go(tab.path)">{{ tab.title }}</button>
            <button v-if="!tab.affix" :aria-label="'关闭' + tab.title" @click="close(tab)"><el-icon><Close /></el-icon></button>
          </div>
        </div>
        <el-dropdown v-if="tabsStore.visitedViews.length > 1" trigger="click" @command="onTabsCommand">
          <button aria-label="管理标签页"><el-icon><MoreFilled /></el-icon></button>
          <template #dropdown><el-dropdown-menu>
            <el-dropdown-item command="closeOthers">关闭其他</el-dropdown-item>
            <el-dropdown-item command="closeAll">关闭全部</el-dropdown-item>
          </el-dropdown-menu></template>
        </el-dropdown>
        <time><el-icon><Calendar /></el-icon>{{ today }}</time>
        <el-dropdown trigger="click" @command="onCommand">
          <button class="profile">
            <span class="avatar">{{ displayName.slice(0,1) }}</span>
            <span>{{ displayName }}<small>{{ userStore.isAdmin ? '管理员' : '收费员' }}</small></span>
            <el-icon><ArrowDown /></el-icon>
          </button>
          <template #dropdown><el-dropdown-menu>
            <el-dropdown-item command="logout">退出登录</el-dropdown-item>
          </el-dropdown-menu></template>
        </el-dropdown>
      </el-header>
      <el-main class="main"><router-view /></el-main>
    </el-container>
  </el-container>
</template>

<script setup>
import { computed, watch, ref, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessageBox } from 'element-plus'
import { useUserStore } from '@/stores/user'
import { useTabsStore } from '@/stores/tabs'

const route = useRoute()
const router = useRouter()
const userStore = useUserStore()
const tabsStore = useTabsStore()

const allMenus = router.options.routes
  .find((r) => r.path === '/')
  ?.children.filter((r) => r.meta?.title) || []

const menuItems = computed(() =>
  allMenus.filter((r) => !r.meta?.adminOnly || userStore.isAdmin)
)

const open = ref(false)
const displayName = computed(() => userStore.userInfo?.realName || userStore.userInfo?.username || '用户')
const icons = { dashboard: 'HomeFilled', 'parking/in': 'Right', 'parking/out': 'Back', 'parking/current': 'Van', 'blacklist/index': 'Warning' }
const groups = computed(() => [
  ['', ['dashboard']],
  ['车辆通行', ['parking']],
  ['停车运营', ['space', 'billing', 'membership', 'blacklist', 'report']],
  ['系统设置', ['system']]
].map(([title, paths]) => ({ title, items: menuItems.value.filter(item => paths.includes(item.path.split('/')[0])) })))
const dateLabel = () => new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })
const today = ref(dateLabel())
const timer = setInterval(() => { today.value = dateLabel() }, 60000)
onUnmounted(() => clearInterval(timer))
watch(() => route.path, () => {
  document.querySelector('.tabs-scroll .active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  document.querySelector('.main')?.scrollTo(0, 0)
}, { flush: 'post' })

// 路由变化时登记 tab；工作台固定保留（不可关闭）
watch(
  () => route.path,
  () => {
    if (route.meta?.title) {
      tabsStore.addView({
        path: route.path,
        title: route.meta.title,
        name: route.name || '',
        affix: route.path === '/dashboard'
      })
    }
  },
  { immediate: true }
)

const go = (path) => {
  if (path !== route.path) router.push(path)
}

const close = (tab) => {
  tabsStore.delView(tab.path)
  if (tab.path === route.path) {
    const views = tabsStore.visitedViews
    const last = views[views.length - 1]
    router.push(last ? last.path : '/dashboard')
  }
}

const onTabsCommand = (cmd) => {
  if (cmd === 'closeOthers') {
    tabsStore.closeOthers(route.path)
  } else if (cmd === 'closeAll') {
    tabsStore.closeAll()
    router.push('/dashboard')
  }
}

const onCommand = (cmd) => {
  if (cmd === 'logout') {
    ElMessageBox.confirm('确定退出登录吗？', '提示', { type: 'warning' })
      .then(() => {
        userStore.clear()
        router.push('/login')
      })
      .catch(() => {})
  }
}
</script>

<style scoped>
.layout {height:100%;color:#192841}
.workspace {min-width:0}
.aside {background:white;border-right:1px solid var(--line);scrollbar-width:thin}
.brand {position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:10px;height:76px;padding-left:25px;background:white;font:bold 23px Arial;letter-spacing:-.7px}
.brand b {background:var(--el-color-primary);color:#fff;width:34px;text-align:center;font:italic 900 25px/34px Arial;border-radius:10px 10px 10px 3px}
nav {padding:4px 14px 24px}
nav p {font-size:12px;font-weight:600;color:#8996aa;margin:21px 14px 8px;letter-spacing:1px}
nav a {display:flex;align-items:center;gap:13px;height:clamp(36px,4.65vh,45px);border-radius:8px;padding:0 15px;text-decoration:none;color:#50617a;font-size:14px;margin:2px 0}
nav .el-icon {font-size:18px}
nav a:hover {background:#f5f8ff}
nav a.router-link-active {background:#eaf1ff;color:var(--el-color-primary);font-weight:600}
.header,.tabs-scroll,.tab-item,button,time {display:flex;align-items:center}
.header {padding:0 28px;background:white;height:68px;border-bottom:1px solid var(--line);gap:16px}
button {border:0;background:none;color:inherit;cursor:pointer;font:inherit}
button:hover {color:var(--el-color-primary)}
.tabs-scroll {height:100%;flex:1;overflow:auto;scrollbar-width:none;gap:21px}
.tab-item {height:100%;color:#64748b;gap:6px;position:relative;white-space:nowrap;font-size:14px}
.tab-item.active {color:var(--el-color-primary);font-weight:600}
.active:after {content:'';position:absolute;bottom:0;left:0;right:0;height:3px;background:currentColor;border-radius:4px}
time {color:#64748b;font-size:13px;gap:8px;padding-right:20px;border-right:1px solid var(--line)}
time .el-icon {font-size:17px}
.profile {gap:10px;color:#26344d;text-align:left;font-weight:600}
.profile small {display:block;color:#7c8ca2;font-weight:400;margin-top:3px}
.avatar {background:#e3edff;color:#285ae0;width:35px;line-height:35px;text-align:center;border-radius:50%}
.main {background:#f4f7fb;padding:26px 28px}
.menu-toggle {display:none}
@media(max-width:1020px){
 .menu-toggle {display:flex;font-size:22px}
 .aside {display:none}
 .aside.open {display:block;position:fixed;inset:0 auto 0 0;z-index:101}
 .mask {position:fixed;inset:0;background:#10244966;z-index:100}
 .main,.header {padding-inline:16px}
}
@media(max-width:680px){time,.profile span:nth-child(2){display:none}.main{padding:14px}.header{height:56px}}
</style>
