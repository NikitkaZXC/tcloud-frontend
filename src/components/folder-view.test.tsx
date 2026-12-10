import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '@/test-utils'
import { LoadMore, UploadMenu } from './folder-view'

const observed = vi.fn()

class Observer {
  callback: IntersectionObserverCallback
  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback
  }
  observe() {
    observed()
    this.callback([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver)
  }
  disconnect() {}
}

afterEach(() => {
  vi.unstubAllGlobals()
  observed.mockClear()
})

describe('LoadMore', () => {
  it('loads the next page when the sentinel is in view', () => {
    vi.stubGlobal('IntersectionObserver', Observer)
    const more = vi.fn()
    render(<LoadMore loading={false} failed={false} onMore={more} left={5} />)
    expect(more).toHaveBeenCalledTimes(1)
  })

  it('stops observing after a failed page and keeps a manual retry', async () => {
    vi.stubGlobal('IntersectionObserver', Observer)
    const more = vi.fn()
    render(<LoadMore loading={false} failed onMore={more} left={5} />)
    expect([observed.mock.calls.length, more.mock.calls.length]).toEqual([0, 0])
    await userEvent.setup().click(screen.getByRole('button', { name: /Показать ещё/ }))
    expect(more).toHaveBeenCalledTimes(1)
  })
})

describe('UploadMenu', () => {
  it('opens one menu whose items trigger each upload action', async () => {
    const user = userEvent.setup()
    const actions = { onFiles: vi.fn(), onFolder: vi.fn(), onLink: vi.fn(), onTorrent: vi.fn() }
    render(<UploadMenu {...actions} />)
    const items: [RegExp, keyof typeof actions][] = [
      [/Файлы…/, 'onFiles'],
      [/Папка…/, 'onFolder'],
      [/По ссылке…/, 'onLink'],
      [/Торрент…/, 'onTorrent'],
    ]
    for (const [name, action] of items) {
      await user.click(screen.getByRole('button', { name: /Загрузить/ }))
      expect(screen.getAllByRole('menuitem')).toHaveLength(4)
      await user.click(screen.getByRole('menuitem', { name }))
      expect(actions[action]).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('menu')).toBeNull()
    }
  })

  it('works from the keyboard', async () => {
    const user = userEvent.setup()
    const onTorrent = vi.fn()
    render(<UploadMenu onFiles={vi.fn()} onFolder={vi.fn()} onLink={vi.fn()} onTorrent={onTorrent} />)
    screen.getByRole('button', { name: /Загрузить/ }).focus()
    await user.keyboard('{Enter}')
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: /Торрент…/ }))
    await user.keyboard(' ')
    expect(onTorrent).toHaveBeenCalledTimes(1)
  })
})
