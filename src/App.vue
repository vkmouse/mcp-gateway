<script setup lang="ts">
import { RouterLink, RouterView } from 'vue-router'
import AccessGate from './components/AccessGate.vue'
</script>

<template>
  <div class="app stack">
    <header>
      <RouterLink class="brand" to="/">mcp-gateway</RouterLink>
    </header>
    <main>
      <AccessGate>
        <RouterView />
      </AccessGate>
    </main>
  </div>
</template>

<style scoped>
.app {
  max-width: 40rem;
  margin: 0 auto;
  padding: 2.5rem 1rem;
}

.brand {
  color: var(--muted);
  font-size: 0.875rem;
  font-weight: 600;
  text-decoration: none;
}

.brand:hover {
  color: var(--ink);
}
</style>
