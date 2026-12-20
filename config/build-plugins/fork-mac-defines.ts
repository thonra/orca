export const forkMacRendererDefines = (defines: Record<string, string>) => ({
  ...defines,
  ORCA_FORK_MAC_RELEASE: JSON.stringify(process.env.ORCA_FORK_MAC_RELEASE === '1')
})
export const forkMacDefines = (defines: Record<string, string>) => ({
  ...forkMacRendererDefines(defines),
  ORCA_FORK_MAC_UPDATE_VERSION: JSON.stringify(
    process.env.ORCA_FORK_MAC_RELEASE === '1' &&
      process.env.ORCA_FORK_MAC_SIGNING === 'developer-id'
      ? (process.env.ORCA_FORK_MAC_VERSION ?? null)
      : null
  )
})
