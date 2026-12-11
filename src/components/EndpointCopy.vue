<script setup lang="ts">
/**
 * 一段要貼到別處的文字，整塊就是一顆按鈕：點哪裡都會複製。
 * 回饋全部在固定高度的說明行與圖示上，版面不會動；失敗時改成選取文字，讓使用者自己按複製。
 */
import { onBeforeUnmount, ref } from 'vue'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ label: string; description: string; value: string }>()

const copied = ref(false)
const failed = ref(false)
const text = ref<HTMLElement | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined

async function copy() {
  clearTimeout(timer)
  failed.value = false
  try {
    await navigator.clipboard.writeText(props.value)
    copied.value = true
    timer = setTimeout(() => (copied.value = false), 1600)
  } catch {
    copied.value = false
    failed.value = true
    if (text.value) window.getSelection()?.selectAllChildren(text.value)
  }
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <button type="button" class="endpoint" :class="{ copied }" :aria-label="`複製${label}：${value}`" @click="copy">
    <span class="head">
      <strong>{{ label }}</strong>
      <AppIcon :name="copied ? 'check' : 'copy'" />
    </span>
    <code ref="text" class="url">{{ value }}</code>
    <span v-if="failed" class="note error" role="alert">請按 Ctrl+C（Mac 為 ⌘C）複製。</span>
    <span v-else-if="copied" class="note done" aria-hidden="true">已複製</span>
    <span v-else class="note" aria-hidden="true">
      <span class="note-rest">{{ description }}</span>
      <span class="note-hover">點一下複製</span>
    </span>
    <!-- 螢幕閱讀器的回饋：說明行會換字，但不是每次換都該唸 -->
    <span class="visually-hidden" aria-live="polite">{{ copied ? '已複製' : '' }}</span>
  </button>
</template>

<style scoped>
.endpoint {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  width: 100%;
  padding: 1.25rem;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--card);
  color: var(--ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--muted);
}

.head strong {
  color: var(--ink);
  font-weight: 650;
}

.url {
  font-size: 1.0625rem;
  line-height: 1.5;
  user-select: text;
}

/* 固定一行高度：換字時下面的內容不會動 */
.note {
  min-height: 1.5em;
  color: var(--muted);
  font-size: 0.875rem;
}

.note.done {
  color: var(--accent);
  font-weight: 600;
}

.note-hover {
  display: none;
  color: var(--accent);
}

.endpoint:hover .note-rest,
.endpoint:focus-visible .note-rest {
  display: none;
}

.endpoint:hover .note-hover,
.endpoint:focus-visible .note-hover {
  display: inline;
}

.endpoint:hover,
.endpoint:focus-visible {
  border-color: var(--accent);
  background: var(--hover);
}

.endpoint:hover .head :deep(.icon),
.endpoint:focus-visible .head :deep(.icon),
.endpoint.copied .head :deep(.icon) {
  color: var(--accent);
}

.endpoint.copied {
  border-color: var(--accent);
}

@media (prefers-reduced-motion: no-preference) {
  .endpoint,
  .endpoint :deep(.icon) {
    transition:
      border-color 120ms,
      background-color 120ms,
      color 120ms;
  }
}
</style>
