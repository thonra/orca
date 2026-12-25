/** A `window.api` whose host calls never answer, so only the seeded store decides what renders. */
export function unansweredWindowApi(): unknown {
  const nodes = new Map<string, unknown>()
  const node = (path: string): unknown => {
    if (!nodes.has(path)) {
      const listens = /(^|\.)on[A-Z][^.]*$|subscribe[^.]*$/.test(path)
      const call = () => (listens ? () => {} : new Promise(() => {}))
      nodes.set(
        path,
        new Proxy(call, {
          get: (_call, key) =>
            typeof key === 'symbol' || key === 'then' ? undefined : node(`${path}.${key}`)
        })
      )
    }
    return nodes.get(path)
  }
  return node('api')
}
