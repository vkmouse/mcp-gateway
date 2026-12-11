import { computed } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { fetchFrontends } from '../services/api'
import { errorText } from '../utils/approveMessages'
import { MANUAL_QUERY } from './manualQuery'

/** 連進 gateway 的前端與最後使用時間。 */
export function useFrontendList() {
  const list = useQuery({ queryKey: ['frontends'], queryFn: fetchFrontends, ...MANUAL_QUERY })

  return {
    frontends: list.data,
    loading: list.isPending,
    fetching: list.isFetching,
    loadError: computed(() => (list.error.value ? errorText(list.error.value) : null)),
    refresh: () => list.refetch(),
  }
}
