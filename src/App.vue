<script setup lang="ts">
import { RouterView } from 'vue-router'
import AccessGate from './components/AccessGate.vue'
import BrandMark from './components/BrandMark.vue'
</script>

<template>
  <div class="app stack">
    <header>
      <BrandMark />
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
</style>
