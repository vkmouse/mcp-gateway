<script setup lang="ts">
/**
 * 左上角的標誌，整組連回首頁。圖形：一個網址（實心圓）分接到三個後端（空心圓），
 * 和清單上的狀態記號同一套語言：實心＝接通、空心＝沒接通。
 */
import { RouterLink } from 'vue-router'
</script>

<template>
  <RouterLink class="brand" to="/">
    <svg class="mark-logo" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="6" cy="16" r="3.5" fill="currentColor" stroke="none" />
      <path d="M9.5 16H14" />
      <path d="M14 16C19 16 19 7 23 7" />
      <path d="M14 16H23" />
      <path d="M14 16C19 16 19 25 23 25" />
      <circle cx="26" cy="7" r="3" />
      <circle cx="26" cy="16" r="3" />
      <circle cx="26" cy="25" r="3" />
    </svg>
    <span class="wordmark">mcp-gateway</span>
  </RouterLink>
</template>

<style scoped>
.brand {
  display: inline-flex;
  align-items: center;
  gap: 0.625rem;
  min-height: 44px;
  color: var(--ink);
  text-decoration: none;
}

.mark-logo {
  flex: none;
  width: 28px;
  height: 28px;
  color: var(--accent);
}

.wordmark {
  font-size: 1.0625rem;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.brand:hover .wordmark {
  text-decoration: underline;
  text-underline-offset: 0.2em;
}
</style>
