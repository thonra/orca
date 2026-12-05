type GitHubTabSubject = {
  kind: 'PR' | 'Issue'
  number: number
  view?: 'Files' | 'Checks' | 'Commits'
}

const GITHUB_ITEM_PATH =
  /^\/[\w.-]+\/[\w.-]+\/(pull|issues)\/([1-9]\d*)(?:\/(files|checks|commits))?\/?$/
const VIEWS: Readonly<Record<string, GitHubTabSubject['view']>> = {
  files: 'Files',
  checks: 'Checks',
  commits: 'Commits'
}

export function readGitHubTabSubject(committedUrl: string): GitHubTabSubject | null {
  let url: URL
  try {
    url = new URL(committedUrl)
  } catch {
    return null
  }
  if (
    url.protocol !== 'https:' ||
    !['github.com', 'www.github.com'].includes(url.host) ||
    url.username ||
    url.password
  ) {
    return null
  }
  const match = GITHUB_ITEM_PATH.exec(url.pathname)
  if (!match) {
    return null
  }
  const [, route, id, viewPath] = match
  const number = Number(id)
  if (!Number.isSafeInteger(number) || (route === 'issues' && viewPath)) {
    return null
  }
  return {
    kind: route === 'pull' ? 'PR' : 'Issue',
    number,
    view: VIEWS[viewPath]
  }
}

export function formatWebTabName(
  suggestion: string,
  githubItem: GitHubTabSubject | null
): string | null {
  const subject = suggestion
    .replace(/^(?:PR|pull request|issue)(?:\s+#?\d+)?\s*[-–—:]\s*/i, '')
    .trim()
  if (
    !/\p{L}/u.test(subject) ||
    /^(?:(?:pull requests?|PRs?|issues?)(?:\s+#?\d+)?)$/i.test(subject)
  ) {
    return null
  }
  if (!githubItem) {
    return subject
  }
  const { kind, number, view } = githubItem
  return `${kind} #${number} - ${subject}${view ? ` · ${view}` : ''}`
}
