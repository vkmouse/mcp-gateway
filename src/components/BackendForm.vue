<script setup lang="ts">
/** 新增與編輯共用的表單。編輯時名稱不能改（它是工具名稱的前綴），token 留空代表不變更。 */
import { ref } from 'vue'
import type { Backend, NewBackend } from '../types'

const props = defineProps<{ backend?: Backend; busy: boolean; error: string | null }>()
const emit = defineEmits<{ submit: [value: NewBackend]; cancel: [] }>()

const name = ref(props.backend?.name ?? '')
const url = ref(props.backend?.url ?? '')
const token = ref('')
</script>

<template>
  <form class="card" @submit.prevent="emit('submit', { name: name.trim(), url: url.trim(), token: token.trim() })">
    <strong>{{ backend ? `編輯 ${backend.name}` : '新增後端' }}</strong>
    <label v-if="!backend" class="field">
      名稱
      <input v-model="name" name="name" required maxlength="32" pattern="[a-z0-9\-]+" autocomplete="off" spellcheck="false" />
      <span class="hint">小寫英文、數字與 -。工具名稱會加上「名稱__」前綴，之後不能改。</span>
    </label>
    <label class="field">
      MCP 網址
      <input v-model="url" name="url" type="url" required autocomplete="off" spellcheck="false" />
    </label>
    <label class="field">
      Token
      <input v-model="token" name="token" type="password" :required="!backend" autocomplete="new-password" />
      <span v-if="backend" class="hint">留空代表不變更。</span>
    </label>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <div class="actions">
      <button type="submit" class="button button-primary" :disabled="busy">{{ busy ? '儲存中…' : '儲存' }}</button>
      <button type="button" class="button" :disabled="busy" @click="emit('cancel')">取消</button>
    </div>
  </form>
</template>
