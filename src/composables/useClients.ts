import { computed } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { fetchClients } from '../services/api'
import { errorText } from '../utils/approveMessages'
import { MANUAL_QUERY } from './manualQuery'

/** 授權中的客戶端與最後一次換發 token 的時間。 */
export function useClientList() {
  const list = useQuery({ queryKey: ['clients'], queryFn: fetchClients, ...MANUAL_QUERY })

  return {
    clients: list.data,
    loading: list.isPending,
    fetching: list.isFetching,
    loadError: computed(() => (list.error.value ? errorText(list.error.value) : null)),
    refresh: () => list.refetch(),
  }
}
