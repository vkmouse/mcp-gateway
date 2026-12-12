import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { createBackend, deleteBackend, fetchBackends, fetchBackendStatuses, fetchBackendTools, updateBackend } from '../services/api'
import type { BackendChanges, NewBackend } from '../types'
import { errorText } from '../utils/approveMessages'
import { LOAD_ONCE } from './queryDefaults'

const BACKENDS_KEY = ['backends']
const STATUS_KEY = ['backend-status']
const TOOLS_KEY = ['backend-tools']

const text = (e: unknown) => (e ? errorText(e) : null)

/** 後端清單與各後端的連線狀況（載入頁面時抓一次）。 */
export function useBackendList() {
  const list = useQuery({ queryKey: BACKENDS_KEY, queryFn: fetchBackends, ...LOAD_ONCE })
  const status = useQuery({ queryKey: STATUS_KEY, queryFn: fetchBackendStatuses, ...LOAD_ONCE })

  return {
    backends: list.data,
    loading: list.isPending,
    loadError: computed(() => text(list.error.value)),
    statuses: status.data,
    checking: status.isFetching,
    statusError: computed(() => text(status.error.value)),
  }
}

/** 某個後端的工具清單（載入頁面時抓一次）。enabled 為 false 時不查，例如清單裡還找不到這個後端。 */
export function useBackendTools(name: MaybeRefOrGetter<string>, enabled: MaybeRefOrGetter<boolean> = true) {
  const query = useQuery({
    queryKey: computed(() => [...TOOLS_KEY, toValue(name)]),
    queryFn: () => fetchBackendTools(toValue(name)),
    enabled: computed(() => toValue(enabled)),
    ...LOAD_ONCE,
  })
  return { toolList: query.data, loading: query.isPending, error: computed(() => text(query.error.value)) }
}

/**
 * 新增、編輯、啟用 / 停用、刪除。
 * 只做寫入，不會啟動任何查詢，所以不需要清單的頁面（例如新增頁）不會白白去探測每個後端。
 */
export function useBackendActions() {
  const queryClient = useQueryClient()

  /**
   * 設定一變，清單與狀況都要重查；舊的狀況直接丟掉，避免顯示改設定前的結果。
   * 工具清單只在 tools 為 true（改了網址或 token）時重查；後端被刪掉（removed）時直接丟掉它的清單，不去重抓。
   */
  async function reload(opts: { tools?: boolean; removed?: string } = {}) {
    // 重新檢查要逐一連後端，可能很久：放到背景去，不讓「儲存」按鈕等它
    void queryClient.resetQueries({ queryKey: STATUS_KEY })
    if (opts.removed) queryClient.removeQueries({ queryKey: [...TOOLS_KEY, opts.removed] })
    else if (opts.tools) void queryClient.resetQueries({ queryKey: TOOLS_KEY })
    await queryClient.refetchQueries({ queryKey: BACKENDS_KEY })
  }

  const create = useMutation({ mutationFn: (input: NewBackend) => createBackend(input), onSuccess: () => reload() })
  const update = useMutation({
    mutationFn: (v: { name: string; changes: BackendChanges }) => updateBackend(v.name, v.changes),
    onSuccess: () => reload({ tools: true }),
  })
  const toggle = useMutation({
    mutationFn: (v: { name: string; enabled: boolean }) => updateBackend(v.name, { enabled: v.enabled }),
    onSuccess: () => reload(),
  })
  const remove = useMutation({ mutationFn: (name: string) => deleteBackend(name), onSuccess: (_d, name) => reload({ removed: name }) })

  return { create, update, toggle, remove }
}

/** 需要同時看清單、狀況並做修改的頁面。 */
export function useBackends() {
  return { ...useBackendList(), ...useBackendActions() }
}
