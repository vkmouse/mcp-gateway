<script setup lang="ts">
/** 連線路徑圖：發起端 → gateway → 後端工具。pending 為 true 時，最後一段畫成尚未接通。 */
defineProps<{ from: string; pending?: boolean }>()
</script>

<template>
  <div class="path" :class="{ pending }" role="img" :aria-label="`${from} 經gateway連到後端工具${pending ? '（尚未接通）' : ''}`">
    <div class="node">
      <div class="dot">
        <svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" /></svg>
      </div>
      <div class="name">{{ from }}</div>
    </div>
    <div class="link"></div>
    <div class="node">
      <div class="dot">
        <svg viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z" /></svg>
      </div>
      <div class="name">gateway</div>
    </div>
    <div class="link last"></div>
    <div class="node">
      <div class="dot computer">
        <svg viewBox="0 0 24 24"><path d="M5 5h14v10H5zM3 19h18" /></svg>
      </div>
      <div class="name">後端工具</div>
    </div>
  </div>
</template>

<style scoped>
.path {
  display: flex;
  align-items: flex-start;
}

.node {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  width: 88px;
}

.dot {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  border: 3px solid var(--accent);
  border-radius: 50%;
  background: var(--accent);
  color: var(--on-accent);
}

.computer {
  border-radius: 12px;
}

svg {
  width: 24px;
  height: 24px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.name {
  max-width: 100%;
  overflow: hidden;
  font-size: 0.8125rem;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.link {
  flex: 1;
  margin-top: 25px;
  border-top: 3px solid var(--accent);
}

.pending .link.last {
  border-top: 3px dashed var(--warn);
}

.pending .computer {
  border: 3px dashed var(--warn);
  background: transparent;
  color: var(--warn);
}
</style>
