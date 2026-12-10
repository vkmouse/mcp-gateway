<script setup lang="ts">
/** 單一後端的卡片：只負責顯示與發出操作，資料由上層提供。 */
import { computed, ref } from 'vue'
import type { Backend, BackendStatus } from '../types'
import { backendText, checkedAtText } from '../utils/backendMessages'

const props = defineProps<{
  backend: Backend
  status: BackendStatus | undefined
  /** 整批狀況取得失敗時為 true：不顯示可能過期的狀況。 */
  unknown: boolean
  busy: boolean
  error: string | null
}>()

const emit = defineEmits<{ edit: []; toggle: []; remove: [] }>()

const confirming = ref(false)
const shown = computed(() => (props.unknown ? undefined : props.status))
const text = computed(() => (shown.value ? backendText(shown.value.state) : null))
</script>

<template>
  <div class="card">
    <div class="head">
      <strong>{{ backend.name }}</strong>
      <span class="badge" :class="text?.tone ?? (unknown ? 'bad' : '')" role="status">
        <span class="mark"></span>{{ text?.label ?? (unknown ? '無法檢查' : '檢查中…') }}
      </span>
    </div>
    <code>{{ backend.url }}</code>
    <p v-if="text?.hint" class="muted">{{ text.hint }}</p>
    <p v-if="shown?.state === 'online'" class="hint">
      回應 {{ shown.latency_ms }} ms<template v-if="shown.tool_count !== null">・{{ shown.tool_count }} 個工具</template>・{{
        checkedAtText(shown.checked_at)
      }}
      檢查
    </p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <div v-if="confirming" class="actions">
      <span class="warn">刪除「{{ backend.name }}」？</span>
      <button type="button" class="button danger" :disabled="busy" @click="emit('remove')">確定刪除</button>
      <button type="button" class="button" :disabled="busy" @click="confirming = false">取消</button>
    </div>
    <div v-else class="actions">
      <button type="button" class="button" :disabled="busy" @click="emit('edit')">編輯</button>
      <button type="button" class="button" :disabled="busy" @click="emit('toggle')">{{ backend.enabled ? '停用' : '啟用' }}</button>
      <button type="button" class="button" :disabled="busy" @click="confirming = true">刪除</button>
    </div>
  </div>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

/* 記號沿用連線路徑圖的語言：接通是實心圓，沒接通是空心圓（顏色再分輕重） */
.badge {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--muted);
  font-size: 0.875rem;
  font-weight: 600;
}

.mark {
  flex: none;
  width: 14px;
  height: 14px;
  border: 3px solid currentColor;
  border-radius: 50%;
}

.badge.ok {
  color: var(--accent);
}

.badge.ok .mark {
  background: currentColor;
}

.badge.warn {
  color: var(--warn);
}

.badge.bad,
.danger {
  color: var(--bad);
}
</style>
