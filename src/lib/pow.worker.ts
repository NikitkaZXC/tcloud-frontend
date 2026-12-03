import { solve } from './pow'

self.onmessage = async ({ data }: MessageEvent<{ challenge: string; difficulty: number }>) => {
  self.postMessage(await solve(data.challenge, data.difficulty))
}
