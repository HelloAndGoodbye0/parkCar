<template>
  <div class="login-page">
    <section class="login-card">
      <div class="art"><strong>ParkCar</strong><ParkingScene /></div>
      <div class="login-form">
        <div class="login-title">
          <h2>停车场管理系统</h2>
        </div>
        <el-form ref="formRef" :model="form" :rules="rules" size="large">
          <el-form-item prop="username">
            <el-input v-model="form.username" autocomplete="username" placeholder="用户名" :prefix-icon="User" />
          </el-form-item>
          <el-form-item prop="password">
            <el-input
              v-model="form.password"
              type="password"
              autocomplete="current-password" placeholder="密码"
              :prefix-icon="Lock"
              show-password
              @keyup.enter="onSubmit"
            />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" class="login-btn" :loading="loading" @click="onSubmit">
              登 录
            </el-button>
          </el-form-item>
        </el-form>
      </div>
    </section>
  </div>
</template>

<script setup>
import ParkingScene from '../dashboard/ParkingScene.vue'
import { reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { User, Lock } from '@element-plus/icons-vue'
import { useUserStore } from '@/stores/user'

const router = useRouter()
const userStore = useUserStore()
const formRef = ref()
const loading = ref(false)

const form = reactive({ username: '', password: '' })

const rules = {
  username: [{ required: true, message: '请输入用户名', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }]
}

const onSubmit = async () => {
  await formRef.value.validate()
  loading.value = true
  try {
    await userStore.login(form.username, form.password)
    ElMessage.success('登录成功')
    router.push('/dashboard')
  } catch (e) {
    /* 错误提示由拦截器处理 */
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.login-page {min-height:100%;display:grid;place-items:center;padding:18px;background:#eef3fb}
.login-card {width:min(880px,100%);display:grid;grid-template-columns:1.1fr 1fr;overflow:hidden;border-radius:22px;background:white;box-shadow:0 20px 65px #25447818}
.art {background:linear-gradient(135deg,#1d53d3,#579dff);padding:44px 0;color:white;display:flex;flex-direction:column;justify-content:space-between}
.art strong {font:bold 30px Arial;margin-left:40px;letter-spacing:-1px}
.art svg {width:100%}
.login-form {padding:72px 50px 55px}
.login-title {margin-bottom:32px;color:#172944}
.login-btn {width:100%;margin-top:8px}
.login-form :deep(.el-form-item){margin-bottom:23px}
@media(max-width:720px){
 .login-card{grid-template-columns:1fr;max-width:410px}
 .art{padding:24px 0}.art svg{display:none}.art strong{margin-left:25px;font-size:24px}
 .login-form{padding:32px 24px 18px}
}
</style>
