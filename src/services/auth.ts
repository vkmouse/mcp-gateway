/** Cloudflare Access（Service Token）的前端登入流程，沿用 JaNote。 */
const CLIENT_ID_KEY = 'CF_ACCESS_CLIENT_ID'
const CLIENT_SECRET_KEY = 'CF_ACCESS_CLIENT_SECRET'

export interface AccessCredentials {
  clientId: string
  clientSecret: string
}

export function getStoredCredentials(): AccessCredentials | null {
  const clientId = localStorage.getItem(CLIENT_ID_KEY)
  const clientSecret = localStorage.getItem(CLIENT_SECRET_KEY)
  return clientId && clientSecret ? { clientId, clientSecret } : null
}

export function storeCredentials({ clientId, clientSecret }: AccessCredentials): void {
  localStorage.setItem(CLIENT_ID_KEY, clientId)
  localStorage.setItem(CLIENT_SECRET_KEY, clientSecret)
}

/** 有存憑證就回傳 Access header，沒有就回傳空物件（請求照送，由 Access/middleware 擋下）。 */
export function getAccessHeaders(): Record<string, string> {
  const creds = getStoredCredentials()
  return creds ? { 'CF-Access-Client-Id': creds.clientId, 'CF-Access-Client-Secret': creds.clientSecret } : {}
}

async function callAuth(path: string, method: string, creds: AccessCredentials | null): Promise<boolean> {
  if (!creds) return false
  try {
    const res = await fetch(path, {
      method,
      headers: { 'CF-Access-Client-Id': creds.clientId, 'CF-Access-Client-Secret': creds.clientSecret },
    })
    return res.status === 200
  } catch {
    return false
  }
}

/** 成功代表兩個登入 cookie 已寫入瀏覽器。沒帶參數就用上次存的憑證。 */
export function login(creds: AccessCredentials | null = getStoredCredentials()): Promise<boolean> {
  return callAuth('/api/auth/login', 'GET', creds)
}

export function refreshAccessToken(): Promise<boolean> {
  return callAuth('/api/auth/refresh', 'POST', getStoredCredentials())
}
