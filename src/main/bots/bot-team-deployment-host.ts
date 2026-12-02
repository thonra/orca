import { randomBytes } from 'node:crypto'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

export type TeamDeploymentHost = { secret: Buffer; queue: Map<string, Promise<void>> }

const hosts = new WeakMap<OrcaRuntimeService, TeamDeploymentHost>()

export function teamDeploymentHost(runtime: OrcaRuntimeService): TeamDeploymentHost {
  let host = hosts.get(runtime)
  if (!host) {
    host = { secret: randomBytes(32), queue: new Map() }
    hosts.set(runtime, host)
  }
  return host
}
