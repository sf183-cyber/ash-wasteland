import type { BattleForm, BattleStyle, BattleTone } from '../constants/anim';
import type { CardInstance, CharacterId, EnemyInstance, Orb } from '../types';

const characterTones: Partial<Record<CardInstance['character'], BattleTone>> = {
  ironclad: 'ember', silent: 'venom', defect: 'spark', watcher: 'arcane',
};
const meleeDefect = new Set(['strike_defect', 'claw', 'rip_and_tear', 'sunder', 'scrape', 'go_for_the_eyes']);
const meleeWatcher = new Set(['strike_w', 'crush_joints', 'empty_fist', 'follow_up', 'carve_reality', 'signature_move', 'tantrum', 'wallop', 'wheel_kick', 'windmill_strike', 'fear_no_evil']);
const unarmed = new Set(['body_slam', 'clothesline', 'headbutt', 'dropkick', 'pummel', 'reckless_charge', 'uppercut', 'flying_knee', 'sucker_punch', 'heel_hook', 'leg_sweep', 'empty_fist', 'crush_joints', 'wheel_kick']);
const thrown = new Set(['dagger_throw', 'dagger_spray', 'shiv', 'flechettes', 'die_die_die', 'sword_boomerang', 'flying_sleeves', 'sash_whip', 'hand_of_greed']);
const fireballs = new Set(['eruption', 'fiend_fire', 'immolate', 'meteor_strike', 'hemokinesis']);
const beams = new Set(['beam_cell', 'sweeping_beam', 'hyperbeam', 'melter', 'core_surge', 'consecrate', 'brilliance', 'smite', 'through_violence', 'talk_to_the_hand', 'judgment', 'expunger']);

const evoked = {
  lightning: { form: 'orb', tone: 'spark' },
  dark: { form: 'orb', tone: 'arcane' },
} as const;

type BattleAppearance = { style: BattleStyle; tone: BattleTone; form?: BattleForm };

export function cardBattleStyle(card: CardInstance, character: CharacterId, attack: boolean, guard: boolean, orb?: Orb): BattleAppearance {
  const effects = card.upgraded && card.upgradedEffects ? card.upgradedEffects : card.effects;
  const id = card.id;
  const areaStyle = card.target === 'all_enemies' || card.target === 'random_enemy' || effects.applyToAll ? 'wave' : 'projectile';
  const aimed = attack || card.target === 'enemy' || card.target === 'all_enemies';
  if (aimed && character === 'defect') return { style: areaStyle, tone: 'electric', form: 'lightning' };
  if (aimed && character === 'watcher') return { style: areaStyle, tone: 'ember', form: 'fireball' };
  if (effects.evoke && (orb?.type === 'lightning' || orb?.type === 'dark')) {
    return { style: 'projectile', ...evoked[orb.type] };
  }
  if (aimed) {
    const many = areaStyle === 'wave';
    const tone = characterTones[card.character] ?? 'steel';
    if (fireballs.has(id)) return { style: areaStyle, tone: 'ember', form: 'fireball' };
    if (beams.has(id)) return { style: areaStyle, tone: card.character === 'watcher' ? 'light' : 'frost', form: 'beam' };
    if (thrown.has(id)) return { style: areaStyle, tone: card.character === 'watcher' ? 'arcane' : 'steel', form: 'blade' };
    if (effects.channelFrost || id === 'blizzard') return { style: areaStyle, tone: 'frost', form: 'shard' };
    if (!attack && (effects.poison || id === 'bouncing_flask' || id === 'corpse_explosion')) return { style: areaStyle, tone: 'venom', form: 'cloud' };
    if (card.character === 'defect' && !meleeDefect.has(id)) return { style: areaStyle, tone, form: 'orb' };
    if (card.character === 'watcher' && !meleeWatcher.has(id)) return { style: areaStyle, tone: 'light', form: many ? 'shock' : 'orb' };
    if (many || !attack) return { style: areaStyle, tone, form: 'shock' };
    const form = unarmed.has(id) ? 'strike' : card.character === 'silent' ? 'daggers' : card.character === 'defect' ? 'claw' : card.character === 'watcher' ? 'staff' : 'slash';
    return { style: 'melee', tone: effects.poison ? 'venom' : card.character === 'silent' ? 'steel' : tone, form };
  }
  if (guard) return { style: 'guard', tone: card.id === 'flame_barrier' ? 'ember' : 'ward' };
  return { style: 'magic', tone: effects.channelFrost ? 'frost' : characterTones[card.character] ?? 'arcane' };
}

export function enemyBattleStyle(enemy: EnemyInstance): BattleAppearance {
  if (!enemy.intent.type.includes('attack')) return enemy.intent.type.includes('defend')
    ? { style: 'guard', tone: 'ward' } : { style: 'magic', tone: 'arcane' };
  const move = enemy.nextMoveId ?? '';
  const ranged = /beams?|bolt|blast|fire|spit|spark|rivet|shoot|spray|flame|laser|purge|echo/.test(move);
  if (!ranged) return { style: 'melee', tone: 'ember', form: 'slash' };
  if (/beam|laser/.test(move)) return { style: 'projectile', tone: 'spark', form: 'beam' };
  if (/spit|spray/.test(move)) return { style: 'projectile', tone: 'venom', form: 'cloud' };
  if (/bolt|spark/.test(move)) return { style: 'projectile', tone: 'spark', form: 'orb' };
  if (/fire|flame|blast/.test(move)) return { style: 'projectile', tone: 'ember', form: 'fireball' };
  return { style: 'projectile', tone: 'steel', form: 'blade' };
}

export function prefersReducedBattleMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function artRect(stage: HTMLElement, uid?: string) {
  return (uid ? stage.querySelector<HTMLElement>(`[data-enemy-uid="${CSS.escape(uid)}"]`)
    : stage.querySelector<HTMLElement>('.ash-hero-visual'))?.getBoundingClientRect();
}

export function battlePath(stage: HTMLElement | null, enemyUid: string, fromEnemy = false, castOrigin = false) {
  if (!stage) return;
  const hero = artRect(stage);
  const enemy = artRect(stage, enemyUid);
  if (!hero || !enemy) return;
  const from = fromEnemy ? enemy : hero;
  const to = fromEnemy ? hero : enemy;
  const centerDistance = to.left + to.width / 2 - (from.left + from.width / 2);
  const direction = Math.sign(centerDistance) || 1;
  const spacing = to.width * .34 + from.width * .22;
  const board = stage.getBoundingClientRect();
  const originX = from.left + from.width * (.5 + direction * (castOrigin ? .34 : .24));
  const originY = from.top + from.height * (castOrigin ? .27 : .47);
  return {
    approach: {
      x: direction * Math.max(0, Math.abs(centerDistance) - spacing),
      y: to.top + to.height * .87 - (from.top + from.height * .87),
    },
    origin: { x: originX - board.left, y: originY - board.top },
    distance: { x: to.left + to.width * (.5 - direction * .12) - originX, y: to.top + to.height * .51 - originY },
  };
}
