/** 網址的主機部分；不是合法網址就原樣回傳（清單列只顯示得出這個）。 */
export function hostOf(url: string): string {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** 當地時間 HH:MM:SS（Unix 秒）。 */
export function checkedAtText(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** 當地時間 HH:MM（Unix 秒）。 */
export function timeText(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * 清單上的短格式時間：今天顯示「今天 14:02」，今年顯示「12/11 14:02」，更早顯示「2025/12/11」。
 * now 只供測試指定「現在」。
 */
export function shortDateTime(unixSeconds: number, now: Date = new Date()): string {
  const d = new Date(unixSeconds * 1000)
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const sameYear = d.getFullYear() === now.getFullYear()
  if (sameYear && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) return `今天 ${hm}`
  if (sameYear) return `${d.getMonth() + 1}/${pad(d.getDate())} ${hm}`
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`
}
