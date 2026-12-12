// The one place the app touches `localStorage` for its own JSON. Every call is guarded: a private
// window, a full disk or a blocked store answers with "nothing there" instead of throwing, and the
// failure is reported with `logger.warn`, once per key, action and message, so it is not silent.

import { logger } from '../logger.ts'

type Action = 'read' | 'write' | 'remove'

const report = (key: string, action: Action, error: unknown): void =>
  logger.warn(`storage ${action} "${key}"`, error)

/** The stored value when it parses and `guard` accepts it; otherwise null (a missing key is not a failure). */
export const readJson = <T>(key: string, guard: (value: unknown) => value is T): T | null => {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    const value: unknown = JSON.parse(raw)
    return guard(value) ? value : null
  } catch (error) {
    report(key, 'read', error)
    return null
  }
}

/** A value stored as plain text (not JSON), such as the device owner's user id; null when missing or unreadable. */
export const readText = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch (error) {
    report(key, 'read', error)
    return null
  }
}

export const writeJson = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch (error) {
    report(key, 'write', error)
  }
}

export const removeKey = (key: string): void => {
  try {
    localStorage.removeItem(key)
  } catch (error) {
    report(key, 'remove', error)
  }
}

/** The invite code typed on the sign-in screen, kept for this tab until it is redeemed (inviteFirst.ts). */
const INVITE_CODE_KEY = 'invite-code'

/**
 * A string kept for this tab only (`sessionStorage`): gone when the tab closes. `null` removes it.
 * Guarded like the rest: a blocked store reads as nothing.
 */
const readTabText = (key: string): string | null => {
  try {
    return sessionStorage.getItem(key)
  } catch (error) {
    report(key, 'read', error)
    return null
  }
}

const writeTabText = (key: string, value: string | null): void => {
  try {
    if (value === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, value)
  } catch (error) {
    report(key, value === null ? 'remove' : 'write', error)
  }
}

/** The code entered before sign-in, for the redeem form; null when there is none. */
export const savedInviteCode = (): string | null => readTabText(INVITE_CODE_KEY)
export const saveInviteCode = (code: string): void => writeTabText(INVITE_CODE_KEY, code.trim())
export const forgetInviteCode = (): void => writeTabText(INVITE_CODE_KEY, null)

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
