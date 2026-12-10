<script setup lang="ts">
/** 顯示一段要貼到別處的文字，旁邊一顆複製鈕。回饋放在固定的位置，不會推動版面。 */
import { onBeforeUnmount, ref } from 'vue'

const props = defineProps<{ label: string; value: string }>()

const copied = ref(false)
const failed = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

async function copy() {
  clearTimeout(timer)
  failed.value = false
  try {
    await navigator.clipboard.writeText(props.value)
    copied.value = true
    timer = setTimeout(() => (copied.value = false), 2000)
  } catch {
    copied.value = false
    failed.value = true
  }
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="card">
    <div class="head">
      <strong>{{ label }}</strong>
      <span v-if="failed" class="error" role="alert">無法複製，請手動選取。</span>
    </div>
    <div class="row-copy">
      <code class="value">{{ value }}</code>
      <button type="button" class="button button-primary copy" aria-live="polite" @click="copy">
        {{ copied ? '已複製' : '複製網址' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  column-gap: 0.75rem;
  min-height: 1.6em;
}

.row-copy {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
}

/* 網址放不下時換行到按鈕上面；點一下就整段選取 */
.value {
  flex: 1 1 14rem;
  user-select: all;
}

/* 「複製網址」與「已複製」寬度一致，切換時按鈕不會變形 */
.copy {
  min-width: 7rem;
}
</style>
