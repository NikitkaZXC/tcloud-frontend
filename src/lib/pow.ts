const BATCH = 2048
const encoder = new TextEncoder()

export function leadingZeroBits(bytes: Uint8Array): number {
  let bits = 0
  for (const byte of bytes) {
    if (byte !== 0) return bits + Math.clz32(byte) - 24
    bits += 8
  }
  return bits
}

export async function solve(challenge: string, difficulty: number, signal?: AbortSignal): Promise<string> {
  for (let start = 0; ; start += BATCH) {
    signal?.throwIfAborted()
    const hashes = await Promise.all(Array.from({ length: BATCH }, (_, i) => crypto.subtle.digest('SHA-256', encoder.encode(`${challenge}:${start + i}`))))
    const found = hashes.findIndex((hash) => leadingZeroBits(new Uint8Array(hash)) >= difficulty)
    if (found >= 0) return String(start + found)
  }
}

export function solveInWorker(challenge: string, difficulty: number, signal: AbortSignal): Promise<string> {
  if (typeof Worker === 'undefined') return solve(challenge, difficulty, signal)
  const worker = new Worker(new URL('./pow.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<string>((resolve, reject) => {
    const stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    worker.onmessage = (event: MessageEvent<string>) => resolve(event.data)
    worker.onerror = (event) => reject(new Error(event.message))
    worker.postMessage({ challenge, difficulty })
  }).finally(() => worker.terminate())
}
