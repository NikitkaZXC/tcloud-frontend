import { afterEach, describe, expect, it, vi } from 'vitest'
import { json } from '@/test-utils'
import { drivePassword, driveUrl, newDrivePassword } from './webdav'

afterEach(() => vi.unstubAllGlobals())

describe('webdav', () => {
  it('builds the full drive URL from the API path', () => {
    expect(driveUrl({ url: '/dav/%D0%B4%D0%BE%D0%BA/' })).toBe(`${location.origin}/dav/%D0%B4%D0%BE%D0%BA/`)
  })

  it('reads the password with GET and regenerates it with POST', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => json(200, { storage_id: 's1', login: 'ann', password: 'p' }))
    vi.stubGlobal('fetch', fetch)
    await drivePassword('s1')
    await newDrivePassword('s1')
    expect(fetch.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
      ['/api/webdav/drives/s1/password', 'GET'],
      ['/api/webdav/drives/s1/password', 'POST'],
    ])
  })
})
