<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import ConnectionPath from '../components/ConnectionPath.vue'
import StatusMark from '../components/StatusMark.vue'
import { useApprove } from '../composables/useApprove'
import { fatalText } from '../utils/approveMessages'
import { redirectHost } from '../utils/redirect'

const route = useRoute()
const rid = computed(() => (typeof route.query.rid === 'string' ? route.query.rid : ''))
const errorCode = computed(() => (typeof route.query.error === 'string' ? route.query.error : ''))

const approve = rid.value ? useApprove(rid.value) : null

/** 不能繼續核准的原因；null 代表可以（或還在載入）。 */
const problem = computed(() => {
  if (errorCode.value) return fatalText(errorCode.value)
  if (!approve) return '缺少授權請求編號，請從 client 發起連線。'
  if (approve.expired.value) return '這個授權請求不存在或已過期，請回到 client 重新發起授權。'
  return approve.loadError.value
})
</script>

<template>
  <section class="stack">
    <div v-if="problem" class="card notice" role="alert">
      <StatusMark tone="bad" />
      <p>{{ problem }}</p>
    </div>

    <template v-else-if="approve">
      <ConnectionPath :from="approve.view.value?.client_name ?? 'AI 助理'" pending />

      <template v-if="approve.view.value">
        <div class="intro">
          <h1>讓 {{ approve.view.value.client_name }} 使用你的工具？</h1>
          <p class="muted">核准後，它就能使用所有已啟用後端的工具。</p>
        </div>

        <form class="card" @submit.prevent="approve.submit(true)">
          <div class="redirect">
            <p class="hint">授權完成後會導向</p>
            <strong>{{ redirectHost(approve.view.value.redirect_uri) }}</strong>
            <code class="muted">{{ approve.view.value.redirect_uri }}</code>
          </div>

          <p class="warn">只核准你自己剛剛發起的連線。</p>

          <div class="decision">
            <button type="submit" class="button button-primary" :disabled="approve.busy.value || approve.done.value">核准連線</button>
            <button type="button" class="button" :disabled="approve.busy.value || approve.done.value" @click="approve.submit(false)">
              拒絕
            </button>
          </div>

          <!-- 失敗訊息放在最底，這張卡片下面沒有別的東西，不會推動任何內容 -->
          <p v-if="approve.message.value" class="error" role="alert">{{ approve.message.value }}</p>
        </form>
      </template>

      <!-- 載入中：同樣的結構，資料回來時版面不會動 -->
      <template v-else>
        <div class="intro" aria-busy="true">
          <span class="skeleton" style="width: 75%; height: 2.25rem"></span>
          <span class="skeleton" style="width: 60%"></span>
        </div>
        <div class="card" style="height: 13rem" aria-hidden="true"></div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.redirect {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}

.decision {
  display: flex;
  gap: 0.75rem;
}

.decision .button-primary {
  flex: 1;
}
</style>
