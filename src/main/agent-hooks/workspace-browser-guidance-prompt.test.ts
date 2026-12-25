// Orca adds browser guidance to a launch prompt; what it shows and names from that prompt stays the user's words.
import { expect, it } from 'vitest'
import { createHookListenerState } from '../../shared/agent-hook-listener/listener-state'
import { normalizeHookPayload } from '../../shared/agent-hook-listener/normalization/normalize-hook-payload'
import { deriveGeneratedTabTitle } from '../../shared/agent-status/presentation/agent-tab-title'
import { guidedStartupPrompt } from '../../shared/agent-launch/startup/guided-startup-prompt'
import { TUI_AGENT_CONFIG } from '../../shared/agent-launch/catalog/tui-agent-config'
import {
  WORKSPACE_BROWSER_GUIDANCE,
  withoutWorkspaceBrowserGuidance
} from '../../shared/browser/automation/workspace-browser-guidance'
import { extractFullFirstUserPromptText } from '../ai-vault/prompts/session-scanner-first-user-prompt'
import {
  extractPreviewContentText,
  normalizeTitleText
} from '../ai-vault/parsing/session-scanner-text-normalization'

const ASKED = 'Fix the clipped login button on narrow windows'
const sent = (prompt: string) => guidedStartupPrompt(TUI_AGENT_CONFIG.claude, prompt).trimmedPrompt
const EARLIER_BUILD = `[Orca workspace tools] ${WORKSPACE_BROWSER_GUIDANCE} [/Orca workspace tools] ${ASKED}`

// Recorded from Claude Code 2.1.358, which wraps a launch prompt it received as a long paste.
const pasted = (prompt: string) =>
  `\n\n<pasted_content id="9f4c">\n${prompt}\n</pasted_content id="9f4c">\n`

function statusPrompt(prompt: string): string | undefined {
  return normalizeHookPayload(
    createHookListenerState(),
    'claude',
    {
      paneKey: 'tab-1:11111111-1111-4111-8111-111111111111',
      env: 'env-1',
      payload: JSON.stringify({
        hook_event_name: 'UserPromptSubmit',
        session_id: '11111111-2222-4333-8444-555555555555',
        prompt
      })
    },
    'env-1'
  )?.payload.prompt
}

it('names status, tabs and saved sessions from the words the user sent', () => {
  for (const prompt of [sent(ASKED), EARLIER_BUILD, pasted(sent(ASKED)), pasted(EARLIER_BUILD)]) {
    expect(prompt).toContain(WORKSPACE_BROWSER_GUIDANCE)
    expect(statusPrompt(prompt)).toBe(ASKED)
    expect(deriveGeneratedTabTitle(statusPrompt(prompt) ?? '')).toBe(
      'Fix the clipped login button on narrow'
    )
    expect(normalizeTitleText(prompt)).toBe(ASKED)
    expect(extractPreviewContentText([{ type: 'text', text: prompt }], 'user')).toBe(ASKED)
    expect(extractFullFirstUserPromptText(prompt)).toBe(ASKED)
  }
})

it('puts the user first, so an agent that titles its own session reads the request', () => {
  expect(sent(ASKED).startsWith(ASKED)).toBe(true)
  const multiline = 'Fix this:\n```\nconst a = 1\n```'
  expect(sent(multiline).startsWith(`${multiline}\n\n`)).toBe(true)
  expect(withoutWorkspaceBrowserGuidance(sent(multiline))).toBe(multiline)
})

it('drops guidance a length limit cut short and leaves other text alone', () => {
  const block = sent(ASKED).slice(ASKED.length)
  for (const kept of [block.length - 1, 200, 40, 24]) {
    expect(withoutWorkspaceBrowserGuidance(`${ASKED}${block.slice(0, kept)}`), `${kept}`).toBe(
      ASKED
    )
  }
  expect(withoutWorkspaceBrowserGuidance(EARLIER_BUILD.slice(0, 200))).toBe('')
  expect(
    withoutWorkspaceBrowserGuidance(
      `[Orca workspace tools] ${WORKSPACE_BROWSER_GUIDANCE}\n\n${ASKED}`
    )
  ).toBe(ASKED)
  expect(withoutWorkspaceBrowserGuidance(`${sent(ASKED)} [Image #1]`)).toBe(`${ASKED} [Image #1]`)
  // An older host reports the first 200 characters on one line.
  expect(statusPrompt(pasted(sent(ASKED)).trim().replaceAll('\n', ' ').slice(0, 200))).toBe(ASKED)
  for (const typed of [
    ASKED,
    pasted('A long log the user pasted'),
    'What does [Orca workspace tools] mean in my prompt?',
    'Remove the [/Orca workspace tools] marker'
  ]) {
    expect(withoutWorkspaceBrowserGuidance(typed)).toBe(typed)
  }
})

it('sends a command as typed', () => {
  for (const command of ['/review 12', '!git status']) {
    expect(sent(command)).toBe(command)
  }
})
