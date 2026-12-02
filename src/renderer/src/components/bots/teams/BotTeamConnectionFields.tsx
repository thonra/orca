// @protected-copy scope=file
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { BOT_TOOL_NAME_PATTERN } from '../../../../../shared/bot-tools'
import { BOT_PACKAGE_CONNECTORS } from '../../../../../shared/bots/bot-connector-kinds'
import { BOT_CONNECTOR_NAMES } from '../../../../../shared/bots/bot-templates'
import {
  BOT_TEAM_MCP_REQUIREMENT_LIMIT,
  type BotTeamConnectionRequirements
} from '../../../../../shared/bots/bot-team-connection-requirements'

export function BotTeamConnectionFields({
  value,
  mcpChoices,
  onMcpReviewed,
  onChange
}: {
  value?: BotTeamConnectionRequirements
  mcpChoices?: readonly string[]
  onMcpReviewed: () => void
  onChange: (requirements: BotTeamConnectionRequirements | undefined) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [newTool, setNewTool] = useState('')
  const connectors = value?.connectors ?? []
  const tools = value?.tools ?? []
  const canAddTool =
    BOT_TOOL_NAME_PATTERN.test(newTool) &&
    tools.length < BOT_TEAM_MCP_REQUIREMENT_LIMIT &&
    !tools.some((tool) => tool.toLowerCase() === newTool.toLowerCase())
  const patch = (next: BotTeamConnectionRequirements): void => {
    const merged = { ...value, ...next }
    onChange(
      merged.connectors?.length || merged.tools?.length || merged.reviewHostTools || merged.access
        ? merged
        : undefined
    )
  }
  return (
    <details className="rounded-md border px-3 py-2">
      <summary className="cursor-pointer text-sm">
        {t('bots.teams.connectionsTitle', 'Connections and access')}
      </summary>
      <div className="mt-3 grid gap-3">
        {mcpChoices ? (
          <fieldset className="grid min-w-0 gap-2 rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">
              {t('bots.teams.connectionsChooseMcp', 'Choose MCP names')}
            </legend>
            <p className="text-xs text-muted-foreground">
              {t(
                'bots.teams.connectionsMcpOverflow',
                'This Bot has {{count}} names. Choose up to {{limit}} to include before saving.',
                { count: mcpChoices.length, limit: BOT_TEAM_MCP_REQUIREMENT_LIMIT }
              )}
            </p>
            <div className="scrollbar-sleek grid max-h-48 gap-2 overflow-y-auto p-1">
              {mcpChoices.map((name, index) => {
                const input = `${id}-source-${index}`
                const selected = tools.find((entry) => entry.toLowerCase() === name.toLowerCase())
                return (
                  <div key={name} className="flex items-center gap-2">
                    <Checkbox
                      id={input}
                      checked={Boolean(selected)}
                      disabled={!selected && tools.length >= BOT_TEAM_MCP_REQUIREMENT_LIMIT}
                      onCheckedChange={(checked) =>
                        patch({
                          tools:
                            checked === true
                              ? [...tools, name]
                              : tools.filter((entry) => entry !== selected)
                        })
                      }
                    />
                    <Label htmlFor={input} variant="dialog-muted" className="min-w-0 break-all">
                      {name}
                    </Label>
                  </div>
                )
              })}
            </div>
            <div className="flex flex-wrap gap-2">
              {tools.length > 0 ? (
                <Button size="sm" variant="outline" onClick={onMcpReviewed}>
                  {t('bots.teams.connectionsConfirmMcp', 'Keep selected MCP names')}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  patch({ tools: undefined })
                  onMcpReviewed()
                }}
              >
                {t('bots.teams.connectionsSkipMcp', 'Skip source MCP names')}
              </Button>
            </div>
          </fieldset>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {t(
            'bots.teams.connectionsHint',
            'Set up accounts, tool access, and people on each new Bot.'
          )}
        </p>
        <div className="flex flex-wrap gap-3">
          {BOT_PACKAGE_CONNECTORS.map((kind) => (
            <div key={kind} className="flex items-center gap-2">
              <Checkbox
                id={`${id}-${kind}`}
                checked={connectors.includes(kind)}
                onCheckedChange={(checked) =>
                  patch({
                    connectors:
                      checked === true
                        ? [...connectors, kind]
                        : connectors.filter((connector) => connector !== kind),
                    ...(kind === 'slack' && checked !== true ? { slackReplies: undefined } : {})
                  })
                }
              />
              <Label htmlFor={`${id}-${kind}`} variant="dialog-muted">
                {BOT_CONNECTOR_NAMES[kind]}
              </Label>
            </div>
          ))}
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-mcp`}>
            {t('bots.teams.connectionsMcp', 'Required MCP server name')}
          </Label>
          <div className="flex items-center gap-2">
            <Input
              id={`${id}-mcp`}
              maxLength={64}
              value={newTool}
              onChange={(event) => setNewTool(event.target.value)}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={!canAddTool}
              onClick={() => {
                patch({ tools: [...tools, newTool] })
                setNewTool('')
              }}
            >
              {t('bots.teams.connectionsAddMcp', 'Add server')}
            </Button>
          </div>
          {tools.length ? (
            <ul className="grid gap-1">
              {tools.map((name) => (
                <li key={name} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 break-all">{name}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => patch({ tools: tools.filter((entry) => entry !== name) })}
                  >
                    {t('bots.teams.connectionsRemoveMcp', 'Remove {{name}}', { name })}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${id}-host-tools`}
              checked={value?.reviewHostTools === true}
              onCheckedChange={(checked) =>
                patch({ reviewHostTools: checked === true ? true : undefined })
              }
            />
            <Label htmlFor={`${id}-host-tools`} variant="dialog-muted">
              {t('bots.teams.connectionsReviewHostTools', 'Review tools from the target computer')}
            </Label>
          </div>
        </div>
        <div className="grid gap-1">
          <Label htmlFor={`${id}-ask`}>{t('bots.teams.connectionsAccess', 'Who can ask')}</Label>
          <Select
            value={value?.access ?? 'unset'}
            onValueChange={(selected) =>
              patch({
                access: selected === 'owner' || selected === 'choose-people' ? selected : undefined
              })
            }
          >
            <SelectTrigger id={`${id}-ask`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="unset">
                {t('bots.teams.connectionUseDefaults', 'Use Bot defaults')}
              </SelectItem>
              <SelectItem value="owner">
                {t('bots.teams.connectionsOwnerOnly', 'Owner only')}
              </SelectItem>
              <SelectItem value="choose-people">
                {t('bots.teams.connectionsChoosePeople', 'Choose people after connecting')}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        {connectors.includes('slack') ? (
          <div className="grid gap-1">
            <Label htmlFor={`${id}-slack-replies`}>
              {t('bots.teams.connectionsSlackReplies', 'Slack replies')}
            </Label>
            <Select
              value={value?.slackReplies ?? 'unset'}
              onValueChange={(selected) =>
                patch({
                  slackReplies: selected === 'mirror' || selected === 'orca' ? selected : undefined
                })
              }
            >
              <SelectTrigger id={`${id}-slack-replies`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="unset">
                  {t('bots.teams.connectionUseDefaults', 'Use Bot defaults')}
                </SelectItem>
                <SelectItem value="orca">
                  {t('bots.teams.connectionsOrcaOnly', 'Only in Orca')}
                </SelectItem>
                <SelectItem value="mirror">
                  {t('bots.teams.connectionsMirror', 'Review posting replies to Slack')}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </div>
    </details>
  )
}
