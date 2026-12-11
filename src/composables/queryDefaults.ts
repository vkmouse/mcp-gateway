/**
 * 清單類查詢的共用設定：第一次需要時抓一次，之後只在使用者按「更新」（或自己改了設定）時重抓。
 * 回到分頁、重新連線、換頁回來都沿用手上的資料。
 */
export const MANUAL_QUERY = {
  staleTime: Infinity,
  gcTime: Infinity,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: false,
} as const
