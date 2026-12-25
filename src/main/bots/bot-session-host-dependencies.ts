import type { StructuredAgentSessionRuntimeDeps } from '../runtime/agent-session/installation/structured-agent-session-runtime-contract'
export type BotSessionHostDependencies = Required<
  Pick<
    StructuredAgentSessionRuntimeDeps,
    | 'resolveSessionInstructions'
    | 'resolveSessionEnv'
    | 'resolveSessionToolServers'
    | 'launchTools'
    | 'resolveSessionLinkedSkills'
    | 'resolveSessionOwnSkills'
    | 'prepareSessionLinkedSkills'
    | 'reportSessionLinkedSkills'
    | 'prepareSessionLaunch'
    | 'onProviderSwitched'
    | 'onContextCleared'
    | 'resolveDefaultTargetSelection'
    | 'configuredPermissionMode'
    | 'turnContext'
    | 'readOnlySession'
    | 'recordReadOnlyMode'
    | 'quietTurnEnd'
    | 'isBotHome'
  >
>
