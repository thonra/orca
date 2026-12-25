// What a team's text may hold: a real credential is refused, and text that only names one is saved with
// a reminder to check it. `redactBotText` alone can't decide that, since it leaves out any line with a
// secret word and a colon, and `scanBotText` alone misses a key it has no format for.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { redactBotText, scanBotText } from './bot-text-scan'

/** `secret` has the shape of a real credential; `mention` only reads like it could name one. */
export type TeamCredentialLevel = 'secret' | 'mention'

// Lookaheads below are bounded, so a long line can't make them slow.
const UUID = /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/i
// ABCD-1234-EFGH, as license and recovery keys are written.
const GROUPED_KEY = /\b(?=[A-Z-]{0,99}\d)[A-Z0-9]{4,}(?:-[A-Z0-9]{4,}){2,}\b/
const BASIC_SIGN_IN = /\b[Bb]asic\s+(?=[A-Za-z0-9+/]*(?:[a-z0-9+/][A-Z]|=))[A-Za-z0-9+/]{6,}={0,2}/
// user:password@ in an address, unless the password is a stand-in such as $PASSWORD or <password>.
const ADDRESS_PASSWORD =
  /:\/\/[^\s/:@]*:(?!(?:[$<{[%*]|x+@|pass(?:word|wd)?@|pwd@|secret@|token@))[^\s/@]+@/i
const CAMEL_CASE = /^[A-Za-z][a-z]+(?:[A-Z][a-z]+)+$/
// A password manager's password: every kind of character in one unbroken run. `*` alone is bold text.
const MIXED_PASSWORD =
  /(?<![^\s"'`(])(?=[^\s"'`]{0,99}[a-z])(?=[^\s"'`]{0,99}[A-Z])(?=[^\s"'`]{0,99}\d)(?=[A-Za-z\d*]{0,99}[!@#$%^&])[A-Za-z\d!@#$%^&*]{10,}/

/** Whether letters and digits are mixed the way generated keys and strong passwords are, not words. */
function looksGenerated(run: string): boolean {
  if (run.length < 8 || CAMEL_CASE.test(run)) {
    return false
  }
  const digits = run.match(/\d+/g) ?? []
  if (/^[0-9a-f]{16,}$/i.test(run)) {
    return digits.length > 0 && /[a-f]/i.test(run)
  }
  const digitSwitches = run.match(/(?<=\d)(?=\D)|(?<=\D)(?=\d)/g)?.length ?? 0
  if (digitSwitches >= 3 && digits.join('').length < digits.length * 3) {
    return true
  }
  const classSwitches =
    run.match(/(?<=[a-z])(?=[A-Z\d])|(?<=[A-Z])(?=[a-z\d])|(?<=\d)(?=[A-Za-z])/g)?.length ?? 0
  return run.length >= 12 && classSwitches / (run.length - 1) >= 0.35
}

function holdsCredential(line: string): boolean {
  return (
    UUID.test(line) ||
    GROUPED_KEY.test(line) ||
    BASIC_SIGN_IN.test(line) ||
    ADDRESS_PASSWORD.test(line) ||
    MIXED_PASSWORD.test(line) ||
    (line.match(/[A-Za-z0-9]+/g) ?? []).some(looksGenerated)
  )
}

export function teamCredentialLevel(text: string): TeamCredentialLevel | null {
  if (scanBotText(text).some(({ kind }) => kind === 'secret')) {
    return 'secret'
  }
  const named = text.split('\n').filter((line) => redactBotText(line).leftOut > 0)
  if (!named.length) {
    return null
  }
  return named.some(holdsCredential) ? 'secret' : 'mention'
}

const TEAM_CREDENTIAL_FIELDS = [
  'team-name',
  'name',
  'purpose',
  'soul',
  'focus',
  'intro',
  'connections',
  'launch',
  'file',
  'automation-title',
  'automation-prompt',
  'automation-filter',
  'automation-webhook',
  'automation-launch'
] as const

/** Where a team's text is. `item` is a file's path or an automation's title. A name or title that holds
 *  a credential itself is left out, so saying where never repeats it. */
const TeamCredentialPlaceSchema = lazyZodSchema(() =>
  z.strictObject({
    field: z.enum(TEAM_CREDENTIAL_FIELDS),
    bot: z.string().optional(),
    item: z.string().optional()
  })
)
export type TeamCredentialPlace = z.infer<typeof TeamCredentialPlaceSchema>

const REFUSED = 'Remove the credential from the team configuration: '

/** The host's refusal, as an error message the team dialog reads back into its own words. */
export function teamCredentialRefusal(place: TeamCredentialPlace): string {
  return `${REFUSED}${JSON.stringify(place)}`
}

export function refusedTeamCredential(message: string): TeamCredentialPlace | null {
  if (!message.startsWith(REFUSED)) {
    return null
  }
  try {
    return (
      TeamCredentialPlaceSchema.safeParse(JSON.parse(message.slice(REFUSED.length))).data ?? null
    )
  } catch {
    return null
  }
}
