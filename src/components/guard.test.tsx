import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { json, renderApp } from '@/test-utils'
import { GuardBanner, GuardSection, GuardSettings } from './guard'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

afterEach(() => vi.unstubAllGlobals())

const soon = () => new Date(Date.now() + 120_000).toISOString()
const idle = { limit: 20, window: 60, effective: 20, used: null, active: null, paused_until: null, slow_until: null }
const config = {
  send_per_minute: 20,
  delete_per_minute: 30,
  edit_per_minute: 10,
  read_per_minute: 300,
  create_per_day: 10,
  downloads: 8,
  background_slowdown: 2,
  cooldown_seconds: 600,
  account_wide_seconds: 30,
  breaker_seconds: 300,
  breaker_floods: 3,
  breaker_cooldown_seconds: 21600,
  daily_upload_gb: 50,
}
const tripped = () => ({
  actions: { send: { ...idle, effective: 10, paused_until: soon() }, delete: idle },
  breaker: { open: true, reason: 'flood wait of 420 s on send', since: new Date().toISOString(), until: soon() },
  floods: [{ at: new Date().toISOString(), seconds: 420, action: 'send', background: false, paused: ['send'] }],
  config,
})

function stub(role: string, status = tripped()) {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/users/me') return json(200, { id: 1, login: 'r', role, settings: {} })
    if (url === '/api/telegram/guard/resume' && init?.method === 'POST') return json(200, { ...status, breaker: { open: false, reason: null, since: null, until: null } })
    if (url === '/api/telegram/guard/config' && init?.method === 'PATCH') return json(200, { ...status, config: { ...config, ...JSON.parse(String(init.body)) } })
    if (url === '/api/telegram/guard') return json(200, status)
    return json(404, { error: { code: 'not_found', message: 'x' } })
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('telegram guard', () => {
  it('shows the red banner for admins while the breaker is open', async () => {
    stub('admin')
    renderApp(<GuardBanner />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('flood wait of 420 s on send')
    expect(alert.textContent).toContain('отправка')
  })

  it('never asks the guard for plain users', async () => {
    const fetch = stub('user')
    renderApp(<GuardBanner />)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(fetch.mock.calls.some(([url]) => url === '/api/telegram/guard')).toBe(false)
  })

  it('shows rings, the breaker and floods, and resumes after confirm', async () => {
    const fetch = stub('root')
    renderApp(<GuardSection root />)
    expect(await screen.findByText(/сработал: flood wait/)).toBeTruthy()
    expect(screen.getByText('Последние FloodWait')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Возобновить' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Возобновить' }))
    expect(await screen.findByText('в норме')).toBeTruthy()
    expect(fetch.mock.calls.some(([url, init]) => url === '/api/telegram/guard/resume' && init?.method === 'POST')).toBe(true)
  })

  it('hides resume for admins', async () => {
    stub('admin')
    renderApp(<GuardSection root={false} />)
    await screen.findByText(/сработал/)
    expect(screen.queryByRole('button', { name: 'Возобновить' })).toBeNull()
  })

  it('sends only changed config keys', async () => {
    const fetch = stub('root')
    renderApp(<GuardSettings />)
    const input = await screen.findByLabelText(/Сообщений в минуту/)
    fireEvent.change(input, { target: { value: '15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    await vi.waitFor(() => expect(fetch.mock.calls.some(([url]) => url === '/api/telegram/guard/config')).toBe(true))
    const call = fetch.mock.calls.find(([url]) => url === '/api/telegram/guard/config')
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ send_per_minute: 15 })
  })
})
