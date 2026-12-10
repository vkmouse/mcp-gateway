/** 授權完成後的導向網址，取出要讓人一眼核對的主機部分；不是合法網址就原樣回傳。 */
export function redirectHost(uri: string): string {
  try {
    return new URL(uri).host || uri
  } catch {
    return uri
  }
}
