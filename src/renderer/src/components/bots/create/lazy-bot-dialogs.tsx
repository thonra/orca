import { lazy, Suspense, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import type BotTeamDeploymentDialog from '../teams/BotTeamDeploymentDialog'
import { lazyWithPreload } from '@/app-shell/startup/lazy-with-retry'
import { currentFocusTarget } from '@/components/languages/focus-return'
import { DelayedLoadingStatus } from '@/components/ui/DelayedLoadingStatus'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useDialogLayout } from '@/components/ui/dialog-layout-context'
import { DialogCancel } from '@/components/ui/dialog-parts'
import { useTranslate } from '@/i18n/use-translate'
import {
  focusBotDialogName,
  newBotDialogLayout,
  groupDialogLayout,
  type BotDialogDismissRef
} from './bot-dialog-layout'
import type { BotAppsStep } from '../apps/BotAppsCatalog'
import type { BotGroupMembersDialog } from '../BotGroupMembersDialog'
import type { AddConnectorDialogBody } from '../connectors/AddConnectorDialog'

const NewBot = lazyWithPreload(
  () => import('./NewBotDialog').then((module) => ({ default: module.NewBotDialog })),
  { reloadKey: 'new-bot-dialog' }
)
const ImportBot = lazyWithPreload(
  () => import('./ImportBotDialog').then((module) => ({ default: module.ImportBotDialog })),
  { reloadKey: 'import-bot-dialog' }
)
const GroupMembers = lazyWithPreload(
  () =>
    import('../BotGroupMembersDialog').then((module) => ({
      default: module.BotGroupMembersDialog
    })),
  { reloadKey: 'bot-group-members-dialog' }
)
const AddConnector = lazyWithPreload(
  () =>
    import('../connectors/AddConnectorDialog').then((module) => ({
      default: module.AddConnectorDialogBody
    })),
  { reloadKey: 'add-connector-dialog' }
)
const BotTeamDeploymentDialogImpl = lazy(() => import('../teams/BotTeamDeploymentDialog'))

export function LazyBotTeamDeploymentDialog(
  props: ComponentProps<typeof BotTeamDeploymentDialog>
): React.JSX.Element {
  return (
    <Suspense fallback={null}>
      <BotTeamDeploymentDialogImpl {...props} />
    </Suspense>
  )
}

function botDialogOpener(): HTMLElement | null {
  let target = currentFocusTarget()
  // Menu items disappear on selection. Follow the submenu and menu back to the button.
  for (let depth = 0; depth < 2; depth++) {
    const menu = target?.closest('[role="menu"]')
    if (!menu) {
      break
    }
    const triggerId = menu.getAttribute('aria-labelledby')
    if (!triggerId) {
      const row = document.querySelector<HTMLElement>(
        '[data-slot="context-menu-trigger"][data-state="open"]'
      )
      return row?.querySelector<HTMLElement>('[data-worktree-title-inline-rename]') ?? row
    }
    target = document.getElementById(triggerId)
  }
  return target
}

function PendingBody({ title }: { title: string }): React.JSX.Element {
  const t = useTranslate()
  const { hasCloseButton } = useDialogLayout()
  return (
    <>
      <DialogHeader data-bot-dialog-pending="">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">{t('common.loading', 'Loading…')}</DialogDescription>
      </DialogHeader>
      <DelayedLoadingStatus
        label={t('common.loading', 'Loading…')}
        className="absolute inset-0 items-center justify-center pointer-events-none"
      />
      {!hasCloseButton && <DialogCancel variant="ghost" className="absolute right-4 bottom-4" />}
    </>
  )
}

function BotDialogShell({
  onClose,
  children,
  ...content
}: Omit<ComponentProps<typeof DialogContent>, 'children'> & {
  onClose: () => void
  children: (dismissRef: BotDialogDismissRef) => ReactNode
}): React.JSX.Element {
  const [opener] = useState(botDialogOpener)
  const dismissRef = useRef<(() => void) | null>(null)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          // Loaded forms own draft cleanup and block dismissal while saving.
          const dismiss = dismissRef.current ?? onClose
          dismiss()
        }
      }}
    >
      <DialogContent
        {...content}
        onOpenAutoFocus={(event) => {
          if (
            event.target instanceof HTMLElement &&
            !event.target.contains(document.activeElement)
          ) {
            event.preventDefault()
            const name = event.target.querySelector<HTMLInputElement>('[data-bot-dialog-name]')
            if (name) {
              focusBotDialogName(name)
            } else {
              event.target.focus({ preventScroll: true })
            }
          }
        }}
        onCloseAutoFocus={(event) => {
          content.onCloseAutoFocus?.(event)
          if (
            !event.defaultPrevented &&
            opener?.isConnected &&
            document.activeElement === document.body
          ) {
            event.preventDefault()
            opener.focus({ preventScroll: true })
          }
        }}
      >
        {children(dismissRef)}
      </DialogContent>
    </Dialog>
  )
}

export function LazyBotCreationDialog({
  mode,
  onClose,
  onCreated,
  onImport
}: {
  mode: 'new' | 'import'
  onClose: () => void
  onCreated: () => void
  onImport: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const created = useRef(false)
  const importing = mode === 'import'
  const title = importing
    ? t('bots.import.title', 'Import from another app')
    : t('bots.new.title', 'New bot')
  const fallback = <PendingBody title={title} />
  if (!importing) {
    return (
      <NewBot.WithFallback
        // The form brings its own dialog, so its loading state needs one too.
        fallback={
          <BotDialogShell
            {...newBotDialogLayout('sidebar')}
            aria-describedby={undefined}
            onClose={onClose}
          >
            {() => fallback}
          </BotDialogShell>
        }
        open
        onOpenChange={onClose}
        onCreated={onCreated}
        onImport={onImport}
      />
    )
  }
  // A handoff to Import keeps the focus scope and the original sidebar opener.
  return (
    <BotDialogShell
      size="confirm"
      scrollable
      showCloseButton={false}
      className="has-[>[data-bot-dialog-pending]]:h-110"
      onClose={onClose}
      onCloseAutoFocus={(event) => {
        if (created.current) {
          event.preventDefault()
        }
      }}
    >
      {(dismissRef) => (
        <ImportBot.WithFallback
          fallback={fallback}
          dismissRef={dismissRef}
          open
          onOpenChange={onClose}
          onCreated={() => {
            created.current = true
            onCreated()
          }}
        />
      )}
    </BotDialogShell>
  )
}

export function LazyBotGroupMembersDialog(
  props: Omit<ComponentProps<typeof BotGroupMembersDialog>, 'dismissRef'>
): React.JSX.Element {
  const t = useTranslate()
  const title = props.group
    ? t('bots.groups.manageMembers', 'Manage members')
    : t('bots.groups.newGroup', 'New group')
  return (
    <BotDialogShell {...groupDialogLayout(Boolean(props.group), true)} onClose={props.onClose}>
      {(dismissRef) => (
        <GroupMembers.WithFallback
          fallback={<PendingBody title={title} />}
          dismissRef={dismissRef}
          {...props}
        />
      )}
    </BotDialogShell>
  )
}

export function LazyAddConnectorDialog(
  props: Omit<
    ComponentProps<typeof AddConnectorDialogBody>,
    'step' | 'setStep' | 'googleStep' | 'setGoogleStep'
  >
): React.JSX.Element {
  const t = useTranslate()
  const [step, setStep] = useState<BotAppsStep | null>(null)
  const [googleStep, setGoogleStep] = useState(false)
  const title = t('bots.apps.addAppsTitle', 'Add apps to {{bot}}', { bot: props.bot.name })
  return (
    <BotDialogShell
      size="flush"
      aria-describedby={undefined}
      showCloseButton={false}
      data-step={step !== null || googleStep}
      className="flex h-175 max-h-[calc(100vh-4rem)] flex-col overflow-hidden sm:max-w-[min(57.5rem,calc(100vw-4rem))] data-[step=true]:h-auto data-[step=true]:sm:max-w-115"
      onClose={() => props.onOpenChange(false)}
    >
      {() => (
        <AddConnector.WithFallback
          {...props}
          fallback={<PendingBody title={title} />}
          step={step}
          setStep={setStep}
          googleStep={googleStep}
          setGoogleStep={setGoogleStep}
        />
      )}
    </BotDialogShell>
  )
}
