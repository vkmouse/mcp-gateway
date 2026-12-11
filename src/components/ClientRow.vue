<script setup lang="ts">
/** 客戶端清單上的一列：名稱、回呼主機與最後換發時間。欄位結構和後端列相同，兩張清單的文字才會對齊。 */
import type { Client } from '../types'
import { hostOf, shortDateTime } from '../utils/format'
import AppIcon from './AppIcon.vue'

defineProps<{ client: Client }>()
defineEmits<{ select: [] }>()
</script>

<template>
  <button type="button" class="row" aria-haspopup="dialog" @click="$emit('select')">
    <AppIcon name="client" />
    <span class="row-main">
      <strong class="row-title">{{ client.client_name }}</strong>
      <span class="row-sub">{{ hostOf(client.redirect_uri) }}</span>
    </span>
    <span class="row-side">
      <span class="row-label">{{ shortDateTime(client.last_issued_at) }}</span>
      <span class="row-meta">最後換發</span>
    </span>
    <AppIcon name="chevron-right" />
  </button>
</template>
