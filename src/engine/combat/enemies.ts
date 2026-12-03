import type {
  CombatState, EnemyDef, EnemyInstance, EnemyMove, EnemyStartBuffs,
  AscMoveValues, CardInstance, BuffStack,
} from '../../types';
import { RNG } from '../../rng';
import {
  applyBuff, getBuff, setBuff, hasBuff, tryArtifact,
} from './buffs';
import {
  calcEnemyAttackDamage, dealDamageToPlayer, dealDamageToEnemy,
} from './damage';
import { getStanceDamageMultiplier } from './stances';
import { channelOrb } from './orbs';
import { getCard } from '../../data/cards';
import { getEnemy } from '../../data/enemies';
import { getAscensionMods, enemyKindOf } from '../ascension';
import type { EnemyKind } from '../ascension';

// ============================================================
// 敌人系统
// - createEnemy: 从 def 创建实例（含 ascension 调整）
// - pickNextMove: AI 选择下回合招式
// - executeEnemyTurn: 执行敌人意图
// ============================================================

let enemyUidCounter = 0;
export function reserveEnemyUids(next: number): void {
  enemyUidCounter = Math.max(enemyUidCounter, next);
}
function enemyUid(): string {
  return `e_${enemyUidCounter++}`;
}

// ============================================================
// 时空扭曲（时间吞噬者）—— wiki Time Warp:
//   "Whenever you play some amount of cards, ends your turn and gains 2 Strength.
//    Playing 12 cards triggers this."
// 计数**整场累计**（不随回合重置），触发后归零重新计数。
// ============================================================
export const TIME_WARP_TRIGGER = 12;
export const TIME_WARP_STRENGTH = 2;
/** 复仇女神「隔回合无形」：第几个己方回合结束时获得 1 层（wiki: every other turn，从第 2 回合起生效） */
export const NEMESIS_INTANGIBLE_START = 1;
/** 小鬼帮的成员 id —— 头目的「集结」与 AI 概率都按**场上小鬼数量**分档 */
export const GREMLIN_KINDS = ['mad_gremlin', 'sneaky_gremlin', 'fat_gremlin', 'shield_gremlin', 'gremlin_wizard'];
/** 集结！同时最多存在的小鬼数（wiki: No more than 3 small Gremlins can be present at once） */
export const GREMLIN_MAX_ON_FIELD = 3;
/** 生命链接（暗灵）：死亡后需要几个己方回合复活（wiki: revives in 2 turns） */
export const LIFE_LINK_REVIVE_TURNS = 2;

/**
 * 取某招式在**当前飞升档**下的逐招覆盖值（原版逐招定义，见 `EnemyMove.asc`）。
 *   · A17/A18/A19（harderMoves）生效时优先取 hard，没有则退回 normal
 *   · A2/A3/A4 生效时才取 normal —— 未开飞升时这些数值本来就不该生效
 * 返回 null = 该招式没有逐招数据，调用方回退到 `engine/ascension.ts` 的按类型近似加成。
 */
export function moveAscOverride(
  move: EnemyMove | undefined,
  kind: EnemyKind,
  ascension: number,
): AscMoveValues | null {
  if (!move?.asc) return null;
  const mods = getAscensionMods(ascension);
  // 注意：这里回退的是 `?? {}` 而不是 `?? null` —— 
  // 招式写了 asc（哪怕空对象）就等于「逐招登记过」，调用方据此**不再回退类型近似**。
  // 空对象 = 该档不改任何数值（例：鸟的啄击只覆盖段数，伤害本来就不变）。
  if (mods.harderMoves[kind]) return move.asc.hard ?? move.asc.normal ?? {};
  if (mods.damageBonus[kind] > 0) return move.asc.normal ?? {};
  return null;
}

/**
 * 推进「生命链接」的复活计时（每结束一个敌人回合调用一次）。
 * 时序对齐 wiki：死亡当回合显示「复生中…」（什么都不做），下一个己方回合才真正复活。
 */
export function tickLifeLinkRevives(state: CombatState): CombatState {
  if (!state.enemies.some(e => (e.reviveIn ?? 0) > 0)) return state;
  const restoredNames: string[] = [];
  const pendingNames: string[] = [];
  const enemies = state.enemies.map(e => {
    const left = e.reviveIn ?? 0;
    if (left <= 0) return e;
    if (left > 1) {
      pendingNames.push(e.def.name);
      return { ...e, reviveIn: left - 1 };
    }
    restoredNames.push(e.def.name);
    return {
      ...e,
      isDead: false,
      currentHp: Math.max(1, Math.floor(e.maxHp / 2)),   // wiki: Revives with 50% HP
      reviveIn: undefined,
      block: 0,
      // 复活后要有招式可打，否则 setIntentFromNextMove 会留下空意图
      nextMoveId: e.def.firstMove ?? e.def.moves[0]?.id,
    };
  });
  const log: EnemyMoveLog[] = [];
  for (const n of pendingNames) log.push({ text: `${n} 正在复生…`, type: 'system' });
  for (const n of restoredNames) log.push({ text: `${n} 复活了！回复至 50% 生命`, type: 'crit' });
  return {
    ...state,
    enemies,
    combatLog: log.length > 0 ? [...state.combatLog, ...log].slice(-50) : state.combatLog,
  };
}

/**
 * 取某敌人在**当前飞升档**下的开局 buff（基值 + 逐敌升档覆盖）。
 *
 * 档位判定与 `moveAscOverride` 完全一致（同一套 A2/A3/A4 与 A17/A18/A19 判定）：
 * hard 存在时覆盖 normal，两者都不生效时返回基值。
 * ⚠️ 与招式不同：**基值永远生效**，升档只是覆盖某几个字段（不是「档位没开就不给 buff」）。
 */
export function resolveStartBuffs(def: EnemyDef, ascension: number): EnemyStartBuffs | undefined {
  const base = def.startBuffs;
  const asc = def.ascStartBuffs;
  if (!asc) return base;
  const kind = enemyKindOf(def);
  const mods = getAscensionMods(ascension);
  const patch = mods.harderMoves[kind]
    ? (asc.hard ?? asc.normal)
    : (mods.damageBonus[kind] > 0 ? asc.normal : undefined);
  if (!patch) return base;
  return { ...(base ?? {}), ...patch };
}

export function createEnemy(def: EnemyDef, ascension: number = 0, rng?: RNG): EnemyInstance {
  const mods = getAscensionMods(ascension);
  const kind = enemyKindOf(def);
  // A7/A8/A9：对应类型的敌人改用 hpRange（更高血量档）。数据里 hpRange 的注释标明了档位。
  const useAscHp = mods.useHpRange[kind] && def.hpRange;
  const [minHp, maxHp] = useAscHp ? def.hpRange! : def.maxHp;
  // HP 在范围内随机（使用 seeded RNG 保证可复现）
  const hp = rng ? rng.int(minHp, maxHp) : minHp + Math.floor(Math.random() * (maxHp - minHp + 1));

  // 开局自带的常驻能力（板甲/工件/荆棘/再生/力量…，见 EnemyDef.startBuffs）
  let buffs: BuffStack[] = [];
  const sb = resolveStartBuffs(def, ascension);
  if (sb) {
    if (sb.strength) buffs = applyBuff(buffs, 'strength', sb.strength);
    if (sb.dexterity) buffs = applyBuff(buffs, 'dexterity', sb.dexterity);
    if (sb.artifact) buffs = applyBuff(buffs, 'artifact', sb.artifact);
    if (sb.regen) buffs = applyBuff(buffs, 'monster_regen', sb.regen);
    if (sb.thorns) buffs = applyBuff(buffs, 'thorns', sb.thorns);
    if (sb.platedArmor) buffs = applyBuff(buffs, 'plated_armor', sb.platedArmor);
    if (sb.angry) buffs = applyBuff(buffs, 'angry', sb.angry);
    if (sb.barricade) buffs = applyBuff(buffs, 'barricade', sb.barricade);
    if (sb.malleable) buffs = applyBuff(buffs, 'malleable', sb.malleable);
    if (sb.reactive) buffs = applyBuff(buffs, 'reactive', sb.reactive);
    if (sb.flying) buffs = applyBuff(buffs, 'flying', sb.flying);
    // 时空扭曲：计数型，**必须用 setBuff**（applyBuff 会丢掉 amount 0，计数器就建不出来）
    if (sb.timeWarp !== undefined) buffs = setBuff(buffs, 'time_warp', sb.timeWarp);
    if (sb.lifeLink) buffs = applyBuff(buffs, 'life_link', sb.lifeLink);
    if (sb.curiosity) buffs = applyBuff(buffs, 'curiosity', sb.curiosity);
  }

  // 开局随机伤害（暗灵·啃咬）：范围按飞升档选取，**开局抽一次、整场不变**。
  // 档位判定与 moveAscOverride 一致：hard 覆盖 normal，硬档没写就回退 normal。
  let rolledDamage: Record<string, number> | undefined;
  for (const m of def.moves) {
    if (!m.randomDamage) continue;
    const range = (mods.harderMoves[kind]
      ? (m.ascRandomDamage?.hard ?? m.ascRandomDamage?.normal)
      : (mods.damageBonus[kind] > 0 ? m.ascRandomDamage?.normal : undefined)) ?? m.randomDamage;
    const [lo, hi] = range;
    const val = rng ? rng.int(lo, hi) : lo + Math.floor(Math.random() * (hi - lo + 1));
    (rolledDamage ??= {})[m.id] = val;
  }

  // 消退（瞬逝）：A17+ 多活 1 回合（wiki: Fading 5 / A17+ 6）
  let aiState = def.startAiState ? { ...def.startAiState } : undefined;
  if (def.fadingTurns) {
    const turns = def.fadingTurns + (mods.harderMoves[kind] ? 1 : 0);
    aiState = { ...(aiState ?? {}), turnsLeft: turns };
  }

  return {
    uid: enemyUid(),
    def,
    currentHp: hp,
    maxHp: hp,
    block: def.startBlock ?? 0,
    buffs,
    intent: def.moves[0]?.intent ?? { type: 'unknown', description: '未知' },
    nextMoveId: def.firstMove,
    moveHistory: [],
    isDead: false,
    isEscaped: false,
    phase: 1,
    ascension,
    ...(aiState ? { aiState } : {}),
    ...(rolledDamage ? { rolledDamage } : {}),
  };
}

// AI 选择下回合招式
// StS 规则：不能连续 3 次同一招（多数敌人）
// 注意：moveHistory 由 executeEnemyTurn 在执行后写入，这里只读取历史来决策，
// 因此 pattern / phase2 的索引可以用 moveHistory.length 直接推算。
export function pickNextMove(enemy: EnemyInstance, rng: RNG, ascension: number = 0): EnemyInstance {
  if (enemy.def.moves.length === 0) return enemy;
  if (enemy.def.moves.length === 1) {
    return { ...enemy, nextMoveId: enemy.def.moves[0].id };
  }

  const hist = enemy.moveHistory;
  let moveId: string | undefined;

  // ---- 自定义 AI 脚本（customAi）----
  if (enemy.def.customAi) {
    // 守护者：记录自上次决策以来的 HP 变化，累计承受伤害（模式切换依据）
    if (enemy.def.customAi === 'the_guardian') {
      const ai = enemy.aiState ?? {};
      const lastHp = typeof ai.lastHp === 'number' ? ai.lastHp : enemy.maxHp;
      const taken = Math.max(0, lastHp - enemy.currentHp);
      const dmgAcc = ((ai.dmgAcc as number) ?? 0) + taken;
      const threshold = (ai.threshold as number) ?? 30;
      const nextAi: Record<string, number | string | boolean> = {
        ...ai, lastHp: enemy.currentHp, dmgAcc,
        mode: ai.mode === 'defensive' ? 'defensive' : 'offensive',
      };
      if (nextAi.mode === 'offensive' && dmgAcc >= threshold) nextAi.pendingDefensive = true;
      return { ...enemy, aiState: nextAi, nextMoveId: pickCustomAiMove({ ...enemy, aiState: nextAi }, rng, ascension) };
    }
    return { ...enemy, nextMoveId: pickCustomAiMove(enemy, rng, ascension) };
  }

  // Boss 第二阶段：优先使用专属招式顺序
  if (enemy.phase >= 2 && enemy.def.phase2MovePattern && enemy.def.phase2MovePattern.length > 0) {
    moveId = enemy.def.phase2MovePattern[hist.length % enemy.def.phase2MovePattern.length];
  }

  // Sequential enemies without an explicit pattern cycle through their declared moves.
  if (!moveId && (enemy.def.aiType === 'sequential' || enemy.def.aiType === 'pattern')) {
    const explicit = enemy.def.movePattern;
    const pattern = explicit?.length ? explicit : enemy.def.aiType === 'sequential' ? enemy.def.moves.map(move => move.id) : [];
    if (pattern.length) {
      const start = explicit?.length || !enemy.def.firstMove ? 0 : Math.max(0, pattern.indexOf(enemy.def.firstMove));
      const offset = typeof enemy.aiState?.patternOffset === 'number' ? enemy.aiState.patternOffset : 0;
      moveId = pattern[(hist.length + start + offset) % pattern.length];
    }
  }

  // 随机 AI（避免连续 3 次同一招）
  if (!moveId) {
    const lastMove = hist[hist.length - 1];
    const lastMoveCount = lastMove
      ? hist.slice(-3).filter(m => m === lastMove).length
      : 0;

    let candidates = enemy.def.moves;
    if (lastMoveCount >= 2) {
      const filtered = enemy.def.moves.filter(m => m.id !== lastMove);
      if (filtered.length > 0) candidates = filtered;
    }
    // A17/A18/A19：对应类型的敌人更偏向攻击型招式。
    // 原版是「换一套更难缠的招式组合」，本项目没有为每个敌人准备升档 moveset，
    // 这里用「攻击招在随机池里出现两次」近似（选中概率翻倍）。
    if (getAscensionMods(ascension).harderMoves[enemyKindOf(enemy.def)]) {
      const attacks = candidates.filter(m => m.intent.type.includes('attack'));
      if (attacks.length > 0) candidates = [...candidates, ...attacks];
    }
    moveId = rng.pick(candidates).id;
  }

  return { ...enemy, nextMoveId: moveId };
}

// 自定义 AI 脚本：不依赖 movePattern 的特殊敌人（Boss / 精英专属行为）
function pickCustomAiMove(enemy: EnemyInstance, rng: RNG, ascension: number = 0): string {
  const def = enemy.def;
  const hist = enemy.moveHistory;
  const ai = enemy.aiState ?? {};
  const last = hist[hist.length - 1] ?? '';

  switch (def.customAi) {
    // 拉加瓦林：沉睡（最多 3 回合，被打醒则眩晕 1 回合）→ 攻击→攻击→吸魂 循环
    case 'lagavulin': {
      const awake = (ai.awake as boolean) || enemy.currentHp < enemy.maxHp;
      if (!awake) return 'sleep';
      const seq = ['attack', 'attack', 'siphon_soul'];
      return seq[hist.length % seq.length];
    }

    // 史莱姆首领：黏液喷射→蓄力→猛砸 循环（≤50% 血时在 executeEnemyTurn 里分裂）
    case 'slime_boss': {
      const seq = ['goop_spray', 'preparing', 'slam'];
      return seq[hist.length % seq.length];
    }

    // 六火灵：激活→分割→（灼烧→冲撞→灼烧→冲撞→燃焰→地狱火）循环
    case 'hexaghost': {
      if (hist.length === 0) return 'activate';
      if (hist.length === 1) return 'divider';
      const cycle = ['sear', 'tackle', 'sear', 'tackle', 'inflame', 'inferno'];
      return cycle[(hist.length - 2) % cycle.length];
    }

    // 守护者：攻击模式循环；累计承受 30 伤害切防御；双重猛砸切回攻击（阈值 +10）
    case 'the_guardian': {
      if (ai.pendingDefensive) return 'defensive_mode';
      if (ai.mode === 'defensive') {
        if (last === 'defensive_mode') return 'roll_attack';
        if (last === 'roll_attack') return 'twin_slam';
        return 'twin_slam';
      }
      if (last === 'twin_slam') return 'charging_up';
      const off: Record<string, string> = {
        charging_up: 'fierce_bash',
        fierce_bash: 'vent_steam',
        vent_steam: 'whirlwind',
        whirlwind: 'charging_up',
      };
      return off[last] ?? 'charging_up';
    }

    // 盾牌小鬼：一直保护队友（只剩自己时改用盾击）
    case 'shield_gremlin': {
      const allyCount = (ai.allyCount as number) ?? 0;
      return allyCount > 0 ? 'protect' : 'shield_bash';
    }

    // 小鬼巫师：蓄能×2 → 终极爆破；之后每蓄能×3 → 终极爆破
    case 'gremlin_wizard': {
      const blasts = hist.filter(m => m === 'ultimate_blast').length;
      const need = blasts === 0 ? 2 : 3;
      const sinceBlast = hist.length - (hist.lastIndexOf('ultimate_blast') + 1);
      return sinceBlast < need ? 'charging' : 'ultimate_blast';
    }

    // ---------- 第二幕 ----------
    case 'chosen': {
      if (hist.length === 0) return 'poke';
      if (hist.length === 1) return 'hex';
      if (hist.length % 2 === 0) return rng.next() < 0.5 ? 'debilitate' : 'drain';
      return rng.next() < 0.6 ? 'poke' : 'zap';
    }

    case 'shelled_parasite': {
      const pool = ['double_strike', 'life_suck', 'fell'].filter(m => m !== last);
      return rng.pick(pool);
    }

    case 'spheric_guardian': {
      if (hist.length === 0) return 'activate';
      if (hist.length === 1) return 'debuff_attack';
      return last === 'slam' ? 'harden' : 'slam';
    }

    case 'snecko': {
      if (hist.length === 0) return 'perplexing_glare';
      return rng.next() < 0.6 ? 'bite' : 'tail_whip';
    }

    // 神秘者：60% 攻击 / 40% 祝福（治疗需要看队友血量，pickNextMove 拿不到全场状态，暂不选）
    case 'mystic':
      return rng.next() < 0.6 ? 'attack' : 'buff';

    case 'mugger': {
      if (hist.length < 2) return 'mug';
      if (last === 'smoke_bomb') return 'lunge';
      return rng.next() < 0.5 ? 'lunge' : 'smoke_bomb';
    }

    // 小鬼头目：按**场上小鬼数量**分档（wiki Pattern 节）
    //   0 只：集结 75% / 刺击 25%
    //   1 只：上招是「鼓舞」→ 集结 50% / 刺击 50%；否则 → 集结 62.5% / 鼓舞 37.5%
    //   ≥2 只：鼓舞 66% / 刺击 34%
    // 且「任何意图都不能连续两次」，因此最后要按上一招过滤。
    case 'gremlin_leader': {
      const n = typeof enemy.aiState?.gremlinCount === 'number' ? enemy.aiState.gremlinCount : 2;
      let table: [string, number][];
      if (n === 0) table = [['rally', 75], ['stab', 25]];
      else if (n === 1) {
        table = last === 'encourage'
          ? [['rally', 50], ['stab', 50]]
          : [['rally', 62.5], ['encourage', 37.5]];
      } else table = [['encourage', 66], ['stab', 34]];

      let pool = table.filter(([m]) => m !== last);
      if (pool.length === 0) pool = [['rally', 1]];
      const total = pool.reduce((s, [, w]) => s + w, 0);
      let roll = rng.next() * total;
      for (const [m, w] of pool) {
        roll -= w;
        if (roll <= 0) return m;
      }
      return pool[pool.length - 1][0];
    }

    case 'book_of_stabbing': {
      if (last === 'big_stab') return 'multi_stab';
      return rng.next() < 0.85 ? 'multi_stab' : 'big_stab';
    }

    case 'bronze_automaton': {
      const seq = ['spawn_orbs', 'flail', 'boost', 'flail', 'boost', 'hyper_beam', 'stunned'];
      return seq[Math.min(hist.length, seq.length - 1)];
    }

    case 'bronze_orb': {
      if (!hist.includes('stasis') && rng.next() < 0.75) return 'stasis';
      return rng.next() < 0.7 ? 'support_beam' : 'beam';
    }

    // 冠军：前半随机（每第 4 回合嘲讽），低于 50% 血用愤怒进二阶段，之后 2 随机 + 处决
    case 'the_champ': {
      const phase2 = enemy.phase >= 2;
      if (!phase2 && enemy.currentHp / enemy.maxHp < 0.5) return 'anger';
      if (phase2) {
        if (last === 'anger') return 'execute';
        const sinceExecute = hist.lastIndexOf('execute');
        if (sinceExecute >= 0 && hist.length - 1 - sinceExecute >= 2) return 'execute';
        const pool = ['heavy_slash', 'face_slap', 'defensive_stance', 'gloat'].filter(m => m !== last);
        return rng.pick(pool);
      }
      if (hist.length > 0 && (hist.length + 1) % 4 === 0) return 'taunt';
      const pool = ['heavy_slash', 'heavy_slash', 'heavy_slash', 'face_slap', 'face_slap', 'defensive_stance', 'gloat']
        .filter(m => m !== last);
      return rng.pick(pool);
    }

    case 'the_collector': {
      if (hist.length === 0) return 'spawn';
      if ((hist.length + 1) % 4 === 0) return 'mega_debuff';
      if (last === 'buff') return 'fireball';
      return rng.next() < 0.55 ? 'fireball' : 'buff';
    }

    // ---------- 第三幕 ----------
    case 'giant_head':
      if (hist.length < 4) return rng.next() < 0.5 ? 'count' : 'glare';
      return 'it_is_time';

    case 'nemesis': {
      if (hist.length === 0) return rng.next() < 0.5 ? 'tri_burn' : 'tri_attack';
      const pool = ['tri_burn', 'tri_attack', 'scythe'].filter(m => m !== last);
      return rng.pick(pool);
    }

    case 'reptomancer': {
      if (hist.length === 0) return 'spawn_dagger';
      const pool = ['spawn_dagger', 'big_bite', 'snake_strike'].filter(m => m !== last);
      return rng.pick(pool);
    }

    case 'awakened_one': {
      if (enemy.phase >= 2) {
        if (last === 'rebirth') return 'dark_echo';
        return rng.next() < 0.5 ? 'tackle' : 'sludge';
      }
      if (hist.length === 0) return 'slash';
      return rng.next() < 0.25 ? 'soul_strike' : 'slash';
    }

    // 时间吞噬者：低于半血且未用过加速时优先加速
    case 'time_eater': {
      const usedHaste = hist.includes('haste');
      if (!usedHaste && enemy.currentHp / enemy.maxHp < 0.5) return 'haste';
      if (last === 'reverberate') return rng.next() < 0.5 ? 'head_slam' : 'ripple';
      return rng.next() < 0.45 ? 'reverberate' : (rng.next() < 0.6 ? 'head_slam' : 'ripple');
    }

    // ---------- 第三幕普通敌人（补全）----------

    // 劫掠者：前两回合「抢夺」→ 50% 猛冲 / 50% 烟雾弹 → 烟雾弹后一回合逃跑
    case 'looter': {
      if (last === 'smoke_bomb') return 'escape';
      if (hist.length < 2) return 'mug';
      if (last === 'lunge') return 'smoke_bomb';
      return rng.next() < 0.5 ? 'lunge' : 'smoke_bomb';
    }

    // 巨口：首招咆哮；猛击 ↔ 狼吞虎咽 各半，狼吞虎咽之后必接垂涎
    case 'the_maw': {
      if (hist.length === 0) return 'roar';
      if (last === 'nom_nom') return 'drool';
      return rng.next() < 0.5 ? 'slam' : 'nom_nom';
    }

    // 尖塔增生（wiki 原文）：玩家没有「收束」时 50% 收束 / 50% 快速冲撞；
    // 玩家已有「收束」或上回合用过「收束」时 50% 快速冲撞 / 50% 重砸。
    // 「收束」是 Intensity 类（刷新而非叠加）且整场不衰减 —— 所以「收束」整场只施加一次，
    // 之后转为「快速冲撞 / 重砸」轮换。A17+ 第一回合必定收束。
    case 'spire_growth': {
      const constricted = ai.constrictedActive === true;
      if (constricted || last === 'constrict') {
        return rng.next() < 0.5 ? 'quick_tackle' : 'smash';
      }
      if (hist.length === 0 && getAscensionMods(ascension).harderMoves[enemyKindOf(def)]) {
        return 'constrict';
      }
      return rng.next() < 0.5 ? 'constrict' : 'quick_tackle';
    }

    // 瞬逝：只有一招，逐回合加伤
    case 'transient':
      return 'attack';

    // 鸟：飞行中 啄击 50% / 啼叫 30% / 俯冲 20%（首回合不出俯冲；啼叫与俯冲不连出、
    // 啄击不连出三次）；被打落后固定走 眩晕 → 头槌 → 起飞 三步再回飞行。
    // wiki: "Byrd never starts with Swoop." / 地面序列 "Stunned → Headbutt → Go Airborne"
    case 'byrd': {
      if (getBuff(enemy.buffs, 'flying') <= 0) {
        // 地面三步用 moveHistory 推导，不需要额外的 aiState 计数
        if (last === 'stunned') return 'headbutt';
        if (last === 'headbutt') return 'go_airborne';
        return 'stunned';
      }
      // 权重 10 格：啄击 5 / 啼叫 3 / 俯冲 2
      const weighted = ['peck', 'peck', 'peck', 'peck', 'peck', 'caw', 'caw', 'caw', 'swoop', 'swoop'];
      // 约束（wiki）：啼叫与俯冲不能连出；啄击可以连出但最多两次。
      // 起点不能是俯冲（wiki: "Byrd never starts with Swoop."）
      let pool = weighted.filter(id => (id === 'peck'
        ? !hist.slice(-2).every(x => x === 'peck')
        : id !== last));
      if (hist.length === 0) pool = pool.filter(id => id !== 'swoop');
      if (pool.length === 0) pool = ['peck'];
      return rng.pick(pool);
    }

    // 蠕动团：首回合在「连环击 / 重击 / 削弱攻击」里等概率；
    // 之后 寄生 10% / 格挡攻击 30% / 削弱攻击 20% / 连环击 30% / 重击 10%，
    // 寄生仅一次，且同一招不能连续两次（Reactive 重掷后同样受此约束）
    case 'writhing_mass': {
      const parasiteUsed = hist.includes('parasite');
      const weighted: [string, number][] = [
        ['parasite', parasiteUsed ? 0 : 1],
        ['block_attack', 3],
        ['debuff_attack', 2],
        ['multi_hit', 3],
        ['big_hit', 1],
      ];
      let pool: string[] = hist.length === 0
        ? ['multi_hit', 'big_hit', 'debuff_attack']
        : weighted.flatMap(([id, w]) => (w > 0 ? Array(w).fill(id) as string[] : []));
      pool = pool.filter(id => id !== last);
      if (pool.length === 0) pool = def.moves.filter(m => m.id !== last).map(m => m.id);
      return rng.pick(pool);
    }

    default:
      return rng.pick(def.moves).id;
  }
}

// 设置敌人意图（基于 nextMoveId）
function enemyAttackProfile(enemy: EnemyInstance, state: Pick<CombatState, 'ascension' | 'stance'>) {
  const move = enemy.def.moves.find(entry => entry.id === enemy.nextMoveId);
  const kind = enemyKindOf(enemy.def);
  const override = moveAscOverride(move, kind, state.ascension);
  const rolled = move?.randomDamage !== undefined && enemy.rolledDamage?.[move.id] !== undefined;
  const bonus = override || rolled ? 0 : (enemy.def.ascDamageBonus ?? getAscensionMods(state.ascension).damageBonus[kind]);
  const baseDamage = Math.floor(((enemy.intent.damage ?? 0) + bonus) * getStanceDamageMultiplier(state.stance, 'enemy'));
  return { baseDamage, hits: override?.hits ?? enemy.intent.hits ?? 1 };
}

export function getEnemyAttackIntent(enemy: EnemyInstance, state: Pick<CombatState, 'ascension' | 'stance' | 'playerBuffs'>) {
  if (!enemy.intent.type.includes('attack') || !enemy.intent.damage) return;
  const { baseDamage, hits } = enemyAttackProfile(enemy, state);
  return { damage: calcEnemyAttackDamage(baseDamage, enemy, state.playerBuffs), hits };
}

export function setIntentFromNextMove(enemy: EnemyInstance): EnemyInstance {
  if (!enemy.nextMoveId) return enemy;
  const move = enemy.def.moves.find(m => m.id === enemy.nextMoveId);
  if (!move) return enemy;
  const intent = { ...move.intent };
  // 开局随机伤害（暗灵·啃咬）：把开局实际抽到的 N 写进意图，
  // 否则玩家看到的会是数据里的基准值，与实际伤害不符。
  const rolled = move.randomDamage ? enemy.rolledDamage?.[move.id] : undefined;
  if (typeof rolled === 'number') {
    intent.damage = rolled;
    intent.description = `造成 ${rolled} 点伤害（开局随机确定）。`;
  }
  // 逐招飞升覆盖：意图里显示的**伤害 / 段数 / 格挡**都要是**当前档位的值** ——
  // 否则 A2 的玩家看到 A0 的数字、却挨到 A2 的伤害。
  // 这也是「有逐招数据的招式不吃类型近似」的前提：值已经在这里换好了。
  // （档位从实例上读 —— createEnemy 写入的 ascension。）
  const moveOv = moveAscOverride(move, enemyKindOf(enemy.def), enemy.ascension ?? 0);
  if (moveOv?.damage !== undefined) intent.damage = moveOv.damage;
  if (moveOv?.block !== undefined) intent.block = moveOv.block;
  // ⚠️ strength/dexterity 只在**没有 custom 的招式**上覆盖：
  //    由 custom 负责数字的招式（鼓舞 / 激怒 / 防御模式…）自己会读 asc，
  //    这里再改一遍会让它算两次（实测鼓舞 A3 变成 8 而不是 4）。
  if (intent.ritual !== undefined) {
    intent.ritual = moveOv?.strength ?? intent.ritual;
    intent.description = '获得 ' + intent.ritual + ' 层仪式，此后每回合结束时获得等量力量。';
  }
  if (!move.custom) {
    if (intent.ritual === undefined && moveOv?.strength !== undefined) intent.strength = moveOv.strength;
    if (moveOv?.dexterity !== undefined) intent.dexterity = moveOv.dexterity;
  }
  if (moveOv?.weak !== undefined) intent.weak = moveOv.weak;
  if (moveOv?.vulnerable !== undefined) intent.vulnerable = moveOv.vulnerable;
  if (moveOv?.frail !== undefined) intent.frail = moveOv.frail;
  if (moveOv?.hits !== undefined) {
    intent.hits = moveOv.hits;
    if (intent.multiplier !== undefined) {
      intent.description = `造成 ${intent.damage}×${moveOv.hits} 伤害。`;
    }
  }
  // 少数招式的数值随回合数变化，数据里只能写基准值，这里按回合数改成实数
  // （回合数 = 已执行过的招式数 + 1）
  const turn = enemy.moveHistory.length + 1;
  switch (`${enemy.def.id}:${move.id}`) {
    case 'the_maw:nom_nom': {
      // 段数 = ceil(回合数 / 2)，每段 5 点
      intent.hits = Math.ceil(turn / 2);
      intent.description = `造成 5×${intent.hits} 伤害。`;
      break;
    }
    case 'transient:attack': {
      // wiki: Deals (20+N;{{Asc|2|30+N}}) damage，N = 回合数 × 10
      // 上面的 asc 覆盖已把基准换成 20（A0）/ 30（A2+），这里只叠加随回合增长的部分。
      intent.damage = (intent.damage ?? 20) + turn * 10;
      intent.description = `造成 ${intent.damage} 点伤害（每回合 +10）。`;
      break;
    }
  }
  return { ...enemy, intent };
}

// 检查 Boss 阶段切换（当 HP 低于 phase2HpThreshold 时进入第 2 阶段）
export function checkBossPhaseTransition(enemy: EnemyInstance): { enemy: EnemyInstance; phaseChanged: boolean } {
  if (!enemy.def.isBoss || !enemy.def.phase2HpThreshold) {
    return { enemy, phaseChanged: false };
  }
  if (enemy.phase >= 2) {
    return { enemy, phaseChanged: false };
  }
  if (enemy.currentHp <= enemy.def.phase2HpThreshold && enemy.currentHp > 0) {
    // 进入第二阶段：只有配置了专属首招时才重置招式序列。
    // 原实现无条件把 nextMoveId 置为 undefined，会让 setIntentFromNextMove 提前返回，
    // 敌人意图永久停留在上一招（招式不再更新）。
    const phase2FirstMove = enemy.def.phase2FirstMove;
    return {
      enemy: {
        ...enemy,
        phase: 2,
        ...(phase2FirstMove
          ? { moveHistory: [] as string[], nextMoveId: phase2FirstMove }
          : {}),
      },
      phaseChanged: true,
    };
  }
  return { enemy, phaseChanged: false };
}

// 「受到攻击」之后的统一收尾（由卡牌结算结束后调用一次，见 engine/combat/cards.ts 的 playCard）。
// 放在这里而不是伤害管线内部，是因为这两件事都需要 rng / 会改意图，
// 而且**一次结算只该做一次**（多段攻击打同一只敌人时不会反复抖动）：
//   · 反应（蠕动团）：重掷意图
//   · 飞行被打落（鸟）：意图立刻变成「眩晕」
//     （wiki: "Stunned (replaces current Intent when Flying is lost)"）
export function resolveAttackReactions(state: CombatState, rng: RNG): CombatState {
  if (!state.enemies.some(e => e.aiState?.reactiveHit || e.aiState?.flyingLost)) return state;
  const enemies = state.enemies.map(e => {
    // 被打落 → 本回合的意图直接换成眩晕（下一招由 byrd 的 AI 从 moveHistory 推出来）
    if (e.aiState?.flyingLost) {
      const dropped = { ...e, aiState: { ...e.aiState, flyingLost: false }, nextMoveId: 'stunned' };
      return setIntentFromNextMove(dropped);
    }
    if (!e.aiState?.reactiveHit) return e;
    const cleared = { ...e, aiState: { ...e.aiState, reactiveHit: false } };
    if (cleared.isDead || cleared.isEscaped) return cleared;
    return setIntentFromNextMove(pickNextMove(cleared, rng, state.ascension));
  });
  return { ...state, enemies };
}

/**
 * 每回合开头重置的**充能型**敌人 buff（在 tickEnemyBuffsTurnStart 之后调用）。
 *
 * 飞行的充能在**自己回合开始时**回满（wiki: "Resets charges at the start of next turn
 * if not fully removed"）。⚠️ 层数被扣光时 buff 会被直接移除（落地），所以这里只处理
 * 「还在飞」的情况 —— 否则「眩晕 → 头槌 → 起飞」这条地面序列会被跳过。
 *
 * 用 resolveStartBuffs 而不是 def.startBuffs，是为了让 A17+ 的 4 层也能正确回满。
 */
export function resetPerTurnEnemyCounters(enemy: EnemyInstance): EnemyInstance {
  const max = resolveStartBuffs(enemy.def, enemy.ascension ?? 0)?.flying ?? 0;
  if (max <= 0) return enemy;
  const cur = getBuff(enemy.buffs, 'flying');
  if (cur > 0 && cur < max) return { ...enemy, buffs: setBuff(enemy.buffs, 'flying', max) };
  return enemy;
}

// ============================================================
// 统一的死亡清扫
// 卡牌 / 中毒 / 荆棘 / 烈焰屏障 / 能量球 / 药水 造成的死亡都必须经过这里，
// 否则 0 血敌人会被当作存活单位继续行动，且 isCombatOver 永远返回 null
// （表现为战斗无法结束、玩家被已死敌人反复攻击）。
// ============================================================
export function sweepDeadEnemies(state: CombatState, log?: { text: string; type?: 'info' | 'damage' | 'block' | 'buff' | 'debuff' | 'system' | 'crit' }[]): CombatState {
  let newState = { ...state, combatLog: log ? [...state.combatLog] : state.combatLog };

  // Boss 阶段切换必须发生在移除死亡单位之前
  newState.enemies = newState.enemies.map(e => {
    const result = checkBossPhaseTransition(e);
    if (result.phaseChanged && log) {
      log.push({ text: `${e.def.name} 进入第二阶段！`, type: 'crit' });
    }
    return result.enemy;
  });

  if (log) {
    for (const e of newState.enemies) {
      if (e.currentHp <= 0 && !e.isDead) {
        log.push({ text: `${e.def.name} 被击败`, type: 'system' });
      }
    }
  }

  // 死亡被动（如真菌兽孢子云：死亡时给予玩家 2 层易伤）
  for (const e of newState.enemies) {
    if (e.currentHp <= 0 && !e.isDead && e.def.onDeath === 'spore_cloud') {
      const art = tryArtifact(newState.playerBuffs);
      newState = { ...newState, playerBuffs: art.buffs };
      if (!art.blocked) {
        newState = { ...newState, playerBuffs: applyBuff(newState.playerBuffs, 'vulnerable', 2) };
        log?.push({ text: `${e.def.name} 的孢子云：你获得 2 层易伤`, type: 'debuff' });
      }
    }
  }

  // 觉醒者：一阶段被打到 0 血不死亡，而是回满生命进入二阶段（重生）
  newState.enemies = newState.enemies.map(e => {
    if (e.currentHp <= 0 && !e.isDead && e.def.customAi === 'awakened_one' && e.phase === 1) {
      log?.push({ text: '觉醒者重生：回满生命并进入第二阶段', type: 'crit' });
      return {
        ...e,
        phase: 2,
        currentHp: e.maxHp,
        buffs: e.buffs.filter(b => !['weak', 'vulnerable', 'frail', 'poison'].includes(String(b.id))),
        nextMoveId: 'dark_echo',
        moveHistory: [] as string[],
      };
    }
    return e;
  });

  // 死亡结算：归还被夺走的牌、夺回被盗的金币
  for (const e of newState.enemies) {
    if (e.currentHp > 0 || e.isDead) continue;
    if (e.stasisCard) {
      newState = { ...newState, discardPile: [...newState.discardPile, e.stasisCard] };
      log?.push({ text: `停滞解除：「${e.stasisCard.name}」回到你的弃牌堆`, type: 'system' });
    }
    const stolen = (e.aiState?.stolen as number) ?? 0;
    if (stolen > 0) {
      newState = { ...newState, goldStolen: Math.max(0, newState.goldStolen - stolen) };
      log?.push({ text: `夺回被偷走的 ${stolen} 金币`, type: 'buff' });
    }
  }

  // 生命链接（暗灵）：同类还有存活时，死亡的暗灵**不离场**，记下「2 个己方回合后复活」。
  // 判定用的是「本次清扫前」的存活情况：三只同时死 → 没人可依 → 真死（wiki: Fatal 只看最后一只）。
  const lifeLinkAllyAlive = newState.enemies.some(
    x => !x.isDead && x.currentHp > 0 && hasBuff(x.buffs, 'life_link'));
  if (lifeLinkAllyAlive) {
    newState.enemies = newState.enemies.map(e => {
      if (e.currentHp <= 0 && !e.isDead && e.reviveIn == null && hasBuff(e.buffs, 'life_link')) {
        log?.push({ text: `${e.def.name} 倒下，但生命链接拖住了它（2 个回合后复活）`, type: 'crit' });
        return {
          ...e,
          isDead: true,
          reviveIn: LIFE_LINK_REVIVE_TURNS,
          block: 0,
          buffs: [] as BuffStack[],
          // 期间不能选目标（isDead 保证），但要让玩家看到它在「复生中」
          intent: { type: 'unknown' as const, description: '复生中…' },
        };
      }
      return e;
    });
  }

  // 爪牙（Minion）：主人已不在场 → 放弃战斗（wiki: Minions abandon combat without their leader）
  // 必须在「标记 isDead」之前跑：此刻刚死的主人 currentHp 已 ≤ 0，但 isDead 还是 false
  {
    const fleeing: string[] = [];
    newState.enemies = newState.enemies.map(e => {
      if (e.isDead || e.isEscaped || !hasBuff(e.buffs, 'minion')) return e;
      const leaderId = e.aiState?.leaderId;
      if (typeof leaderId !== 'string') return e;
      const leaderAlive = newState.enemies.some(x =>
        !x.isDead && x.currentHp > 0 && x.def.id === leaderId);
      if (leaderAlive) return e;
      fleeing.push(e.def.name);
      return { ...e, isEscaped: true };
    });
    for (const n of fleeing) {
      log?.push({ text: `${n} 失去了主人，退出了战斗`, type: 'crit' });
    }
  }

  newState.enemies = newState.enemies
    .map(e => (e.currentHp <= 0 ? { ...e, isDead: true } : e))
    // 带 reviveIn 的死亡单位保留在数组里（isDead 仍为 true：不可选目标、不行动、不影响胜负判定）
    .filter(e => !e.isEscaped && (!e.isDead || (e.reviveIn ?? 0) > 0));

  // 注意：这里只往传入的 log 里推，**不**自行并入 combatLog。
  // 三个调用方（cards.ts::playCard、state.ts::prepareEnemyTurn、potion.ts）都会在末尾
  // 统一合并一次；本函数再合并一次会让每条战斗日志被记录两遍。
  return newState;
}

// ============================================================
// 招式自定义机制分发
// ============================================================
type EnemyMoveLog = { text: string; type?: 'info' | 'damage' | 'block' | 'buff' | 'debuff' | 'system' | 'crit' };

let injectedCardUid = 0;

// 力量/敏捷不会被扣成负数（StS 规则）
function drainPlayerStat(buffs: BuffStack[], id: 'strength' | 'dexterity', delta: number): BuffStack[] {
  const cur = getBuff(buffs, id);
  return setBuff(buffs, id, Math.max(0, cur + delta));
}

// 将状态牌洗入玩家弃牌堆
function addStatusCardsToPlayer(
  state: CombatState,
  cardId: string,
  count: number,
  log: EnemyMoveLog[]
): CombatState {
  const def = getCard(cardId);
  if (!def) {
    log.push({ text: `[数据缺失] 状态牌 ${cardId} 不存在`, type: 'system' });
    return state;
  }
  const cards: CardInstance[] = Array.from({ length: count }, () => ({
    ...def,
    uid: `e_inj_${injectedCardUid++}`,
    upgraded: false,
    upgradeCount: 0,
  }));
  log.push({ text: `洗入 ${count} 张「${def.name}」到你的弃牌堆`, type: 'debuff' });
  return { ...state, discardPile: [...state.discardPile, ...cards] };
}

// 尖锐外皮（敌人 thorns）：玩家以攻击牌命中该敌人时受到反噬
export function reflectEnemyThorns(
  state: CombatState,
  target: EnemyInstance,
  log: EnemyMoveLog[]
): CombatState {
  const spikes = getBuff(target.buffs, 'thorns');
  if (spikes <= 0 || target.currentHp <= 0) return state;
  const r = dealDamageToPlayer(state, spikes, 'enemy');
  log.push({ text: `${target.def.name} 的尖锐外皮：反噬 ${r.dealt} 伤害`, type: 'damage' });
  return r.state;
}

// 召唤：把 count 个 defId 加入战斗（同侧），场上该 id 存活数量不超过 maxOnField
function summonEnemies(
  state: CombatState,
  defId: string,
  count: number,
  maxOnField: number,
  rng: RNG,
  log: EnemyMoveLog[],
  /** 召唤者 id：召唤物会被打上「爪牙」标记，主人不在场时它们会逃跑 */
  leaderId?: string
): CombatState {
  const def = getEnemy(defId);
  if (!def) {
    log.push({ text: `[数据缺失] 召唤物 ${defId} 不存在`, type: 'system' });
    return state;
  }
  const onField = state.enemies.filter(e => !e.isDead && e.def.id === defId).length;
  const n = Math.max(0, Math.min(count, maxOnField - onField));
  if (n <= 0) {
    log.push({ text: `${def.name} 已达场上上限（${maxOnField}）`, type: 'system' });
    return state;
  }
  const spawned: EnemyInstance[] = [];
  for (let i = 0; i < n; i++) {
    const base = createEnemy(def, state.ascension, rng);
    const tagged = leaderId ? markAsMinion(base, leaderId) : base;
    spawned.push(setIntentFromNextMove(pickNextMove(tagged, rng, state.ascension)));
  }
  log.push({ text: `召唤了 ${n} 个「${def.name}」`, type: 'system' });
  return { ...state, enemies: [...state.enemies, ...spawned] };
}

/**
 * 给「爪牙」打标记（wiki Minion: Minions abandon combat without their leader）。
 * 主人死后由 sweepDeadEnemies 让它们逃跑。
 */
export function markAsMinion(enemy: EnemyInstance, leaderId: string): EnemyInstance {
  return {
    ...enemy,
    buffs: applyBuff(enemy.buffs, 'minion', 1),
    aiState: { ...enemy.aiState, leaderId },
  };
}

// 对全体存活敌人（不含自身）施加力量/格挡
function buffAllies(
  state: CombatState,
  selfUid: string | null,
  opts: { strength?: number; block?: number; includeSelf?: boolean },
  log: EnemyMoveLog[]
): CombatState {
  const targets = state.enemies.filter(e => !e.isDead && (opts.includeSelf || e.uid !== selfUid));
  if (targets.length === 0) return state;
  const enemies = state.enemies.map(e => {
    if (e.isDead || (!opts.includeSelf && e.uid === selfUid)) return e;
    let next = e;
    if (opts.strength) next = { ...next, buffs: applyBuff(next.buffs, 'strength', opts.strength) };
    if (opts.block) next = { ...next, block: next.block + opts.block };
    return next;
  });
  const parts: string[] = [];
  if (opts.strength) parts.push(`+${opts.strength} 力量`);
  if (opts.block) parts.push(`+${opts.block} 格挡`);
  log.push({ text: `全体敌人获得 ${parts.join(' / ')}`, type: 'buff' });
  return { ...state, enemies };
}

function applyEnemyAttackHit(state: CombatState, enemy: EnemyInstance, damage: number, rng: RNG) {
  const result = dealDamageToPlayer(state, damage, 'enemy');
  const discharge = getBuff(result.state.playerBuffs, 'static_discharge');
  if (result.dealt <= 0 || discharge <= 0 || result.state.playerHp <= 0) {
    return { ...result, enemy };
  }
  const charged = channelOrb({
    ...result.state,
    enemies: result.state.enemies.map(entry => entry.uid === enemy.uid ? enemy : entry),
  }, 'lightning', discharge, rng);
  return { ...result, state: charged, enemy: charged.enemies.find(entry => entry.uid === enemy.uid) ?? enemy };
}

function applyEnemyMoveCustom(
  state: CombatState,
  enemy: EnemyInstance,
  move: EnemyMove,
  log: EnemyMoveLog[],
  rng: RNG,
  /** 本招式已对玩家造成的未格挡伤害（通用攻击分支先结算；吸命/吸血类需要） */
  dealtToPlayer: number = 0
): { state: CombatState; enemy: EnemyInstance } {
  let newState = state;
  let e = enemy;

  switch (move.custom) {
    case 'red_slaver_entangle':
      newState = { ...newState, playerBuffs: applyBuff(newState.playerBuffs, 'entangled', 1) };
      log.push({ text: '你被缠绕：本回合无法打出攻击牌', type: 'debuff' });
      break;

    case 'byrd_go_airborne': {
      // wiki: Gains (3;{{Asc|17|4}}) Flying —— 逐招数值走 EnemyMove.asc 的 count
      const ov = moveAscOverride(
        e.def.moves.find(m => m.id === e.nextMoveId), enemyKindOf(e.def), newState.ascension,
      );
      const amount = ov?.count ?? 3;
      e = { ...e, buffs: applyBuff(e.buffs, 'flying', amount) };
      log.push({ text: `${e.def.name} 重新飞上天空（飞行 ${amount}）`, type: 'buff' });
      break;
    }

    case 'sentry_bolt': {
      // 原版 wiki：洗入 2 张「茫然」（{{Asc|18|3}}）—— 逐招数值走 EnemyMove.asc
      const ov = moveAscOverride(
        e.def.moves.find(m => m.id === e.nextMoveId), enemyKindOf(e.def), newState.ascension,
      );
      newState = addStatusCardsToPlayer(newState, 'dazed', ov?.count ?? 2, log);
      break;
    }

    case 'slime_boss_goop_spray':
      newState = addStatusCardsToPlayer(newState, 'slimed', 3, log);
      break;

    case 'gremlin_nob_enrage': {
      // wiki: Gains (2;{{Asc|18|3}}) Enrage —— 逐招数值走 EnemyMove.asc 的 count
      const ov = moveAscOverride(
        e.def.moves.find(m => m.id === e.nextMoveId), enemyKindOf(e.def), newState.ascension,
      );
      const amount = ov?.count ?? 2;
      e = { ...e, buffs: applyBuff(e.buffs, 'enrage', amount) };
      log.push({ text: `${e.def.name} 获得 ${amount} 层激怒`, type: 'buff' });
      break;
    }

    case 'slime_boss_preparing':
    case 'hexaghost_activate':
      // 蓄力 / 激活本身不产生直接效果，仅作节奏提示
      log.push({ text: `${e.def.name} 使用「${move.name}」（本回合无直接效果）`, type: 'info' });
      break;

    // ---- 史莱姆（酸液/尖刺，中/大）：喷吐类招式附带「黏糊」状态牌 ----
    case 'acid_slime_corrosive_spit':
    case 'spike_slime_flame_tackle':
      newState = addStatusCardsToPlayer(newState, 'slimed', 1, log);
      break;

    case 'acid_slime_corrosive_spit_l':
    case 'spike_slime_flame_tackle_l':
      newState = addStatusCardsToPlayer(newState, 'slimed', 2, log);
      break;

    // ---- 六火灵 ----
    case 'hexaghost_sear':
      newState = addStatusCardsToPlayer(newState, 'burn', 1, log);
      break;

    case 'hexaghost_inferno': {
      newState = addStatusCardsToPlayer(newState, 'burn', 3, log);
      // 升级所有「燃烧」（弃牌堆 / 抽牌堆 / 手牌）
      const upgradeBurns = (cards: typeof newState.hand) =>
        cards.map(c => (c.id === 'burn' && !c.upgraded)
          ? { ...c, upgraded: true, upgradeCount: (c.upgradeCount ?? 0) + 1 }
          : c);
      newState = {
        ...newState,
        discardPile: upgradeBurns(newState.discardPile),
        drawPile: upgradeBurns(newState.drawPile),
        hand: upgradeBurns(newState.hand),
      };
      log.push({ text: '地狱火：所有「燃烧」已升级', type: 'debuff' });
      break;
    }

    case 'hexaghost_divider': {
      // 分割：6×(玩家当前 HP÷12，向上取整) 段伤害；通用攻击分支已结算第 1 段
      const total = Math.max(1, Math.ceil(newState.playerHp / 12));
      for (let i = 1; i < total; i++) {
        if (newState.playerHp <= 0 || e.currentHp <= 0) break;
        const dmg = calcEnemyAttackDamage(6, e, newState.playerBuffs);
        const hit = applyEnemyAttackHit(newState, e, dmg, rng);
        newState = hit.state;
        e = hit.enemy;
      }
      log.push({ text: `分割：共 ${total} 段`, type: 'damage' });
      break;
    }

    // ---- 守护者 ----
    case 'guardian_defensive_mode': {
      // 意图自带的 block:20 由通用分支结算；这里加尖锐外皮并切换模式
      e = {
        ...e,
        buffs: applyBuff(e.buffs, 'thorns', 3),
        aiState: { ...e.aiState, mode: 'defensive', pendingDefensive: false, dmgAcc: 0 },
      };
      log.push({ text: '守护者切换至防御模式：+3 尖锐外皮', type: 'buff' });
      break;
    }

    case 'guardian_twin_slam': {
      const hadThorns = getBuff(e.buffs, 'thorns') > 0;
      e = {
        ...e,
        buffs: e.buffs.filter(b => b.id !== 'thorns'),
        aiState: {
          ...e.aiState,
          mode: 'offensive',
          threshold: ((e.aiState?.threshold as number) ?? 30) + 10,
          dmgAcc: 0,
        },
      };
      log.push({
        text: `守护者切换回攻击模式${hadThorns ? '（尖锐外皮消失）' : ''}，下次防御阈值 +10`,
        type: 'buff',
      });
      break;
    }

    // ---- 拉加瓦林 ----
    case 'lagavulin_sleep': {
      const turns = ((e.aiState?.sleepTurns as number) ?? 0) + 1;
      e = {
        ...e,
        aiState: { ...e.aiState, sleepTurns: turns, ...(turns >= 3 ? { awake: true } : {}) },
      };
      if (turns >= 3) log.push({ text: '拉加瓦林苏醒了！', type: 'crit' });
      break;
    }

    // ============ 第二幕 ============
    case 'chosen_hex': {
      const art = tryArtifact(newState.playerBuffs);
      newState = { ...newState, playerBuffs: art.buffs };
      if (!art.blocked) {
        newState = { ...newState, playerBuffs: applyBuff(newState.playerBuffs, 'hex', 1) };
        log.push({ text: '六芒诅咒：你被打上「六芒诅咒」', type: 'debuff' });
      } else {
        log.push({ text: '六芒诅咒被「人工制品」抵消', type: 'buff' });
      }
      break;
    }

    case 'chosen_drain':
      e = { ...e, buffs: applyBuff(e.buffs, 'strength', 3) };
      log.push({ text: '神选者汲取：自身 +3 力量', type: 'buff' });
      break;

    case 'shelled_parasite_life_suck': {
      // 通用攻击分支已先结算伤害；这里回复等于「未格挡伤害」的生命
      const heal = dealtToPlayer;
      if (heal > 0) {
        e = { ...e, currentHp: Math.min(e.maxHp, e.currentHp + heal) };
        log.push({ text: `吸命：回复 ${heal} 点生命`, type: 'buff' });
      } else {
        log.push({ text: '吸命：伤害被完全格挡，未回复', type: 'system' });
      }
      break;
    }

    case 'snecko_perplexing_glare': {
      const art = tryArtifact(newState.playerBuffs);
      newState = { ...newState, playerBuffs: art.buffs };
      if (!art.blocked) {
        newState = {
          ...newState,
          playerBuffs: applyBuff(newState.playerBuffs, 'confused', 1),
          hand: newState.hand.map(c => ({ ...c, costThisTurn: rng.int(0, 3) })),
        };
        log.push({ text: '困惑凝视：手牌费用被随机化，之后抽到的牌同样随机', type: 'debuff' });
      } else {
        log.push({ text: '困惑凝视被「人工制品」抵消', type: 'buff' });
      }
      break;
    }

    case 'centurion_protect': {
      const mystic = newState.enemies.find(x => !x.isDead && x.def.id === 'mystic');
      if (mystic) {
        newState = {
          ...newState,
          enemies: newState.enemies.map(x => (x.uid === mystic.uid ? { ...x, block: x.block + 20 } : x)),
        };
        log.push({ text: '百夫长保护：神秘者 +20 格挡', type: 'block' });
      } else {
        e = { ...e, block: e.block + 20 };
        log.push({ text: '百夫长保护：自己 +20 格挡', type: 'block' });
      }
      break;
    }

    // 注意：作用于「自身」的增益必须改本地的 e（不能只改 enemies 数组）——
    // executeEnemyTurn 在 custom 之后会用手里的 e 覆写数组里的同 uid 项，
    // 只改数组的话会被这份覆写回滚。
    case 'mystic_buff':
      newState = buffAllies(newState, e.uid, { strength: 2 }, log);
      e = { ...e, buffs: applyBuff(e.buffs, 'strength', 2) };
      log.push({ text: '神秘者祝福：自身 +2 力量', type: 'buff' });
      break;

    case 'mystic_heal': {
      newState = {
        ...newState,
        enemies: newState.enemies.map(x =>
          x.isDead ? x : { ...x, currentHp: Math.min(x.maxHp, x.currentHp + 16) }),
      };
      log.push({ text: '神秘者治疗：全体敌人回复 16 点生命', type: 'buff' });
      break;
    }

    case 'thief_mug': {
      // 原版：潜行者偷 15 金币，劫匪偷 20；被偷的金币记在 goldStolen 上，
      // 敌人若在战斗中死亡则归还，逃跑则永久失去（见 sweepDeadEnemies 与 store 结算）
      const amount = e.def.id === 'mugger' ? 20 : 15;
      const stolen = ((e.aiState?.stolen as number) ?? 0) + amount;
      e = { ...e, aiState: { ...e.aiState, stolen } };
      newState = { ...newState, goldStolen: newState.goldStolen + amount };
      log.push({ text: `抢夺：偷走 ${amount} 金币`, type: 'debuff' });
      break;
    }

    case 'thief_escape': {
      const stolen = (e.aiState?.stolen as number) ?? 0;
      e = { ...e, isEscaped: true };
      log.push({
        text: stolen > 0 ? `逃跑：带着 ${stolen} 金币离开了战斗` : '逃跑：离开了战斗',
        type: 'crit',
      });
      break;
    }

    case 'gremlin_leader_encourage': {
      // 原版 wiki：**全体**获得 (3; A3|4; A18|5) 力量，**其他**敌人获得 (6; A18|10) 格挡。
      // 逐招数值走 EnemyMove.asc；没有数据时才用基础值。
      const ov = moveAscOverride(e.def.moves.find(m => m.id === e.nextMoveId), enemyKindOf(e.def), newState.ascension);
      newState = buffAllies(newState, e.uid, { strength: ov?.strength ?? 3, includeSelf: true }, log);
      newState = buffAllies(newState, e.uid, { block: ov?.block ?? 6 }, log);
      break;
    }

    case 'shield_gremlin_protect': {
      const alive = newState.enemies.filter(x => !x.isDead);
      const others = alive.filter(x => x.uid !== e.uid);
      const target = others.length > 0 ? rng.pick(others) : e;
      // 原版：7 格挡（A2+ 8，A17+ 11）—— 数值改走逐招数据（EnemyMove.asc），
      // 不再在这里内联写死升档公式
      const ov = moveAscOverride(e.def.moves.find(m => m.id === e.nextMoveId), enemyKindOf(e.def), newState.ascension);
      const block = ov?.block ?? 7;
      if (target.uid === e.uid) {
        e = { ...e, block: e.block + block };
      } else {
        newState = {
          ...newState,
          enemies: newState.enemies.map(x => (x.uid === target.uid ? { ...x, block: x.block + block } : x)),
        };
      }
      log.push({ text: `保护：${target.def.name} +${block} 格挡`, type: 'block' });
      break;
    }

    case 'gremlin_leader_rally': {
      // wiki: Rally! — Summon 2 random Gremlins；且「场上最多同时 3 只小鬼」
      const onField = newState.enemies.filter(x => !x.isDead && GREMLIN_KINDS.includes(x.def.id)).length;
      const slots = Math.min(2, Math.max(0, GREMLIN_MAX_ON_FIELD - onField));
      const spawned: EnemyInstance[] = [];
      for (let k = 0; k < slots; k++) {
        const def = getEnemy(rng.pick(GREMLIN_KINDS));
        if (!def) break;
        spawned.push(setIntentFromNextMove(
          pickNextMove(markAsMinion(createEnemy(def, newState.ascension, rng), 'gremlin_leader'), rng, newState.ascension),
        ));
      }
      if (spawned.length > 0) {
        newState = { ...newState, enemies: [...newState.enemies, ...spawned] };
        log.push({ text: `集结！：召唤了 ${spawned.map(x => x.def.name).join('、')}`, type: 'system' });
      } else {
        log.push({ text: '集结！：场上小鬼已满', type: 'system' });
      }
      break;
    }

    case 'book_multi_stab': {
      // 段数 = 本场已使用次数 + 2；通用攻击分支已结算其中 2 段
      const used = e.moveHistory.filter(m => m === 'multi_stab').length;
      const totalHits = used + 2;
      for (let i = 2; i < totalHits; i++) {
        if (newState.playerHp <= 0 || e.currentHp <= 0) break;
        const dmg = calcEnemyAttackDamage(6, e, newState.playerBuffs);
        const hit = applyEnemyAttackHit(newState, e, dmg, rng);
        newState = hit.state;
        e = hit.enemy;
      }
      log.push({ text: `连续刺击：共 ${totalHits} 段`, type: 'damage' });
      break;
    }

    case 'taskmaster_scouring_whip':
      newState = addStatusCardsToPlayer(newState, 'wound', 1, log);
      break;

    case 'automaton_spawn_orbs':
      newState = summonEnemies(newState, 'bronze_orb', 2, 2, rng, log, 'bronze_automaton');
      break;

    case 'bronze_orb_support_beam': {
      newState = {
        ...newState,
        enemies: newState.enemies.map(x =>
          (!x.isDead && x.def.id === 'bronze_automaton') ? { ...x, block: x.block + 12 } : x),
      };
      log.push({ text: '支援光束：青铜自动机 +12 格挡', type: 'block' });
      break;
    }

    case 'bronze_orb_stasis': {
      // 原版：夺取玩家抽牌堆中「稀有度最高」的一张牌，直到该敌人死亡才归还
      const order: Record<string, number> = { rare: 3, uncommon: 2, common: 1, basic: 0 };
      const pile = newState.drawPile;
      if (pile.length === 0) {
        log.push({ text: '停滞：你的抽牌堆是空的', type: 'system' });
        break;
      }
      let pick = pile[0];
      for (const c of pile) {
        if ((order[c.rarity] ?? 0) > (order[pick.rarity] ?? 0)) pick = c;
      }
      e = { ...e, stasisCard: pick };
      newState = {
        ...newState,
        drawPile: pile.filter(c => c.uid !== pick.uid),
        enemies: newState.enemies.map(x => (x.uid === e.uid ? e : x)),
      };
      log.push({ text: `停滞：夺走了你抽牌堆里的「${pick.name}」`, type: 'debuff' });
      break;
    }

    case 'collector_spawn':
      newState = summonEnemies(newState, 'torch_head', 2, 2, rng, log, 'the_collector');
      break;

    case 'collector_buff':
      newState = buffAllies(newState, e.uid, { strength: 3 }, log);
      e = { ...e, block: e.block + 15 };
      break;

    case 'champ_defensive_stance':
      // 原版：获得 15 格挡（见 intent.block）与 5 层金属化（每回合结束获得等量格挡）
      e = { ...e, buffs: applyBuff(e.buffs, 'metallicize', 5) };
      log.push({ text: '防御姿态：+5 金属化', type: 'buff' });
      break;

    case 'champ_anger':
      e = {
        ...e,
        phase: 2,
        buffs: e.buffs.filter(b => !['weak', 'vulnerable', 'frail', 'strength_down', 'shackled'].includes(String(b.id))),
      };
      log.push({ text: '冠军愤怒：清除自身负面状态，进入第二阶段', type: 'crit' });
      break;

    // ============ 第三幕 ============
    case 'orb_walker_laser': {
      newState = addStatusCardsToPlayer(newState, 'burn', 1, log);
      const burn = getCard('burn');
      if (burn) {
        newState = {
          ...newState,
          drawPile: [...newState.drawPile, { ...burn, uid: `e_inj_${injectedCardUid++}`, upgraded: false, upgradeCount: 0 }],
        };
        log.push({ text: '洗入 1 张「燃烧」到抽牌堆', type: 'debuff' });
      }
      break;
    }

    case 'repulsor_daze': {
      const dazed = getCard('dazed');
      if (dazed) {
        const cards: CardInstance[] = Array.from({ length: 2 }, () => ({
          ...dazed, uid: `e_inj_${injectedCardUid++}`, upgraded: false, upgradeCount: 0,
        }));
        newState = { ...newState, drawPile: [...newState.drawPile, ...cards] };
        log.push({ text: '洗入 2 张「茫然」到抽牌堆', type: 'debuff' });
      }
      break;
    }

    case 'nemesis_tri_burn': {
      // 原版：洗入 3 张「燃烧」（A18+ 为 5 张）
      const ov = moveAscOverride(e.def.moves.find(m => m.id === e.nextMoveId), enemyKindOf(e.def), newState.ascension);
      newState = addStatusCardsToPlayer(newState, 'burn', ov?.count ?? 3, log);
      break;
    }

    case 'reptomancer_spawn_dagger':
      newState = summonEnemies(newState, 'dagger', 1, 4, rng, log, 'reptomancer');
      break;

    case 'dagger_wound':
      newState = addStatusCardsToPlayer(newState, 'wound', 1, log);
      break;

    case 'enemy_self_destruct':
      e = { ...e, currentHp: 0 };
      log.push({ text: `${e.def.name} 自毁`, type: 'crit' });
      break;

    case 'awakened_one_sludge': {
      const voidCard = getCard('void');
      if (voidCard) {
        newState = {
          ...newState,
          drawPile: [...newState.drawPile, { ...voidCard, uid: `e_inj_${injectedCardUid++}`, upgraded: false, upgradeCount: 0 }],
        };
        log.push({ text: '洗入 1 张「虚空」到抽牌堆', type: 'debuff' });
      }
      break;
    }

    case 'awakened_one_rebirth':
      e = {
        ...e,
        phase: 2,
        currentHp: e.maxHp,
        buffs: e.buffs.filter(b => !['weak', 'vulnerable', 'frail', 'poison'].includes(String(b.id))),
        nextMoveId: 'dark_echo',
      };
      log.push({ text: '觉醒者重生：回满生命并进入第二阶段', type: 'crit' });
      break;

    case 'time_eater_haste':
      e = {
        ...e,
        currentHp: Math.max(e.currentHp, Math.floor(e.maxHp / 2)),
        buffs: e.buffs.filter(b => !['weak', 'vulnerable', 'frail', 'strength_down', 'shackled'].includes(String(b.id))),
      };
      log.push({ text: '时间吞噬者加速：清除负面状态并回复至 50% 生命', type: 'buff' });
      break;

    case 'donu_circle_of_power':
      newState = buffAllies(newState, e.uid, { strength: 3 }, log);
      e = { ...e, buffs: applyBuff(e.buffs, 'strength', 3) };
      log.push({ text: '力量之环：自身 +3 力量', type: 'buff' });
      break;

    case 'deca_square_of_protection':
      newState = buffAllies(newState, e.uid, { block: 16 }, log);
      e = { ...e, block: e.block + 16 };
      log.push({ text: '守护之方：自身 +16 格挡', type: 'block' });
      break;

    case 'deca_beam':
      newState = addStatusCardsToPlayer(newState, 'dazed', 2, log);
      break;

    // 尖塔增生「收束」：施加 10 层 Constricted。
    // Constricted 是 Intensity 类（刷新而非叠加），且不随回合衰减，
    // 每个玩家回合结束时按当前层数扣血（见 buffs.ts 的 tickPlayerBuffsTurnEnd）。
    // ⚠️ A2+ 原版为 12 层，本项目按类型统一近似（不额外加 2），与其它升档数值口径一致。
    case 'spire_growth_constrict': {
      const amount = 10;
      const art = tryArtifact(newState.playerBuffs);
      newState = { ...newState, playerBuffs: art.buffs };
      if (art.blocked) {
        log.push({ text: '收束被工件抵消', type: 'debuff' });
        break;
      }
      newState = { ...newState, playerBuffs: setBuff(newState.playerBuffs, 'constricted', amount) };
      e = { ...e, aiState: { ...e.aiState, constrictedActive: true } };
      log.push({ text: `你被收束（每回合结束失去 ${amount} 点生命）`, type: 'debuff' });
      break;
    }

    // 蠕动团「寄生」：把一张「寄生」诅咒永久加入牌组。
    // 战斗内先落进 pendingDeckAdds，由 store 订阅统一写进 player.deck 后清空。
    case 'writhing_mass_parasite': {
      const cur = newState.pendingDeckAdds ?? [];
      newState = { ...newState, pendingDeckAdds: [...cur, 'parasite'] };
      log.push({ text: '一张「寄生」被永久加入了你的牌组', type: 'debuff' });
      break;
    }

    case 'giant_head_it_is_time': {
      const used = e.moveHistory.filter(m => m === 'it_is_time').length;
      const extra = Math.min(used * 5, 30);
      if (extra > 0 && newState.playerHp > 0 && e.currentHp > 0) {
        const dmg = calcEnemyAttackDamage(extra, e, newState.playerBuffs);
        const hit = applyEnemyAttackHit(newState, e, dmg, rng);
        newState = hit.state;
        e = hit.enemy;
        log.push({ text: `时候到了：追加 ${extra} 伤害（第 ${used + 1} 次使用）`, type: 'damage' });
      }
      break;
    }

    default:
      // 不静默失败：未实现的机制显式暴露在战斗日志里
      log.push({ text: `[未实现] ${e.def.name} 的招式机制「${move.custom}」`, type: 'system' });
      break;
  }

  return { state: newState, enemy: e };
}

// 执行敌人回合
export function executeEnemyTurn(
  state: CombatState,
  enemy: EnemyInstance,
  _rng: RNG
): CombatState {
  if (enemy.isDead || enemy.isEscaped) return state;

  let newState = { ...state, combatLog: [...state.combatLog] };
  let e = { ...enemy };
  const log: { text: string; type: 'info' | 'damage' | 'block' | 'buff' | 'debuff' | 'system' | 'crit' }[] = [];

  const intent = e.intent;
  // 本招式对玩家造成的未格挡伤害（吸命等 custom 需要读它）
  let totalDealt = 0;

  // 半血分裂（数据驱动 EnemyDef.split）：
  //   史莱姆首领 → 酸液大 + 尖刺大；大史莱姆 → 2 只中史莱姆。
  // 生成物携带自身当前生命作为最大生命（原版规则），分裂当回合不再行动。
  // 小/中史莱姆没有 split 字段，永不分裂。
  const splitSpec = e.def.split;
  if (splitSpec && e.currentHp > 0 &&
      e.currentHp <= Math.floor(e.maxHp * splitSpec.atHpPercent / 100)) {
    const defs = splitSpec.into.map(id => getEnemy(id)).filter((d): d is EnemyDef => !!d);
    if (defs.length === splitSpec.into.length) {
      const spawn = (def: EnemyDef) => {
        let inst = createEnemy(def, state.ascension, _rng);
        inst = { ...inst, currentHp: e.currentHp, maxHp: e.currentHp };
        return setIntentFromNextMove(pickNextMove(inst, _rng, state.ascension));
      };
      log.push({ text: `${e.def.name}分裂了！`, type: 'crit' });
      return {
        ...newState,
        enemies: [
          ...newState.enemies.filter(x => x.uid !== e.uid),
          ...defs.map(spawn),
        ],
        combatLog: [...newState.combatLog, ...log].slice(-50),
      };
    }
    log.push({ text: `[数据缺失] ${e.def.name} 的分裂产物未定义`, type: 'system' });
  }

  // 消退（瞬逝）：活满 N 个回合后自动消亡，本回合不再行动。
  // Fading 在回合开始时结算，因此它会正常打出第 N 次攻击再消失。
  const fadingLeft = typeof e.aiState?.turnsLeft === 'number' ? e.aiState.turnsLeft : null;
  if (fadingLeft !== null) {
    if (fadingLeft <= 0) {
      log.push({ text: `${e.def.name}消退了`, type: 'crit' });
      return {
        ...newState,
        enemies: newState.enemies.map(x =>
          x.uid === e.uid ? { ...x, currentHp: 0, isDead: true } : x),
        combatLog: [...newState.combatLog, ...log].slice(-50),
      };
    }
    e = { ...e, aiState: { ...e.aiState, turnsLeft: fadingLeft - 1 } };
  }

  // 拉加瓦林：沉睡中受到 HP 伤害 → 惊醒并眩晕本回合（跳过行动）
  if (e.def.customAi === 'lagavulin') {
    if (!e.aiState?.awake && e.currentHp < e.maxHp) {
      e = { ...e, aiState: { ...e.aiState, awake: true, stunned: true } };
      log.push({ text: '拉加瓦林被惊醒！（本回合眩晕）', type: 'crit' });
      return { ...newState, enemies: newState.enemies.map(en => en.uid === e.uid ? e : en), combatLog: [...newState.combatLog, ...log].slice(-50) };
    }
    if (e.aiState?.stunned) {
      e = { ...e, aiState: { ...e.aiState, stunned: false } };
      log.push({ text: '拉加瓦林眩晕中（无行动）', type: 'info' });
      return { ...newState, enemies: newState.enemies.map(en => en.uid === e.uid ? e : en), combatLog: [...newState.combatLog, ...log].slice(-50) };
    }
  }

  // 攻击（注意：连击意图是 'debuff_attack' / 'attack_defend' 这类组合类型，
  // 原先用 startsWith('attack') 判断，导致「造成 X 伤害并附加 debuff」的招式完全不掉血）
  if (intent.type.includes('attack') && intent.damage) {
    const { baseDamage, hits } = enemyAttackProfile(e, newState);
    totalDealt = 0;
    for (let i = 0; i < hits; i++) {
      const dmg = calcEnemyAttackDamage(baseDamage, e, newState.playerBuffs);
      const result = applyEnemyAttackHit(newState, e, dmg, _rng);
      newState = result.state;
      e = result.enemy;
      totalDealt += result.dealt;
      if (newState.playerHp <= 0 || e.currentHp <= 0) break;
    }
    log.push({ text: `${e.def.name} 对你造成 ${totalDealt} 点伤害`, type: 'damage' });

    // 反伤：荆棘（对当前攻击的敌人造成反伤）
    const thorns = getBuff(newState.playerBuffs, 'thorns');
    if (thorns > 0 && totalDealt > 0) {
      const result = dealDamageToEnemy({ ...e }, thorns, { attack: false });
      e = result.enemy;
      newState.enemies = newState.enemies.map(en => en.uid === e.uid ? e : en);
      log.push({ text: `荆棘反伤：${e.def.name} 受 ${thorns} 伤害`, type: 'damage' });
    }
    // Flame Barrier: 本回合受到攻击时给攻击者 N 伤害
    const flameBarrier = getBuff(newState.playerBuffs, 'flame_barrier');
    if (flameBarrier && flameBarrier > 0 && totalDealt > 0) {
      const result = dealDamageToEnemy({ ...e }, flameBarrier, { attack: false });
      e = result.enemy;
      newState.enemies = newState.enemies.map(en => en.uid === e.uid ? e : en);
      log.push({ text: `烈焰屏障：${e.def.name} 受 ${flameBarrier} 伤害`, type: 'damage' });
    }
  }

  // 防御（任何意图只要带 block 数值都生效，如「沉睡」的 8 点金属化格挡）
  if (intent.block) {
    // 飞升格挡：逐招覆盖优先（例：小鬼头目「鼓舞」给同伴的 6 格挡在 A18+ 变 10）
    const blkOv = moveAscOverride(e.def.moves.find(m => m.id === e.nextMoveId), enemyKindOf(e.def), newState.ascension);
    const blockAmt = blkOv?.block ?? intent.block;
    e.block += blockAmt;
    log.push({ text: `${e.def.name} 获得 ${blockAmt} 格挡`, type: 'block' });
    // 少数防御型招式在飞升下还会额外给力量（暗灵「硬化」A17+ +2 力量）
    if (blkOv?.strength) {
      e = { ...e, buffs: applyBuff(e.buffs, 'strength', blkOv.strength) };
      log.push({ text: `${e.def.name}：+${blkOv.strength} 力量`, type: 'buff' });
    }
  }

  // Positive buffs are distinct from debuff intents such as an attribute drain.
  if (intent.type.split('_').includes('buff')) {
    if (intent.ritual) {
      e.buffs = applyBuff(e.buffs, 'ritual', intent.ritual);
      log.push({ text: e.def.name + ' 获得 ' + intent.ritual + ' 层仪式', type: 'buff' });
    }
    if (intent.strength) {
      e.buffs = applyBuff(e.buffs, 'strength', intent.strength);
      log.push({ text: `${e.def.name}：+${intent.strength} 力量`, type: 'buff' });
    }
    if (intent.dexterity) {
      e.buffs = applyBuff(e.buffs, 'dexterity', intent.dexterity);
      log.push({ text: `${e.def.name}：+${intent.dexterity} 敏捷`, type: 'buff' });
    }
    if (intent.artifact) {
      e.buffs = applyBuff(e.buffs, 'artifact', intent.artifact);
      log.push({ text: `${e.def.name}：+${intent.artifact} 工件`, type: 'buff' });
    }
    if (intent.regen) {
      e.buffs = applyBuff(e.buffs, 'monster_regen', intent.regen);
      log.push({ text: `${e.def.name}：+${intent.regen} 再生`, type: 'buff' });
    }
    // 尖刺体「增生尖刺」：荆棘反伤
    if (intent.thorns) {
      e.buffs = applyBuff(e.buffs, 'thorns', intent.thorns);
      log.push({ text: `${e.def.name}：+${intent.thorns} 荆棘`, type: 'buff' });
    }
    // 甲壳寄生虫：板甲（受击 -1 层，回合结束按层数获得格挡）
    if (intent.platedArmor) {
      e.buffs = applyBuff(e.buffs, 'plated_armor', intent.platedArmor);
      log.push({ text: `${e.def.name}：+${intent.platedArmor} 板甲`, type: 'buff' });
    }
  }

  // Debuff（对玩家）
  if (intent.type.includes('debuff')) {
    if (intent.vulnerable) {
      const art = tryArtifact(newState.playerBuffs);
      newState.playerBuffs = art.buffs;
      if (!art.blocked) {
        newState.playerBuffs = applyBuff(newState.playerBuffs, 'vulnerable', intent.vulnerable);
        log.push({ text: `你获得 ${intent.vulnerable} 层易伤`, type: 'debuff' });
      }
    }
    if (intent.weak) {
      const art = tryArtifact(newState.playerBuffs);
      newState.playerBuffs = art.buffs;
      if (!art.blocked) {
        newState.playerBuffs = applyBuff(newState.playerBuffs, 'weak', intent.weak);
        log.push({ text: `你获得 ${intent.weak} 层虚弱`, type: 'debuff' });
      }
    }
    if (intent.frail) {
      const art = tryArtifact(newState.playerBuffs);
      newState.playerBuffs = art.buffs;
      if (!art.blocked) {
        newState.playerBuffs = applyBuff(newState.playerBuffs, 'frail', intent.frail);
        log.push({ text: `你获得 ${intent.frail} 层沉重`, type: 'debuff' });
      }
    }
    // 负数 strength/dexterity 表示「吸取玩家属性」（如拉加瓦林的吸魂）
    if (intent.strength !== undefined && intent.strength < 0) {
      newState.playerBuffs = drainPlayerStat(newState.playerBuffs, 'strength', intent.strength);
      log.push({ text: `你失去 ${-intent.strength} 点力量`, type: 'debuff' });
    }
    if (intent.dexterity !== undefined && intent.dexterity < 0) {
      newState.playerBuffs = drainPlayerStat(newState.playerBuffs, 'dexterity', intent.dexterity);
      log.push({ text: `你失去 ${-intent.dexterity} 点敏捷`, type: 'debuff' });
    }
  }

  // 招式自定义机制分发（原先 move.custom 完全没有被消费，8 个招式变成空转）
  const usedMove = e.def.moves.find(m => m.id === e.nextMoveId);
  if (usedMove?.custom && e.currentHp > 0 && !e.isDead) {
    const r = applyEnemyMoveCustom(newState, e, usedMove, log, _rng, totalDealt);
    newState = r.state;
    e = r.enemy;
  }

  const ritual = getBuff(e.buffs, 'ritual');
  if (ritual > 0 && e.currentHp > 0 && !e.isDead) {
    e = { ...e, buffs: applyBuff(e.buffs, 'strength', ritual) };
    log.push({ text: e.def.name + ' 的仪式：+' + ritual + ' 力量', type: 'buff' });
  }

  // 记录本次执行的招式（pickNextMove 依赖它推算 pattern 轮转与禁连招）
  if (e.nextMoveId) {
    e = { ...e, moveHistory: [...e.moveHistory, e.nextMoveId] };
  }

  // 更新敌人
  newState.enemies = newState.enemies.map(en => en.uid === e.uid ? e : en);
  newState.combatLog = [...newState.combatLog, ...log].slice(-50);

  return newState;
}
