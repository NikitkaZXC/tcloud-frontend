import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { THUMB_RETRY_MS, Thumb } from './thumb'

afterEach(() => vi.useRealTimers())

describe('Thumb', () => {
  it('retries a failed public thumbnail later before falling back to the icon', () => {
    vi.useFakeTimers()
    const { container } = render(<Thumb file={{ kind: 'photo' }} src="/api/public/shares/t/files/f/thumb?v=1" retries={1} />)
    fireEvent.error(container.querySelector('img')!)
    act(() => vi.advanceTimersByTime(THUMB_RETRY_MS))
    expect(container.querySelector('img')!.getAttribute('src')).toBe('/api/public/shares/t/files/f/thumb?v=1&r=1')
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
  })
})
