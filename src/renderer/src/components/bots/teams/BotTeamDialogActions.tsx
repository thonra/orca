// @protected-copy scope=file
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'

export function BotTeamDialogActions({
  busy,
  recovering,
  reviewing,
  showBack,
  saveCopy,
  canSaveCopy,
  showSaveCopy,
  mode,
  usableHost,
  canReview,
  canDeploy,
  canSave,
  onCancel,
  onBack,
  onStartCopy,
  onSave,
  onDeploy,
  onReview
}: {
  busy: 'smart' | 'save' | 'review' | 'deploy' | null
  recovering: boolean
  reviewing: boolean
  showBack: boolean
  saveCopy: boolean
  canSaveCopy: boolean
  showSaveCopy: boolean
  mode?: 'edit' | 'deploy'
  usableHost: boolean
  canReview: boolean
  canDeploy: boolean
  canSave: boolean
  onCancel: () => void
  onBack: () => void
  onStartCopy: () => void
  onSave: (asCopy: boolean) => void
  onDeploy: () => void
  onReview: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <DialogFooter>
      <Button
        type="button"
        variant="ghost"
        disabled={busy !== null && busy !== 'smart'}
        onClick={onCancel}
      >
        {t('bots.teams.cancel', 'Cancel')}
      </Button>
      {showBack ? (
        <Button type="button" variant="outline" disabled={busy !== null} onClick={onBack}>
          {recovering
            ? t('bots.teams.chooseAnother', 'Choose another preset')
            : t('bots.teams.back', 'Back')}
        </Button>
      ) : null}
      {showSaveCopy ? (
        <Button variant="outline" disabled={busy !== null} onClick={onStartCopy}>
          {t('bots.teams.saveAsNew', 'Save as new preset')}
        </Button>
      ) : null}
      {saveCopy ? (
        <Button disabled={busy !== null || !canSaveCopy} onClick={() => onSave(true)}>
          {t('bots.teams.saveCopy', 'Save new preset')}
        </Button>
      ) : reviewing || recovering || busy === 'deploy' ? (
        <Button
          type="button"
          disabled={busy !== null || !usableHost || !canDeploy}
          onClick={onDeploy}
        >
          {busy === 'deploy'
            ? t('bots.teams.deploying', 'Deploying…')
            : recovering
              ? t('bots.teams.resume', 'Resume deployment')
              : t('bots.teams.deploy', 'Deploy')}
        </Button>
      ) : mode === 'deploy' ? (
        <Button type="button" disabled={!canReview || busy !== null} onClick={onReview}>
          {busy === 'review'
            ? t('bots.teams.reviewing', 'Checking…')
            : t('bots.teams.reviewAction', 'Review deployment')}
        </Button>
      ) : mode === 'edit' ? (
        <Button disabled={busy !== null || !canSave} onClick={() => onSave(false)}>
          {t('bots.teams.savePreset', 'Save preset')}
        </Button>
      ) : null}
    </DialogFooter>
  )
}
