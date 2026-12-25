import { useAppStoreKey } from '@/store/use-app-store-keys'
// @protected-copy scope=file
// Its copy is fixed: a bot from someone else's link is made here, on the security surface.
import React, { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { toast } from 'sonner'
import { useNewBotLeaveGuards } from '../use-new-bot-leave-guards'
import {
  AddRemoteHostDialog,
  type AddRemoteHostMode
} from '@/components/sidebar/host-admission/ssh/AddRemoteHostDialog'
import { useAppStore } from '@/store'
import { Dialog } from '@/components/ui/dialog'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { createBot, useHostBots } from '@/lib/bot-catalog'
import { botProjectGroupScope } from '@/lib/bot-project-group-scope'
import { handleScreenFormSubmitKey } from '@/lib/keyboard/screen-submit-shortcut'
import type { Bot } from '../../../../../shared/bot-types'
import type { NewBotDialogProps } from '../new-bot-dialog-props'
import { botCreateErrorMessage } from '../bot-presentation'
import { useBotNameError } from './use-bot-name-error'
import { NewBotPlacementFields } from '../NewBotPlacementFields'
import { NewBotDialogFooter } from './NewBotDialogFooter'
import { BotImportNudge } from './BotImportNudge'
import { openCreatedBot } from './bot-create-open'
import { NewBotIdentityFields } from '../NewBotIdentityFields'
import { NewBotDialogContent } from '../NewBotDialogContent'
import { useNewBotHostLooks, useNewBotPicture } from '../avatars/use-new-bot-picture'
import { followedByPicture, useNewBotDialogPicture } from '../avatars/use-new-bot-generate-face'
import { useNewBotAgentMenu } from '../use-bot-agent-choices'
import { useBotOfferHostChoice } from '../use-bot-offer-host-choice'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { useBotAgentSetup } from '../use-bot-agent-setup'
import { botAgentChoices } from '../../../../../shared/bots/bot-agent-choices'
import { BOTS_TEMPLATES_RUNTIME_CAPABILITY } from '../../../../../shared/bot-runtime-capabilities'
import { useBotHostHas } from '@/lib/bot-host-status'
import { botTemplate, type BotTemplateSkill } from '../../../../../shared/bots/bot-templates'
import { NewBotDraftReview } from '../NewBotDraftReview'
import { NewBotSmartPanel } from '../NewBotSmartPanel'
import { NewBotSmartStatus, NewBotSmartTrigger } from '../NewBotSmartStatus'
import { useNewBotSmartCreation } from '../use-new-bot-smart-creation'
import { NewBotTakesOver } from './NewBotProposalFields'
import { openBotTemplates } from '../templates/bot-templates-open'
import * as botDraft from './new-bot-draft'
import { botShareErrorMessage } from '../sharing/bot-share-error-copy'
import * as shareCreation from '../sharing/new-bot-from-share'
import { useShareOrigin } from '../sharing/NewBotFromShareParts'
import * as projectGroups from '../../../../../shared/bots/bot-project-groups'

export function NewBotDialog({
  open,
  onOpenChange,
  onCreated,
  initialName,
  initialPurpose,
  initialAgent,
  initialSetup,
  agentAskedBy,
  takingOver,
  proposal,
  fromOffer,
  initialProjectGroup,
  origin,
  returnFocusTo,
  onImport,
  hosts,
  offerHostId,
  fromShare,
  offerAcceptance
}: NewBotDialogProps): React.JSX.Element {
  const t = useTranslate()
  const nameRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  // A link's name is only suggested until the owner types one: free on the picked computer.
  const [typedName, setName] = useState<string | null>(
    fromShare ? null : (proposal?.name ?? initialName ?? '')
  )
  const [addHostMode, setAddHostMode] = useState<AddRemoteHostMode | null>(null)
  const [draft, setDraft] = useState(() => botDraft.draftOf(proposal, initialPurpose))
  const shown = botDraft.shownDraft(proposal, draft, t)
  const offer = useBotOfferHostChoice(open, hosts, offerHostId, offerAcceptance, proposal)
  const { hostChoice, create } = offer
  const { hostId, blocked, label } = hostChoice.host
  const hostBots = useHostBots(hostId)
  const name =
    typedName ?? (fromShare ? shareCreation.freeBotName(fromShare.review.bot.name, hostBots) : '')
  const menu = useNewBotAgentMenu(hostId, open)
  // A bot from someone else's link starts on Ask, whatever the owner's chats do.
  const runnable =
    agentAskedBy || (offerAcceptance && initialSetup)
      ? botAgentChoices(menu.model, undefined, true)
      : undefined
  const agentSetup = useBotAgentSetup(
    menu,
    hostId,
    initialSetup ?? (initialAgent ? { agent: initialAgent } : undefined),
    fromShare && 'ask',
    runnable
  )
  const [creating, setCreating] = useState(false)
  const createInFlight = useRef(false)
  const [submitted, setSubmitted] = useState(false)
  const [projectGroup, setProjectGroup] = useState<projectGroups.BotProjectGroupRef | null>(
    initialProjectGroup ?? null
  )
  const trimmedName = name.trim()
  const createdBot = useRef(false)
  const picture = useNewBotPicture(
    useNewBotHostLooks(hostId),
    fromShare ? shareCreation.sharedMascot(fromShare.review) : proposal?.mascot,
    fromShare && shareCreation.sharedPicturePng(fromShare.review),
    fromShare && shareCreation.sharedLook(fromShare.review)
  )
  const { intake, face } = useNewBotDialogPicture(picture, creating)
  const shownIdentity = botDraft.shownTemplateIdentity(proposal, t)
  const purposeTooLong = botDraft.identityTooLong(proposal, draft, t)
  const nameField = useBotNameError(hostId, trimmedName, submitted)
  // From Bot templates itself (Blank bot), the row would only lead back to it.
  const fromTemplates = useAppStoreKey('activeModal', (value) => value === 'bot-templates')
  // From a template: what it comes with, its skills kept unless switched off; an older host takes the seed only.
  const template = botTemplate(proposal?.templateId)
  const templatePackages = useBotHostHas(hostId, BOTS_TEMPLATES_RUNTIME_CAPABILITY)
  const [kept, setKept] = useState<ReadonlySet<BotTemplateSkill>>(
    () => new Set(template?.skills ?? [])
  )

  const smart = useNewBotSmartCreation({
    hostId,
    runtimeAgent: agentSetup.setup.agent,
    name,
    draft,
    setName,
    setDraft,
    templatePackages
  })
  const canDraft = !(proposal || fromOffer || offerAcceptance || fromShare || takingOver)
  const smartOpen = smart.conversation.open
  const editDraft = (next: typeof draft) => {
    smart.conversation.edited()
    setDraft(botDraft.canonicalDraft(proposal, next, t))
  }

  const close = (made?: Bot): void => {
    smart.reset()
    setSubmitted(false)
    nameField.clear()
    setProjectGroup(initialProjectGroup ?? null)
    setName(fromShare ? null : (proposal?.name ?? ''))
    setAddHostMode(null)
    setDraft(botDraft.draftOf(proposal, initialPurpose))
    agentSetup.reset()
    picture.reset()
    intake.dismiss()
    // A run handed to the bot made goes on; any other ends here.
    face.reset()
    hostChoice.reset()
    onOpenChange(false, made)
  }
  const { handleManageHosts, confirmIfIdle, leaveDialog } = useNewBotLeaveGuards({
    createInFlight,
    close,
    opened: { proposal, fromShare, initialName, initialPurpose },
    changed: smart.unsaved || !projectGroups.matchesProjectGroup(projectGroup, initialProjectGroup),
    typedName,
    draft,
    setupDirty: picture.dirty || agentSetup.dirty || Boolean(hostChoice.dirty) || intake.reading,
    skills: kept
  })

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
      : (smart.proposal ?? botDraft.editedProposal(proposal, draft, trimmedName, t))
    let bot: Bot | null
    let selectedGroup = projectGroup
    try {
      const projectGroupScope = botProjectGroupScope(hostId, projectGroup)
      const smartRequest = smart.start(agentSetup.setup, picture, projectGroup)
      if (fromShare) {
        const { setup, intent } = agentSetup
        const shared = { name: trimmedName, setup, intent, projectGroupScope }
        bot = await follow(shareCreation.createNewBotFromShare(fromShare, hostId, shared, picture))
      } else if (smartRequest) {
        selectedGroup = smartRequest.projectGroup
        bot = await follow(
          createBot(smartRequest.hostId, smartRequest.params, smartRequest.options).then(
            picture.saveUpload
          )
        )
      } else {
        const target = { templatePackages, skills: [...kept], fromOffer }
        bot = await follow(
          create(hostId, {
            ...(made
              ? botDraft.newBotProposalParams(made, agentSetup.setup.agent, offer.here, target, t)
              : { name: trimmedName }),
            ...agentSetup.setup,
            projectGroupScope,
            avatar: picture.avatar,
            avatarColor: picture.avatarColor,
            avatarOutfit: picture.avatarOutfit,
            ...(takingOver ? { takingOver } : {})
          }).then((created) => created && picture.saveUpload(created))
        )
      }
    } catch (error) {
      createInFlight.current = false
      // The form is inert while a Smart draft is created, and an inert field can't take focus.
      const [skillsRefused, nameTaken] = flushSync(() => {
        setCreating(false)
        return [smart.failed(error), nameField.report(error)]
      })
      if (nameTaken) {
        nameRef.current?.focus()
      } else if (!skillsRefused) {
        toast.error(
          fromShare
            ? botShareErrorMessage(error)
            : botCreateErrorMessage(error, made?.purpose, label)
        )
      }
      return
    }
    createInFlight.current = false
    setCreating(false)
    if (!bot) {
      return
    }
    useAppStore.getState().setBotProjectGroup(bot, selectedGroup)
    // Closes once the bot exists, as a new workspace's composer does; its page opens next and shows
    // its agent starting.
    createdBot.current = true
    close(bot)
    void openCreatedBot(bot, offer.reveal(bot)).then((opened) => {
      if (opened || takingOver) {
        onCreated?.(bot)
      }
    })
  }

  const shownOrigin = useShareOrigin(fromShare) ?? origin
  const pictureButton = { picture, intake, submitted, generate: face, disabled: creating }
  const showTemplateLink = !proposal && !fromShare && !fromTemplates && !name && !draft.purpose

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : confirmIfIdle(close))}>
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
              smartOpen &&
                'gap-4 max-sm:flex max-sm:flex-col sm:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]'
            )}
          >
            <div
              className={cn(
                '-mx-5 -mt-1 min-h-0 space-y-4 overflow-x-hidden overflow-y-auto px-5 pt-1 scrollbar-sleek',
                smartOpen && 'max-sm:shrink-0 max-sm:overflow-visible sm:me-0 sm:pe-1'
              )}
            >
              {/* The nudge reads this computer's other apps, so it shows only while this computer is picked. */}
              {onImport && hostId === LOCAL_EXECUTION_HOST_ID ? (
                <BotImportNudge open={open} onImport={() => leaveDialog(onImport)} />
              ) : null}
              <NewBotIdentityFields
                nameRef={nameRef}
                name={name}
                nameField={nameField}
                offerFreeName={!smart.namedBySmart}
                hostBots={hostBots}
                changeName={(next) => {
                  smart.conversation.edited()
                  setName(next)
                }}
                pictureButton={{ ...pictureButton, onLeaveForSettings: leaveDialog }}
                purpose={
                  fromShare
                    ? null
                    : {
                        value: shown.purpose,
                        compact: smartOpen,
                        drafting: smartOpen || smart.active,
                        prefilled: shownIdentity,
                        tooLong: submitted && purposeTooLong,
                        sentLength:
                          botDraft.editedProposal(proposal, draft, trimmedName, t)?.purpose
                            .length ?? 0,
                        onChange: (purpose) => editDraft({ ...draft, purpose })
                      }
                }
                smartTrigger={
                  canDraft && window.api.botDraft ? (
                    <NewBotSmartTrigger {...smart.triggerProps} />
                  ) : undefined
                }
              />
              <NewBotPlacementFields
                hostChoice={hostChoice}
                setup={agentSetup.setup}
                model={menu.model}
                choices={menu.choices}
                onSetupChange={agentSetup.setSetup}
                keptPermission={agentSetup.intent}
                chatDefault={agentSetup.chatDefault}
                onAddHost={hosts || offerAcceptance ? undefined : setAddHostMode}
                onManageHosts={handleManageHosts}
                agentAsked={
                  agentAskedBy && initialAgent && agentSetup.initial
                    ? { by: agentAskedBy, agent: initialAgent, on: agentSetup.initial }
                    : undefined
                }
                showSubmitFeedback={submitted}
                projectGroup={projectGroup}
                onProjectGroupChange={setProjectGroup}
                creating={creating}
              />
              <NewBotTakesOver worktrees={offer.omitted} staysBehind />
              <NewBotDraftReview
                template={template}
                packages={templatePackages}
                hostLabel={label}
                hideTemplateHost={submitted && Boolean(blocked)}
                kept={kept}
                setKept={setKept}
                proposal={proposal}
                worktrees={offer.worktrees}
                shown={shown}
                editFields={(fields) => editDraft({ ...draft, ...fields })}
                smartReview={smart.active ? smart.review : null}
              />
            </div>
            {smartOpen ? <NewBotSmartPanel {...smart.panel} /> : null}
          </div>
          <NewBotSmartStatus smart={smart} submitted={submitted} />
          <NewBotDialogFooter
            onTemplate={
              showTemplateLink && !smartOpen && !smart.active
                ? () => leaveDialog(openBotTemplates)
                : undefined
            }
            shareSource={fromShare}
            onShareBack={fromShare ? () => confirmIfIdle(fromShare.onBack) : undefined}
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
