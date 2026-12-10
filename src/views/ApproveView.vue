<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import ConnectionPath from '../components/ConnectionPath.vue'
import { useApprove } from '../composables/useApprove'
import { fatalText } from '../utils/approveMessages'

const route = useRoute()
const rid = computed(() => (typeof route.query.rid === 'string' ? route.query.rid : ''))
const errorCode = computed(() => (typeof route.query.error === 'string' ? route.query.error : ''))

const approve = rid.value ? useApprove(rid.value) : null
</script>

<template>
  <section>
    <p v-if="errorCode" class="card error">{{ fatalText(errorCode) }}</p>
    <p v-else-if="!approve" class="card">缺少授權請求編號，請從 client 發起連線。</p>

    <template v-else>
      <p v-if="approve.loading.value" class="muted">載入中…</p>
      <p v-else-if="approve.expired.value" class="card error">
        這個授權請求不存在或已過期，請回到 client 重新發起授權。
      </p>
      <p v-else-if="approve.loadError.value" class="card error">{{ approve.loadError.value }}</p>

      <div v-else-if="approve.view.value" class="stack">
        <ConnectionPath :from="approve.view.value.client_name" pending />

        <div class="intro">
          <h1>讓 <strong>{{ approve.view.value.client_name }}</strong> 使用你的工具？</h1>
          <p class="muted">核准後，它就能使用所有已啟用後端的工具。</p>
        </div>

        <form class="card" @submit.prevent="approve.submit(true)">
          <div class="redirect">
            <p class="hint">授權完成後會導向</p>
            <code>{{ approve.view.value.redirect_uri }}</code>
          </div>

          <p v-if="approve.message.value" class="error" role="alert">{{ approve.message.value }}</p>

          <div class="actions">
            <button type="submit" class="button button-primary" :disabled="approve.busy.value || approve.done.value">核准連線</button>
            <button type="button" class="button" :disabled="approve.busy.value || approve.done.value" @click="approve.submit(false)">
              拒絕
            </button>
          </div>
        </form>

        <p class="warn">只核准你自己剛剛發起的連線。</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.redirect {
  padding-bottom: 1rem;
  border-bottom: 1px solid var(--line);
}

.actions {
  display: flex;
  gap: 0.75rem;
}

.actions .button-primary {
  flex: 1;
}
</style>
