import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { json, renderApp } from '@/test-utils'
import { DrivesPage } from './drives'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const drive = { storage_id: 's1', title: 'Docs', name: 'docs', url: '/dav/docs/', login: 'ann', has_password: true }

function stub(account: object = { webdav_enabled: true }) {
  let password = 'first-secret'
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/account') return json(200, account)
    if (url === '/api/webdav/drives') return json(200, [drive])
    if (url === '/api/webdav/drives/s1/password') {
      if (init.method === 'POST') password = 'second-secret'
      return json(200, { storage_id: 's1', login: 'ann', password })
    }
    return json(404, {})
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const calls = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.filter(([url]) => String(url).includes('/password')).map(([, init]) => init.method)

describe('DrivesPage', () => {
  it('shows the full URL and login, fetches the password only on demand and keeps it out of the query cache', async () => {
    const fetch = stub()
    const { client } = renderApp(<DrivesPage />)
    const card = await screen.findByRole('region', { name: 'Docs' })
    expect(within(card).getByText(`${location.origin}/dav/docs/`)).toBeTruthy()
    expect(within(card).getByText('ann')).toBeTruthy()
    expect(within(card).queryByText('first-secret')).toBeNull()
    expect(calls(fetch)).toEqual([])
    await userEvent.setup().click(within(card).getByRole('button', { name: /Показать/ }))
    expect(await within(card).findByText('first-secret')).toBeTruthy()
    expect(calls(fetch)).toEqual(['GET'])
    expect(JSON.stringify(client.getQueryCache().getAll().map((query) => query.state.data))).not.toContain('first-secret')
  })

  it('changes the password only after the confirmation', async () => {
    const fetch = stub()
    renderApp(<DrivesPage />)
    const user = userEvent.setup()
    const card = await screen.findByRole('region', { name: 'Docs' })
    await user.click(within(card).getByRole('button', { name: /Сменить пароль/ }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(/на всех устройствах/)).toBeTruthy()
    expect(calls(fetch)).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'Сменить пароль' }))
    await waitFor(() => expect(calls(fetch)).toEqual(['POST']))
    await user.click(within(card).getByRole('button', { name: /Показать/ }))
    expect(await within(card).findByText('second-secret')).toBeTruthy()
    expect(calls(fetch)).toEqual(['POST'])
  })

  it('shows only the switched-off state and asks for no drives when root turned them off', async () => {
    const fetch = stub({ webdav_enabled: false })
    renderApp(<DrivesPage />)
    expect(await screen.findByText('Сетевые диски выключены администратором')).toBeTruthy()
    expect(screen.queryByText('Как подключить')).toBeNull()
    expect(fetch.mock.calls.map(([url]) => url)).not.toContain('/api/webdav/drives')
  })
})
