// A large sync can exceed the host's argv limit. Split only when the process never started.
export function scanFileBatches(files, scan) {
  try {
    return scan(files)
  } catch (error) {
    if (error?.code !== 'E2BIG' || files.length < 2) {
      throw error
    }
    const middle = Math.floor(files.length / 2)
    return [
      ...scanFileBatches(files.slice(0, middle), scan),
      ...scanFileBatches(files.slice(middle), scan)
    ]
  }
}
