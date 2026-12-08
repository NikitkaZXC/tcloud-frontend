import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import { inviteError } from '@/lib/invitations'
import { json, renderApp } from '@/test-utils'
import { InvitationsPage } from './invitations'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

afterEach(() => vi.unstubAllGlobals())

const invitation = { status: 'invited', id: 'i1', storage_id: 's1', folder: 'docs', path: 'tcloud/s1/docs', login: 'me', recursive: true, can_read: true, can_upload: true, can_delete: true, expires_at: '2027-01-01T00:00:00Z', inviter_login: 'ann' }

describe('InvitationsPage', () => {
  it('accepts and declines invitations', async () => {
    let list = [invitation, { ...invitation, id: 'i2', folder: '' }]
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === 'POST' || init.method === 'DELETE') {
        list = list.filter((item) => !url.includes(`/${item.id}`))
        return init.method === 'POST' ? json(200, {}) : new Response(null, { status: 204 })
      }
      return json(200, url === '/api/invitations' ? list : [])
    })
    vi.stubGlobal('fetch', fetch)
    renderApp(<InvitationsPage />)
    const user = userEvent.setup()
    expect(await screen.findByText('docs')).toBeTruthy()
    expect(screen.getByText('Всё хранилище')).toBeTruthy()
    expect(screen.getAllByText(/от ann/)).toHaveLength(2)
    await user.click(screen.getAllByRole('button', { name: /Принять/ })[0])
    await waitFor(() => expect(screen.queryByText('docs')).toBeNull())
    await user.click(screen.getByRole('button', { name: /Отклонить/ }))
    expect(await screen.findByText('Приглашений нет')).toBeTruthy()
    const calls = fetch.mock.calls.filter(([, init]) => init.method !== 'GET').map(([url, init]) => [init.method, url])
    expect(calls).toEqual([['POST', '/api/invitations/i1/accept'], ['DELETE', '/api/invitations/i2']])
  })

  it('names the hourly invite limit only for rate_limited', () => {
    expect(inviteError(new ApiError(429, { code: 'rate_limited', message: '', retry_after: 9 }))).toMatch(/20 в час/)
    expect(inviteError(new ApiError(422, { code: 'storage_mismatch', message: '' }))).toBeNull()
  })
})
