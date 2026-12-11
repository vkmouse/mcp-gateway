<script setup lang="ts">
/** 小圖示。線條粗細與端點和連線路徑圖一致。 */
type Name = 'chevron-left' | 'chevron-right' | 'client' | 'copy' | 'check'

defineProps<{ name: Name }>()

const PATHS: Record<Name, string> = {
  'chevron-left': 'M15 6l-6 6 6 6',
  'chevron-right': 'M9 6l6 6-6 6',
  client: 'M4 5h16v14H4zM4 9.5h16',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  check: 'M5 12.5l4.5 4.5L19 7.5',
}
</script>

<template>
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="PATHS[name]" /></svg>
</template>

<style scoped>
.icon {
  flex: none;
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
