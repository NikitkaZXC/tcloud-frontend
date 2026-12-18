import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { json, renderApp } from '@/test-utils'
import { ShareDialog } from './share-dialog'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const created = { id: 'l1', storage_id: 's1', kind: 'folder', path: 'tcloud/s1/docs', label: null, can_read: true, can_upload: false, has_password: false, expires_at: null, max_file_size: null, max_upload_bytes: null, uploaded_bytes: 0, creator_login: 'ann', token: 'tok123', url: '/s/tok123' }

function Harness({ target = { path: 'tcloud/s1/docs' } as { path: string } | { file_id: string } }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>open</button>
      <ShareDialog storageId="s1" target={target} name="docs" open={open} onOpenChange={setOpen} />
    </>
  )
}

function stub(me = { id: 'me', role: 'user', can_share: true }, initial: unknown[] = []) {
  let links: unknown[] = initial
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/users/me') return json(200, { ...me, grants: [], settings: {} })
    if (url === '/api/shares' && init.method === 'POST') {
      links = [{ ...created, token: undefined, url: undefined }]
      return json(201, created)
    }
    if (url === '/api/shares/close') return json(200, { links: 2, grants: 1 })
    if (init.method === 'PUT') return json(200, {})
    if (url.startsWith('/api/storages/s1/shares')) return json(200, links)
    return json(200, [])
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const sent = (fetch: ReturnType<typeof vi.fn>, method: string) => fetch.mock.calls.filter(([, init]) => init.method === method).map(([url, init]) => [url, JSON.parse(init.body as string)])

describe('ShareDialog', () => {
  it('shows the new link once with a copy button and forgets it on close', async () => {
    const fetch = stub()
    renderApp(<Harness />)
    const user = userEvent.setup()
    await user.click(screen.getByText('open'))
    expect(await screen.findByText('Ссылок нет')).toBeTruthy()
    expect(within(screen.getByRole('group', { name: 'Режим' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Просмотр', 'Загрузка', 'Просмотр и загрузка'])
    await user.click(within(screen.getByRole('group', { name: 'Режим' })).getByRole('button', { name: 'Загрузка' }))
    await user.type(screen.getByLabelText('Название (необязательно)'), 'inbox')
    await user.click(screen.getByRole('button', { name: 'Создать ссылку' }))
    const status = await screen.findByRole('status')
    expect((within(status).getByRole('textbox') as HTMLInputElement).value).toBe(`${location.origin}/s/tok123`)
    expect(within(status).getByText('Скопируйте ссылку сейчас: она больше не будет показана.')).toBeTruthy()
    expect(within(status).getByRole('button', { name: /Скопировать/ })).toBeTruthy()
    expect(sent(fetch, 'POST')[0]).toEqual(['/api/shares', { path: 'tcloud/s1/docs', can_read: false, can_upload: true, label: 'inbox', expires_at: null, max_file_size: null, max_upload_bytes: null }])
    expect(await screen.findByText(/создал ann/)).toBeTruthy()
    await user.keyboard('{Escape}')
    await user.click(screen.getByText('open'))
    await screen.findByText(/создал ann/)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByDisplayValue(/tok123/)).toBeNull()
  })

  it('grants people by preset, relative to the folder', async () => {
    const fetch = stub()
    renderApp(<Harness />)
    const user = userEvent.setup()
    await user.click(screen.getByText('open'))
    await user.type(await screen.findByLabelText('Логин пользователя'), 'bob')
    await user.click(screen.getByRole('button', { name: 'Редактирование' }))
    await user.click(screen.getByRole('button', { name: 'Пригласить' }))
    await waitFor(() => expect(sent(fetch, 'PUT')).toEqual([['/api/storages/s1/grants', { login: 'bob', path: 'tcloud/s1/docs', recursive: true, can_read: true, can_upload: true, can_delete: true }]]))
  })

  it('offers only view links and no people for a file', async () => {
    stub()
    renderApp(<Harness target={{ file_id: 'f1' }} />)
    const user = userEvent.setup()
    await user.click(screen.getByText('open'))
    expect(await screen.findByText('Ссылка на файл — только просмотр')).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Режим' })).toBeNull()
    expect(screen.queryByLabelText('Логин пользователя')).toBeNull()
  })

  it('hides creating and editing links without can_share but keeps revoke', async () => {
    stub({ id: 'me', role: 'user', can_share: false }, [{ ...created, token: undefined, url: undefined }])
    renderApp(<Harness />)
    const user = userEvent.setup()
    await user.click(screen.getByText('open'))
    expect(await screen.findByText(/вам не разрешено/)).toBeTruthy()
    await screen.findByText(/создал ann/)
    expect(screen.queryByRole('button', { name: 'Создать ссылку' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Изменить ссылку' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Отозвать ссылку' })).toBeTruthy()
  })

  it('closes access only after the confirm and reports the counts', async () => {
    const fetch = stub()
    renderApp(<Harness />)
    const user = userEvent.setup()
    await user.click(screen.getByText('open'))
    await user.click(await screen.findByRole('button', { name: 'Закрыть доступ' }))
    const confirm = await screen.findByRole('alertdialog')
    expect(within(confirm).getByText(/всему внутри. Отменить нельзя/)).toBeTruthy()
    await user.click(within(confirm).getByRole('button', { name: 'Отмена' }))
    expect(sent(fetch, 'POST')).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Закрыть доступ' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Закрыть доступ' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Доступ закрыт: удалено ссылок — 2, доступов — 1'))
    expect(sent(fetch, 'POST')).toEqual([['/api/shares/close', { path: 'tcloud/s1/docs' }]])
  })
})
