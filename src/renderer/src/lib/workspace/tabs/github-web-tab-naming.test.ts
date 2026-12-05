import { describe, expect, it } from 'vitest'
import { formatWebTabName, readGitHubTabSubject } from './github-web-tab-naming'

describe('web tab naming uses the committed page to identify a GitHub item', () => {
  it.each([
    ['/pull/139?foo=bar#discussion', 'PR #139 - 保留续期表单'],
    ['/pull/139/files', 'PR #139 - 保留续期表单 · Files'],
    ['/pull/139/checks', 'PR #139 - 保留续期表单 · Checks'],
    ['/pull/139/commits/', 'PR #139 - 保留续期表单 · Commits'],
    ['/issues/142#comment', 'Issue #142 - 保留续期表单']
  ])('formats %s using the verified ID and known view', (path, expected) => {
    const item = readGitHubTabSubject(`https://github.com/example/repo${path}`)
    expect(formatWebTabName('PR #999 - 保留续期表单', item)).toBe(expected)
  })

  it.each([
    'https://github.com/example/repo/pulls',
    'https://github.com/example/repo/issues',
    'https://github.com/example/repo/issues/new',
    'https://github.com/example/repo/pull/123draft',
    'https://github.com/example/repo/pull/01',
    'https://github.com/example/repo/pull/9007199254740993',
    'https://github.com/example/repo/issues/142/files',
    'https://github.com/example/repo/pull/123/other',
    'https://github.com.example.test/example/repo/pull/123',
    'https://github.com@example.test/example/repo/pull/123',
    'https://user@github.com/example/repo/pull/123',
    'https://github.com:9000/example/repo/pull/123',
    'http://github.com/example/repo/pull/123'
  ])('leaves an unverified page unclassified (%s)', (url) => {
    expect(readGitHubTabSubject(url)).toBeNull()
  })

  it('requires a subject and keeps a normal article free of a generated item label', () => {
    const item = readGitHubTabSubject('https://github.com/example/repo/pull/139')
    expect(formatWebTabName('PR #139', item)).toBeNull()
    expect(formatWebTabName('PR #232 - Pull Request Review Guide', null)).toBe(
      'Pull Request Review Guide'
    )
  })
})
