import { describe, expect, it } from 'vitest'
import { leadingZeroBits, solve } from './pow'

describe('leadingZeroBits', () => {
  it('counts zero bits across bytes', () => {
    expect(leadingZeroBits(new Uint8Array([0xff]))).toBe(0)
    expect(leadingZeroBits(new Uint8Array([0x01, 0xff]))).toBe(7)
    expect(leadingZeroBits(new Uint8Array([0x00, 0x20]))).toBe(10)
    expect(leadingZeroBits(new Uint8Array([0, 0]))).toBe(16)
  })
})

describe('solve', () => {
  it('finds a decimal solution whose hash has the required zero bits', async () => {
    const solution = await solve('abc.123', 10)
    expect(solution).toMatch(/^\d{1,64}$/)
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`abc.123:${solution}`))
    expect(leadingZeroBits(new Uint8Array(hash))).toBeGreaterThanOrEqual(10)
  })

  it('stops when aborted', async () => {
    const controller = new AbortController()
    controller.abort(new Error('stop'))
    await expect(solve('x', 30, controller.signal)).rejects.toThrow('stop')
  })
})
