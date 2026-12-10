/**
 * Seconds for a rest string as the coach writes it: "2m", "90s", "1m30", "1m 30s", "90" or "1:30".
 * Returns null for anything else, so a caller never starts a rest timer from a guess.
 */
export const parseRestSeconds = (rest: string): number | null => {
  const text = rest.trim().toLowerCase()
  const clock = /^(\d+):(\d{1,2})$/.exec(text)
  if (clock) return Number(clock[1]) * 60 + Number(clock[2])
  const minutes = /^(\d+)\s*m(?:in)?(?:\s*(\d+)\s*s?(?:ec)?)?$/.exec(text)
  if (minutes) return Number(minutes[1]) * 60 + Number(minutes[2] ?? 0)
  const seconds = /^(\d+)\s*(?:s|sec)?$/.exec(text)
  if (seconds) return Number(seconds[1])
  return null
}
