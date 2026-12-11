// A fake Supabase for the browser tests: every request the app makes is answered here, in memory, by a Playwright
// route handler. Nothing leaves the machine: a request to any host other than the dev server, the fake Supabase
// host (and the stubbed Google script) is aborted and recorded, and the test fails.
import type { BrowserContext, Request, Route } from '@playwright/test'
import type { Exercise } from '../../frontend/src/types.ts'
import {
  E2E_USER,
  type PersonaName,
  type SessionDb,
  type SetDb,
  type SwapDb,
  type World,
  world,
} from './fixtures.ts'

/** The project ref is the first label of the host: the session lives under `sb-e2e-auth-token`. */
const SUPABASE_HOST = 'e2e.supabase.test'
export const SESSION_KEY = 'sb-e2e-auth-token'
const GOOGLE_SCRIPT = 'https://accounts.google.com/gsi/client'

/** A Google Identity Services stand-in: draws a 44 px button, never talks to Google. */
const GOOGLE_STUB = `window.google = { accounts: { id: {
  initialize() {},
  renderButton(parent) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Sign in with Google';
    b.style.cssText = 'height:44px;width:100%;max-width:280px;border-radius:4px;border:1px solid #747775;background:#fff;color:#1f1f1f;font:500 14px sans-serif';
    parent.appendChild(b);
  },
} } };`

const b64url = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url')

/** A well-formed (unsigned) JWT: the app decodes nothing from it, but the shape is the real one. */
const fakeJwt = (expiresAt: number): string =>
  `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
    sub: E2E_USER.id,
    email: E2E_USER.email,
    role: 'authenticated',
    aud: 'authenticated',
    exp: expiresAt,
  })}.e2e-signature`

const authUser = () => ({
  id: E2E_USER.id,
  aud: 'authenticated',
  role: 'authenticated',
  email: E2E_USER.email,
  email_confirmed_at: '2026-01-01T00:00:00Z',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
})

/** What `sb-<ref>-auth-token` holds: a session that expires in a day, so the client never needs to refresh. */
export const sessionJson = (): Record<string, unknown> => {
  const expiresAt = Math.floor(Date.now() / 1000) + 24 * 3600
  return {
    access_token: fakeJwt(expiresAt),
    token_type: 'bearer',
    expires_in: 24 * 3600,
    expires_at: expiresAt,
    refresh_token: 'e2e-refresh',
    user: authUser(),
  }
}

export interface RpcCall {
  name: string
  args: Record<string, unknown>
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
  'access-control-allow-headers':
    'authorization,apikey,content-type,x-client-info,x-supabase-api-version,prefer,accept,accept-profile,content-profile,range,range-unit',
  'access-control-expose-headers': 'content-range',
}

const json = (route: Route, body: unknown, status = 200): Promise<void> =>
  route.fulfill({
    status,
    headers: { ...CORS, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

export class FakeSupabase {
  world: World
  /** Every Data API function the app called, in order. */
  readonly rpcCalls: RpcCall[] = []
  /** Every request that was answered here, "METHOD path". */
  readonly requests: string[] = []
  /** Requests to a host that is neither the dev server nor this fake: aborted, and a failure of the test. */
  readonly foreign: string[] = []
  /** The next function call of this name answers with this HTTP status instead (to test failures). */
  readonly failNext = new Map<string, number>()
  /** The network is down: every request to Supabase fails the way a lost connection does. */
  offline = false
  private nextSessionId = 1000

  private readonly appHost: string

  constructor(appHost: string, persona: PersonaName = 'active') {
    this.appHost = appHost
    this.world = world(persona)
  }

  persona(name: PersonaName): void {
    this.world = world(name)
  }

  callsOf(name: string): RpcCall[] {
    return this.rpcCalls.filter((c) => c.name === name)
  }

  async install(context: BrowserContext): Promise<void> {
    await context.route('**/*', (route) => this.handle(route))
  }

  private async handle(route: Route): Promise<void> {
    const request = route.request()
    const url = new URL(request.url())
    if (url.host === this.appHost) return route.continue()
    if (url.href === GOOGLE_SCRIPT) {
      return route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: GOOGLE_STUB,
      })
    }
    if (url.host === SUPABASE_HOST) {
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
      if (this.offline) return route.abort('internetdisconnected')
      this.requests.push(`${request.method()} ${url.pathname}`)
      return this.answer(route, request, url)
    }
    this.foreign.push(`${request.method()} ${request.url()}`)
    return route.abort('blockedbyclient')
  }

  private async answer(route: Route, request: Request, url: URL): Promise<void> {
    const path = url.pathname
    if (path.startsWith('/auth/v1/')) return this.auth(route, request, path)
    if (path.startsWith('/rest/v1/rpc/')) {
      const name = path.slice('/rest/v1/rpc/'.length)
      const status = this.failNext.get(name)
      let args: Record<string, unknown> = {}
      try {
        args = (request.postDataJSON() as Record<string, unknown> | null) ?? {}
      } catch {
        /* a function with no arguments sends none */
      }
      this.rpcCalls.push({ name, args })
      if (status) {
        this.failNext.delete(name)
        return json(
          route,
          { code: 'XX000', message: 'server error', details: null, hint: null },
          status,
        )
      }
      return json(route, this.rpc(name, args))
    }
    if (path.startsWith('/rest/v1/'))
      return this.table(route, request, url, path.slice('/rest/v1/'.length))
    return json(route, { message: `not found: ${path}` }, 404)
  }

  private async auth(route: Route, request: Request, path: string): Promise<void> {
    if (path.endsWith('/logout')) return route.fulfill({ status: 204, headers: CORS })
    if (path.endsWith('/user')) return json(route, authUser())
    if (path.endsWith('/token') || path.endsWith('/verify')) return json(route, sessionJson())
    if (path.endsWith('/otp')) return json(route, {})
    void request
    return json(route, {})
  }

  /** The functions of `db/migrations`, in the small part the screens use. */
  private rpc(name: string, args: Record<string, unknown>): unknown {
    const w = this.world
    switch (name) {
      case 'enrollment':
        return w.enrollment
      case 'save_profile': {
        const mode = args.mode
        const profile = args.profile as Record<string, unknown>
        if (mode === 'submit' || mode === 'resubmit') {
          w.enrollment = {
            ...w.enrollment,
            state: 'preferences_holding',
            holdingSubState: 'waiting',
          }
        }
        w.preferences = {
          ...profile,
          equipment_json: JSON.stringify(profile.equipment ?? []),
          avoid_equipment_json: JSON.stringify(profile.avoid_equipment ?? []),
          injuries_json: JSON.stringify(profile.injuries ?? []),
          onboarding_complete: true,
        }
        return { ok: true }
      }
      case 'accept_terms':
        w.enrollment = { ...w.enrollment, termsVersion: String(args.version) }
        return { ok: true }
      case 'set_timezone':
        return { ok: true }
      case 'report_error':
        return { ok: true }
      case 'redeem_invite':
        if (args.code === 'GOOD-CODE') {
          w.enrollment = {
            state: 'needs_preferences',
            name: 'Sam',
            termsVersion: w.enrollment.termsVersion ?? '',
          }
          return { ok: true }
        }
        return { ok: false, error: 'invalid_code' }
      case 'reserve_invite':
        // Checks the code before sign-up and consumes nothing (the fake has no sign-up hook).
        return args.code === 'GOOD-CODE' ? { ok: true } : { ok: false, error: 'invalid_code' }
      case 'log_session':
        return this.logSession(args.payload as Record<string, unknown>)
      case 'last_sets':
        return this.lastSets((args.keys as string[]) ?? [])
      case 'export_my_data':
        return { exported_at: new Date().toISOString(), sessions: w.sessions.length }
      case 'delete_my_account':
        return { ok: true, auth_deleted: true }
      case 'rate_exercise':
        return this.rateExercise(args)
      case 'exclude_exercise':
        return this.exclude(String(args.exercise_id), 'asked')
      case 'include_exercise':
        w.exclusions = w.exclusions.filter((x) => x.exercise_id !== args.exercise_id)
        return { ok: true }
      case 'swap_exercise':
        return this.swapExercise(args)
      case 'unswap_exercise': {
        const open = this.openSwap(args)
        if ('error' in open) return { ok: false, error: open.error }
        // Undo brings the saved exercise back: refused while another slot of the day holds it.
        const heldElsewhere = open.day.some((e) => {
          if (e.slot_index === open.slot.slot_index) return false
          const swap = w.swaps.find(
            (r) =>
              r.ended_at === null && r.day_index === e.day_index && r.slot_index === e.slot_index,
          )
          return (swap ? swap.to_exercise_id : e.id) === open.slot.id
        })
        if (open.row && heldElsewhere) return { ok: false, error: 'already_on_day' }
        if (open.row) open.row.ended_at = new Date().toISOString()
        return { ok: true }
      }
      default:
        return { ok: false, error: `unknown function ${name}` }
    }
  }

  /**
   * Every exercise of the current schedule and its stored alternatives, by id, and every id of the person's
   * block_exercises (the ownership check of `exercise_choice_name`). A block_exercises id has no name of its own: the bank
   * name stands in, found among the schedule's names when it is there.
   */
  private known(): Map<string, string> {
    const names = new Map<string, string>()
    for (const id of this.world.blockExercises) names.set(id, id)
    for (const day of this.world.schedule?.days ?? [])
      for (const ex of day.exercises)
        for (const e of [ex, ...(ex.swapOptions ?? [])]) if (e.id) names.set(e.id, e.name)
    return names
  }

  private exclude(id: string, reason: 'asked' | 'hurts'): Record<string, unknown> {
    const w = this.world
    const name = this.known().get(id)
    if (!name) return { ok: false, error: 'unknown_exercise' }
    if (!w.exclusions.some((x) => x.exercise_id === id))
      w.exclusions.push({
        exercise_id: id,
        exercise_name: name,
        reason,
        created_at: new Date().toISOString(),
      })
    return { ok: true }
  }

  private rateExercise(args: Record<string, unknown>): Record<string, unknown> {
    const id = String(args.exercise_id)
    if (!this.known().has(id)) return { ok: false, error: 'unknown_exercise' }
    const reasons = (args.reasons as string[] | null) ?? []
    const note = (args.note as string | null) ?? null
    if (note && note.length > 500) return { ok: false, error: 'note_too_long' }
    this.world.feedback.push({
      exercise_id: id,
      rating: Number(args.rating),
      reasons,
      note,
      created_at: new Date().toISOString(),
    })
    if (!reasons.includes('hurts')) return { ok: true, excluded: false }
    this.exclude(id, 'hurts')
    return { ok: true, excluded: true }
  }

  /** The slot a swap names, after the block check, and its open swap if any. */
  private openSwap(
    args: Record<string, unknown>,
  ): { error: string } | { slot: Exercise; day: Exercise[]; row: SwapDb | undefined } {
    const s = this.world.schedule
    if (!s) return { error: 'no_schedule' }
    if (typeof s.block_id !== 'number') return { error: 'no_block' }
    if (Number(args.block_id) !== s.block_id) return { error: 'stale_block' }
    const day = s.days.flatMap((d) => d.exercises).filter((e) => e.day_index === args.day_index)
    const slot = day.find((e) => e.slot_index === args.slot_index)
    if (!slot) return { error: 'no_slot' }
    const row = this.world.swaps.find(
      (r) =>
        r.block_id === s.block_id &&
        r.day_index === slot.day_index &&
        r.slot_index === slot.slot_index &&
        r.ended_at === null,
    )
    return { slot, day, row }
  }

  private swapExercise(args: Record<string, unknown>): Record<string, unknown> {
    const w = this.world
    const open = this.openSwap(args)
    if ('error' in open) return { ok: false, error: open.error }
    const { slot, day, row } = open
    const to = String(args.exercise_id)
    if ((slot.swapOptions ?? []).length === 0) return { ok: false, error: 'no_alternatives' }
    if (row?.to_exercise_id === to) return { ok: true }
    if (!slot.swapOptions?.some((o) => o.id === to)) return { ok: false, error: 'not_an_option' }
    if (w.exclusions.some((x) => x.exercise_id === to)) return { ok: false, error: 'excluded' }
    const onDay = day.map((e) => {
      const swap = w.swaps.find(
        (r) => r.ended_at === null && r.day_index === e.day_index && r.slot_index === e.slot_index,
      )
      return swap ? swap.to_exercise_id : e.id
    })
    if (onDay.includes(to)) return { ok: false, error: 'already_on_day' }
    const now = new Date().toISOString()
    if (row) row.ended_at = now
    w.swaps.push({
      block_id: w.schedule?.block_id as number,
      day_index: slot.day_index as number,
      slot_index: slot.slot_index as number,
      from_exercise_id: slot.id as string,
      to_exercise_id: to,
      created_at: now,
      ended_at: null,
    })
    return { ok: true }
  }

  private logSession(payload: Record<string, unknown>): { id: number; created: boolean } {
    const w = this.world
    const existing = w.sessions.find((s) => s.client_id === payload.client_id)
    if (existing) return { id: existing.id, created: false }
    this.nextSessionId += 1
    const id = this.nextSessionId
    const row: SessionDb = {
      id,
      workout: String(payload.workout),
      day: String(payload.day),
      duration_seconds: Number(payload.duration_seconds),
      logged_at: new Date().toISOString(),
      effort: null,
      user_id: E2E_USER.id,
      exercise_end_at: payload.exercise_end_at ? JSON.stringify(payload.exercise_end_at) : null,
      started_at: (payload.started_at as string | null) ?? null,
      block_id: Number(payload.block_id ?? 0),
      exercises_done: payload.exercises_done ? JSON.stringify(payload.exercises_done) : null,
      client_id: String(payload.client_id),
    }
    w.sessions.push(row)
    for (const s of (payload.sets as SetDb[] | undefined) ?? []) {
      w.sets.push({ ...s, session_id: id, seconds: s.seconds ?? null, rpe: s.rpe ?? null })
    }
    return { id, created: true }
  }

  private lastSets(keys: string[]): unknown[] {
    const w = this.world
    const out: unknown[] = []
    for (const key of keys) {
      const own = w.sets.filter((s) => s.exercise_key === key)
      const latest = Math.max(0, ...own.map((s) => s.session_id))
      const logged = w.sessions.find((s) => s.id === latest)?.logged_at
      for (const s of own.filter((x) => x.session_id === latest))
        out.push({ ...s, logged_at: logged })
    }
    return out
  }

  /** PostgREST tables: the reads and the one update the app makes. Arrays, like a real response. */
  private async table(route: Route, request: Request, url: URL, table: string): Promise<void> {
    const w = this.world
    const offset = Number(url.searchParams.get('offset') ?? 0)
    const limit = url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : 1000
    const page = <T>(rows: T[]): T[] => rows.slice(offset, offset + limit)
    switch (table) {
      case 'preferences':
        return json(route, w.preferences ? [w.preferences] : [])
      case 'schedules':
        return json(route, w.schedule ? [{ content: JSON.stringify(w.schedule) }] : [])
      case 'sessions': {
        if (request.method() === 'PATCH') {
          const id = Number(String(url.searchParams.get('id') ?? '').replace('eq.', ''))
          const row = w.sessions.find((s) => s.id === id)
          if (!row) return json(route, [])
          row.effort = (request.postDataJSON() as { effort: number | null }).effort
          return json(route, [{ id }])
        }
        return json(route, page([...w.sessions].sort((a, b) => a.id - b.id)))
      }
      case 'session_sets': {
        const filter = url.searchParams.get('session_id')
        const rows = filter
          ? w.sets.filter((s) => s.session_id === Number(filter.replace('eq.', '')))
          : w.sets
        return json(route, page(rows))
      }
      case 'exercise_guidance': {
        const onlyVersion = (url.searchParams.get('select') ?? '') === 'content_version'
        return json(
          route,
          onlyVersion
            ? w.guidance.slice(0, 1).map((g) => ({ content_version: g.content_version }))
            : page(w.guidance),
        )
      }
      case 'schedule_swaps': {
        const block = Number(String(url.searchParams.get('block_id') ?? '').replace('eq.', ''))
        return json(
          route,
          w.swaps
            .filter((r) => r.block_id === block && r.ended_at === null)
            .map(({ day_index, slot_index, to_exercise_id }) => ({
              day_index,
              slot_index,
              to_exercise_id,
            })),
        )
      }
      case 'exercise_exclusions':
        return json(
          route,
          [...w.exclusions].sort((a, b) => b.created_at.localeCompare(a.created_at)),
        )
      default:
        return json(route, [])
    }
  }
}
