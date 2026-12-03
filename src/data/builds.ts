import type { CharacterId } from '../types';

export const CHARACTER_BUILDS = {
  ironclad: [
    { name: '力量连击', cards: ['inflame', 'spot_weakness', 'heavy_blade', 'sword_boomerang', 'twin_strike'] },
    { name: '消耗与格挡', cards: ['true_grit', 'burning_pact', 'feel_no_pain', 'second_wind', 'body_slam', 'shrug_it_off'] },
  ],
  silent: [
    { name: '中毒叠加', cards: ['poisoned_stab', 'deadly_poison', 'bouncing_flask', 'catalyst', 'noxious_fumes'] },
    { name: '抽牌与弃牌', cards: ['dagger_throw', 'acrobatics', 'sneaky_strike', 'prepared', 'eviscerate', 'tactician'] },
  ],
  defect: [
    { name: '冰霜与集中', cards: ['cold_snap', 'coolheaded', 'chill', 'glacier', 'defragment'] },
    { name: '闪电引发', cards: ['ball_lightning', 'zap', 'dualcast', 'storm', 'recursion', 'electrodynamics'] },
  ],
  watcher: [
    { name: '姿态进退', cards: ['empty_fist', 'flurry_of_blows', 'crescendo', 'tranquility', 'tantrum'] },
    { name: '预知与保留', cards: ['third_eye', 'evaluate', 'protect', 'cut_through_fate', 'foresight', 'just_lucky'] },
  ],
} satisfies Record<CharacterId, [{ name: string; cards: string[] }, { name: string; cards: string[] }]>;

export function getBuildForCard(character: CharacterId, cardId: string): string | undefined {
  return CHARACTER_BUILDS[character].find(build => build.cards.includes(cardId))?.name;
}
