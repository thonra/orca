import { expect, it } from 'vitest'
import { projectGroupDraftSource } from './project-group-draft'

it('requires context beyond work-item references and keeps pasted URLs out of the provider input', () => {
  const ticket = 'https://issues.apache.org/jira/browse/KAFKA-1000'
  expect(projectGroupDraftSource(`Jira: [KAFKA-1000](${ticket}), TASK-2.`).hasContext).toBe(false)
  expect(
    projectGroupDraftSource(`${ticket}\nKafka consumer offset management (${ticket}).`)
  ).toEqual({
    context: 'KAFKA-1000\nKafka consumer offset management (KAFKA-1000).',
    hasContext: true,
    links: [{ title: 'KAFKA-1000', url: ticket }]
  })
})
