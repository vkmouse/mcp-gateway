import { computed } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { fetchClients, renameClient, unbindClient } from '../services/api'
import { errorText } from '../utils/approveMessages'
import { LOAD_ONCE } from './queryDefaults'

const CLIENTS_KEY = ['clients']

/** 授權中的客戶端與最後一次換發 token 的時間。 */
export function useClientList() {
  const list = useQuery({ queryKey: CLIENTS_KEY, queryFn: fetchClients, ...LOAD_ONCE })

  return {
    clients: list.data,
    loading: list.isPending,
    loadError: computed(() => (list.error.value ? errorText(list.error.value) : null)),
  }
}

/** 改名與解除綁定；成功後清單重查。 */
export function useClientActions() {
  const queryClient = useQueryClient()
  const reload = () => queryClient.refetchQueries({ queryKey: CLIENTS_KEY })

  const rename = useMutation({ mutationFn: (v: { id: string; name: string }) => renameClient(v.id, v.name), onSuccess: reload })
  const unbind = useMutation({ mutationFn: (id: string) => unbindClient(id), onSuccess: reload })

  return { rename, unbind }
}
