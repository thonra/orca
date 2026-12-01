// @protected-copy scope=file
// Its copy is fixed: a bot from someone else's link is made here, on the security surface.
import React, { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { toast } from 'sonner'
import {
  AddRemoteHostDialog,
  type AddRemoteHostMode
} from '@/components/sidebar/host-admission/ssh/AddRemoteHostDialog'
import { useAppStore } from '@/store'
import { Dialog } from '@/components/ui/dialog'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { createBot, useHostBots } from '@/lib/bot-catalog'
import { handleScreenFormSubmitKey } from '@/lib/keyboard/screen-submit-shortcut'
import type { Bot, BotAgent } from '../../../../shared/bot-types'
import { botCreateErrorMessage } from './bot-presentation'
import { BotRunsOnPicker } from './BotRunsOnPicker'
import { NewBotDialogFooter } from './NewBotDialogFooter'
import { BotImportNudge } from './BotImportNudge'
import { openCreatedBot } from './bot-create-open'
import { NewBotIdentityFields } from './NewBotIdentityFields'
import { NewBotDialogContent } from './NewBotDialogContent'
import { useNewBotHostLooks, useNewBotPicture } from './use-new-bot-picture'
import { followedByPicture, useNewBotDialogPicture } from './use-new-bot-generate-face'
import { useNewBotAgentMenu } from './use-bot-agent-choices'
import { useBotCreateHost } from './bot-create-hosts'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { useBotAgentSetup } from './use-bot-agent-setup'
import { proposalCreateParams, type BotProposal } from '../../../../shared/bots/bot-proposal'
import { BOTS_TEMPLATES_RUNTIME_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
import { useBotHostHas } from '@/lib/bot-host-status'
import { botTemplate, type BotTemplateSkill } from '../../../../shared/bots/bot-templates'
import { botTemplateWord } from '../../../../shared/bots/bot-template-text'
import { NewBotTemplateParts } from './NewBotTemplateParts'
import { NewBotSmartPanel } from './NewBotSmartPanel'
import { NewBotSmartStatus, NewBotSmartTrigger } from './NewBotSmartStatus'
import { NewBotSmartFields } from './NewBotSmartFields'
import { useNewBotSmartCreation } from './use-new-bot-smart-creation'
import type { BotCreateParams } from '../../../../shared/rpc-contract/bots-params'
import { NewBotProposalFields, NewBotTakesOver } from './NewBotProposalFields'
import { openBotTemplates } from './templates/bot-templates-open'
import {
  canonicalDraft,
  draftOf,
  editedProposal,
  identityTooLong,
  shownDraft,
  shownTemplateIdentity
} from './new-bot-draft'
import { botShareErrorMessage } from './sharing/bot-share-error-copy'
import {
  createNewBotFromShare,
  freeBotName,
  sharedLook,
  sharedMascot,
  sharedPicturePng,
  type NewBotShareSource
} from './sharing/new-bot-from-share'
import { useShareOrigin } from './sharing/NewBotFromShareParts'

export function NewBotDialog({
  open,
  onOpenChange,
  onCreated,
  initialName,
  initialPurpose,
  initialAgent,
  takingOver,
  proposal,
  fromOffer,
  origin,
  returnFocusTo,
  onImport,
  hosts,
  offerHostId,
  fromShare
}: {
  open: boolean
  /** Closed with `made` once that bot is created, else dismissed. */
  onOpenChange: (open: boolean, made?: Bot) => void
  onCreated?: (bot: Bot) => void
  /** A suggested name; mount the dialog when it opens so the suggestion is fresh. */
  initialName?: string
  /** A suggested purpose, seeded into SOUL.md like a typed one. */
  initialPurpose?: string
  /** The agent picked at first, when this computer has it. */
  initialAgent?: BotAgent
  /** Made in Hand to bot: `onCreated` sends its first turn, once the workspace moved, even when its
   *  page could not open. */
  takingOver?: true
  /** A proposed bot (a template, a suggestion, a bot's card): prefills the dialog, and its purpose seeds
   *  the new bot's SOUL.md. Mount the dialog when it opens. */
  proposal?: BotProposal
  /** The bot-create card the proposal came from: the new bot is recorded against it. */
  fromOffer?: BotCreateParams['fromOffer']
  /** Where the proposal came from ("From Support triage, for your work"), in place of the description. */
  origin?: string
  /** Opened programmatically, it has no trigger to give focus back to on Cancel; this takes its place. */
  returnFocusTo?: React.RefObject<HTMLElement | null>
  /** Offers bringing a bot over from another app instead, when this is the owner's first bot. */
  onImport?: () => void
  /** The computers it may go on; every one by default. */
  hosts?: readonly ExecutionHostId[]
  /** The computer of the bot that proposed it (`fromOffer`): picked first. Made on another computer,
   *  it is a plain new bot, since that bot and the workspaces it named aren't there. */
  offerHostId?: ExecutionHostId
  /** Made from a reviewed link, said in place of the description: its picture first, Ask picked first,
   *  and Back returns to the review.
   *  Create writes the reviewed bot, so there is no purpose to type. */
  fromShare?: NewBotShareSource
}): React.JSX.Element {
  const t = useTranslate()
  const nameRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  // A link's name is only suggested until the owner types one: free on the picked computer.
  const [typedName, setName] = useState<string | null>(
    fromShare ? null : (proposal?.name ?? initialName ?? '')
  )
  const [addHostMode, setAddHostMode] = useState<AddRemoteHostMode | null>(null)
  const [draft, setDraft] = useState(() => draftOf(proposal, initialPurpose))
  const shown = shownDraft(proposal, draft, t)
  const keepDraft = (next: typeof draft): void => setDraft(canonicalDraft(proposal, next, t))
  const hostChoice = useBotCreateHost(open, hosts, offerHostId)
  const { hostId, blocked, label } = hostChoice.host
  const hostBots = useHostBots(hostId)
  const name = typedName ?? (fromShare ? freeBotName(fromShare.review.bot.name, hostBots) : '')
  const menu = useNewBotAgentMenu(hostId, open)
  // A bot from someone else's link starts on Ask, whatever the owner's chats do.
  const agentSetup = useBotAgentSetup(menu, hostId, initialAgent, fromShare && 'ask')
  const [creating, setCreating] = useState(false)
  const createInFlight = useRef(false)
  const [submitted, setSubmitted] = useState(false)
  const trimmedName = name.trim()
  const createdBot = useRef(false)
  const picture = useNewBotPicture(
    useNewBotHostLooks(hostId),
    fromShare ? sharedMascot(fromShare.review) : proposal?.mascot,
    fromShare && sharedPicturePng(fromShare.review),
    fromShare && sharedLook(fromShare.review)
  )
  const { intake, face } = useNewBotDialogPicture(picture, creating)
  const shownIdentity = shownTemplateIdentity(proposal, t)
  const purposeTooLong = identityTooLong(proposal, draft, t)
  // From Bot templates itself (Blank bot), the row would only lead back to it.
  const fromTemplates = useAppStore((state) => state.activeModal === 'bot-templates')
  // From a template: what it comes with, its skills kept unless switched off; an older host takes the seed only.
  const template = botTemplate(proposal?.templateId)
  const templatePackages = useBotHostHas(hostId, BOTS_TEMPLATES_RUNTIME_CAPABILITY)
  const [kept, setKept] = useState<ReadonlySet<BotTemplateSkill>>(
    () => new Set(template?.skills ?? [])
  )

  const smart = useNewBotSmartCreation({ hostId, name, draft, setName, setDraft, templatePackages })
  const smartEntry =
    !proposal && !fromOffer && !fromShare && !takingOver && Boolean(window.api.botDraft)
  const smartOpen = smart.conversation.open

  const close = (made?: Bot): void => {
    smart.reset()
    setSubmitted(false)
    setName(fromShare ? null : (proposal?.name ?? ''))
    setAddHostMode(null)
    setDraft(draftOf(proposal, initialPurpose))
    agentSetup.reset()
    picture.reset()
    intake.dismiss()
    // A run handed to the bot made goes on; any other ends here.
    face.reset()
    hostChoice.reset()
    onOpenChange(false, made)
  }
  const handleOpenChange = (next: boolean): void => {
    if (createInFlight.current) {
      return
    }
    if (next) {
      onOpenChange(true)
    } else {
      close()
    }
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (createInFlight.current || hostChoice.busy || smart.conversation.pending) {
      return
    }
    if (
      !smart.retrying &&
      (!trimmedName ||
        purposeTooLong ||
        blocked ||
        !menu.choices.length ||
        intake.reading ||
        smart.unsupported ||
        smart.invalid)
    ) {
      flushSync(() => setSubmitted(true))
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      return
    }
    createInFlight.current = true
    setCreating(true)
    smart.conversation.stop()
    const follow = followedByPicture(face, { hostId, name: trimmedName })
    const made = fromShare
      ? null
      : (smart.proposal ?? editedProposal(proposal, draft, trimmedName, t))
    let bot: Bot | null
    try {
      const smartRequest = smart.start(agentSetup.setup, picture)
      if (fromShare) {
        const { setup, intent } = agentSetup
        bot = await follow(
          createNewBotFromShare(fromShare, hostId, { name: trimmedName, setup, intent }, picture)
        )
      } else if (smartRequest) {
        bot = await follow(
          createBot(smartRequest.hostId, smartRequest.params, smartRequest.options).then(
            picture.saveUpload
          )
        )
      } else {
        const offerHere = hostId === (offerHostId ?? LOCAL_EXECUTION_HOST_ID)
        bot = await follow(
          createBot(hostId, {
            ...(made
              ? proposalCreateParams(
                  offerHere ? made : { ...made, worktrees: undefined },
                  agentSetup.setup.agent,
                  {
                    templatePackages,
                    skills: [...kept],
                    templateNameShown: template ? botTemplateWord(template, 'name', t) : undefined,
                    fromOffer: offerHere ? fromOffer : undefined
                  }
                )
              : { name: trimmedName }),
            ...agentSetup.setup,
            avatar: picture.avatar,
            avatarColor: picture.avatarColor,
            avatarOutfit: picture.avatarOutfit,
            ...(takingOver ? { takingOver } : {})
          }).then(picture.saveUpload)
        )
      }
    } catch (error) {
      createInFlight.current = false
      setCreating(false)
      smart.failed()
      toast.error(
        fromShare ? botShareErrorMessage(error) : botCreateErrorMessage(error, made?.purpose, label)
      )
      return
    }
    createInFlight.current = false
    setCreating(false)
    if (!bot) {
      return
    }
    // Closes once the bot exists, as a new workspace's composer does; its page opens next and shows
    // its agent starting.
    createdBot.current = true
    close(bot)
    void openCreatedBot(bot).then((opened) => {
      if (opened || takingOver) {
        onCreated?.(bot)
      }
    })
  }

  const shownOrigin = useShareOrigin(fromShare) ?? origin
  const pictureButton = { picture, intake, submitted, generate: face, disabled: creating }
  const showTemplateLink = !proposal && !fromShare && !fromTemplates && !name && !draft.purpose

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <NewBotDialogContent
        picture={picture}
        link={Boolean(fromShare)}
        wide={Boolean((proposal && !template) || smartOpen || smart.active)}
        smartOpen={smartOpen}
        shownOrigin={shownOrigin}
        focusForm={Boolean(template || fromShare)}
        formRef={formRef}
        nameRef={nameRef}
        justCreated={() => {
          const made = createdBot.current
          createdBot.current = false
          return made
        }}
        returnFocusTo={returnFocusTo}
      >
        <form
          ref={formRef}
          tabIndex={-1}
          className={cn(
            'flex min-h-0 flex-col gap-4 outline-none',
            smartOpen && 'overflow-y-auto sm:overflow-visible scrollbar-sleek'
          )}
          onSubmit={(event) => void handleSubmit(event)}
          onKeyDown={handleScreenFormSubmitKey}
        >
          <div
            inert={smart.retrying || (smart.active && creating)}
            className={cn(
              'grid min-h-0 grid-rows-[minmax(0,1fr)]',
              smartOpen && 'gap-4 max-sm:block sm:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]'
            )}
          >
            <div
              className={cn(
                '-mx-5 -mt-1 min-h-0 space-y-4 overflow-x-hidden overflow-y-auto px-5 pt-1 scrollbar-sleek',
                smartOpen && 'max-sm:overflow-visible sm:me-0 sm:pe-1'
              )}
            >
              {/* The nudge reads this computer's other apps, so it shows only while this computer is picked. */}
              {onImport && hostId === LOCAL_EXECUTION_HOST_ID ? (
                <BotImportNudge
                  open={open}
                  onImport={() => {
                    close()
                    onImport()
                  }}
                />
              ) : null}
              <NewBotIdentityFields
                nameRef={nameRef}
                name={name}
                nameInvalid={submitted && !trimmedName}
                changeName={(next) => {
                  smart.conversation.edited()
                  setName(next)
                }}
                pictureButton={pictureButton}
                purpose={
                  fromShare
                    ? null
                    : {
                        value: shown.purpose,
                        compact: smartOpen,
                        prefilled: shownIdentity,
                        tooLong: submitted && purposeTooLong,
                        sentLength:
                          editedProposal(proposal, draft, trimmedName, t)?.purpose.length ?? 0,
                        onChange: (purpose) => {
                          smart.conversation.edited()
                          keepDraft({ ...draft, purpose })
                        }
                      }
                }
                smartTrigger={
                  smartEntry ? <NewBotSmartTrigger {...smart.triggerProps} /> : undefined
                }
              />
              <BotRunsOnPicker
                hostChoice={hostChoice}
                setup={agentSetup.setup}
                model={menu.model}
                choices={menu.choices}
                onSetupChange={agentSetup.setSetup}
                keptPermission={agentSetup.intent}
                chatDefault={agentSetup.chatDefault}
                onAddHost={hosts ? undefined : setAddHostMode}
                showSubmitFeedback={submitted}
              />
              {template ? <NewBotTakesOver worktrees={proposal?.worktrees} /> : null}
              {template ? (
                <NewBotTemplateParts
                  template={template}
                  packages={templatePackages}
                  hostLabel={submitted && blocked ? undefined : label}
                  kept={kept}
                  onKeptChange={(skill, on) => {
                    const next = new Set(kept)
                    if (on) {
                      next.add(skill)
                    } else {
                      next.delete(skill)
                    }
                    setKept(next)
                  }}
                />
              ) : proposal || smart.active ? (
                <div className="border-t border-border pt-4">
                  <NewBotProposalFields
                    draft={shown}
                    worktrees={proposal?.worktrees}
                    bounded={smart.active}
                    onChange={(fields) => {
                      smart.conversation.edited()
                      keepDraft({ ...draft, ...fields })
                    }}
                  />
                </div>
              ) : null}
              {smart.active ? <NewBotSmartFields {...smart.review} hostLabel={label} /> : null}
            </div>
            {smartOpen ? (
              <NewBotSmartPanel {...smart.panel} agentSetup={agentSetup} menu={menu} />
            ) : null}
          </div>
          <NewBotSmartStatus smart={smart} submitted={submitted} />
          <NewBotDialogFooter
            onTemplate={
              showTemplateLink && !smartOpen && !smart.active
                ? () => {
                    close()
                    openBotTemplates()
                  }
                : undefined
            }
            shareSource={fromShare}
            creating={creating}
            hostBusy={
              hostChoice.busy ||
              smart.conversation.pending ||
              (smart.unsupported && !smart.retrying)
            }
            retrySmart={smart.retrying}
          />
        </form>
      </NewBotDialogContent>
      {addHostMode ? (
        <AddRemoteHostDialog mode={addHostMode} onOpenChange={setAddHostMode} />
      ) : null}
    </Dialog>
  )
}
