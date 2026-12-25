import type { ComponentProps } from 'react'
import type { BotProposal } from '../../../../shared/bots/bot-proposal'
import { NewBotProposalFields } from './create/NewBotProposalFields'
import { NewBotSmartFields } from './NewBotSmartFields'
import { NewBotTemplateReview } from './create/NewBotTemplateParts'

type TemplateReview = ComponentProps<typeof NewBotTemplateReview>
type ProposalFields = ComponentProps<typeof NewBotProposalFields>
type SmartReview = Omit<ComponentProps<typeof NewBotSmartFields>, 'hostLabel'>

export function NewBotDraftReview({
  template,
  packages,
  hostLabel,
  hideTemplateHost,
  kept,
  setKept,
  proposal,
  worktrees,
  shown,
  editFields,
  smartReview
}: Pick<TemplateReview, 'packages' | 'kept' | 'setKept'> & {
  template: TemplateReview['template'] | null
  hostLabel: string
  hideTemplateHost: boolean
  proposal?: BotProposal
  worktrees: ProposalFields['worktrees']
  shown: ProposalFields['draft']
  editFields: ProposalFields['onChange']
  smartReview: SmartReview | null
}) {
  return (
    <>
      {template ? (
        <NewBotTemplateReview
          worktrees={worktrees}
          template={template}
          packages={packages}
          hostLabel={hideTemplateHost ? undefined : hostLabel}
          kept={kept}
          setKept={setKept}
        />
      ) : proposal || smartReview ? (
        <div className="border-t border-border pt-4">
          <NewBotProposalFields
            draft={shown}
            worktrees={worktrees}
            bounded={smartReview !== null}
            onChange={editFields}
          />
        </div>
      ) : null}
      {smartReview ? <NewBotSmartFields {...smartReview} hostLabel={hostLabel} /> : null}
    </>
  )
}
