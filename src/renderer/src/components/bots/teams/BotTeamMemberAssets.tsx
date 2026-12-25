// @protected-copy scope=file
import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { callBotRpc } from '@/lib/bot-hosts'
import { useLatestHandler } from '@/lib/use-latest-handler'
import type { BotAgent } from '../../../../../shared/bot-types'
import type {
  BotTeamAssets,
  BotTeamAssetSource,
  BotTeamAssetSourceCatalog
} from '../../../../../shared/bots/bot-team-assets'
import { SMART_BOT_SKILL_LIMIT, smartSkillKey } from '../../../../../shared/bots/bot-smart-skills'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { useSmartSkillCatalog } from '../use-smart-skill-catalog'
import { botTeamErrorText } from './bot-team-credential-copy'

const local = { hostId: LOCAL_EXECUTION_HOST_ID } as const

export function BotTeamMemberAssets({
  agent,
  replyOnly,
  assets,
  source,
  deploying,
  install,
  onInstall,
  onChange
}: {
  agent?: BotAgent
  replyOnly: boolean
  assets?: BotTeamAssets
  source?: BotTeamAssetSource
  deploying: boolean
  install: boolean
  onInstall: (install: boolean) => void
  onChange: (assets: BotTeamAssets | undefined) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [captureBusy, setCaptureBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fromSource, setFromSource] = useState<BotTeamAssetSourceCatalog | null>()
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const supported = !replyOnly && (agent === 'codex' || agent === 'claude')
  const { catalog, refresh } = useSmartSkillCatalog(LOCAL_EXECUTION_HOST_ID, open && supported)
  const groupId = source?.groupId
  const revision = source?.revision
  const memberIndex = source?.memberIndex
  useEffect(() => {
    if (!open || !groupId || revision === undefined || memberIndex === undefined) {
      return
    }
    let visible = true
    void callBotRpc<BotTeamAssetSourceCatalog>(local, 'bots.teams.presets.assetSources', {
      groupId,
      revision,
      memberIndex
    }).then(
      (catalog) => {
        if (visible) {
          setFromSource(catalog)
        }
      },
      () => {
        if (visible) {
          setFromSource(null)
        }
      }
    )
    return () => {
      visible = false
    }
  }, [open, groupId, revision, memberIndex])

  const skills = assets?.skills ?? []
  const starter = assets?.starter ?? []
  const catalogChoices = supported
    ? (catalog?.entries ?? []).filter((entry) =>
        entry.agents.some((provider) => provider === agent)
      )
    : []
  const freshChoices = catalogChoices.filter(
    (entry) => !skills.some(({ name }) => name.toLowerCase() === entry.name.toLowerCase())
  )
  const ownedSkills = supported
    ? (fromSource?.skills ?? []).filter(
        ({ name }) => !skills.some((skill) => skill.name.toLowerCase() === name.toLowerCase())
      )
    : []
  const starterChoices = (fromSource?.starter ?? []).filter(
    (name) => !starter.some(({ path }) => path.toLowerCase() === name.toLowerCase())
  )
  const setAssets = (next: BotTeamAssets): void =>
    onChange(next.skills?.length || next.starter?.length ? next : undefined)
  const addCaptured = useLatestHandler((added: BotTeamAssets) => {
    setAssets({
      skills: [...skills, ...(added.skills ?? [])],
      starter: [...starter, ...(added.starter ?? [])]
    })
  })

  const capture = async (kind: 'skill' | 'starter', name: string): Promise<void> => {
    if (!source) {
      return
    }
    setCaptureBusy(true)
    setError(null)
    try {
      const added = await callBotRpc<BotTeamAssets>(local, 'bots.teams.presets.captureAsset', {
        ...source,
        kind,
        name
      })
      if (active.current) {
        addCaptured(added)
      }
    } catch (cause) {
      if (active.current) {
        setError(cause instanceof Error ? cause.message : String(cause))
      }
    }
    if (active.current) {
      setCaptureBusy(false)
    }
  }

  const installNeeded = deploying && skills.some(({ kind }) => kind === 'bundled')
  const canAddSkill = !captureBusy && skills.length < SMART_BOT_SKILL_LIMIT
  return (
    <details
      className="rounded-md border px-3 py-2"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm">
        {t('bots.teams.assetsTitle', 'Skills and starter documents')}
      </summary>
      <div className="mt-3 grid gap-3">
        {!supported ? (
          <p className="text-xs text-muted-foreground">
            {t(
              'bots.teams.assetsUnsupported',
              'Skill selection requires a supported Agent with tools.'
            )}
          </p>
        ) : null}
        {skills.length || starter.length ? (
          <ul className="grid gap-1">
            {skills.map((skill) => {
              const installed =
                skill.kind === 'catalog'
                  ? catalogChoices.find(
                      (entry) =>
                        smartSkillKey(entry.ref) === smartSkillKey(skill.ref) &&
                        entry.name === skill.name
                    )
                  : undefined
              return (
                <li key={skill.name} className="flex items-start justify-between gap-2">
                  <div className="min-w-0 break-words text-sm">
                    {skill.name}
                    <p className="text-xs text-muted-foreground">
                      {skill.kind === 'bundled'
                        ? t('bots.teams.assetsBundled', 'Included Skill files')
                        : (installed?.sourceLabel ?? skill.source)}
                      {skill.kind === 'catalog' && (catalog || !supported) && !installed
                        ? ` · ${t('bots.teams.assetsMissing', 'Unavailable here. Replace or remove it to skip.')}`
                        : ''}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={captureBusy}
                    onClick={() =>
                      setAssets({ ...assets, skills: skills.filter((entry) => entry !== skill) })
                    }
                  >
                    {t('bots.teams.assetsRemove', 'Remove {{name}}', { name: skill.name })}
                  </Button>
                </li>
              )
            })}
            {starter.map((file) => (
              <li key={file.path} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 break-words">{file.path}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={captureBusy}
                  onClick={() =>
                    setAssets({ ...assets, starter: starter.filter((entry) => entry !== file) })
                  }
                >
                  {t('bots.teams.assetsRemove', 'Remove {{name}}', { name: file.path })}
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        {supported ? (
          <div className="grid gap-1">
            <Label htmlFor={`${id}-catalog`}>
              {t('bots.teams.assetsLinkSkill', 'Link installed Skill')}
            </Label>
            <Select
              value=""
              disabled={!canAddSkill || !freshChoices.length}
              onValueChange={(value) => {
                const skill = freshChoices.find(({ ref }) => smartSkillKey(ref) === value)
                if (skill) {
                  setAssets({
                    ...assets,
                    skills: [
                      ...skills,
                      {
                        kind: 'catalog',
                        ref: skill.ref,
                        name: skill.name,
                        source: skill.sourceLabel
                      }
                    ]
                  })
                }
              }}
            >
              <SelectTrigger id={`${id}-catalog`}>
                <SelectValue
                  placeholder={t('bots.teams.assetsChooseSkill', 'Choose an installed Skill')}
                />
              </SelectTrigger>
              <SelectContent>
                {freshChoices.map((entry) => (
                  <SelectItem key={smartSkillKey(entry.ref)} value={smartSkillKey(entry.ref)}>
                    {entry.name} · {entry.sourceLabel}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button className="justify-self-start" variant="ghost" size="sm" onClick={refresh}>
              {t('bots.teams.assetsRefresh', 'Refresh installed Skills')}
            </Button>
          </div>
        ) : null}
        {source && fromSource === null ? (
          <p className="text-xs text-muted-foreground">
            {t(
              'bots.teams.assetsSourceUnavailable',
              'The source files are unavailable. Reopen the snapshot to try again.'
            )}
          </p>
        ) : null}
        {ownedSkills.length ? (
          <div className="grid gap-1">
            <Label htmlFor={`${id}-owned`}>
              {t('bots.teams.assetsCopySkill', 'Include a source Bot Skill')}
            </Label>
            <Select
              value=""
              disabled={!canAddSkill}
              onValueChange={(name) => void capture('skill', name)}
            >
              <SelectTrigger id={`${id}-owned`}>
                <SelectValue
                  placeholder={t('bots.teams.assetsChooseSourceSkill', 'Choose a source Skill')}
                />
              </SelectTrigger>
              <SelectContent>
                {ownedSkills.map(({ name }) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {starterChoices.length ? (
          <div className="grid gap-1">
            <Label htmlFor={`${id}-starter`}>
              {t('bots.teams.assetsCopyStarter', 'Include a starter document')}
            </Label>
            <Select
              value=""
              disabled={captureBusy || starter.length >= 8}
              onValueChange={(name) => void capture('starter', name)}
            >
              <SelectTrigger id={`${id}-starter`}>
                <SelectValue
                  placeholder={t('bots.teams.assetsChooseDocument', 'Choose a source document')}
                />
              </SelectTrigger>
              <SelectContent>
                {starterChoices.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {installNeeded ? (
          <div className="flex items-start gap-2">
            <Checkbox
              id={`${id}-install`}
              checked={install}
              onCheckedChange={(value) => onInstall(value === true)}
            />
            <Label htmlFor={`${id}-install`}>
              {t(
                'bots.teams.assetsApproveInstall',
                'Install the included Skills in this Bot’s home'
              )}
            </Label>
          </div>
        ) : null}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {botTeamErrorText(error, t)}
          </p>
        )}
      </div>
    </details>
  )
}
