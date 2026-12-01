import { expect, it } from 'vitest'
import { planLambdaRelease } from './lambda-release-plan.mjs'

it('shares the Lambda version namespace with historical releases and bare tags', () => {
  const historical = { tag_name: 'f-0.9.1-51f7e1121301', draft: false, prerelease: false }
  const earlier = { tag_name: 'lambda-0.9.9-51f7e1121301', draft: false, prerelease: false }
  const draft = { tag_name: 'lambda-0.9.10-81a7b2c09012', draft: true, prerelease: false }
  expect(planLambdaRelease('0.9.2', [historical], [])).toBe(historical.tag_name)
  expect(planLambdaRelease('0.9.11', [draft, earlier, historical], [])).toBe(earlier.tag_name)
  for (const release of [historical, draft]) {
    const version = release === historical ? '0.9.1' : '0.9.10'
    expect(() => planLambdaRelease(version, [release], [])).toThrow('already has')
  }
  for (const prefix of ['f', 'lambda']) {
    const refs = [{ ref: `refs/tags/${prefix}-0.9.10-81a7b2c09012` }]
    expect(() => planLambdaRelease('0.9.10', [historical], refs)).toThrow('already has')
    expect(() => planLambdaRelease('0.9.9', [historical], refs)).toThrow('must advance 0.9.10')
  }
})
