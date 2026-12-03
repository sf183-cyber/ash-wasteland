import type { CharacterId } from '../types';
import warriorArtwork from '../assets/ash-heroes.webp';
import swordsmanArtwork from '../assets/heroes-longsword.webp';
import assassinArtwork from '../assets/heroes-daggers.webp';
import castingArtwork from '../assets/heroes-casting.webp';

export type HeroFrame = 'idle' | 'windup' | 'follow-through' | 'charge' | 'release' | 'parry';

const cells = {
  ironclad: [0, 0],
  silent: [1, 0],
  defect: [0, 1],
  watcher: [1, 1],
} satisfies Record<CharacterId, [column: number, row: number]>;

interface PixelCharacterProps {
  type: CharacterId;
  size?: number;
  isAttacking?: boolean;
  frame?: HeroFrame;
}

function heroFrame(type: CharacterId, frame: HeroFrame): [art: string, column: number, row: number] {
  if (type === 'ironclad') {
    if (frame === 'windup') return [swordsmanArtwork, 1, 0];
    if (frame === 'follow-through') return [swordsmanArtwork, 0, 1];
    if (frame === 'parry') return [swordsmanArtwork, 1, 1];
    return [swordsmanArtwork, 0, 0];
  }
  if (type === 'silent' && (frame === 'windup' || frame === 'follow-through')) {
    return [assassinArtwork, Number(frame === 'follow-through'), 1];
  }
  if (frame === 'charge' || frame === 'release') {
    return [castingArtwork, Number(frame === 'release'), type === 'watcher' ? 0 : 1];
  }
  return [warriorArtwork, ...cells[type]];
}

export function PixelCharacter({ type, size = 120, isAttacking, frame = 'idle' }: PixelCharacterProps) {
  const [art, column, row] = heroFrame(type, frame);
  const idle = frame === 'idle';

  return (
    <div
      className={idle ? 'relative' : 'ash-hero-pose'}
      data-hero-sprite={idle ? type : undefined}
      data-hero-pose={idle ? undefined : frame}
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        backgroundImage: 'url(' + art + ')',
        backgroundSize: size * 2 + 'px ' + size * 2 + 'px',
        backgroundPosition: -column * size + 'px ' + -row * size + 'px',
        backgroundRepeat: 'no-repeat',
      }}
    >
      {isAttacking && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ animation: 'attack-flash 0.3s ease-out' }}
        >
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-20 h-20 rounded-full bg-ember/30 blur-xl" />
        </div>
      )}
    </div>
  );
}
