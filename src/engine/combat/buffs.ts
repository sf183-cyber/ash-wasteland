import type { BuffStack, BuffId, CombatState, EnemyInstance } from '../../types';

// ============================================================
// Buff/Debuff 系统
// 实现杀戮尖塔所有 buff/debuff 的施加、查询、衰减、触发
// ============================================================

export function applyBuff(buffs: BuffStack[], id: BuffId, amount: number): BuffStack[] {
  if (amount === 0) return buffs;
  const existing = buffs.find(b => b.id === id);
  if (existing) {
    return buffs.map(b => b.id === id ? { ...b, amount: b.amount + amount } : b);
  }
  return [...buffs, { id, amount, justApplied: true }];
}

export function gainFocus(buffs: BuffStack[], amount: number, fromBiasedCognition = false): BuffStack[] {
  if (amount > 0 && !fromBiasedCognition && hasBuff(buffs, 'biased_cognition')) return buffs;
  return applyBuff(buffs, 'focus', amount);
}

export function hasBuff(buffs: BuffStack[], id: BuffId): boolean {
  return buffs.some(b => b.id === id && b.amount > 0);
}

export function getBuff(buffs: BuffStack[], id: BuffId): number {
  return buffs.find(b => b.id === id)?.amount ?? 0;
}

export function setBuff(buffs: BuffStack[], id: BuffId, amount: number): BuffStack[] {
  const existing = buffs.find(b => b.id === id);
  if (existing) {
    return buffs.map(b => b.id === id ? { ...b, amount } : b);
  }
  return [...buffs, { id, amount }];
}

export function removeBuff(buffs: BuffStack[], id: BuffId): BuffStack[] {
  return buffs.filter(b => b.id !== id);
}

// 减少 buff（用于 artifact 抵消、手动移除等）
export function decrementBuff(buffs: BuffStack[], id: BuffId, amount: number = 1): BuffStack[] {
  return buffs
    .map(b => b.id === id ? { ...b, amount: b.amount - amount } : b)
    .filter(b => b.amount > 0);
}

// 检查并消耗一层 artifact（返回是否被抵消）
export function tryArtifact(buffs: BuffStack[]): { buffs: BuffStack[]; blocked: boolean } {
  const artifact = getBuff(buffs, 'artifact');
  if (artifact > 0) {
    return { buffs: decrementBuff(buffs, 'artifact', 1), blocked: true };
  }
  return { buffs, blocked: false };
}

// ============================================================
// 回合结束衰减
// StS 规则：vulnerable/weak/frail/poison/regen 等在所属角色的回合结束时 -1
// 注意：debuff 在"受到该 debuff 的角色"的回合结束时衰减
// ============================================================

// 玩家回合结束：衰减玩家身上的 vulnerable/weak/frail/intangible/energized/entangled 等
export function decayPlayerBuffs(state: CombatState): CombatState {
  let buffs = [...state.playerBuffs];

  // entangled、energized、no_draw、duplication、double_tap 等回合结束清除
  buffs = buffs.filter(b => !['entangled', 'energized', 'no_draw', 'duplication', 'double_tap', 'necronomicon_used', 'hovering_kite_used'].includes(b.id));

  // vulnerable/weak/frail 衰减 1
  buffs = buffs.map(b => {
    if (['vulnerable', 'weak', 'frail', 'intangible_player', 'lose_str_at_turn_end'].includes(b.id)) {
      return { ...b, amount: b.amount - 1 };
    }
    return b;
  }).filter(b => b.amount > 0);

  return { ...state, playerBuffs: buffs };
}

// 敌人回合结束：衰减敌人身上的 vulnerable/weak/frail
export function decayEnemyBuffs(enemy: EnemyInstance): EnemyInstance {
  let buffs = [...enemy.buffs];

  // 暗黑枷锁：回合结束时归还被夺走的力量
  const shackled = getBuff(buffs, 'shackled');
  if (shackled > 0) {
    buffs = applyBuff(buffs, 'strength', shackled);
    buffs = removeBuff(buffs, 'shackled');
  }

  // 部分敌人 buff 不衰减（如 back_attack, curl_up 等永久被动）
  // 标准衰减：vulnerable/weak/frail/locked_on 等
  // ⚠️ intangible（复仇女神的「隔回合无形」）是 Duration 类，必须一起衰减 ——
  //    之前它不在列表里，谁给敌人加上无形谁就变成**永久免疫**（潜在雷，这次 Nemesis 会踩到）。
  buffs = buffs.map(b => {
    if (['vulnerable', 'weak', 'frail', 'locked_on', 'slow', 'marked', 'intangible'].includes(b.id)) {
      return { ...b, amount: b.amount - 1 };
    }
    return b;
  // time_warp 是 Counter：计数为 0 时也要保留条目，否则场上根本看不到这个计数器
  }).filter(b => b.amount > 0 || b.id === 'time_warp');

  // 格挡在回合结束时移除（wiki Block: "By default, Block is removed at the end of each turn."）
  // 例外：持有壁垒（Barricade，如球形守卫）的敌人格挡不清零。
  const keepBlock = hasBuff(buffs, 'barricade');
  return { ...enemy, buffs, block: keepBlock ? enemy.block : 0 };
}

// ============================================================
// 回合开始/结束触发的 buff（per-character）
// ============================================================

// 玩家回合开始时触发的 buff：
// - regen: 回 N HP
// - poison: 受 N 伤害（仅当玩家有 poison，通常来自敌人）
// - metallicize: 获 N 格挡（被动能力）
// - plated_armor: 获 N 格挡
// - demon_form: +2 力量
// - brutality: 失 1 HP, 抽 1
// - gain_str_at_turn_end: +N 力量（如 Spot Weakness、Flex 等）
// - strength_down: 抵消力量
export function tickPlayerBuffsTurnStart(state: CombatState): CombatState {
  let newState = { ...state, playerBuffs: [...state.playerBuffs] };
  const log: string[] = [];

  const regen = getBuff(newState.playerBuffs, 'regen');
  if (regen > 0) {
    newState.playerHp = Math.min(newState.playerMaxHp, newState.playerHp + regen);
    log.push(`回复 ${regen} 点生命`);
    newState.playerBuffs = decrementBuff(newState.playerBuffs, 'regen', 1);
  }

  // metallicize: 回合结束获格挡（StS 实际是回合结束触发，这里放结束更准确）
  // 移到 endTurn

  // demon_form: 回合开始 +2 力量
  const demon = getBuff(newState.playerBuffs, 'demon_form');
  if (demon > 0) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'strength', demon);
    log.push(`恶魔形态：+${demon} 力量`);
  }

  // brutality: 回合开始失 1 HP, 抽 1
  const brutality = getBuff(newState.playerBuffs, 'brutality');
  if (brutality > 0) {
    newState.playerHp -= 1;
    log.push(`暴虐：失去 1 生命`);
  }

  // gain_str_at_turn_end (如 Flex 的"回合结束获得力量"反向逻辑)
  // 实际 StS: Flex 是临时力量，回合结束失去。这里 strength_down 处理临时力量
  const strDown = getBuff(newState.playerBuffs, 'strength_down');
  if (strDown > 0) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'strength', -strDown);
    newState.playerBuffs = removeBuff(newState.playerBuffs, 'strength_down');
    log.push(`临时力量消失：-${strDown} 力量`);
  }

  // dexterity_down：与 strength_down 同理（速度药水的临时敏捷）
  const dexDown = getBuff(newState.playerBuffs, 'dexterity_down');
  if (dexDown > 0) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'dexterity', -dexDown);
    newState.playerBuffs = removeBuff(newState.playerBuffs, 'dexterity_down');
    log.push(`临时敏捷消失：-${dexDown} 敏捷`);
  }

  // ritual（邪教徒药水）：每回合开始获得等量力量
  const ritual = getBuff(newState.playerBuffs, 'ritual');
  if (ritual > 0) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'strength', ritual);
    log.push(`仪式：+${ritual} 力量`);
  }

  if (log.length > 0) {
    newState.combatLog = [...newState.combatLog, ...log.map(t => ({ text: t, type: 'buff' as const }))];
  }

  return newState;
}

// 玩家回合结束时触发的 buff：
// - metallicize: +N 格挡
// - plated_armor: +N 格挡
// - combust: 失 1 HP, 全敌 5 伤
// - rage: 清除（rage 是攻击牌触发，每张攻击+3 挡，回合结束清除 rage buff 本身？实际：rage 是当前回合有效）
// - flame_barrier: 移除（thorns 只持续本回合）
// - ghost_armor: 清除
// - equilibrium: 保留 N 张手牌（在弃牌前处理）
// - after_image: 触发每张牌 +1 挡（实际是打出时触发）
export function tickPlayerBuffsTurnEnd(state: CombatState): CombatState {
  let newState = { ...state, playerBuffs: [...state.playerBuffs] };
  const log: string[] = [];

  const metallicize = getBuff(newState.playerBuffs, 'metallicize');
  if (metallicize > 0) {
    newState.playerBlock += metallicize;
    log.push(`金属化：+${metallicize} 格挡`);
  }

  const platedArmor = getBuff(newState.playerBuffs, 'plated_armor');
  if (platedArmor > 0) {
    newState.playerBlock += platedArmor;
    log.push(`板甲：+${platedArmor} 格挡`);
  }

  const combust = getBuff(newState.playerBuffs, 'combust');
  if (combust > 0) {
    newState.playerHp -= 1;
    newState.enemies = newState.enemies.map(e => ({ ...e, currentHp: e.currentHp - 5 }));
    log.push(`自爆：失 1 生命，全敌 5 伤`);
  }

  // 幽魂形态：每回合结束失去 1 点敏捷
  const wraith = getBuff(newState.playerBuffs, 'wraith_form');
  if (wraith > 0) {
    const dex = getBuff(newState.playerBuffs, 'dexterity');
    newState.playerBuffs = setBuff(newState.playerBuffs, 'dexterity', Math.max(0, dex - 1));
    log.push('幽魂形态：失去 1 点敏捷');
  }

  // 如水：平静姿态下回合结束获得格挡
  const likeWater = getBuff(newState.playerBuffs, 'like_water');
  if (likeWater > 0 && newState.stance === 'calm') {
    newState.playerBlock += likeWater;
    log.push(`如水：+${likeWater} 格挡`);
  }

  // 欧米伽：回合结束时对所有敌人造成伤害
  const omega = getBuff(newState.playerBuffs, 'omega');
  if (omega > 0) {
    newState.enemies = newState.enemies.map(e => (e.isDead ? e : { ...e, currentHp: e.currentHp - omega }));
    log.push(`欧米伽：全体敌人受 ${omega} 点伤害`);
  }

  // 收束（尖塔增生）：玩家回合结束时按层数直接扣生命。
  // wiki「Constricted」为 Intensity 类（刷新而非叠加）且**整场不衰减**，
  // 因此这里只扣血、不做 decrementBuff；扣的是生命而非格挡（原版语义）。
  const constricted = getBuff(newState.playerBuffs, 'constricted');
  if (constricted > 0) {
    newState.playerHp -= constricted;
    log.push(`收束：失去 ${constricted} 点生命`);
  }

  // rage/flame_barrier/ghost_armor 是本回合有效，回合结束清除
  newState.playerBuffs = newState.playerBuffs.filter(b =>
    !['rage', 'flame_barrier', 'ghost_armor', 'after_image'].includes(b.id)
  );

  if (log.length > 0) {
    newState.combatLog = [...newState.combatLog, ...log.map(t => ({ text: t, type: 'buff' as const }))];
  }

  return newState;
}

// 敌人回合开始时触发的 buff:
// - poison: 受 N 伤害
// - regen (monster_regen): 回 N HP
// - marked: 不衰减（持续到施加者回合）
// - slow: 衰减（每受到攻击 +1，回合开始减半？实际 slow 是回合结束衰减）
export function tickEnemyBuffsTurnStart(enemy: EnemyInstance): EnemyInstance {
  let e = { ...enemy, buffs: [...enemy.buffs] };
  const poison = getBuff(e.buffs, 'poison');
  if (poison > 0) {
    e.currentHp -= poison;
    e.buffs = decrementBuff(e.buffs, 'poison', 1);
  }

  const regen = getBuff(e.buffs, 'monster_regen');
  if (regen > 0) {
    e.currentHp = Math.min(e.maxHp, e.currentHp + regen);
    e.buffs = decrementBuff(e.buffs, 'monster_regen', 1);
  }

  // 柔韧：每回合开始时重置为初始层数（原版为「每次交锋递减、下回合回满」）
  const malleableMax = e.def.startBuffs?.malleable ?? 0;
  if (malleableMax > 0) {
    const cur = getBuff(e.buffs, 'malleable');
    if (cur !== malleableMax) {
      e = { ...e, buffs: setBuff(e.buffs, 'malleable', malleableMax) };
    }
  }

  return e;
}
