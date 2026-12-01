import { join } from 'node:path'
import { spawnProcess } from '@orca/process-host'
import { waitForRecipeJson } from './serve-recipe-json'

export const LAMBDA_RECIPE_OWNER_ENV = 'ORCA_LAMBDA_RECIPE_OWNER'

export function startLambdaRecipeOwner(
  executable: string,
  appRoot: string,
  userDataPath: string,
  cwd: string
): Promise<number> {
  const owner = spawnProcess({
    program: executable,
    args: [join(appRoot, 'out', 'cli', 'index.js'), ...process.argv.slice(2)],
    cwd,
    detached: true,
    env: {
      ...process.env,
      ORCA_USER_DATA_PATH: userDataPath,
      ELECTRON_RUN_AS_NODE: '1',
      [LAMBDA_RECIPE_OWNER_ENV]: 'starting'
    },
    stdio: ['ignore', 'pipe', 'inherit']
  })
  return waitForRecipeJson(owner)
}
