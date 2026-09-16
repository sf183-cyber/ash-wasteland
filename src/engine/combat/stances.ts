import type { CombatState, StanceId } from '../../types';
import { applyBuff } from './buffs';

// ============================================================
// 姿态系统（Watcher 专属）
// StS 规则：
//   - Calm（冷静）：进入时获得 2 点能量
//   - Wrath（愤怒）：造成和受到的攻击伤害翻倍
//   - Divinity（神格）：进入时获得 3 点能量 + 3 集中；攻击伤害 3 倍
//   - Empty（空）：进入时退出当前姿态但不触发其效果
//   - none：默认无姿态
//
// 诵经（Mantra）：每层 +1，累计到 10 时进入 Divinity 姿态
// Mental Fortress：姿态切换时获 N 格挡
// ============================================================

export function enterStance(state: CombatState, newStance: StanceId): CombatState {
  let newState = { ...state, combatLog: [...state.combatLog] };
  const log: string[] = [];

  const oldStance = newState.stance;

  // Empty 姿态：只退出，不触发新姿态效果
  if (newStance === 'empty') {
    newState.stance = 'none';
    log.push('进入空姿态');
    if (oldStance !== 'none') {
      // Mental Fortress 触发
      newState = applyMentalFortress(newState);
    }
    newState.combatLog = [...newState.combatLog, ...log.map(t => ({ text: t, type: 'system' as const }))];
    return newState;
  }

  // 退出当前姿态（Calm 退出无特殊效果——StS 实际是"进入 Calm 获得 2 能量"）
  newState.stance = newStance;

  // 进入新姿态的触发效果
  switch (newStance) {
    case 'calm':
      newState.energy += 2;
      log.push('进入冷静姿态：+2 能量');
      break;
    case 'wrath':
      log.push('进入愤怒姿态：双倍伤害');
      break;
    case 'divinity':
      newState.energy += 3;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'focus', 3);
      log.push('进入神格姿态：+3 能量、+3 集中、三倍伤害');
      break;
    case 'none':
      log.push('退出姿态');
      break;
  }

  // Mental Fortress：切换姿态时获 N 格挡
  if (oldStance !== newStance && oldStance !== 'none') {
    newState = applyMentalFortress(newState);
  }

  newState.combatLog = [...newState.combatLog, ...log.map(t => ({ text: t, type: 'system' as const }))];
  return newState;
}

function applyMentalFortress(state: CombatState): CombatState {
  const mf = state.playerBuffs.find(b => b.id === 'mental_fortress');
  if (mf && mf.amount > 0) {
    return {
      ...state,
      playerBlock: state.playerBlock + mf.amount,
      combatLog: [...state.combatLog, { text: `精神堡垒：+${mf.amount} 格挡`, type: 'block' }],
    };
  }
  return state;
}

// 增加诵经层数，若达到 10 则进入 Divinity
export function addMantra(state: CombatState, amount: number): CombatState {
  let newState = { ...state, mantra: state.mantra + amount };

  if (newState.mantra >= 10 && newState.stance !== 'divinity') {
    newState.mantra -= 10;
    newState = enterStance(newState, 'divinity');
  }

  return newState;
}

// 姿态对伤害的倍率影响（在伤害计算时调用）
export function getStanceDamageMultiplier(stance: StanceId, isAttacker: 'player' | 'enemy'): number {
  if (isAttacker === 'player') {
    switch (stance) {
      case 'wrath': return 2;
      case 'divinity': return 3;
      default: return 1;
    }
  } else {
    // 敌人攻击玩家：若玩家在 Wrath，受到双倍
    switch (stance) {
      case 'wrath': return 2;
      case 'divinity': return 1; // Divinity 不影响玩家受伤害
      default: return 1;
    }
  }
}
