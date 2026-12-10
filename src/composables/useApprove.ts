import { computed, ref } from 'vue'
import { useMutation, useQuery } from '@tanstack/vue-query'
import { fetchPending, GoneError, postDecision } from '../services/api'
import { decisionMessage, errorText } from '../utils/approveMessages'

/** 核准頁的狀態：查待核准請求、送出核准 / 拒絕、把結果轉成要顯示的訊息。 */
export function useApprove(requestId: string) {
  const pending = useQuery({
    queryKey: ['pending', requestId],
    queryFn: () => fetchPending(requestId),
    // 404 代表請求已過期，重試沒有意義
    retry: (count, err) => !(err instanceof GoneError) && count < 1,
    refetchOnWindowFocus: false,
  })

  const message = ref<string | null>(null)
  const done = ref(false)

  const decision = useMutation({
    mutationFn: (approve: boolean) => postDecision(requestId, approve),
    onSuccess: (r) => {
      if (r.status === 'redirect') {
        done.value = true
        message.value = null
        window.location.assign(r.redirect)
      } else {
        message.value = decisionMessage(r)
      }
    },
    onError: (e) => {
      message.value = errorText(e)
    },
  })

  const expired = computed(() => pending.error.value instanceof GoneError)
  const loadError = computed(() => {
    const e = pending.error.value
    return e && !(e instanceof GoneError) ? e.message : null
  })

  function submit(approve: boolean) {
    message.value = null
    decision.mutate(approve)
  }

  return {
    view: pending.data,
    loading: pending.isPending,
    expired,
    loadError,
    message,
    busy: decision.isPending,
    done,
    submit,
  }
}
