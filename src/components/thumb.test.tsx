import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Thumb } from './thumb'

describe('Thumb', () => {
  it('shows the public thumbnail and falls back to the kind icon at once when it fails', () => {
    const src = '/api/public/shares/t/files/f/thumb?v=1'
    const { container, unmount } = render(<Thumb file={{ kind: 'photo' }} src={src} />)
    expect(container.querySelector('img')!.getAttribute('src')).toBe(src)
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('svg')).not.toBeNull()
    unmount()
    expect(render(<Thumb file={{ kind: 'photo' }} src={src} />).container.querySelector('img')).toBeNull()
  })

  it('never requests a thumbnail for audio', () => {
    expect(render(<Thumb file={{ kind: 'audio' }} src={null} />).container.querySelector('img')).toBeNull()
  })
})
