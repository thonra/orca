import { wornBotOutfit } from '../../../../../shared/bots/bot-avatar-outfit'
import type { BotTeamPicture } from '../../../../../shared/bots/bot-team-presentation'
import { BotAvatarTile } from '../avatars/BotAvatar'
import { useBotMascotLayers } from '../avatars/bot-mascot-look'

export function BotTeamPicturePreview({ picture }: { picture: BotTeamPicture }): React.JSX.Element {
  const mascot = picture.kind === 'mascot' ? picture : undefined
  const look = useBotMascotLayers(
    mascot?.id ?? null,
    mascot?.color ?? null,
    wornBotOutfit(mascot?.outfit)
  )
  return (
    <BotAvatarTile
      src={picture.kind === 'image' ? `data:image/png;base64,${picture.png}` : (look?.src ?? null)}
      outfit={look?.outfit}
      fallback=""
    />
  )
}
