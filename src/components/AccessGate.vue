<script setup lang="ts">
/** 登入閘門：通過驗證才渲染 slot。靜態檔是公開的，真正的保護在 /api/authorize/*。 */
import { onMounted, ref } from 'vue'
import { getStoredCredentials, login, storeCredentials } from '../services/auth'

const authenticated = ref(false)
const checking = ref(true)
const submitting = ref(false)
const failed = ref(false)
const clientId = ref('')
const clientSecret = ref('')

onMounted(async () => {
  if (getStoredCredentials()) {
    authenticated.value = await login()
    failed.value = !authenticated.value
  }
  checking.value = false
})

async function submit() {
  const creds = { clientId: clientId.value.trim(), clientSecret: clientSecret.value.trim() }
  if (!creds.clientId || !creds.clientSecret) return
  submitting.value = true
  failed.value = false
  // 驗證成功才存，打錯的憑證不留在瀏覽器裡
  if (await login(creds)) {
    storeCredentials(creds)
    authenticated.value = true
  } else {
    failed.value = true
  }
  submitting.value = false
}
</script>

<template>
  <slot v-if="authenticated" />
  <p v-else-if="checking" class="muted">驗證中…</p>

  <div v-else class="stack">
    <div class="intro">
      <h1>登入</h1>
      <p class="muted">輸入 Cloudflare Access 的 Service Token。</p>
    </div>

    <form class="card" @submit.prevent="submit">
      <label class="field">
        Client ID
        <input v-model="clientId" type="text" autocomplete="off" spellcheck="false" required :disabled="submitting" />
      </label>
      <label class="field">
        Client Secret
        <input v-model="clientSecret" type="password" autocomplete="off" required :disabled="submitting" />
      </label>
      <button type="submit" class="button button-primary" :disabled="submitting">{{ submitting ? '驗證中…' : '登入' }}</button>
      <!-- 失敗訊息放在按鈕下面：出現時按鈕不會被推走 -->
      <p v-if="failed" class="error" role="alert">驗證失敗，請確認 Client ID / Secret 是否正確。</p>
    </form>
  </div>
</template>
