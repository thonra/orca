import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { openBotGroup } from '@/lib/bot-group-catalog'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { botErrorText } from './bot-presentation'

/** Opens a group just made. It exists now, so a failed open is a toast with Retry: pressing
 *  Create again would make a second group. */
export function openCreatedGroup(group: BotGroup): void {
  void openBotGroup(group).catch((error: unknown) =>
    toast.error(
      translate('bots.groups.createdNotOpened', 'Created “{{name}}”, but couldn’t open it.', {
        name: group.name
      }),
      {
        id: `bot-group-open:${group.id}`,
        description: botErrorText(error),
        // Time to read which computer and reach Retry.
        duration: 10000,
        action: {
          label: translate('bots.groups.retryOpen', 'Retry'),
          onClick: () => openCreatedGroup(group)
        }
      }
    )
  )
}
