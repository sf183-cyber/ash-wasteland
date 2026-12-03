import type { CardDef, CardInstance } from '../types';

export const CARD_TYPES = { attack: '攻击', skill: '技能', power: '能力', status: '状态', curse: '诅咒' } as const;
export const CARD_RARITIES = { basic: '基础', common: '普通', uncommon: '罕见', rare: '稀有', special: '特殊' } as const;

export const CARD_PALETTES = {
  ironclad: '#dc8969', silent: '#a5bd83', defect: '#86c2cc', watcher: '#c7a0d5',
  colorless: '#dbc291', special: '#e2ac79', status: '#a4b4bd', curse: '#c18aa1',
} satisfies Record<CardDef['character'], string>;

function hashId(id: string) {
  let value = 2166136261;
  for (let index = 0; index < id.length; index++) value = Math.imul(value ^ id.charCodeAt(index), 16777619);
  return value >>> 0;
}

type LegacyAtlas = 'ferrous' | 'arcane' | 'relics';
type CharacterAtlas = 'ironclad' | 'silent' | 'defect' | 'watcher';
type DedicatedAtlas = CharacterAtlas | `${CharacterAtlas}-veteran`;
type Painting<T> = readonly [T, number];

export const CARD_ART_FILES = {
  ferrous: 'cards-ferrous.webp',
  arcane: 'cards-arcane.webp',
  relics: 'cards-relics.webp',
} satisfies Record<LegacyAtlas, string>;

export const CARD_PAINTINGS = {
  ironclad: [
    'strike_r', 'defend_r', 'anger', 'twin_strike',
    'pommel_strike', 'sword_boomerang', 'whirlwind', 'searing_blow',
    'cleave', 'uppercut', 'hemokinesis', 'sever_soul',
    'armaments', 'shrug_it_off', 'fire_breathing', 'carnage',
  ],
  silent: [
    'strike_g', 'defend_g', 'dagger_throw', 'deadly_poison',
    'blade_dance', 'poisoned_stab', 'survivor', 'dash',
    'noxious_fumes', 'envenom', 'catalyst', 'glass_knife',
    'escape_plan', 'quick_slash', 'bane', 'dagger_spray',
  ],
  defect: [
    'strike_defect', 'defend_defect', 'ball_lightning', 'beam_cell',
    'cold_snap', 'zap', 'darkness', 'fusion',
    'barrage', 'hyperbeam', 'storm', 'glacier',
    'dualcast', 'claw', 'steam_barrier', 'core_surge',
  ],
  watcher: [
    'strike_w', 'defend_w', 'indignation', 'vigilance',
    'consecrate', 'reach_heaven', 'flying_sleeves', 'pray',
    'cut_through_fate', 'wheel_kick', 'empty_fist', 'flurry_of_blows',
    'carve_reality', 'eruption', 'brilliance', 'battle_hymn',
  ],
  'ironclad-veteran': [
    'headbutt', 'heavy_blade', 'rupture', 'dark_embrace',
    'battle_trance', 'flame_barrier', 'infernal_blade', 'warcry',
    'second_wind', 'immolate', 'ghostly_armor', 'power_through',
    'barricade', 'demon_form', 'true_grit', 'reaper',
  ],
  'silent-veteran': [
    'shiv', 'backflip', 'bouncing_flask', 'caltrops',
    'after_image', 'crippling_cloud', 'well_laid_plans', 'wraith_form',
    'accuracy', 'skewer', 'leg_sweep', 'phantasmal_killer',
    'neutralize', 'alchemize', 'endless_agony', 'predator',
  ],
  'defect-veteran': [
    'charge_battery', 'hologram', 'capacitor', 'defragment',
    'reinforced_body', 'sweeping_beam', 'electrodynamics', 'force_field',
    'chill', 'melter', 'meteor_strike', 'boot_sequence',
    'fission', 'creative_ai', 'echo_form', 'rainbow',
  ],
  'watcher-veteran': [
    'inner_peace', 'sands_of_time', 'protect', 'conclude',
    'third_eye', 'sash_whip', 'spirit_shield', 'deva_form',
    'vault', 'worship', 'like_water', 'study',
    'smite', 'ragnarok', 'conjure_blade', 'devotion',
  ],
} satisfies Record<DedicatedAtlas, readonly string[]>;

const dedicated = new Map<string, Painting<DedicatedAtlas>>(
  (Object.keys(CARD_PAINTINGS) as (keyof typeof CARD_PAINTINGS)[]).flatMap(atlas =>
    CARD_PAINTINGS[atlas].map((id, tile) => [id, [atlas, tile]]),
  ),
);

function paintingFor(card: CardDef, choice: number): Painting<LegacyAtlas> {
  if (card.id === 'bash') return ['ferrous', 1];
  const e = card.effects;
  const title = card.id;
  if (card.type === 'curse') return ['relics', [5, 6, 11, 13, 14, 15][choice % 6]];
  if (card.type === 'status') return ['relics', [4, 7, 9, 10, 13][choice % 5]];
  if (e.channelDark || /dark|doom/.test(title) && card.character === 'defect') return ['arcane', 2];
  if (e.channelPlasma || /fusion|plasma/.test(title)) return ['arcane', 3];
  if (e.channelFrost || /cold|frost|blizzard|glacier|chill/.test(title)) return ['arcane', 1];
  if (e.channelLightning || e.evoke || /electro|storm|zap|lightning/.test(title)) return ['arcane', choice % 2 ? 0 : 15];
  if (e.poison || /poison|venom|fumes|catalyst/.test(title)) return ['ferrous', 10];
  if (e.enterStance || /stance|wrath|divin|mental|calm|tantrum/.test(title)) {
    if (e.enterStance === 'wrath') return ['arcane', 7];
    if (e.enterStance === 'calm') return ['arcane', 8];
    return ['arcane', [5, 6, 9, 10, 12, 13, 14][choice % 7]];
  }
  if (e.heal || e.maxHpGain) return ['relics', choice % 2 ? 2 : 8];
  if (/gold|money|hand_of_greed/.test(title)) return ['relics', choice % 2 ? 1 : 12];
  if (card.character === 'special' || card.character === 'colorless') {
    return ['relics', [0, 1, 2, 3, 7, 8, 9, 12, 15][choice % 9]];
  }
  if (e.discard || e.discardAndDraw || e.draw || card.keywords?.exhaust) {
    return ['ferrous', [6, 7, 11, 12, 15][choice % 5]];
  }
  if (e.block) return ['ferrous', [2, 3, 4, 7][choice % 4]];
  if (card.character === 'defect') return ['arcane', [0, 1, 4, 15][choice % 4]];
  if (card.character === 'watcher') return ['arcane', [5, 6, 9, 10, 11, 13, 14][choice % 7]];
  return card.character === 'silent'
    ? ['ferrous', [8, 9, 11, 13, 14, 15][choice % 6]]
    : ['ferrous', [0, 1, 2, 5, 7, 13, 14][choice % 7]];
}

export function getCardArtwork(card: CardDef) {
  const bespoke = dedicated.get(card.id);
  if (bespoke) {
    const [atlas, tile] = bespoke;
    return { atlas, tile, horizon: 0, accentPosition: 50, tone: 0, mirrored: false, dedicated: true as const, signature: atlas + '/' + tile };
  }
  const hash = hashId(card.id);
  const [atlas, tile] = paintingFor(card, hash >>> 16);
  const horizon = ((hash >>> 6) % 17) - 8;
  const accentPosition = hash % 91 + 5;
  const tone = ((hash >>> 14) % 17) - 8;
  return {
    atlas,
    tile,
    horizon,
    accentPosition,
    tone,
    mirrored: (hash & 256) !== 0,
    dedicated: false as const,
    signature: [atlas, tile, horizon, accentPosition, tone, hash & 256].join('/'),
  };
}

export function getCardPresentation(card: CardDef | CardInstance, overrideUpgrade?: boolean) {
  const upgraded = overrideUpgrade ?? ('upgraded' in card && card.upgraded);
  return {
    upgraded,
    description: upgraded ? card.upgradedDescription ?? card.description : card.description,
    cost: upgraded ? card.costOverrideOnUpgrade ?? card.cost : card.cost,
    keywords: upgraded ? { ...card.keywords, ...card.upgradedKeywords } : card.keywords,
  };
}
