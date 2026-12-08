import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { json, renderApp } from '@/test-utils'
import { AccessDialog, AccessMarks } from './access'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

afterEach(() => vi.unstubAllGlobals())

const entries = [
  { kind: 'user', id: 'g1', type: 'storage', path: 'tcloud/s1', relative: '', folder_id: null, file_id: null, relation: 'above', recursive: true, can_read: true, can_upload: false, can_delete: false, user: { id: 'u1', login: 'bob' }, link: null },
  { kind: 'link', id: 'l1', type: 'file', path: 'tcloud/s1/docs/a.txt', relative: 'docs/a.txt', folder_id: null, file_id: 'f1', relation: 'inside', recursive: false, can_read: true, can_upload: false, can_delete: false, user: null, link: { label: 'pub' } },
]

describe('AccessDialog', () => {
  it('lists entries with relations and revokes a link after confirm', async () => {
    const fetch = vi.fn(async (_url: string, init: RequestInit) => (init.method === 'DELETE' ? new Response(null, { status: 204 }) : json(200, entries)))
    vi.stubGlobal('fetch', fetch)
    renderApp(<AccessDialog storageId="s1" path="tcloud/s1/docs" name="docs" storage="Box" open onOpenChange={() => {}} />)
    expect(await screen.findByText('унаследовано от Box')).toBeTruthy()
    expect(screen.getByText('вложенная: docs/a.txt')).toBeTruthy()
    const user = userEvent.setup()
    await user.click(screen.getByLabelText('Забрать доступ: pub'))
    await user.click(screen.getByRole('button', { name: 'Отозвать' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/shares/l1', expect.objectContaining({ method: 'DELETE' })))
  })
})

describe('AccessMarks', () => {
  it('renders nothing without access and bright/dim icons otherwise', () => {
    const { container, unmount } = renderApp(<AccessMarks access={null} onOpen={() => {}} />)
    expect(container.querySelector('button')).toBeNull()
    unmount()
    const onOpen = vi.fn()
    renderApp(<AccessMarks access={{ people: 'self', links: 'inside' }} onOpen={onOpen} />)
    const button = screen.getByRole('button', { name: 'Открыто пользователям, Внутри есть публичные ссылки' })
    expect(button.querySelector('[data-mark=self]')).toBeTruthy()
    expect(button.querySelector('[data-mark=inside]')).toBeTruthy()
    button.click()
    expect(onOpen).toHaveBeenCalled()
  })
})
