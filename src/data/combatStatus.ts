import type { CombatGlyphName } from '../components/CombatGlyph';
import type { BuffId } from '../types';
import { getBuffInfo } from './buffInfo';

export type StatusTone = 'boon' | 'hazard' | 'guard' | 'arcane' | 'omen' | 'neutral';

const groups = {
  might: 'strength might encourage angry enrage gain_str_at_turn_end',
  drain: 'strength_down dexterity_down focus_down loss_of_str',
  steps: 'dexterity evolve outmaneuver',
  target: 'vulnerable vulnerable_player marked locked_on accuracy precision',
  weaken: 'weak',
  wound: 'frail no_block bruise scrape',
  poison: 'poison envenom noxious_fumes poison_bonus',
  chain: 'entangled shackled shackled_enemy constricted life_link',
  shield: 'buffer feel_no_pain mental_fortress curl_up barricade',
  wall: 'juggernaut',
  shell: 'metallicize plated_armor plated_armor_enemy malleable',
  diamond: 'artifact focus invincible',
  veil: 'intangible intangible_player after_image ghost_armor wraith_form phantasmal_killer',
  heart: 'regen regen_player monster_regen self_repair',
  thorns: 'thorns painful_stabs',
  wing: 'flying flight hovering_kite_used',
  flame: 'combust flame_barrier fire_breathing wrath wreath_of_flame',
  spark: 'energized charged static_discharge storm deva_form',
  lightning: 'electrodynamics',
  cards: 'no_draw equilibrium duplication machine_learning hello_world',
  crown: 'devotion curiosity',
  horn: 'demon_form rage rage_v2 anger brutality',
  bull: 'akabeko',
  ritual: 'ritual',
  clock: 'time_warp fading stasis',
  burst: 'explosive explosive_alt corpse_explosion the_bomb the_bomb_damage reactive panache omega',
  crest: 'establishment art_of_war mastery',
  hour: 'slow extra_turn',
  pin: 'pawns minion',
  coin: 'thief golden',
  wand: 'enlightenment creative_ai heatsinks nirvana sadistic_nature',
  loop: 'loop echo_form mode_shift magnetism',
  knot: 'hex confused corruption corruption_v2 cursed biased_cognition',
  sleep: 'unawakened',
  cross: 'no_skips',
  flag: 'surrendered',
  skull: 'blasphemy_death red_skull_active',
  coil: 'tools',
  book: 'study battle_hymn necronomicon_used',
  eye: 'foresight',
  scale: 'like_water',
  sun: 'mantra master_reality',
  split: 'double_tap amplify burst thousand_cuts',
  blade: 'back_attack dark_embrace strike_dummy_dmg the_boot_min_dmg infinite_blades pen_nib_charged mayhem',
} satisfies Partial<Record<CombatGlyphName, string>>;

const glyphByStatus = new Map<string, CombatGlyphName>(
  Object.entries(groups).flatMap(([glyph, ids]) =>
    ids.split(' ').map(id => [id, glyph as CombatGlyphName] as const)),
);

const guards = new Set('artifact buffer thorns metallicize plated_armor plated_armor_enemy barricade malleable curl_up invincible feel_no_pain mental_fortress flame_barrier'.split(' '));
const omens = new Set('time_warp life_link minion mode_shift stasis reactive cursed explosive explosive_alt fading unawakened the_bomb the_bomb_damage blasphemy_death'.split(' '));
const arcane = new Set('focus electrodynamics mantra energized storm static_discharge loop creative_ai deva_form devotion'.split(' '));

export function getCombatStatus(id: BuffId, amount: number) {
  const info = getBuffInfo(id);
  const harmful = info.isDebuff || amount < 0;
  const tone: StatusTone = harmful ? 'hazard' : omens.has(id) ? 'omen' : guards.has(id) ? 'guard' : arcane.has(id) ? 'arcane' : 'boon';
  return {
    ...info,
    tone,
    glyph: amount < 0 ? 'drain' as const : glyphByStatus.get(id) ?? 'diamond',
    category: harmful ? '减益' : tone === 'omen' ? '机制' : tone === 'guard' ? '防护' : '增益',
  };
}
