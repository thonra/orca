import type { OrchestrationDbConnection } from '../orchestration-db'
import { runBotGroupTransaction } from './bot-group-messages-db'

function deleteBotGroupPosts(
  conn: OrchestrationDbConnection,
  key: 'id' | 'group_id',
  value: string
): void {
  const posts = `SELECT id FROM bot_group_messages WHERE ${key} = ?`
  const operations = `SELECT operation_id FROM bot_group_operations WHERE message_id IN (${posts})`
  const pending = key === 'group_id' ? 'group_id = ?' : `operation_id IN (${operations})`
  runBotGroupTransaction.call(conn, () => {
    for (const statement of [
      `DELETE FROM bot_group_pending WHERE ${pending}`,
      `DELETE FROM bot_group_worker_operations WHERE operation_id IN (${operations})`,
      `DELETE FROM bot_group_peer_mail_operations WHERE operation_id IN (${operations})`,
      `DELETE FROM bot_group_operations WHERE message_id IN (${posts})`,
      `DELETE FROM bot_group_remote_asks WHERE message_id IN (${posts})`,
      `DELETE FROM bot_group_messages WHERE ${key} = ?`,
      ...(key === 'group_id'
        ? [
            'DELETE FROM bot_group_sidebar WHERE group_id = ?',
            'DELETE FROM bot_groups WHERE id = ?'
          ]
        : [])
    ]) {
      conn.db.prepare(statement).run(value)
    }
  })
}

export function deleteBotGroup(this: OrchestrationDbConnection, groupId: string): void {
  deleteBotGroupPosts(this, 'group_id', groupId)
}

export function discardPendingBotGroupAnswer(
  this: OrchestrationDbConnection,
  messageId: string
): void {
  deleteBotGroupPosts(this, 'id', messageId)
}
