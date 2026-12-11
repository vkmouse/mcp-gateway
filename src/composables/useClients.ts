import { computed } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { fetchFrontends } from '../services/api'
import { errorText } from '../utils/approveMessages'
import { MANUAL_QUERY } from './manualQuery'

/** 授權中的前端與最後一次換發 token 的時間。 */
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
