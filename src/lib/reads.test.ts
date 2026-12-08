import { afterEach, describe, expect, it, vi } from 'vitest'
import { markRead, onRead, READ_POKE_MS } from './reads'

describe('reads', () => {
  afterEach(() => vi.useRealTimers())

  it('pokes listeners shortly after a read so the server lamp is fetched at once', () => {
    vi.useFakeTimers()
    const poke = vi.fn()
    const off = onRead(poke)
    markRead()
    vi.advanceTimersByTime(READ_POKE_MS - 1)
    expect(poke).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(poke).toHaveBeenCalledOnce()
    off()
    markRead()
    vi.advanceTimersByTime(READ_POKE_MS)
    expect(poke).toHaveBeenCalledOnce()
  })
})
