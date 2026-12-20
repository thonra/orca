import type { Store } from '../../persistence/loading-store/store'
export type RuntimeBotStore = {
  getBots?: Store['getBots']
  assertBotProfileWritable?: Store['assertBotProfileWritable']
  getDurablePresetTeamBots?: Store['getDurablePresetTeamBots']
  assertPresetTeamRevision?: Store['assertPresetTeamRevision']
  discardUncommittedPresetTeamBots?: Store['discardUncommittedPresetTeamBots']
  getBotTeamPresets?: Store['getBotTeamPresets']
  saveBotTeamPresets?: Store['saveBotTeamPresets']
  getBotsIncludingPending?: Store['getBotsIncludingPending']
  saveBot?: Store['saveBot']
  removeBot?: Store['removeBot']
  getBotOfferRow?: Store['getBotOfferRow']
  saveBotOfferRow?: Store['saveBotOfferRow']
  saveBotOfferDraft?: Store['saveBotOfferDraft']
}
