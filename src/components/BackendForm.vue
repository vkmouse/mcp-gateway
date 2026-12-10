<script setup lang="ts">
/** 新增與編輯共用的表單。編輯時名稱不能改（它是工具名稱的前綴），token 留空代表不變更。 */
import { computed, ref } from 'vue'
import type { Backend, NewBackend } from '../types'

const props = defineProps<{
  backend?: Backend
  title?: string
  submitLabel: string
  busyLabel: string
  busy: boolean
  error: string | null
}>()
const emit = defineEmits<{ submit: [value: NewBackend]; cancel: [] }>()

const name = ref(props.backend?.name ?? '')
const url = ref(props.backend?.url ?? '')
const token = ref('')

/** 編輯時什麼都沒改就不用儲存；新增永遠可以送出（欄位由瀏覽器檢查）。 */
const changed = computed(() => !props.backend || url.value.trim() !== props.backend.url || token.value.trim() !== '')
</script>

<template>
  <form class="card" @submit.prevent="emit('submit', { name: name.trim(), url: url.trim(), token: token.trim() })">
    <h2 v-if="title" class="card-title">{{ title }}</h2>
    <label v-if="!backend" class="field">
      名稱
      <input v-model="name" name="name" required maxlength="32" pattern="[a-z0-9\-]+" autocomplete="off" spellcheck="false" />
      <span class="hint">小寫英文、數字與 -。工具名稱會加上「名稱__」前綴，之後不能改。</span>
    </label>
    <label class="field">
      MCP 網址
      <input v-model="url" name="url" type="url" required autocomplete="off" spellcheck="false" />
      <span class="hint">要指到後端的 MCP endpoint。</span>
    </label>
    <label class="field">
      Token
      <input v-model="token" name="token" type="password" :required="!backend" autocomplete="new-password" />
      <span v-if="backend" class="hint">留空代表不變更。</span>
    </label>
    <div class="actions">
      <button type="submit" class="button button-primary submit" :disabled="busy || !changed">
        {{ busy ? busyLabel : submitLabel }}
      </button>
      <button type="button" class="button" :disabled="busy" @click="emit('cancel')">取消</button>
    </div>
    <!-- 錯誤放在最底，出現時只會推動卡片自己的下緣 -->
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </form>
</template>

<style scoped>
/* 「儲存」與「儲存中…」寬度一致，送出時按鈕不會變形 */
.submit {
  min-width: 7.5rem;
}
</style>
