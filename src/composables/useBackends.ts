import { computed } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { createBackend, deleteBackend, fetchBackends, fetchBackendStatuses, updateBackend } from '../services/api'
import type { BackendChanges, NewBackend } from '../types'
import { errorText } from '../utils/approveMessages'

/** 頁面開著時，多久自動重新檢查一次（毫秒）。分頁在背景時 vue-query 會暫停。 */
export const STATUS_REFRESH_MS = 30_000

const BACKENDS_KEY = ['backends']
const STATUS_KEY = ['backend-status']

const text = (e: unknown) => (e ? errorText(e) : null)

/** 後端清單與各後端的連線狀況（定時更新）。 */
export function useBackendList() {
  const list = useQuery({ queryKey: BACKENDS_KEY, queryFn: fetchBackends, retry: false })
  const status = useQuery({
    queryKey: STATUS_KEY,
    queryFn: fetchBackendStatuses,
    refetchInterval: STATUS_REFRESH_MS,
    // 狀況本身就是要看的結果，失敗直接顯示，不要默默重試
    retry: false,
  })

  return {
    backends: list.data,
    loading: list.isPending,
    loadError: computed(() => text(list.error.value)),
    reloadList: () => list.refetch(),
    statuses: status.data,
    checking: status.isFetching,
    statusError: computed(() => text(status.error.value)),
    refresh: () => status.refetch(),
  }
}

/**
 * 新增、編輯、啟用 / 停用、刪除。
 * 只做寫入，不會啟動任何查詢，所以不需要清單的頁面（例如新增頁）不會白白去探測每個後端。
 */
export function useBackendActions() {
  const client = useQueryClient()

  /** 設定一變，清單與狀況都要重查；舊的狀況直接丟掉，避免顯示改設定前的結果。 */
  async function reload() {
    // 重新檢查要逐一連後端，可能很久：放到背景去，不讓「儲存」按鈕等它
    void client.resetQueries({ queryKey: STATUS_KEY })
    await client.refetchQueries({ queryKey: BACKENDS_KEY })
  }

  const create = useMutation({ mutationFn: (input: NewBackend) => createBackend(input), onSuccess: reload })
  const update = useMutation({
    mutationFn: (v: { name: string; changes: BackendChanges }) => updateBackend(v.name, v.changes),
    onSuccess: reload,
  })
  const toggle = useMutation({
    mutationFn: (v: { name: string; enabled: boolean }) => updateBackend(v.name, { enabled: v.enabled }),
    onSuccess: reload,
  })
  const remove = useMutation({ mutationFn: (name: string) => deleteBackend(name), onSuccess: reload })

  return { create, update, toggle, remove }
}

/** 需要同時看清單、狀況並做修改的頁面。 */
export function useBackends() {
  return { ...useBackendList(), ...useBackendActions() }
}
