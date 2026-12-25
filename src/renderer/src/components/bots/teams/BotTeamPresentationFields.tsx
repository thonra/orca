// @protected-copy scope=file
import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { callBotRpc } from '@/lib/bot-hosts'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { PICKABLE_BOT_MASCOT_IDS } from '../../../../../shared/bot-avatar'
import { wornBotOutfit } from '../../../../../shared/bots/bot-avatar-outfit'
import type { BotTeamAssetSource } from '../../../../../shared/bots/bot-team-assets'
import {
  BOT_TEAM_INTRO_MAX_LENGTH,
  BotTeamPictureSchema,
  type BotTeamPicture,
  type BotTeamPresentation
} from '../../../../../shared/bots/bot-team-presentation'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { useGenerateFace } from '../avatars/AvatarGenerateFace'
import { BotPicturePicker } from '../avatars/BotPicturePicker'
import { newAvatarDraftKey } from '../avatars/use-avatar-generation'
import { BotTeamPicturePreview } from './BotTeamPicturePreview'
import { botTeamErrorText } from './bot-team-credential-copy'

const local = { hostId: LOCAL_EXECUTION_HOST_ID } as const

export function BotTeamPresentationFields({
  presentation,
  source,
  onChange
}: {
  presentation?: BotTeamPresentation
  source?: BotTeamAssetSource
  onChange: (presentation: BotTeamPresentation | undefined) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [pictureDraftKey] = useState(newAvatarDraftKey)
  const generate = useGenerateFace(() => {}, {
    owner: () => ({ kind: 'draft', key: pictureDraftKey }),
    background: true
  })
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const [error, setError] = useState<string | null>(null)
  const { picture, intro } = presentation ?? {}
  const change = (next: BotTeamPresentation): void =>
    onChange(next.picture || next.intro ? next : undefined)
  const setPicture = (next?: BotTeamPicture): void => {
    change({ picture: next, intro })
    setError(null)
  }
  const applySource = useLatestHandler((copied: BotTeamPresentation) => {
    change({ picture: copied.picture, intro: intro ?? copied.intro })
  })
  const capture = async (): Promise<void> => {
    if (!source || busy) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      const copied = await callBotRpc<BotTeamPresentation>(
        local,
        'bots.teams.presets.capturePresentation',
        source
      )
      if (active.current) {
        applySource(copied)
      }
    } catch (cause) {
      if (active.current) {
        setError(cause instanceof Error ? cause.message : String(cause))
      }
    }
    if (active.current) {
      setBusy(false)
    }
  }
  const mascot = picture?.kind === 'mascot' ? picture : undefined
  const index = mascot ? PICKABLE_BOT_MASCOT_IDS.indexOf(mascot.id) : 0
  const custom =
    picture?.kind === 'image'
      ? {
          src: `data:image/png;base64,${picture.png}`,
          fallback: '',
          after: -1,
          description: t('bots.new.pictureUpload', 'Your image')
        }
      : null
  const setMascot = (update: Partial<Extract<BotTeamPicture, { kind: 'mascot' }>>): void => {
    setPicture({ kind: 'mascot', id: PICKABLE_BOT_MASCOT_IDS[0], ...mascot, ...update })
  }
  return (
    <details className="rounded-md border px-3 py-2">
      <summary className="cursor-pointer text-sm">
        {t('bots.teams.presentation', 'Picture and introduction')}
      </summary>
      <div className="mt-3 grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {picture ? <BotTeamPicturePreview picture={picture} /> : null}
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" disabled={busy}>
                {t('bots.teams.choosePicture', 'Choose team picture')}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80" align="start">
              <BotPicturePicker
                value={custom ? { kind: 'custom' } : { kind: 'mascot', index: Math.max(0, index) }}
                custom={custom}
                generate={generate}
                onChange={(next) => {
                  if (next.kind === 'mascot') {
                    setMascot({ id: PICKABLE_BOT_MASCOT_IDS[next.index] })
                  }
                }}
                onUpload={(png) => {
                  const parsed = BotTeamPictureSchema.safeParse({ kind: 'image', png })
                  if (parsed.success) {
                    setPicture(parsed.data)
                  } else {
                    setError(
                      t(
                        'bots.teams.pictureTooLarge',
                        'Choose a smaller team picture (384 KB maximum).'
                      )
                    )
                  }
                }}
                color={mascot?.color ?? null}
                onColorChange={(color) => setMascot({ color: color ?? undefined })}
                outfit={wornBotOutfit(mascot?.outfit)}
                onOutfitChange={(outfit) => setMascot({ outfit: outfit ?? undefined })}
                footer={
                  custom || mascot
                    ? undefined
                    : () => (
                        <Button
                          className="mt-2"
                          size="sm"
                          variant="outline"
                          onClick={() => setMascot({})}
                        >
                          {t('bots.teams.useShownPicture', 'Use this mascot')}
                        </Button>
                      )
                }
              />
            </PopoverContent>
          </Popover>
          {picture ? (
            <Button variant="ghost" size="sm" onClick={() => setPicture()} disabled={busy}>
              {t('bots.teams.resetPicture', 'Use default picture')}
            </Button>
          ) : null}
          {source ? (
            <Button variant="outline" size="sm" onClick={() => void capture()} disabled={busy}>
              {t('bots.teams.copySourcePicture', 'Copy source picture and introduction')}
            </Button>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {botTeamErrorText(error, t)}
          </p>
        ) : null}
        <div className="grid gap-1">
          <Label htmlFor={id}>{t('bots.teams.intro', 'Introduction note')}</Label>
          <Textarea
            id={id}
            value={intro ?? ''}
            maxLength={BOT_TEAM_INTRO_MAX_LENGTH}
            rows={2}
            onChange={(event) => change({ picture, intro: event.target.value })}
          />
          <p className="text-xs text-muted-foreground">
            {t('bots.teams.introHint', 'Shown in the new Bot’s Activity panel.')}
          </p>
        </div>
      </div>
    </details>
  )
}
