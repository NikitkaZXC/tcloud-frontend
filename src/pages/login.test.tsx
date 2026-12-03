import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { json, renderApp } from '@/test-utils'
import { LoginPage } from './login'

afterEach(() => vi.unstubAllGlobals())

describe('LoginPage', () => {
  it('shows the pending approval message for user_pending', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(403, { error: { code: 'user_pending', message: 'x' } })))
    renderApp(<LoginPage />, { path: '/login', route: '/login' })
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Логин'), 'alice')
    await user.type(screen.getByLabelText('Пароль'), 'secret123')
    await user.click(screen.getByRole('button', { name: 'Войти' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Заявка ожидает одобрения администратора')
    expect(screen.getByRole('link', { name: 'Регистрация' }).getAttribute('href')).toBe('/register')
  })
})
