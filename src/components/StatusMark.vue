<script setup lang="ts">
/** 連線狀況的圓形記號。顏色只是輔助，旁邊一定要有文字標籤。 */
import type { MarkTone } from '../utils/backendMessages'

defineProps<{ tone: MarkTone }>()
</script>

<template>
  <span class="mark" :class="`tone-${tone}`" aria-hidden="true"></span>
</template>
