import type { WorkspaceAttachment } from '../../../../../shared/worktree/types'
import type { WorkspaceAttachmentMutation } from '../../../../../shared/workspace-attachments/workspace-attachment-mutation'
import {
  WORKTREE_LINKED_ITEMS_RUNTIME_CAPABILITY,
  WORKTREE_LINKED_ITEMS_DELTA_RUNTIME_CAPABILITY
} from '../../../../../shared/workspace-attachments/workspace-attachment-capabilities'
import { getRemoteRuntimeStatus } from '../../runtime/client/web-runtime-calls'
import {
  requireActiveEnvironment,
  assertActiveEnvironment
} from '../../runtime/client/web-runtime-session'
import { translate } from '@/i18n/i18n'

export async function assertAttachmentWriteSupported(
  updates: { linkedItems?: WorkspaceAttachment[] } & WorkspaceAttachmentMutation
): Promise<void> {
  const environmentId = requireActiveEnvironment().id
  const status = await getRemoteRuntimeStatus()
  assertActiveEnvironment(environmentId)
  if (
    !status.capabilities?.includes(WORKTREE_LINKED_ITEMS_RUNTIME_CAPABILITY) ||
    (updates.linkedItemsBase !== undefined &&
      !status.capabilities?.includes(WORKTREE_LINKED_ITEMS_DELTA_RUNTIME_CAPABILITY))
  ) {
    throw new Error(
      translate(
        'workspace.attachments.updateRuntimeSafely',
        'Update the remote runtime to safely change workspace links'
      )
    )
  }
}
