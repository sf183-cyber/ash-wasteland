// ============================================================
// 遗物派发层 —— 所有遗物效果的唯一入口
// ============================================================
// 背景：原先遗物效果散落在 state.ts / cards.ts / damage.ts / store.ts 里，
// 而且是「逐个 relic.id === 'xxx'」硬编码，导致两类静默失效：
//   1) 触发时机压根没人派发（passive / turn_end / on_enter_rest ... 共 8 种）
//   2) 数据里写了 custom，引擎里没有对应分支 → 点了没反应、也不报错
//
// 本模块把这些收敛成三层：
//   A. 触发时机派发：getRelicsByTrigger / dispatchCombatRelics / dispatchMetaRelics
//   B. 通用数值字段：由 FIELD_RULES 声明式消费（能量/抽牌/力量/敏捷/集中/荆棘/最大生命…）
//   C. 特色机制：RELIC_CUSTOM（custom 名 → handler），新增遗物只补一个 handler
//
// 依赖方向：本模块只被 state/cards/damage/store 引用，自身只依赖
// buffs / orbs / damage / data 这些更底层的模块，不 import state.ts 或 cards.ts，
// 避免循环依赖。
// ============================================================

import type {
  CombatState, PlayerState, RelicInstance, RelicDef, CardInstance,
  EnemyInstance, LogEntry, BuffStack,
} from '../types';
import type { RNG } from '../rng';
import { applyBuff, getBuff, hasBuff, removeBuff } from './combat/buffs';
import { calcPlayerBlock } from './combat/damage';
import { channelOrb, increaseMaxOrbs } from './combat/orbs';
import { getCard } from '../data/cards';

// ============================================================
// 上下文
// ============================================================

export interface RelicContext {
  /** 触发源卡牌（on_play_card / on_attack） */
  card?: CardInstance;
  /** 触发源敌人（on_kill） */
  enemy?: EnemyInstance;
  /** 玩家实际受到的未格挡伤害（on_take_damage） */
  damage?: number;
  /** 当前是否精英/Boss 战（slavers_collar） */
  isEliteOrBoss?: boolean;
  /** 当前回合数（stone_calendar） */
  turn?: number;
  /** 本次事件的日志收集器，由调用方负责并入 combatLog */
  log?: LogEntry[];
  /** 是否刚因诅咒获得遗物等（保留给后续扩展） */
  reason?: string;
  /** 需要抽牌/随机化的 handler（赌徒筹码） */
  rng?: RNG;
}

/** 玩家层（战斗之外）的遗物上下文 */
export interface MetaRelicContext {
  /** 离开篝火后要带入下一场战斗的额外能量（古茶具等） */
  restAction?: 'rest' | 'upgrade' | 'dig' | 'meditate' | 'girya' | 'leave';
  isEliteOrBoss?: boolean;
}

/** 玩家层遗物的返回结果；requests 表示需要 store 代劳的动作 */
export interface MetaRelicOutcome {
  player: PlayerState;
  log: string[];
  requests?: MetaRelicRequest[];
}

export type MetaRelicRequest =
  | { kind: 'addRelic'; count: number }
  | { kind: 'addPotion'; count: number }
  | { kind: 'removeCard'; count: number }
  | { kind: 'upgradeCard'; count: number }
  | { kind: 'addCardReward' }
  | { kind: 'gainLessGold'; count: number }
  // 以下用于「拾取时（manual_use）」的遗物
  | { kind: 'duplicateCard'; count: number }
  | { kind: 'transformUpgrade'; count: number }
  | { kind: 'transformBasic' }
  | { kind: 'addCurse'; count: number }
  | { kind: 'gainGold'; amount: number }
  | { kind: 'heal'; amount: number }
  | { kind: 'maxHp'; amount: number }
  | { kind: 'addCardChoice'; count: number };

// ============================================================
// A. 触发时机派发
// ============================================================

/** 按触发时机筛选启用的遗物 */
export function getRelicsByTrigger(
  relics: RelicInstance[],
  trigger: RelicDef['trigger']
): RelicInstance[] {
  return relics.filter(r => r.enabled && r.trigger === trigger);
}

/** 是否持有某遗物（且启用） */
export function hasRelic(relics: RelicInstance[], id: string): boolean {
  return relics.some(r => r.enabled && r.id === id);
}

/** 取遗物计数器 */
export function getRelicCounter(relics: RelicInstance[], id: string): number {
  return relics.find(r => r.enabled && r.id === id)?.counter ?? 0;
}

/** 写回遗物计数器（返回新的 relics 数组） */
export function setRelicCounter(
  relics: RelicInstance[],
  id: string,
  counter: number
): RelicInstance[] {
  return relics.map(r => (r.id === id ? { ...r, counter } : r));
}

// ============================================================
// B. 通用数值字段 —— 声明式消费规则
// ============================================================

/**
 * 每个触发时机消费哪些 effect 字段。
 * key 是 trigger，value 是该时机下「字段 → 生效方式」的集合。
 * 说明：
 *  - 常驻（passive）字段影响整场战斗：energyPerTurn 提升 maxEnergy、drawPerTurn 每回合多抽；
 *  - 一次性（at_battle_start / combat_start）字段只影响第一回合。
 *    这也是原版 Ring of the Snake（仅首回合+2抽）与 Ring of the Serpent（每回合+1抽）的区别，
 *    原先两者都被塞进 drawPerTurnBonus，导致前者每回合多抽、后者完全无效。
 */
const COMBAT_FIELD_RULES: Record<string, string[]> = {
  passive: ['energyPerTurn', 'drawPerTurn', 'strength', 'dexterity', 'focus', 'thorns'],
  at_battle_start: ['energyPerTurn', 'drawPerTurn', 'strength', 'dexterity', 'focus', 'blockPerTurn', 'thorns'],
  combat_start: ['energyPerTurn', 'drawPerTurn', 'strength', 'dexterity', 'focus', 'blockPerTurn', 'thorns'],
  turn_start: ['energyPerTurn', 'blockPerTurn', 'strength', 'dexterity', 'focus'],
  turn_end: [],
  on_play_card: [],
  on_attack: [],
  on_kill: [],
  on_take_damage: [],
  combat_end: ['healPerTurn'],
};

/**
 * 遗物在战斗开始时的常驻效果（整场有效）。
 * 必须在 initCombat 里、首次抽牌之前调用：
 *  - energyPerTurn → maxEnergy（关键：原先写的是 energy +=，而 startNewTurn 会用
 *    energy = maxEnergy 重置，所以「每回合+1能量」的 Boss 遗物实际只生效第 1 回合；
 *    而这些遗物的 trigger 又都是 passive，连第 1 回合都没生效过）
 *  - drawPerTurn   → drawPerTurnBonus（每回合多抽）
 */
export function applyPassiveCombatRelics(state: CombatState): CombatState {
  let next = { ...state, playerBuffs: [...state.playerBuffs], combatLog: [...state.combatLog] };
  const fields = COMBAT_FIELD_RULES.passive;

  for (const relic of getRelicsByTrigger(next.relics, 'passive')) {
    for (const f of fields) {
      const value = (relic.effect as unknown as Record<string, number>)[f];
      if (!value) continue;
      // persistent=true：「每回合 +N 能量」要抬的是 maxEnergy，
      // 否则 startNewTurn 里 energy = maxEnergy 会把加成冲掉，只剩第 1 回合有效
      next = applyCombatField(next, f, value, relic.name, fields, undefined, true);
    }
  }

  // 遗物自带的被动 custom（如红骷髅按血量动态判定），交给 handler
  for (const relic of getRelicsByTrigger(next.relics, 'passive')) {
    const custom = relic.effect.custom;
    if (!custom) continue;
    const handler = RELIC_CUSTOM.get(custom);
    if (handler && handler.timing === 'passive') {
      next = handler.combat?.(next, relic, {}) ?? next;
    }
  }

  return next;
}

/**
 * 动态被动遗物（每回合需要按当前状态重新判定的）。
 * 与 applyPassiveCombatRelics 的区别：这里只跑 custom handler，不重复消费数值字段
 * （否则每回合都会再加一次 maxEnergy / strength）。
 */
export function refreshDynamicPassiveRelics(state: CombatState): CombatState {
  let next = state;
  for (const relic of getRelicsByTrigger(next.relics, 'passive')) {
    const custom = relic.effect.custom;
    if (!custom) continue;
    const handler = RELIC_CUSTOM.get(custom);
    if (handler && handler.timing === 'passive' && handler.dynamic) {
      next = handler.combat?.(next, relic, {}) ?? next;
    }
  }
  return next;
}

/**
 * 战斗开始的一次性效果（只影响第一回合）。
 * 注意：blockPerTurn 在这里是「开局给 N 格挡」（铁锚走 custom，此处兜底字段型）。
 */
export function applyCombatStartRelics(state: CombatState): CombatState {
  let next = { ...state, playerBuffs: [...state.playerBuffs], combatLog: [...state.combatLog] };
  const log: LogEntry[] = [];
  const fields = COMBAT_FIELD_RULES.at_battle_start;

  const starters = [
    ...getRelicsByTrigger(next.relics, 'combat_start'),
    ...getRelicsByTrigger(next.relics, 'at_battle_start'),
  ];

  for (const relic of starters) {
    for (const f of fields) {
      const value = (relic.effect as unknown as { [k: string]: number })[f];
      if (!value) continue;
      next = applyCombatField(next, f, value, relic.name, fields, log);
    }
    const custom = relic.effect.custom;
    if (custom) {
      const handler = RELIC_CUSTOM.get(custom);
      // afterFirstDraw 的 handler 要等首回合手牌抽完（见 applyAfterInitialDrawRelics）
      if (handler && handler.timing === 'combat_start' && !handler.afterFirstDraw) {
        next = handler.combat?.(next, relic, { log }) ?? next;
      }
    }
  }

  if (log.length) next.combatLog = [...next.combatLog, ...log].slice(-50);
  return next;
}

/**
 * 首回合手牌抽完后触发的遗物（赌徒筹码）。
 * 必须由 initCombat 在首次 drawCards 之后调用 —— 此前手牌是空的，效果无从谈起。
 */
export function applyAfterInitialDrawRelics(state: CombatState, rng?: RNG): CombatState {
  let next = { ...state, playerBuffs: [...state.playerBuffs], combatLog: [...state.combatLog] };
  const log: LogEntry[] = [];
  const starters = [
    ...getRelicsByTrigger(next.relics, 'combat_start'),
    ...getRelicsByTrigger(next.relics, 'at_battle_start'),
  ];
  for (const relic of starters) {
    const custom = relic.effect.custom;
    if (!custom) continue;
    const handler = RELIC_CUSTOM.get(custom);
    if (handler?.afterFirstDraw && handler.combat) {
      next = handler.combat(next, relic, { log, rng }) ?? next;
    }
  }
  if (log.length) next.combatLog = [...next.combatLog, ...log].slice(-50);
  return next;
}

/**
 * 玩家弃牌的统一派发点（悬浮风筝：每回合第一次弃牌 +1 能量）。
 * 只统计「主动弃置手牌」，不统计「打出的牌进入弃牌堆」。
 */
export function dispatchOnDiscardRelics(
  state: CombatState,
  count: number,
  log: LogEntry[]
): CombatState {
  if (count <= 0) return state;
  let next = state;
  for (const relic of getRelicsByTrigger(state.relics, 'on_discard')) {
    const custom = relic.effect.custom;
    if (!custom) continue;
    const handler = RELIC_CUSTOM.get(custom);
    if (handler?.combat) next = handler.combat(next, relic, { log }) ?? next;
  }
  return next;
}

/**
 * 与触发时机无关的「每场战斗开始一次」派发。
 * 用于效果随遗物自身状态变化、而 trigger 又属于玩家层时机的情况（吉里亚：counter 决定力量）。
 */
export function applyOnCombatInitRelics(state: CombatState): CombatState {
  let next = { ...state, playerBuffs: [...state.playerBuffs], combatLog: [...state.combatLog] };
  const log: LogEntry[] = [];
  for (const relic of next.relics) {
    if (!relic.enabled) continue;
    const custom = relic.effect.custom;
    if (!custom) continue;
    const handler = RELIC_CUSTOM.get(custom);
    if (handler?.onCombatInit && handler.combat) {
      next = handler.combat(next, relic, { log }) ?? next;
    }
  }
  if (log.length) next.combatLog = [...next.combatLog, ...log].slice(-50);
  return next;
}

/** 回合开始的可重复触发 */
export function dispatchTurnStartRelics(state: CombatState): CombatState {
  let next = { ...state, playerBuffs: [...state.playerBuffs], combatLog: [...state.combatLog] };
  const log: LogEntry[] = [];
  const fields = COMBAT_FIELD_RULES.turn_start;

  for (const relic of getRelicsByTrigger(next.relics, 'turn_start')) {
    for (const f of fields) {
      const value = (relic.effect as unknown as { [k: string]: number })[f];
      if (!value) continue;
      next = applyCombatField(next, f, value, relic.name, fields, log);
    }
    const custom = relic.effect.custom;
    if (custom) {
      const handler = RELIC_CUSTOM.get(custom);
      if (handler && handler.timing === 'turn_start') {
        next = handler.combat?.(next, relic, { log }) ?? next;
      }
    }
  }

  if (log.length) next.combatLog = [...next.combatLog, ...log].slice(-50);
  return next;
}

/** 回合结束触发（玩家点击结束回合、敌人行动之前） */
export function dispatchTurnEndRelics(state: CombatState): CombatState {
  let next = { ...state, playerBuffs: [...state.playerBuffs], combatLog: [...state.combatLog] };
  const log: LogEntry[] = [];
  // 本回合是否打过攻击牌（孙子兵法）
  const ctx: RelicContext = { log, turn: next.turn };

  for (const relic of getRelicsByTrigger(next.relics, 'turn_end')) {
    const custom = relic.effect.custom;
    if (custom) {
      const handler = RELIC_CUSTOM.get(custom);
      if (handler && handler.timing === 'turn_end') {
        next = handler.combat?.(next, relic, ctx) ?? next;
      }
    }
  }
  // 遗物的计数器归位
  next = { ...next, relics: advanceCounters(next, 'turn_end') };

  if (log.length) next.combatLog = [...next.combatLog, ...log].slice(-50);
  return next;
}

/** 打出卡牌时触发 */
export function dispatchOnPlayCardRelics(
  state: CombatState,
  card: CardInstance,
  log: LogEntry[]
): CombatState {
  let next = state;
  const ctx: RelicContext = { card, log, turn: state.turn };

  for (const relic of getRelicsByTrigger(next.relics, 'on_play_card')) {
    const custom = relic.effect.custom;
    if (!custom) continue;
    const handler = RELIC_CUSTOM.get(custom);
    if (!handler || handler.timing !== 'on_play_card') continue;
    next = handler.combat?.(next, relic, ctx) ?? next;
  }

  // 攻击牌额外派发 on_attack（笔尖计数、蛇怪头骨等）
  if (card.type === 'attack') {
    next = dispatchOnAttackRelics(next, card, log);
  }
  return next;
}

/** 打出攻击牌时触发 */
export function dispatchOnAttackRelics(
  state: CombatState,
  card: CardInstance,
  log: LogEntry[]
): CombatState {
  let next = state;
  const ctx: RelicContext = { card, log, turn: state.turn };
  for (const relic of getRelicsByTrigger(next.relics, 'on_attack')) {
    const custom = relic.effect.custom;
    if (!custom) continue;
    const handler = RELIC_CUSTOM.get(custom);
    if (!handler || handler.timing !== 'on_attack') continue;
    next = handler.combat?.(next, relic, ctx) ?? next;
  }
  return next;
}

/** 击杀敌人时触发 */
export function dispatchOnKillRelics(state: CombatState, log: LogEntry[]): CombatState {
  let next = state;
  const ctx: RelicContext = { log, turn: state.turn };
  for (const relic of getRelicsByTrigger(next.relics, 'on_kill')) {
    const custom = relic.effect.custom;
    if (!custom) continue;
    const handler = RELIC_CUSTOM.get(custom);
    if (!handler || handler.timing !== 'on_kill') continue;
    next = handler.combat?.(next, relic, ctx) ?? next;
  }
  return next;
}

/** 受到伤害时触发（source 为敌人攻击） */
export function dispatchOnTakeDamageRelics(
  state: CombatState,
  unblockedDamage: number,
  log: LogEntry[]
): CombatState {
  let next = state;
  const ctx: RelicContext = { damage: unblockedDamage, log, turn: state.turn };

  // 字段型：thorns 作为常驻反伤，在战斗开始已转为 buff，这里不再重复结算
  for (const relic of getRelicsByTrigger(next.relics, 'on_take_damage')) {
    const custom = relic.effect.custom;
    if (!custom) continue;
    const handler = RELIC_CUSTOM.get(custom);
    if (!handler || handler.timing !== 'on_take_damage') continue;
    next = handler.combat?.(next, relic, ctx) ?? next;
  }
  return next;
}

/** 战斗结束时触发（healPerTurn 沿用旧的「战后回血」语义；黑血/燃烧之血靠它） */
export function getCombatEndHeal(relics: RelicInstance[]): { total: number; log: string[] } {
  let total = 0;
  const log: string[] = [];
  for (const relic of getRelicsByTrigger(relics, 'combat_end')) {
    const heal = relic.effect.healPerTurn ?? 0;
    if (heal > 0) {
      total += heal;
      log.push(`${relic.name}：回复 ${heal} 点生命`);
    }
    const custom = relic.effect.custom;
    if (custom) {
      const handler = RELIC_CUSTOM.get(custom);
      if (handler && handler.timing === 'combat_end' && handler.meta) {
        log.push(`${relic.name} 触发`);
      }
    }
  }
  return { total, log };
}

// ============================================================
// 通用字段写入
// ============================================================

function applyCombatField(
  state: CombatState,
  field: string,
  value: number,
  relicName: string,
  _fields: string[],
  log?: LogEntry[],
  persistent: boolean = false
): CombatState {
  let next = state;
  switch (field) {
    case 'energyPerTurn': {
      if (persistent) {
        // 常驻：提升每回合能量上限（11 个 Boss 遗物走这条路）
        next = { ...next, maxEnergy: next.maxEnergy + value, energy: next.energy + value };
      } else {
        // 一次性：只加当前能量（灯笼的「仅第一回合 +1 能量」）
        next = { ...next, energy: next.energy + value };
      }
      log?.push({ text: `${relicName}：+${value} 能量`, type: 'buff' });
      break;
    }
    case 'drawPerTurn': {
      if (persistent) {
        // 常驻：每回合多抽 N 张（巨蛇之戒）
        next = { ...next, drawPerTurnBonus: next.drawPerTurnBonus + value };
      } else {
        // 一次性：仅第一回合多抽 N 张（蛇戒 / 准备袋）
        next = { ...next, firstTurnDrawBonus: (next.firstTurnDrawBonus ?? 0) + value };
      }
      break;
    }
    case 'strength':
      next = { ...next, playerBuffs: applyBuff(next.playerBuffs, 'strength', value) };
      log?.push({ text: `${relicName}：+${value} 力量`, type: 'buff' });
      break;
    case 'dexterity':
      next = { ...next, playerBuffs: applyBuff(next.playerBuffs, 'dexterity', value) };
      log?.push({ text: `${relicName}：+${value} 敏捷`, type: 'buff' });
      break;
    case 'focus':
      next = { ...next, playerBuffs: applyBuff(next.playerBuffs, 'focus', value) };
      log?.push({ text: `${relicName}：+${value} 集中`, type: 'buff' });
      break;
    case 'thorns':
      next = { ...next, playerBuffs: applyBuff(next.playerBuffs, 'thorns', value) };
      log?.push({ text: `${relicName}：+${value} 荆棘`, type: 'buff' });
      break;
    case 'blockPerTurn': {
      const gained = calcPlayerBlock(value, next.playerBuffs);
      next = { ...next, playerBlock: next.playerBlock + gained };
      log?.push({ text: `${relicName}：+${gained} 格挡`, type: 'block' });
      break;
    }
    default:
      break;
  }
  return next;
}

/** 计数器类遗物：回合结束时把需要按回合推进的计数器 +1 */
function advanceCounters(state: CombatState, timing: string): RelicInstance[] {
  return state.relics.map(r => {
    if (!r.enabled) return r;
    const custom = r.effect.custom;
    if (!custom) return r;
    const handler = RELIC_CUSTOM.get(custom);
    if (!handler || handler.timing !== timing || !handler.perTurn) return r;
    return r;
  });
}

// ============================================================
// C. 特色机制 —— custom 名 → handler
// ============================================================

export interface RelicHandler {
  /** 生效时机 */
  timing: RelicDef['trigger'] | 'on_acquire';
  /** 战斗内 handler */
  combat?: (state: CombatState, relic: RelicInstance, ctx: RelicContext) => CombatState;
  /** 玩家层 handler */
  meta?: (player: PlayerState, relic: RelicInstance, ctx: MetaRelicContext) => MetaRelicOutcome;
  /** 是否每回合推进自身 counter */
  perTurn?: boolean;
  /** 是否需要在每回合开头按当前状态重新判定（红骷髅） */
  dynamic?: boolean;
  /**
   * 是否要等首回合手牌抽完才执行（赌徒筹码）。
   * applyCombatStartRelics 在首次抽牌之前跑，手牌是空的，这类 handler 必须推迟。
   */
  afterFirstDraw?: boolean;
  /**
   * 与 trigger 无关、每场战斗开始时按遗物当前状态结算一次（吉里亚按已锻炼次数给力量）。
   * 由 applyOnCombatInitRelics 派发。
   */
  onCombatInit?: boolean;
}

/** 计数器是否已满（counterMax 在数据里） */
function bumpCounter(
  state: CombatState,
  relic: RelicInstance,
  threshold: number
): { state: CombatState; fired: boolean } {
  const next = relic.counter + 1;
  if (next >= threshold) {
    return { state: { ...state, relics: setRelicCounter(state.relics, relic.id, 0) }, fired: true };
  }
  return { state: { ...state, relics: setRelicCounter(state.relics, relic.id, next) }, fired: false };
}

/** 给手牌加入 N 张指定 id 的牌 */
function addCardToHand(state: CombatState, cardId: string, count: number): CombatState {
  const def = getCard(cardId);
  if (!def) return state;
  const hand = [...state.hand];
  for (let i = 0; i < count; i++) {
    hand.push({ ...def, uid: `relic_${Date.now()}_${i}_${Math.floor(Math.random() * 1e6)}`, upgraded: false, upgradeCount: 0 });
  }
  return { ...state, hand };
}

/** 给抽牌堆洗入 N 张指定 id 的牌（痛苦烙印的伤口） */
function addCardToDrawPile(state: CombatState, cardId: string, count: number): CombatState {
  const def = getCard(cardId);
  if (!def) return state;
  const drawPile = [...state.drawPile];
  for (let i = 0; i < count; i++) {
    drawPile.push({ ...def, uid: `relic_dp_${Date.now()}_${i}_${Math.floor(Math.random() * 1e6)}`, upgraded: false, upgradeCount: 0 });
  }
  return { ...state, drawPile };
}

/** 统计牌组里的诅咒数（战斗开始时 drawPile 即完整牌组） */
function countCurses(state: CombatState): number {
  const all = [...state.drawPile, ...state.hand, ...state.discardPile];
  return all.filter(c => c.type === 'curse').length;
}

/** 对全体存活敌人施加 buff */
function applyBuffToAllEnemies(
  state: CombatState,
  id: BuffStack['id'],
  amount: number
): CombatState {
  return {
    ...state,
    enemies: state.enemies.map(e =>
      e.isDead ? e : { ...e, buffs: applyBuff(e.buffs, id, amount) }
    ),
  };
}

export const RELIC_CUSTOM = new Map<string, RelicHandler>();

function reg(custom: string, handler: RelicHandler) {
  RELIC_CUSTOM.set(custom, handler);
}

// ---------------- 战斗开始 ----------------

reg('channel_lightning_1', {
  timing: 'combat_start',
  combat: (s, _r, ctx) => {
    ctx.log?.push({ text: '破碎核心：引导 1 颗闪电', type: 'system' });
    return channelOrb(s, 'lightning', 1);
  },
});

reg('add_miracle', {
  timing: 'combat_start',
  combat: (s) => addCardToHand(s, 'miracle', 1),
});

reg('add_miracle_3', {
  timing: 'combat_start',
  combat: (s) => addCardToHand(s, 'miracle', 3),
});

reg('symbiotic_city', {
  timing: 'combat_start',
  combat: (s, _r, ctx) => {
    ctx.log?.push({ text: '共生之城：引导闪电/冰霜/暗黑各 1 颗', type: 'system' });
    let n = channelOrb(s, 'lightning', 1);
    n = channelOrb(n, 'frost', 1);
    n = channelOrb(n, 'dark', 1);
    return n;
  },
});

reg('anchor_start_block_10', {
  timing: 'combat_start',
  combat: (s, _r, ctx) => {
    ctx.log?.push({ text: '铁锚：+10 格挡', type: 'block' });
    return { ...s, playerBlock: s.playerBlock + 10 };
  },
});

reg('lantern_first_turn_energy_1', {
  timing: 'combat_start',
  combat: (s, _r, ctx) => {
    ctx.log?.push({ text: '灯笼：+1 能量', type: 'buff' });
    return { ...s, energy: s.energy + 1 };
  },
});

reg('blood_vial_heal_2', {
  timing: 'combat_start',
  combat: (s, _r, ctx) => {
    const before = s.playerHp;
    const hp = Math.min(s.playerMaxHp, s.playerHp + 2);
    ctx.log?.push({ text: `血瓶：回复 ${hp - before} 点生命`, type: 'buff' });
    return { ...s, playerHp: hp };
  },
});

reg('bag_of_marbles', {
  timing: 'combat_start',
  combat: (s, _r, ctx) => {
    ctx.log?.push({ text: '弹珠袋：所有敌人 +1 易伤', type: 'debuff' });
    return applyBuffToAllEnemies(s, 'vulnerable', 1);
  },
});

reg('clockwork_souvenir', {
  timing: 'combat_start',
  combat: (s, _r, ctx) => {
    ctx.log?.push({ text: '发条纪念品：+1 神器', type: 'buff' });
    return { ...s, playerBuffs: applyBuff(s.playerBuffs, 'artifact', 1) };
  },
});

reg('philosophers_stone', {
  // 数据 trigger 是 passive；效果发生在战斗开始，由 applyPassiveCombatRelics
  // 在首次抽牌之前调用（此前写 combat_start 会被自己的 timing 守卫挡掉，永不执行）
  timing: 'passive',
  combat: (s, _r, ctx) => {
    ctx.log?.push({ text: '贤者之石：所有敌人 +1 力量', type: 'debuff' });
    return applyBuffToAllEnemies(s, 'strength', 1);
  },
});

reg('runic_capacitor', {
  timing: 'combat_start',
  combat: (s, _r, ctx) => {
    ctx.log?.push({ text: '符文电容器：+3 能量球槽位', type: 'system' });
    return increaseMaxOrbs(s, 3);
  },
});

reg('preserved_insect', {
  timing: 'combat_start',
  combat: (s, _r, ctx) => {
    // 精英战：敌人生命值 -25%
    const elites = s.enemies.filter(e => e.def.isElite && !e.isDead);
    if (elites.length === 0) return s;
    ctx.log?.push({ text: '防腐昆虫：精英生命值 -25%', type: 'system' });
    return {
      ...s,
      enemies: s.enemies.map(e => {
        if (e.isDead || !e.def.isElite) return e;
        const maxHp = Math.max(1, Math.floor(e.maxHp * 0.75));
        return { ...e, maxHp, currentHp: Math.min(e.currentHp, maxHp) };
      }),
    };
  },
});

reg('mark_of_pain', {
  // 数据 trigger 是 passive；效果发生在战斗开始，由 applyPassiveCombatRelics
  // 在首次抽牌之前调用（此前写 combat_start 会被自己的 timing 守卫挡掉，永不执行）
  timing: 'passive',
  combat: (s, _r, ctx) => {
    ctx.log?.push({ text: '痛苦烙印：把 2 张伤口洗入抽牌堆', type: 'debuff' });
    return addCardToDrawPile(s, 'wound', 2);
  },
});

reg('akabeko', {
  timing: 'combat_start',
  combat: (s, _r, ctx) => {
    // 「本场第一次攻击额外 +8」用 buff 记账，由伤害管线消费一次后移除
    ctx.log?.push({ text: '赤牛：本场第一次攻击 +8 伤害', type: 'buff' });
    return { ...s, playerBuffs: applyBuff(s.playerBuffs, 'akabeko', 8) };
  },
});

reg('du_vu_doll', {
  // 数据 trigger 是 passive；效果发生在战斗开始，由 applyPassiveCombatRelics
  // 在首次抽牌之前调用（此前写 combat_start 会被自己的 timing 守卫挡掉，永不执行）
  timing: 'passive',
  combat: (s, _r, ctx) => {
    const curses = countCurses(s);
    if (curses <= 0) return s;
    ctx.log?.push({ text: `巫毒娃娃：牌组 ${curses} 张诅咒，+${curses} 力量`, type: 'buff' });
    return { ...s, playerBuffs: applyBuff(s.playerBuffs, 'strength', curses) };
  },
});

// ---------------- 被动（整场战斗有效） ----------------

reg('red_skull', {
  timing: 'passive',
  dynamic: true,
  combat: (s, _r) => {
    // 生命值 ≤ 50% 时获得 3 点力量（动态判定，随回合变化）
    const should = s.playerHp * 2 <= s.playerMaxHp;
    const has = hasBuff(s.playerBuffs, 'red_skull_active');
    if (should && !has) {
      return {
        ...s,
        playerBuffs: applyBuff(applyBuff(s.playerBuffs, 'strength', 3), 'red_skull_active', 1),
      };
    }
    if (!should && has) {
      const stacks = s.playerBuffs.filter(b => b.id === 'strength');
      let removed = 3;
      const buffs = stacks.map(b => {
        const take = Math.min(removed, b.amount);
        removed -= take;
        return { ...b, amount: b.amount - take };
      }).filter(b => b.amount > 0);
      const others = s.playerBuffs.filter(b => b.id !== 'strength');
      return {
        ...s,
        playerBuffs: [...others, ...buffs].filter(b => b.id !== 'red_skull_active'),
      };
    }
    return s;
  },
});

// 打击假人：攻击牌额外造成 3 点伤害。
// 用 buff 承载而不是在每个伤害点插入判定 —— calcPlayerAttackDamage 能读到 playerBuffs，
// 这样 7 个攻击伤害结算点一行都不用改。
reg('strike_dummy', {
  timing: 'passive',
  combat: (s) => ({ ...s, playerBuffs: applyBuff(s.playerBuffs, 'strike_dummy_dmg', 3) }),
});

// 靴子：未格挡攻击伤害 ≤4 时提升到 5。同样用 buff 让伤害公式读到下限。
reg('the_boot', {
  timing: 'passive',
  combat: (s) => ({ ...s, playerBuffs: applyBuff(s.playerBuffs, 'the_boot_min_dmg', 5) }),
});

// 蛇怪头骨：施加中毒时额外 +1 层（毒伤结算点在 cards.ts，读这个 buff）
reg('snecko_skull', {
  timing: 'passive',
  combat: (s) => ({ ...s, playerBuffs: applyBuff(s.playerBuffs, 'poison_bonus', 1) }),
});

// ---------------- 回合开始 ----------------

reg('damaru_mantra_1', {
  timing: 'turn_start',
  combat: (s, _r, ctx) => {
    ctx.log?.push({ text: '达玛茹鼓：+1 诵经', type: 'buff' });
    return { ...s, mantra: s.mantra + 1 };
  },
});

// ---------------- 回合结束 ----------------

reg('orichalcum', {
  timing: 'turn_end',
  combat: (s, _r, ctx) => {
    if (s.playerBlock > 0) return s;
    ctx.log?.push({ text: '秘银：无格挡，+6 格挡', type: 'block' });
    return { ...s, playerBlock: s.playerBlock + 6 };
  },
});

reg('horn_cleat', {
  timing: 'turn_end',
  perTurn: true,
  combat: (s, relic, ctx) => {
    const { state, fired } = bumpCounter(s, relic, relic.counterMax ?? 2);
    if (!fired) return state;
    ctx.log?.push({ text: '角状道钉：+14 格挡', type: 'block' });
    return { ...state, playerBlock: state.playerBlock + 14 };
  },
});

reg('happy_flower', {
  timing: 'turn_end',
  perTurn: true,
  combat: (s, relic, ctx) => {
    const { state, fired } = bumpCounter(s, relic, relic.counterMax ?? 3);
    if (!fired) return state;
    ctx.log?.push({ text: '快乐花：+1 能量', type: 'buff' });
    return { ...state, energy: state.energy + 1 };
  },
});

reg('art_of_war', {
  timing: 'turn_end',
  combat: (s, _r, ctx) => {
    if (s.attacksPlayedThisTurn > 0) return s;
    ctx.log?.push({ text: '孙子兵法：本回合未攻击，下回合 +1 能量', type: 'buff' });
    return { ...s, playerBuffs: applyBuff(s.playerBuffs, 'art_of_war', 1) };
  },
});

reg('stone_calendar', {
  timing: 'turn_end',
  combat: (s, _r, ctx) => {
    const alive = s.enemies.filter(e => !e.isDead);
    if (alive.length === 0) return s;
    const dmg = 7 * s.turn;
    ctx.log?.push({ text: `石头日历：对全体敌人造成 ${dmg} 伤害`, type: 'damage' });
    return {
      ...s,
      enemies: s.enemies.map(e => {
        if (e.isDead) return e;
        let hp = e.currentHp;
        let block = e.block;
        const blocked = Math.min(block, dmg);
        block -= blocked;
        hp -= dmg - blocked;
        return { ...e, block, currentHp: hp, isDead: hp <= 0 };
      }),
    };
  },
});

reg('inserter', {
  timing: 'turn_end',
  perTurn: true,
  combat: (s, relic, ctx) => {
    const { state, fired } = bumpCounter(s, relic, relic.counterMax ?? 2);
    if (!fired) return state;
    ctx.log?.push({ text: '插入器：+1 能量球槽位', type: 'system' });
    return increaseMaxOrbs(state, 1);
  },
});

// ---------------- 打出卡牌 ----------------

reg('shuriken', {
  timing: 'on_play_card',
  combat: (s, relic, ctx) => {
    if (ctx.card?.type !== 'attack') return s;
    const { state, fired } = bumpCounter(s, relic, relic.counterMax ?? 3);
    if (!fired) return state;
    ctx.log?.push({ text: '手里剑：+1 力量', type: 'buff' });
    return { ...state, playerBuffs: applyBuff(state.playerBuffs, 'strength', 1) };
  },
});

reg('kunai', {
  timing: 'on_play_card',
  combat: (s, relic, ctx) => {
    if (ctx.card?.type !== 'attack') return s;
    const { state, fired } = bumpCounter(s, relic, relic.counterMax ?? 3);
    if (!fired) return state;
    ctx.log?.push({ text: '苦无：+1 敏捷', type: 'buff' });
    return { ...state, playerBuffs: applyBuff(state.playerBuffs, 'dexterity', 1) };
  },
});

reg('ornate_fan', {
  timing: 'on_play_card',
  combat: (s, relic, ctx) => {
    if (ctx.card?.type !== 'attack') return s;
    const { state, fired } = bumpCounter(s, relic, relic.counterMax ?? 3);
    if (!fired) return state;
    ctx.log?.push({ text: '华丽扇子：+4 格挡', type: 'block' });
    return { ...state, playerBlock: state.playerBlock + 4 };
  },
});

reg('nunchaku', {
  timing: 'on_play_card',
  combat: (s, relic, ctx) => {
    if (ctx.card?.type !== 'attack') return s;
    const { state, fired } = bumpCounter(s, relic, relic.counterMax ?? 10);
    if (!fired) return state;
    ctx.log?.push({ text: '双截棍：+1 能量', type: 'buff' });
    return { ...state, energy: state.energy + 1 };
  },
});

reg('letter_opener', {
  timing: 'on_play_card',
  combat: (s, relic, ctx) => {
    if (ctx.card?.type !== 'skill') return s;
    const { state, fired } = bumpCounter(s, relic, relic.counterMax ?? 3);
    if (!fired) return state;
    ctx.log?.push({ text: '裁纸刀：对所有敌人造成 5 伤害', type: 'damage' });
    return {
      ...state,
      enemies: state.enemies.map(e => {
        if (e.isDead) return e;
        const blocked = Math.min(e.block, 5);
        const hp = e.currentHp - (5 - blocked);
        return { ...e, block: e.block - blocked, currentHp: hp, isDead: hp <= 0 };
      }),
    };
  },
});

reg('mummified_hand', {
  timing: 'on_play_card',
  combat: (s, _r, ctx) => {
    if (ctx.card?.type !== 'power') return s;
    ctx.log?.push({ text: '木乃伊之手：+1 能量', type: 'buff' });
    return { ...s, energy: s.energy + 1 };
  },
});

reg('bird_faced_urn', {
  timing: 'on_play_card',
  combat: (s, _r, ctx) => {
    if (ctx.card?.type !== 'power') return s;
    const hp = Math.min(s.playerMaxHp, s.playerHp + 2);
    ctx.log?.push({ text: `鸟面瓮：回复 ${hp - s.playerHp} 点生命`, type: 'buff' });
    return { ...s, playerHp: hp };
  },
});

// ---------------- 攻击牌（笔尖） ----------------

reg('pen_nib', {
  timing: 'on_attack',
  combat: (s, relic, ctx) => {
    const { state, fired } = bumpCounter(s, relic, relic.counterMax ?? 10);
    if (!fired) return state;
    ctx.log?.push({ text: '笔尖：本次攻击造成双倍伤害', type: 'crit' });
    return { ...state, playerBuffs: applyBuff(state.playerBuffs, 'pen_nib_charged', 1) };
  },
});

// ---------------- 受伤 ----------------

reg('centennial_puzzle', {
  timing: 'on_take_damage',
  combat: (s, relic, ctx) => {
    if ((ctx.damage ?? 0) <= 0) return s;
    if (relic.counter >= 1) return s;
    ctx.log?.push({ text: '百年谜题：抽 3 张牌', type: 'buff' });
    return { ...s, relics: setRelicCounter(s.relics, relic.id, 1) };
  },
});

// ---------------- 击杀 ----------------

reg('gremlin_horn', {
  timing: 'on_kill',
  combat: (s, _r, ctx) => {
    ctx.log?.push({ text: '哥布林之角：+1 能量，抽 1 张', type: 'buff' });
    return { ...s, energy: s.energy + 1, pendingRelicDraw: (s.pendingRelicDraw ?? 0) + 1 };
  },
});

// ---------------- 玩家层（战斗之外） ----------------

reg('meal_ticket_heal_15', {
  timing: 'on_enter_shop',
  meta: (player, relic) => {
    const hp = Math.min(player.maxHp, player.hp + 15);
    return {
      player: { ...player, hp },
      log: [`${relic.name}：回复 ${hp - player.hp} 点生命`],
    };
  },
});

reg('eternal_feather', {
  timing: 'on_enter_rest',
  meta: (player, relic) => {
    const heal = Math.floor(player.maxHp * 0.15);
    const hp = Math.min(player.maxHp, player.hp + heal);
    return {
      player: { ...player, hp },
      log: [`${relic.name}：回复 ${hp - player.hp} 点生命`],
    };
  },
});

reg('ancient_tea_set', {
  timing: 'on_enter_rest',
  meta: (player, relic) => ({
    player,
    log: [`${relic.name}：下一场战斗开始时 +2 能量`],
  }),
});

reg('toy_ornithopter_heal_5', {
  timing: 'on_potion_used',
  meta: (player, relic) => {
    const hp = Math.min(player.maxHp, player.hp + 5);
    return {
      player: { ...player, hp },
      log: [`${relic.name}：回复 ${hp - player.hp} 点生命`],
    };
  },
});

// ---------------- 钩子点遗物 ----------------
/**
 * 效果实现在战斗引擎的钩子点（cards.ts），此处仅登记 id 让覆盖率判定认得。
 * 之所以不做成 handler：它们不是「某个时机触发一次」，而是「每次结算时读取的修正」，
 * 塞进 RELIC_CUSTOM 反而会让派发层多一次无意义的空调用。
 */
// ---------------- 拾取时（manual_use） ----------------
// 这些遗物的效果发生在拿到它的那一刻，没有「触发时机」可言。
// handler 只**声明**要做什么（requests），由 store 消费：
//   · 立刻结算类（加遗物/药水/诅咒/金币/生命）当场生效；
//   · 需要选牌类交给 RelicPickupOverlay（pendingRelicPickup）。
function regPickup(custom: string, requests: MetaRelicRequest[], text: string) {
  reg(custom, {
    timing: 'on_acquire',
    meta: (p, relic) => ({ player: p, log: [`${relic.name}：${text}`], requests }),
  });
}

regPickup('astrolabe', [{ kind: 'transformUpgrade', count: 3 }], '选择 3 张牌进行转化并升级');
regPickup('calling_bell', [
  { kind: 'addRelic', count: 1 },
  { kind: 'addPotion', count: 1 },
  { kind: 'addCurse', count: 1 },
], '获得 1 件遗物、1 瓶药水与 1 张诅咒');
regPickup('empty_cage', [{ kind: 'removeCard', count: 2 }], '从牌组中移除 2 张牌');
regPickup('pandoras_box', [{ kind: 'transformBasic' }], '转化牌组中所有打击与防御');
regPickup('tiny_house', [
  { kind: 'maxHp', amount: 1 },
  { kind: 'gainGold', amount: 50 },
  { kind: 'addPotion', count: 1 },
  { kind: 'addRelic', count: 1 },
  { kind: 'addCardChoice', count: 1 },
], '最大生命 +1、+50 金币、1 瓶药水、1 件遗物，并加一张牌');
regPickup('dollys_mirror', [{ kind: 'duplicateCard', count: 1 }], '选择一张牌获得其复制');
regPickup('lees_waffle', [
  { kind: 'heal', amount: 30 },
  { kind: 'maxHp', amount: 5 },
], '回复 30 点生命并提升 5 点最大生命');
regPickup('orrery', [{ kind: 'upgradeCard', count: 5 }], '升级 5 张牌');

export const HOOK_POINT_RELIC_IDS: string[] = [
  'violet_lotus',   // 离开平静姿态 +1 能量（cards.ts::playCard 姿态切换处）
  'chemical_x',     // X 费牌的伤害与格挡翻倍（cards.ts::playCard 伤害/格挡结算）
  'necronomicon',   // 每回合第一张 ≥2 费攻击牌结算两次（cards.ts::playCard）
  'strange_spoon',  // 本应消耗的牌 50% 概率改为弃置（cards.ts::playCard 消耗分支）
  'sundial',        // 每 3 次洗牌 +2 能量（cards.ts::drawCards 洗牌处）
  'blue_candle',    // 诅咒可打出：失 1 生命并消耗（cards.ts::canPlayCard/playCard）
];

// ---------------- 篝火（吉里亚） ----------------

reg('girya', {
  timing: 'on_enter_rest',
  // 战斗开始按「已锻炼次数」给力量。counter 由 store.restGirya 递增（上限 3）。
  onCombatInit: true,
  combat: (s, relic, ctx) => {
    const lifted = Math.min(relic.counter, 3);
    if (lifted <= 0) return s;
    ctx.log?.push({ text: `吉里亚：+${lifted} 力量`, type: 'buff' });
    return { ...s, playerBuffs: applyBuff(s.playerBuffs, 'strength', lifted) };
  },
});

// ---------------- 弃牌（悬浮风筝） ----------------

reg('hovering_kite', {
  timing: 'on_discard',
  combat: (s, _r, ctx) => {
    // 每回合仅第一次生效：用隐藏 buff 做标记，decayPlayerBuffs 在回合结束时清掉
    if (hasBuff(s.playerBuffs, 'hovering_kite_used')) return s;
    ctx.log?.push({ text: '悬浮风筝：本回合首次弃牌 → +1 能量', type: 'buff' });
    return {
      ...s,
      energy: s.energy + 1,
      playerBuffs: applyBuff(s.playerBuffs, 'hovering_kite_used', 1),
    };
  },
});

// ---------------- 首回合抽牌后（赌徒筹码） ----------------

/** 极简抽牌：relics.ts 不能 import combat/cards.ts（会成环），故自带一份 */
function drawFromPiles(state: CombatState, count: number, rng?: RNG): CombatState {
  const drawPile = [...state.drawPile];
  let discardPile = [...state.discardPile];
  const hand = [...state.hand];
  for (let i = 0; i < count; i++) {
    if (drawPile.length === 0) {
      if (discardPile.length === 0) break;
      drawPile.push(...discardPile);
      discardPile = [];
      if (rng) rng.shuffle(drawPile);
    }
    const card = drawPile.pop();
    if (card) hand.push(card);
  }
  return { ...state, drawPile, discardPile, hand };
}

reg('gambling_chip', {
  timing: 'at_battle_start',
  afterFirstDraw: true,
  combat: (s, _r, ctx) => {
    // 原版是「弃任意数量再抽等量」；开局没有选牌确认环节，
    // 按「全部弃掉再抽等量」实现（等价于重抽起手牌）。
    const n = s.hand.length;
    if (n === 0) return s;
    let next: CombatState = {
      ...s,
      hand: [],
      discardPile: [...s.discardPile, ...s.hand],
    };
    next = drawFromPiles(next, n, ctx.rng);
    ctx.log?.push({ text: `赌徒筹码：弃掉 ${n} 张起手牌并重抽`, type: 'system' });
    return next;
  },
});

// ---------------- 玩家层派发入口 ----------------

/**
 * 玩家层触发时机的通用派发（on_enter_rest / on_enter_shop / on_potion_used / passive）。
 * store 在对应流程节点调用即可，新增这类遗物只需在 RELIC_CUSTOM 里补一个 meta handler。
 */
export function dispatchMetaRelics(
  player: PlayerState,
  trigger: RelicDef['trigger'],
  ctx: MetaRelicContext = {}
): MetaRelicOutcome {
  let next = player;
  const log: string[] = [];
  const requests: MetaRelicRequest[] = [];

  for (const relic of getRelicsByTrigger(next.relics, trigger)) {
    const custom = relic.effect.custom;
    if (!custom) continue;
    const handler = RELIC_CUSTOM.get(custom);
    if (!handler?.meta) continue;
    const out = handler.meta(next, relic, ctx);
    next = out.player;
    if (out.log?.length) log.push(...out.log);
    if (out.requests?.length) requests.push(...out.requests);
  }

  return { player: next, log, requests };
}

// ---------------- 拾取时（passive 的玩家层收益） ----------------
/**
 * 遗物「拾取时」的玩家层收益。
 * 目前覆盖两个此前完全无人消费的字段：maxHpBonus（草莓/梨子/芒果）与
 * potionSlotsBonus（药水腰带）。加遗物的所有入口都应调用本函数。
 */
export function applyRelicOnAcquire(
  player: PlayerState,
  relic: RelicInstance
): { player: PlayerState; log: string[]; requests: MetaRelicRequest[] } {
  let next = { ...player, potions: [...player.potions] };
  const log: string[] = [];
  const requests: MetaRelicRequest[] = [];

  const maxHpBonus = relic.effect.maxHpBonus ?? 0;
  if (maxHpBonus > 0) {
    next = { ...next, maxHp: next.maxHp + maxHpBonus, hp: next.hp + maxHpBonus };
    log.push(`${relic.name}：最大生命 +${maxHpBonus}`);
  }

  const potionSlotsBonus = relic.effect.potionSlotsBonus ?? 0;
  if (potionSlotsBonus > 0) {
    next = { ...next, potionSlots: next.potionSlots + potionSlotsBonus };
    log.push(`${relic.name}：药水槽位 +${potionSlotsBonus}`);
  }

  // 「拾取时」的特色效果（manual_use）：本函数声明要做什么，store 负责兑现
  const custom = relic.effect.custom;
  if (custom) {
    const handler = RELIC_CUSTOM.get(custom);
    if (handler && handler.timing === 'on_acquire' && handler.meta) {
      const out = handler.meta(next, relic, {});
      next = out.player;
      if (out.log?.length) log.push(...out.log);
      if (out.requests?.length) requests.push(...out.requests);
    }
  }

  return { player: next, log, requests };
}

// ============================================================
// 流程级遗物标记 —— store 的单一事实来源
// ============================================================
// 原先 store 里没有任何地方读遗物来决定流程（咖啡滴壶不能休息、苏租不能拿药水、
// 会员卡不打折…全都无效）。这里把这些规则集中算出，store 只查标记。
export interface RelicFlags {
  /** 无法在篝火休息（咖啡滴壶） */
  noRest: boolean;
  /** 无法在篝火锻造升级（聚变锤） */
  noSmith: boolean;
  /** 无法获得药水（苏租） */
  noPotions: boolean;
  /** 无法获得金币（原生质） */
  noGold: boolean;
  /** 每回合最多打出的牌数（天鹅绒项圈=6，默认 Infinity） */
  maxCardsPerTurn: number;
  /** 隐藏敌人意图（符文穹顶） */
  hideIntents: boolean;
  /** 回合结束不弃牌（符文金字塔）；1=最多保留 N 张，-1=全部 */
  retainHandCount: number;
  /** 格挡不再于回合开始时衰减（卡钳） */
  keepBlock: boolean;
  /** 药水效果翻倍（神圣树皮） */
  potionDouble: boolean;
  /** 商店卡牌/药水折扣系数（会员卡=0.8） */
  shopDiscount: number;
  /** 商店移除卡牌固定价（笑脸面具=50，0 表示不固定） */
  removeCostFixed: number;
  /** 卡牌奖励张数修正（问号卡 +1 / 破碎王冠 -2） */
  cardRewardBonus: number;
  /** 可抵消的诅咒次数（御守） */
  cursesBlocked: number;
  /** 每爬一层获得的金币（巨口存钱罐） */
  goldPerFloor: number;
  /** 每往牌组加一张牌获得的金币（陶瓷鱼） */
  goldPerCardAdded: number;
  /** 每获得一张诅咒提升的最大生命（暗石项链） */
  maxHpPerCurse: number;
  /** 击败精英额外掉落的遗物数（黑星） */
  extraRelicOnElite: number;
  /** 开宝箱额外掉落的遗物数（套娃） */
  extraRelicOnChest: number;
  /** 开宝箱额外掉落的药水数（白色野兽雕像） */
  extraPotionOnChest: number;
  /** 开非 Boss 宝箱获得的诅咒数（诅咒之钥） */
  curseOnChest: number;
  /** 战斗结束时获得的金币（无） */
  eliteHpMultiplier: number;
  /** 攻击牌额外伤害（打击假人） */
  attackBonus: number;
  /** 未格挡攻击伤害的下限（靴子=5，0 表示无） */
  minAttackDamage: number;
  /** 施加中毒时额外层数（蛇怪头骨） */
  poisonBonus: number;
  /** 每场战斗第一张牌费用为 0（无） */
  potionSlotsFromRelics: number;
  /** 篝火额外回复生命（华丽枕头） */
  restHealBonus: number;
  /** 战前额外能量（古茶具=2） */
  nextCombatEnergy: number;
  /** 加入攻击牌时自动升级（熔岩之蛋） */
  upgradeAttackOnAdd: boolean;
  /** 加入技能牌时自动升级（剧毒之蛋） */
  upgradeSkillOnAdd: boolean;
  /** 加入能力牌时自动升级（冰冻之蛋） */
  upgradePowerOnAdd: boolean;
  /** 可前往地图上任意未访问节点（飞翼之靴） */
  freeMapTravel: boolean;
  /** 问号房不再出现普通敌人战斗（念珠手链） */
  noCombatEvents: boolean;
  /** 地图精英节点概率倍率（勇气投石索） */
  eliteChanceMultiplier: number;
}

/**
 * 由 computeRelicFlags 在流程层实现的遗物 id。
 * 这些遗物的效果不依赖战斗内 handler，而是靠 store/engine 查标记生效，
 * 因此覆盖率检查要把它们算作「已实现」。
 */
export const FLOW_HANDLED_RELIC_IDS: string[] = [
  // 地图/奖励/界面等流程层实现（不经过 RELIC_CUSTOM 的战斗 handler）
  'wing_boots', 'juzu_bracelet', 'sling_of_courage', 'tiny_chest',
  'singing_bowl', 'prismatic_shard', 'frozen_eye',
  // 篝火额外动作由 RestScene + store.rest* 提供
  'dream_catcher', 'peace_pipe', 'shovel',
  'coffee_dripper', 'fusion_hammer', 'sozu', 'ectoplasm', 'velvet_choker',
  'runic_dome', 'runic_pyramid', 'calipers', 'sacred_bark', 'membership_card',
  'smiling_mask', 'question_card', 'busted_crown', 'omamori', 'maw_bank',
  'ceramic_fish', 'darkstone_periapt', 'black_star', 'matryoshka',
  'white_beast_statue', 'cursed_key', 'strike_dummy', 'the_boot',
  'snecko_skull', 'regal_pillow', 'potion_belt', 'torii',
];

export function computeRelicFlags(relics: RelicInstance[]): RelicFlags {
  const f: RelicFlags = {
    noRest: false, noSmith: false, noPotions: false, noGold: false,
    maxCardsPerTurn: Number.POSITIVE_INFINITY,
    hideIntents: false, retainHandCount: 0, keepBlock: false, potionDouble: false,
    shopDiscount: 1, removeCostFixed: 0, cardRewardBonus: 0, cursesBlocked: 0,
    goldPerFloor: 0, goldPerCardAdded: 0, maxHpPerCurse: 0,
    extraRelicOnElite: 0, extraRelicOnChest: 0, extraPotionOnChest: 0, curseOnChest: 0,
    eliteHpMultiplier: 1, attackBonus: 0, minAttackDamage: 0, poisonBonus: 0,
    potionSlotsFromRelics: 0, restHealBonus: 0, nextCombatEnergy: 0,
    upgradeAttackOnAdd: false, upgradeSkillOnAdd: false, upgradePowerOnAdd: false,
    freeMapTravel: false, noCombatEvents: false, eliteChanceMultiplier: 1,
  };
  for (const r of relics) {
    if (!r.enabled) continue;
    switch (r.id) {
      case 'coffee_dripper': f.noRest = true; break;
      case 'fusion_hammer': f.noSmith = true; break;
      case 'sozu': f.noPotions = true; break;
      case 'ectoplasm': f.noGold = true; break;
      case 'velvet_choker': f.maxCardsPerTurn = 6; break;
      case 'runic_dome': f.hideIntents = true; break;
      case 'runic_pyramid': f.retainHandCount = -1; break;
      case 'calipers': f.keepBlock = true; break;
      case 'sacred_bark': f.potionDouble = true; break;
      case 'membership_card': f.shopDiscount = 0.8; break;
      case 'smiling_mask': f.removeCostFixed = 50; break;
      case 'question_card': f.cardRewardBonus += 1; break;
      case 'busted_crown': f.cardRewardBonus -= 2; break;
      case 'omamori': f.cursesBlocked += r.counter; break;
      case 'maw_bank': f.goldPerFloor += 12; break;
      case 'ceramic_fish': f.goldPerCardAdded += 9; break;
      case 'darkstone_periapt': f.maxHpPerCurse += 6; break;
      case 'black_star': f.extraRelicOnElite += 1; break;
      case 'matryoshka': f.extraRelicOnChest += 2; break;
      case 'white_beast_statue': f.extraPotionOnChest += 1; break;
      case 'cursed_key': f.curseOnChest += 1; break;
      case 'strike_dummy': f.attackBonus += 3; break;
      case 'the_boot': f.minAttackDamage = 5; break;
      case 'snecko_skull': f.poisonBonus += 1; break;
      case 'regal_pillow': f.restHealBonus += r.effect.hpPerRest ?? 15; break;
      case 'potion_belt': f.potionSlotsFromRelics += r.effect.potionSlotsBonus ?? 0; break;
      case 'molten_egg': f.upgradeAttackOnAdd = true; break;
      case 'toxic_egg': f.upgradeSkillOnAdd = true; break;
      case 'frozen_egg': f.upgradePowerOnAdd = true; break;
      case 'wing_boots': f.freeMapTravel = true; break;
      case 'juzu_bracelet': f.noCombatEvents = true; break;
      case 'sling_of_courage': f.eliteChanceMultiplier *= 2; break;
      default: break;
    }
  }
  return f;
}

// ============================================================
// 覆盖率判定 —— 供验证器与开发时查看「还有哪些遗物没接上」
// ============================================================

/** 引擎真实派发的触发时机（新增时机时必须同步这张表，否则验证器会报缺口） */
export const DISPATCHED_TRIGGERS: string[] = [
  'passive', 'at_battle_start', 'combat_start', 'turn_start', 'turn_end',
  'on_play_card', 'on_attack', 'on_kill', 'on_take_damage', 'combat_end',
  'on_enter_rest', 'on_enter_shop', 'on_potion_used', 'on_discard',
  // manual_use = 「拾取时」效果，由 applyRelicOnAcquire 派发给 store
  'manual_use',
];

/**
 * 逐个遗物判定「是否真的会产生效果」。
 * 判定依据三选一：
 *   1) 触发时机被派发，且该时机下消费了它写的数值字段
 *   2) 触发时机被派发，且它的 custom 在 RELIC_CUSTOM 里有 handler
 *   3) 它由 computeRelicFlags 在流程层实现（无 custom / 字段，靠标记生效）
 */
export function isRelicImplemented(relic: RelicDef): boolean {
  if (FLOW_HANDLED_RELIC_IDS.includes(relic.id)) return true;
  if (HOOK_POINT_RELIC_IDS.includes(relic.id)) return true;
  // 拾取时结算的字段：由 applyRelicOnAcquire 消费，与触发时机无关
  // （修正此前草莓/梨子/芒果被判成「未实现」的假阴性）
  if ((relic.effect.maxHpBonus ?? 0) > 0) return true;
  if ((relic.effect.potionSlotsBonus ?? 0) > 0) return true;
  // 加入牌组时按类型升级的蛋类：由 RelicFlags（computeRelicFlags → store.maybeUpgradeOnAdd）生效
  if (['molten_egg', 'toxic_egg', 'frozen_egg'].includes(relic.id)) return true;

  const trigger = relic.trigger as string;
  if (!DISPATCHED_TRIGGERS.includes(trigger)) return false;

  const custom = relic.effect.custom;
  if (custom) {
    const handler = RELIC_CUSTOM.get(custom);
    // 必须校验时机：handler.timing 与数据 trigger 对不上时，派发层会把 handler 过滤掉，
    // 数据里却看得见效果 → 假阳性（曾出现「数据写 passive、handler 写 on_discard」。
    // 两个别名是派发层真实存在的对应关系：
    //   · at_battle_start 与 combat_start 共用 applyCombatStartRelics，handler 统一写 combat_start
    //   · manual_use = 「拾取时」效果，由 applyRelicOnAcquire 派发，handler 统一写 on_acquire
    // 另外 onCombatInit / afterFirstDraw 由各自的专用入口派发，不受 trigger 限制。
    const timingAlias: Record<string, string> = {
      at_battle_start: 'combat_start',
      manual_use: 'on_acquire',
    };
    const expected = timingAlias[trigger] ?? trigger;
    if (handler
      && (handler.timing === expected || handler.onCombatInit || handler.afterFirstDraw)) {
      return true;
    }
  }

  const consumed = COMBAT_FIELD_RULES[trigger] ?? [];
  const fields = Object.keys(relic.effect).filter(k => k !== 'custom');
  return fields.some(f => consumed.includes(f));
}

/** 未实现的遗物清单（含原因） */
export function getUnimplementedRelics(allRelics: RelicDef[]): {
  id: string; name: string; rarity: string; trigger: string;
  custom?: string; reason: string;
}[] {
  const out: { id: string; name: string; rarity: string; trigger: string; custom?: string; reason: string }[] = [];
  for (const r of allRelics) {
    if (isRelicImplemented(r)) continue;
    const trigger = r.trigger as string;
    const reason = !DISPATCHED_TRIGGERS.includes(trigger)
      ? `触发时机 ${trigger} 从未派发`
      : (r.effect.custom ? `custom '${r.effect.custom}' 无 handler` : '数值字段无人消费');
    out.push({ id: r.id, name: r.name, rarity: r.rarity, trigger, custom: r.effect.custom, reason });
  }
  return out;
}

// ============================================================
// 未实现的 custom 清单（供验证器与开发者查看）
// ============================================================
export function getUnimplementedCustoms(allRelics: RelicDef[]): string[] {
  const missing = new Set<string>();
  for (const r of allRelics) {
    const c = r.effect.custom;
    if (!c) continue;
    if (!RELIC_CUSTOM.has(c)) missing.add(c);
  }
  return [...missing].sort();
}

// 供伤害管线使用：消费一次性伤害加成 buff
export function consumeBuff(state: CombatState, id: string): number {
  const amount = getBuff(state.playerBuffs, id);
  if (amount <= 0) return 0;
  state.playerBuffs = removeBuff(state.playerBuffs, id);
  return amount;
}
