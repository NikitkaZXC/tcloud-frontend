import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { json, renderApp } from '@/test-utils'
import { RegisterPage } from './register'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const challenge = (n: number) => json(200, { challenge: `c${n}`, difficulty: 4, expires_at: new Date(Date.now() + 60_000).toISOString() })

function serve(...answers: Response[]) {
  let n = 0
  const fetch = vi.fn(async (url: string) => (url === '/api/auth/register/challenge' ? challenge(++n) : answers.shift()!))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

async function fill() {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Логин'), 'alice')
  await user.type(screen.getByLabelText('Пароль'), 'secret123')
  await user.click(screen.getByRole('button', { name: 'Отправить заявку' }))
}

const posts = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.filter(([, init]) => init.method === 'POST').map(([, init]) => JSON.parse(init.body))

describe('RegisterPage', () => {
  it('solves the challenge and shows the pending panel on 202', async () => {
    const fetch = serve(json(202, { status: 'pending' }))
    renderApp(<RegisterPage />)
    await fill()
    expect(await screen.findByText('Ожидает одобрения')).toBeTruthy()
    const [body] = posts(fetch)
    expect(body).toMatchObject({ login: 'alice', password: 'secret123', challenge: 'c1' })
    expect(body.solution).toMatch(/^\d+$/)
  })

  it('shows login_taken inline', async () => {
    serve(json(409, { error: { code: 'login_taken', message: 'x' } }))
    renderApp(<RegisterPage />)
    await fill()
    expect((await screen.findByRole('alert')).textContent).toContain('Такой логин уже занят')
  })

  it('shows 429 inline with a countdown and no toast', async () => {
    serve(json(429, { error: { code: 'registration_throttled', message: 'x', retry_after: 90 } }))
    renderApp(<RegisterPage />)
    await fill()
    expect((await screen.findByRole('alert')).textContent).toContain('Слишком много попыток регистрации')
    expect(toast.error).not.toHaveBeenCalled()
    expect((screen.getByRole('button', { name: /Подождите/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('retries once with a new challenge on a pow error, then shows the error', async () => {
    const fetch = serve(json(409, { error: { code: 'pow_reused', message: 'x' } }), json(400, { error: { code: 'pow_expired', message: 'x' } }))
    renderApp(<RegisterPage />)
    await fill()
    expect((await screen.findByRole('alert')).textContent).toContain('Проверка устарела')
    expect(posts(fetch).map((b) => b.challenge)).toEqual(['c1', 'c2'])
  })

  it('retries once after a pow error and succeeds', async () => {
    const fetch = serve(json(400, { error: { code: 'pow_invalid', message: 'x' } }), json(202, { status: 'pending' }))
    renderApp(<RegisterPage />)
    await fill()
    await waitFor(() => expect(screen.getByText('Ожидает одобрения')).toBeTruthy())
    expect(posts(fetch)).toHaveLength(2)
  })
})
