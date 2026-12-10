<script setup lang="ts">
import { RouterLink, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import BackendForm from '../components/BackendForm.vue'
import { useBackendActions } from '../composables/useBackends'
import type { NewBackend } from '../types'

const router = useRouter()
const { create } = useBackendActions()

const submit = (value: NewBackend) => create.mutate(value, { onSuccess: () => router.push({ name: 'home' }) })
</script>

<template>
  <section class="stack">
    <RouterLink class="back" :to="{ name: 'home' }"><AppIcon name="chevron-left" />所有後端</RouterLink>

    <div class="intro">
      <h1>新增後端</h1>
      <p class="muted">加入後，它的工具會出現在同一個 MCP 網址下。</p>
    </div>

    <BackendForm
      submit-label="新增後端"
      busy-label="新增中…"
      :busy="create.isPending.value"
      :error="create.error.value?.message ?? null"
      @submit="submit"
      @cancel="router.push({ name: 'home' })"
    />
  </section>
</template>
