import type { CSSProperties } from 'react';
import type { CardDef, CardInstance } from '../types';
import { CARD_ART_FILES, CARD_PALETTES, CARD_RARITIES, CARD_TYPES, getCardArtwork, getCardPresentation, type CARD_PAINTINGS } from '../data/cardArt';
import ironclad from '../assets/cards-ironclad.webp';
import silent from '../assets/cards-silent.webp';
import defect from '../assets/cards-defect.webp';
import watcher from '../assets/cards-watcher.webp';
import ironcladVeteran from '../assets/cards-ironclad-veteran.webp';
import silentVeteran from '../assets/cards-silent-veteran.webp';
import defectVeteran from '../assets/cards-defect-veteran.webp';
import watcherVeteran from '../assets/cards-watcher-veteran.webp';

const atlasUrl = import.meta.env.BASE_URL + 'img/ash-visual/';
const dedicatedAtlases = {
  ironclad, silent, defect, watcher,
  'ironclad-veteran': ironcladVeteran, 'silent-veteran': silentVeteran,
  'defect-veteran': defectVeteran, 'watcher-veteran': watcherVeteran,
} satisfies Record<keyof typeof CARD_PAINTINGS, string>;
const rarityColors = { basic: '#746455', common: '#aa947b', uncommon: '#81bdc4', rare: '#e6b765', special: '#bc97d6' };

interface CardProps {
  card: CardDef | CardInstance;
  onClick?: () => void;
  disabled?: boolean;
  selected?: boolean;
  small?: boolean;
  detail?: boolean;
  upgraded?: boolean;
  cost?: number;
}

export function CardArtwork({ card, className = '' }: { card: CardDef; className?: string }) {
  const art = getCardArtwork(card);
  const url = art.dedicated ? dedicatedAtlases[art.atlas] : atlasUrl + CARD_ART_FILES[art.atlas];
  return (
    <div
      className={'ash-card-illustration ' + className}
      aria-hidden="true"
      data-artwork={art.signature}
      data-dedicated-art={art.dedicated || undefined}
      style={{
        '--card-paper': CARD_PALETTES[card.character],
        '--art-url': 'url(' + url + ')',
        '--art-x': (art.tile % 4) / 3 * 100 + '%',
        '--art-y': Math.floor(art.tile / 4) / 3 * 100 + '%',
        '--art-horizon': art.horizon + '%',
        '--art-glow': art.accentPosition + '%',
        '--art-hue': art.tone + 'deg',
        '--art-mirror': art.mirrored ? -1 : 1,
      } as CSSProperties}
    >
      <span />
    </div>
  );
}

export function Card({ card, onClick, disabled, selected, small, detail, upgraded: shownUpgrade, cost: shownCost }: CardProps) {
  const { description, upgraded, keywords, cost: printCost } = getCardPresentation(card, shownUpgrade);
  const cost = shownCost ?? printCost;
  return (
    <div
      className={'card-frame sts-card ash-card ' + (small ? 'sts-card-sm ' : '') + (detail ? 'ash-card-detail ' : '') + (disabled ? 'card-disabled ' : '') + (selected ? 'card-selected' : '')}
      data-card-id={card.id}
      data-card-type={card.type}
      data-card-rarity={card.rarity}
      data-card-upgraded={upgraded || undefined}
      title={description}
      onClick={disabled ? undefined : onClick}
      style={{ '--card-edge': rarityColors[card.rarity], '--card-paper': CARD_PALETTES[card.character] } as CSSProperties}
    >
      <div className="ash-card-heading">
        <span className="ash-card-cost" aria-label={(cost === -1 ? 'X' : cost) + ' 费'}>{cost === -1 ? 'X' : cost}</span>
        <div className="card-name">{card.name}{upgraded && <span className="card-upgraded-mark">+</span>}</div>
      </div>
      <CardArtwork card={card} />
      <div className="ash-card-meta">
        <span>{CARD_TYPES[card.type]}</span>
        <span>{CARD_RARITIES[card.rarity]}</span>
      </div>
      <div className="card-description">{description}</div>
      {(keywords?.innate || keywords?.ethereal || keywords?.retain || keywords?.exhaust || keywords?.unplayable) && (
        <div className="card-keywords">
          {keywords.innate && <span>固有</span>}
          {keywords.ethereal && <span>虚无</span>}
          {keywords.retain && <span>保留</span>}
          {keywords.exhaust && <span>消耗</span>}
          {keywords.unplayable && <span>无法打出</span>}
        </div>
      )}
    </div>
  );
}
