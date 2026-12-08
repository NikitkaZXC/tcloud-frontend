import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { trackTask } from '@/lib/tasks'
import { json, renderApp } from '@/test-utils'
import { UploadsButton, UploadsDialog } from './uploads'

vi.hoisted(() => {
  localStorage.setItem(
    'tcloud.uploads.sessions',
    JSON.stringify([{ session_id: 's1', user_id: 'u1', path: 'tcloud/s/docs/big.iso', size: 100, name: 'big.iso', lastModified: 1, expires_at: new Date(Date.now() + 3600000).toISOString(), encrypt: false }]),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it('flags paused and failed uploads on the indicator and lists them in the panel', async () => {
  const failed = { id: 't1', status: 'failed', path: 'tcloud/s/docs/bad.bin', archive: null, file: null, error: null, step: null, source: 'device' }
  const running = { id: 't2', status: 'running', stage: 'uploading_tg', path: 'tcloud/s/docs/ok.bin', archive: null, file: null, error: null, step: null, source: 'device' }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.startsWith('/api/tasks?') ? json(200, { items: [failed, running] }) : json(200, []))))
  trackTask('t1')
  trackTask('t2')
  renderApp(
    <>
      <UploadsButton />
      <UploadsDialog />
    </>,
  )
  const button = await screen.findByRole('button', { name: 'Загрузки · 2 требуют внимания: 3' })
  expect(button.getAttribute('data-attention')).toBe('2')
  await userEvent.setup().click(button)
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('big.iso')).toBeTruthy()
  expect(within(dialog).getByText('bad.bin')).toBeTruthy()
  expect(within(dialog).getByRole('button', { name: 'Выбрать файл' })).toBeTruthy()
  await waitFor(() => expect(within(dialog).getAllByText('ошибка').length).toBeGreaterThan(0))
  expect(within(dialog).getAllByText('На сервере — вкладку можно закрыть')).toHaveLength(1)
})
