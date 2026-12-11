/**
 * 清單類查詢的共用設定：載入頁面時抓一次；之後只有自己改了設定才重抓。
 * 回到分頁、重新連線、換頁回來都沿用手上的資料。要看最新狀況請重新整理頁面。
 */
export const LOAD_ONCE = {
  staleTime: Infinity,
  gcTime: Infinity,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: false,
} as const
