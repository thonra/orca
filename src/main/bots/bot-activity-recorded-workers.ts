import {
  BOT_ACTIVITY_COMPLETED_LIMIT,
  type BotRecordedWorker
} from '../../shared/bots/bot-activity-model'
import { orchestrationReader } from '../runtime/orchestration/db/reader-worker/orchestration-reader-client'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { BotWorkerCreators } from './bot-activity-host'

export async function readRecordedBotWorkers(
  runtime: OrcaRuntimeService,
  creators: BotWorkerCreators
): Promise<BotRecordedWorker[]> {
  const created = await orchestrationReader().read(
    runtime.getOrchestrationDb(),
    'dispatchesCreatedByAny',
    { creators, recentLimit: BOT_ACTIVITY_COMPLETED_LIMIT }
  )
  const creatorById = new Map(created.map((dispatch) => [dispatch.id, dispatch]))
  const { readDispatchWorkers } =
    await import('../runtime/rpc/methods/orchestration/worker/session-workers-method')
  const workers = await readDispatchWorkers(
    runtime,
    created.map((dispatch) => dispatch.id),
    { lostTerminalsEnded: true }
  )
  return workers.flatMap((worker) => {
    const dispatch = creatorById.get(worker.dispatchId)
    return dispatch
      ? [
          {
            worker,
            creatorSessionId: dispatch.creatorOrcaSessionId,
            creatorPaneKey: dispatch.creatorPaneKey
          }
        ]
      : []
  })
}
