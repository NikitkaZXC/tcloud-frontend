import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { json, renderApp } from '@/test-utils'
import { TelegramPage } from './telegram'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

afterEach(() => vi.unstubAllGlobals())

const state = (step: string) => ({
  sessions: [{ session: 'api', authorized: false, login: { step, expires_at: null, error: null } }],
})

describe('telegram QR login', () => {
  it('refetches the status before a new QR and keeps the 2FA step', async () => {
    let statusCalls = 0
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.split('?')[0]
      if (path === '/api/telegram/api/qr' && init?.method === 'POST') return json(200, { url: 'tg://login?token=x', expires_at: new Date(Date.now() + 1000).toISOString() })
      if (path === '/api/telegram') return json(200, state(++statusCalls <= 3 ? 'qr' : 'password'))
      if (path === '/api/health') return json(200, { ok: true, workers: {} })
      if (path === '/api/account') return json(200, { telegram_connected: false })
      return json(200, [])
    })
    vi.stubGlobal('fetch', fetch)
    renderApp(<TelegramPage />, { path: '/telegram' })
    expect(await screen.findByLabelText('Пароль двухэтапной проверки', {}, { timeout: 4000 })).toBeTruthy()
    const qrPosts = () => fetch.mock.calls.filter(([url, init]) => url.startsWith('/api/telegram/api/qr') && init?.method === 'POST').length
    expect(qrPosts()).toBe(1)
    await new Promise((resolve) => setTimeout(resolve, 1200))
    expect(qrPosts()).toBe(1)
  }, 8000)
})
