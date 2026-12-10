import { brand } from '../brand.ts'

// A bare address only: a `?` or `,` in it would add headers or recipients to the mailto link.
const ADDRESS = /^[^\s@,?&;<>]+@[^\s@,?&;<>]+\.[^\s@,?&;<>]+$/

/** The support address from `VITE_SUPPORT_EMAIL`, or null when it is unset or not an address. */
export const supportAddress = (): string | null => {
  const raw = import.meta.env.VITE_SUPPORT_EMAIL
  const address = typeof raw === 'string' ? raw.trim() : ''
  return ADDRESS.test(address) ? address : null
}

/** A `mailto:` link to support with the subject filled in; null when no address is configured. */
export const supportHref = (subject: string): string | null => {
  const address = supportAddress()
  return address
    ? `mailto:${address}?subject=${encodeURIComponent(`${brand.name}: ${subject}`)}`
    : null
}
