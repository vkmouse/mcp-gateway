import { computed } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { createBackend, deleteBackend, fetchBackends, fetchBackendStatuses, updateBackend } from '../services/api'
import type { BackendChanges, NewBackend } from '../types'
import { errorText } from '../utils/approveMessages'

/** 頁面開著時，多久自動重新檢查一次（毫秒）。分頁在背景時 vue-query 會暫停。 */
export const STATUS_REFRESH_MS = 30_000

/** 首頁的後端管理：清單、各後端連線狀況（定時更新）、新增 / 編輯 / 刪除。 */
export function useBackends() {
  const client = useQueryClient()
  const list = useQuery({ queryKey: ['backends'], queryFn: fetchBackends, retry: false })
  const status = useQuery({
    queryKey: ['backend-status'],
    queryFn: fetchBackendStatuses,
    refetchInterval: STATUS_REFRESH_MS,
    // 狀況本身就是要看的結果，失敗直接顯示，不要默默重試
    retry: false,
  })

  /** 設定一變，清單與狀況都要重查；舊的狀況直接丟掉，避免顯示改設定前的結果。 */
  async function reload() {
    await Promise.all([client.resetQueries({ queryKey: ['backend-status'] }), list.refetch()])
  }

  const create = useMutation({ mutationFn: (input: NewBackend) => createBackend(input), onSuccess: reload })
  const update = useMutation({
    mutationFn: (v: { name: string; changes: BackendChanges }) => updateBackend(v.name, v.changes),
    onSuccess: reload,
  })
  const remove = useMutation({ mutationFn: (name: string) => deleteBackend(name), onSuccess: reload })

  const text = (e: unknown) => (e ? errorText(e) : null)

  return {
    backends: list.data,
    loading: list.isPending,
    loadError: computed(() => text(list.error.value)),
    statuses: status.data,
    checking: status.isFetching,
    statusError: computed(() => text(status.error.value)),
    refresh: () => status.refetch(),
    create,
    update,
    remove,
  }
}
