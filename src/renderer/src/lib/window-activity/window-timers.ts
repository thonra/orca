export function scheduleWindowTimeout(run: () => void, delay: number): () => void {
  const id = window.setTimeout(run, delay)
  return () => window.clearTimeout(id)
}

export function replaceWindowTimeout(
  timer: { current: number | null },
  delay: number,
  run: () => void
): void {
  if (timer.current !== null) {
    window.clearTimeout(timer.current)
  }
  timer.current = window.setTimeout(() => {
    timer.current = null
    run()
  }, delay)
}
