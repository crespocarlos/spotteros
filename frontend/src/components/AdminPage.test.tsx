import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AdminApi } from '../adminApi'
import { AdminPage } from './AdminPage'

afterEach(cleanup)

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data })
const person = (id: string, name: string, over: object = {}) => ({
  id,
  shortId: id.slice(0, 8),
  name,
  state: 'active' as const,
  isAdmin: false,
  lastSessionAt: '2026-03-01T10:00:00.000Z',
  ...over,
})

const makeApi = (over: Partial<AdminApi> = {}): AdminApi => ({
  isAdmin: () => ok(true),
  people: () =>
    ok([
      person('11111111-aaaa', 'Ana', { isAdmin: true }),
      person('22222222-bbbb', 'Rui'),
      person('33333333-cccc', 'Gone', { state: 'removed' }),
    ]),
  invites: () =>
    ok([{ id: 5, name: 'Mia', status: 'open' as const, expiresAt: '2026-04-01T00:00:00.000Z' }]),
  errors: () =>
    ok([{ message: 'boom', occurrences: 3, people: 2, lastSeen: '2026-03-02T09:30:00.000Z' }]),
  activity: () => ok([]),
  createInvite: () =>
    ok({ id: 9, code: 'abcdef0123456789abcdef0123456789', expiresAt: '2026-04-01T00:00:00.000Z' }),
  revokeInvite: () => ok(null),
  removePerson: (_id: string, dryRun = true) => ok({ name: 'Rui', shortId: '22222222', dryRun }),
  ...over,
})

describe('AdminPage', () => {
  it('shows nothing but a refusal to a person who is not an admin, and never asks for the data', async () => {
    const people = vi.fn()
    render(<AdminPage onBack={vi.fn()} api={makeApi({ isAdmin: () => ok(false), people })} />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/not one of them/)
    expect(people).not.toHaveBeenCalled()
    expect(screen.queryByText('People (3)')).toBeNull()
  })

  it('lists people, offers Remove only for people who are neither admins nor removed, and removes in two steps', async () => {
    const removePerson = vi.fn((_id: string, dryRun = true) =>
      ok({ name: 'Rui', shortId: '22222222', dryRun }),
    )
    render(<AdminPage onBack={vi.fn()} api={makeApi({ removePerson })} />)
    await screen.findByText('People (3)')
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Remove Rui' }))
    await screen.findByText(/Remove Rui \(22222222\)\? They lose access now/)
    expect(removePerson).toHaveBeenCalledTimes(1)
    expect(removePerson).toHaveBeenLastCalledWith('22222222-bbbb', true)

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(removePerson).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Remove Rui' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Remove now' }))
    await waitFor(() => expect(removePerson).toHaveBeenLastCalledWith('22222222-bbbb', false))
  })

  it('shows a new invite code once, grouped, and drops it when done', async () => {
    const createInvite = vi.fn(() =>
      ok({
        id: 9,
        code: 'abcdef0123456789abcdef0123456789',
        expiresAt: '2026-04-01T00:00:00.000Z',
      }),
    )
    render(<AdminPage onBack={vi.fn()} api={makeApi({ createInvite })} />)
    fireEvent.input(await screen.findByLabelText(/Name of the person/), {
      target: { value: ' Mia ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create invite' }))
    expect((await screen.findByTestId('invite-code')).textContent).toBe(
      'abcd-ef01-2345-6789-abcd-ef01-2345-6789',
    )
    screen.getByText(/shown once/)
    expect(createInvite).toHaveBeenCalledWith(' Mia ', 7)
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByTestId('invite-code')).toBeNull()
  })

  it('says why the database refused, and revokes an open invite', async () => {
    const revokeInvite = vi.fn(() => ok(null))
    const refuse = () =>
      Promise.resolve({
        ok: false as const,
        error: {
          kind: 'error' as const,
          message: 'Too many invites in the last hour. Try again later.',
        },
      })
    render(<AdminPage onBack={vi.fn()} api={makeApi({ createInvite: refuse, revokeInvite })} />)
    fireEvent.input(await screen.findByLabelText(/Name of the person/), {
      target: { value: 'Mia' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create invite' }))
    await screen.findByText(/Too many invites/)
    fireEvent.click(screen.getByRole('button', { name: 'Revoke the invite for Mia' }))
    await waitFor(() => expect(revokeInvite).toHaveBeenCalledWith(5))
  })

  it('a failed load says so and offers a retry', async () => {
    const people = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: { kind: 'offline', message: 'Failed to fetch' } })
    render(<AdminPage onBack={vi.fn()} api={makeApi({ people })} />)
    await screen.findByText('Failed to fetch')
    screen.getByRole('button', { name: 'Try again' })
  })
})
