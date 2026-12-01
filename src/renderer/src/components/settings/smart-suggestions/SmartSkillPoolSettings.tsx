import { useId, useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { useSmartSkillCatalog } from '../../bots/use-smart-skill-catalog'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import {
  SMART_SKILL_POOL_LIMIT,
  smartSkillKey,
  type SmartSkillPoolEntry
} from '../../../../../shared/bots/bot-smart-skills'
import { SettingsGroup } from '../section-layout/SettingsGroup'

const EMPTY_POOL: SmartSkillPoolEntry[] = []

export function SmartSkillPoolSettings() {
  const t = useTranslate()
  const hostLabel = useId()
  const pool = useAppStore((state) => state.settings?.smartSkillPool ?? EMPTY_POOL)
  const environments = useAppStore((state) => state.runtimeEnvironments)
  const [hostId, setHostId] = useState<ExecutionHostId>(LOCAL_EXECUTION_HOST_ID)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const { catalog, supported, refresh } = useSmartSkillCatalog(hostId, true)
  const hostOptions: { hostId: ExecutionHostId; name: string }[] = [
    {
      hostId: LOCAL_EXECUTION_HOST_ID,
      name: t('settings.smartSuggestions.thisComputer', 'This computer')
    },
    ...environments.map(({ id, name }) => ({ hostId: toRuntimeExecutionHostId(id), name }))
  ]
  const needle = query.trim().toLowerCase()
  const matches = catalog?.entries.filter(({ name, description, sourceLabel }) =>
    [name, description, sourceLabel].some((text) => text.toLowerCase().includes(needle))
  )
  const byRef = new Map(catalog?.entries.map((entry) => [smartSkillKey(entry.ref), entry]))
  const selected = new Set(pool.map(({ ref }) => smartSkillKey(ref)))
  const save = (entry: SmartSkillPoolEntry, enabled: boolean) => {
    const key = smartSkillKey(entry.ref)
    const next = pool.filter(({ ref }) => smartSkillKey(ref) !== key)
    if (enabled) {
      next.push(entry)
    }
    setBusy(true)
    setFailed(false)
    void useAppStore
      .getState()
      .updateSettingsOrThrow({ smartSkillPool: next })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false))
  }

  return (
    <SettingsGroup
      title={t('settings.smartSuggestions.skills', 'Bot skill pool')}
      description={t(
        'settings.smartSuggestions.skillsDescription',
        'Skills Smart may suggest for a new Bot.'
      )}
    >
      <div data-settings-row="" className="space-y-2 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Label id={hostLabel}>{t('settings.smartSuggestions.computer', 'Computer')}</Label>
          <Select
            value={hostId}
            onValueChange={(id) => {
              const host = hostOptions.find((option) => option.hostId === id)
              if (host) {
                setHostId(host.hostId)
              }
            }}
          >
            <SelectTrigger aria-labelledby={hostLabel}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {hostOptions.map(({ hostId, name }) => (
                <SelectItem key={hostId} value={hostId}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t('settings.smartSuggestions.refresh', 'Refresh skills')}
            onClick={refresh}
            disabled={!supported || catalog === undefined}
          >
            <RefreshCw aria-hidden />
          </Button>
        </div>
        <Input
          aria-label={t('settings.smartSuggestions.searchSkills', 'Search skills')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {!supported || !matches?.length ? (
          <p role="status" className="text-xs text-muted-foreground">
            {!supported
              ? t(
                  'settings.smartSuggestions.skillsUnsupported',
                  'Skill suggestions require a newer Orca on this computer.'
                )
              : catalog === undefined
                ? t('settings.smartSuggestions.skillsLoading', 'Looking for skills…')
                : catalog === null
                  ? t(
                      'settings.smartSuggestions.skillsUnavailable',
                      'This computer’s skills are unavailable.'
                    )
                  : t('settings.smartSuggestions.noSkills', 'No matching skills.')}
          </p>
        ) : (
          <div className="max-h-64 overflow-y-auto scrollbar-sleek">
            {matches.map(({ ref, name, description, sourceLabel, agents }) => {
              const id = smartSkillKey(ref)
              const checked = selected.has(id)
              return (
                <div key={id} className="flex items-start gap-2 py-2">
                  <Checkbox
                    id={id}
                    checked={checked}
                    disabled={
                      busy ||
                      (!checked && (!agents.length || pool.length >= SMART_SKILL_POOL_LIMIT))
                    }
                    onCheckedChange={(next) =>
                      save({ ref, name, description, sourceLabel }, next === true)
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <Label htmlFor={id}>{name}</Label>
                    <div className="text-xs text-muted-foreground">{sourceLabel}</div>
                    {description && (
                      <div className="truncate text-xs text-muted-foreground" title={description}>
                        {description}
                      </div>
                    )}
                  </div>
                  {!agents.length && (
                    <span className="text-xs text-muted-foreground">
                      {t('settings.smartSuggestions.sourceUnsupported', 'Source unsupported')}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        )}
        {failed && (
          <p role="alert" className="text-xs text-destructive">
            {t('settings.smartSuggestions.poolSaveFailed', 'Couldn’t save the skill pool.')}
          </p>
        )}
      </div>
      {pool.map((entry) => {
        const id = smartSkillKey(entry.ref)
        const current = byRef.get(id)
        const stale = catalog?.ownerId === entry.ref.ownerId && !current
        return (
          <div
            key={id}
            data-settings-row=""
            className="flex items-center justify-between gap-2 py-2"
          >
            <div className="min-w-0">
              <div className="truncate text-sm">{entry.name}</div>
              <div className="text-xs text-muted-foreground">
                {entry.sourceLabel}
                {stale && ` · ${t('settings.smartSuggestions.skillStale', 'Unavailable')}`}
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('settings.smartSuggestions.removeSkill', 'Remove {{name}}', {
                name: entry.name
              })}
              disabled={busy}
              onClick={() => save(entry, false)}
            >
              <X aria-hidden />
            </Button>
          </div>
        )
      })}
    </SettingsGroup>
  )
}
