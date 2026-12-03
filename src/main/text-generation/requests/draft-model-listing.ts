import type {
  DraftAgent,
  DraftModelListing
} from '../../../shared/text-generation/draft-generation'
import { discoverCommitMessageModelsLocal } from '../commit-message-text-generation'

export async function listDraftModels(
  agent: DraftAgent,
  env: NodeJS.ProcessEnv | undefined
): Promise<DraftModelListing | null> {
  const result = await discoverCommitMessageModelsLocal(agent, env)
  return result.success
    ? { models: result.models, confirmed: result.catalogOrigin === 'probe' }
    : null
}
