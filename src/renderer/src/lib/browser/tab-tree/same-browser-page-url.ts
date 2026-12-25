/** A tab keeps the address it was opened with, so `https://example.com` can show a page at `https://example.com/`. */
export function sameBrowserPageUrl(a: string, b: string): boolean {
  return a === b || (URL.parse(a)?.href ?? a) === (URL.parse(b)?.href ?? b)
}
