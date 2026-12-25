import {
  teamCredentialLevel,
  teamCredentialRefusal,
  type TeamCredentialPlace
} from '../../shared/bots/bot-team-credentials'
import type { TeamText } from '../../shared/bots/bot-team-texts'
import { InvalidArgumentError } from '../runtime/rpc/core'

export class TeamCredentialError extends InvalidArgumentError {
  constructor(place: TeamCredentialPlace) {
    super(teamCredentialRefusal(place))
    this.name = 'TeamCredentialError'
  }
}

/** Refuses the first text with the shape of a real credential, saying where it is. */
export function assertPortableTeamTexts(texts: Iterable<TeamText>): void {
  for (const [place, text] of texts) {
    if (teamCredentialLevel(text) === 'secret') {
      throw new TeamCredentialError(place)
    }
  }
}
