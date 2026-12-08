export const READ_POKE_MS = 300

const pokes = new Set<() => void>()

export function markRead() {
  setTimeout(() => pokes.forEach((poke) => poke()), READ_POKE_MS)
}

export function onRead(poke: () => void) {
  pokes.add(poke)
  return () => {
    pokes.delete(poke)
  }
}
