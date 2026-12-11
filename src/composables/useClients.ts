import { computed } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { fetchClients } from '../services/api'
import { errorText } from '../utils/approveMessages'
import { LOAD_ONCE } from './queryDefaults'

/** 授權中的客戶端與最後一次換發 token 的時間。 */
export function useClientList() {
  const list = useQuery({ queryKey: ['clients'], queryFn: fetchClients, ...LOAD_ONCE })

  return {
    clients: list.data,
    loading: list.isPending,
    loadError: computed(() => (list.error.value ? errorText(list.error.value) : null)),
  }
}
