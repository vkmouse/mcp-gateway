<script setup lang="ts">
import { RouterView } from 'vue-router'
import AccessGate from './components/AccessGate.vue'
</script>

<template>
  <div class="app stack">
    <header class="brand">mcp-gateway</header>
    <main>
      <AccessGate>
        <RouterView />
      </AccessGate>
    </main>
  </div>
</template>

<style scoped>
.app {
  max-width: 512px;
  margin: 0 auto;
  padding: 2.5rem 1rem;
}

.brand {
  color: var(--muted);
  font-size: 0.875rem;
  font-weight: 600;
}
</style>
