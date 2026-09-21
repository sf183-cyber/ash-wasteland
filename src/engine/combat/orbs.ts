import type { CombatState, Orb, OrbType } from '../../types';
import { RNG } from '../../rng';
import { getBuff } from './buffs';
import { dealDamageToEnemy, enemyHitText } from './damage';

// ============================================================
// 能量球系统（Defect 专属）
// StS 规则：
//   - 最多 maxOrbs 颗（默认 3，可由 Capacitor 等增加）
//   - 引导（channel）新球时从左侧入，最右是最新的
//   - 引发（evoke）最右侧的球
//   - 满时引导新球会先引发最左（最老）的球
//   - 回合结束按从左到右顺序触发被动效果
//   - 集中（focus）加成被动/引发数值（Plasma 除外）
// ============================================================

let orbUidCounter = 0;
function orbUid(): string {
  return `orb_${orbUidCounter++}`;
}

export function getOrbBaseAmounts(type: OrbType): { passive: number; evoke: number } {
  switch (type) {
    case 'lightning': return { passive: 0, evoke: 8 };   // 引发 8 伤害
    case 'frost':     return { passive: 2, evoke: 5 };   // 被动+引发 2/5 格挡
    case 'dark':      return { passive: 0, evoke: 6 };   // 被动: 累积 6 伤害到 evokeAmount；引发: 造成累计伤害
    case 'plasma':    return { passive: 1, evoke: 2 };   // 被动+引发 1/2 能量
  }
}

export function channelOrb(
  state: CombatState,
  type: OrbType,
  count: number = 1
): CombatState {
  let newState = { ...state, orbs: [...state.orbs] };
  const focus = getBuff(newState.playerBuffs, 'focus');

  for (let i = 0; i < count; i++) {
    // 记一次引导（暴风雪按本场引导冰霜次数结算）
    newState = {
      ...newState,
      orbsChanneled: {
        ...newState.orbsChanneled,
        [type]: (newState.orbsChanneled?.[type] ?? 0) + 1,
      },
    };
    // 满了先引发最左
    if (newState.orbs.length >= newState.maxOrbs) {
      newState = evokeOldestOrb(newState);
    }
    const base = getOrbBaseAmounts(type);
    const orb: Orb = {
      uid: orbUid(),
      type,
      passiveAmount: base.passive + (type === 'plasma' ? 0 : focus),
      evokeAmount: type === 'dark' ? base.evoke + focus : base.evoke + (type === 'plasma' ? 0 : focus),
    };
    // Dark 球初始 evokeAmount 为 0（每回合被动+6+focus 累积）
    if (type === 'dark') {
      orb.evokeAmount = 0;
    }
    newState.orbs.push(orb);
  }

  return newState;
}

// 引发最右侧的球
export function evokeRightmostOrb(state: CombatState, rng?: RNG): CombatState {
  if (state.orbs.length === 0) return state;

  const newState = { ...state, orbs: [...state.orbs] };
  const orb = newState.orbs.pop()!;
  return applyEvokeEffect(newState, orb, rng);
}

// 引发最左侧的球（满时引导新球触发）
export function evokeOldestOrb(state: CombatState, rng?: RNG): CombatState {
  if (state.orbs.length === 0) return state;

  const newState = { ...state, orbs: [...state.orbs] };
  const orb = newState.orbs.shift()!;
  return applyEvokeEffect(newState, orb, rng);
}

// 引发所有球（Fission 升级版）
export function evokeAllOrbs(state: CombatState, rng?: RNG): CombatState {
  let newState = { ...state, orbs: [...state.orbs] };
  while (newState.orbs.length > 0) {
    const orb = newState.orbs.pop()!;
    newState = applyEvokeEffect(newState, orb, rng);
  }
  return newState;
}

function applyEvokeEffect(state: CombatState, orb: Orb, rng?: RNG): CombatState {
  let newState = { ...state, combatLog: [...state.combatLog] };
  const log: string[] = [];

  switch (orb.type) {
    case 'lightning': {
      // 对随机敌人造成 evokeAmount 伤害（使用 seeded RNG 保证可复现）
      const aliveEnemies = newState.enemies.filter(e => !e.isDead);
      if (aliveEnemies.length > 0) {
        const target = rng ? rng.pick(aliveEnemies) : aliveEnemies[Math.floor(Math.random() * aliveEnemies.length)];
        const result = dealDamageToEnemy({ ...target }, orb.evokeAmount, { attack: false });
        newState.enemies = newState.enemies.map(e => e.uid === target.uid ? result.enemy : e);
        log.push(enemyHitText('闪电球引发', target.def.name, result));
      }
      break;
    }
    case 'frost': {
      newState.playerBlock += orb.evokeAmount;
      log.push(`寒霜球引发：+${orb.evokeAmount} 格挡`);
      break;
    }
    case 'dark': {
      // 对血量最高的敌人造成累计伤害
      const aliveEnemies = newState.enemies.filter(e => !e.isDead);
      if (aliveEnemies.length > 0) {
        const target = aliveEnemies.reduce((a, b) => a.currentHp > b.currentHp ? a : b);
        const result = dealDamageToEnemy({ ...target }, orb.evokeAmount, { attack: false });
        newState.enemies = newState.enemies.map(e => e.uid === target.uid ? result.enemy : e);
        log.push(enemyHitText('暗影球引发', target.def.name, result));
      }
      break;
    }
    case 'plasma': {
      newState.energy += orb.evokeAmount;
      log.push(`等离子球引发：+${orb.evokeAmount} 能量`);
      break;
    }
  }

  newState.combatLog = [...newState.combatLog, ...log.map(t => ({ text: t, type: 'damage' as const }))];
  return newState;
}

// 回合结束：触发所有球的被动效果（从左到右）
export function triggerOrbPassives(state: CombatState): CombatState {
  let newState = { ...state, combatLog: [...state.combatLog] };
  const log: string[] = [];

  for (const orb of newState.orbs) {
    switch (orb.type) {
      case 'lightning':
        // 闪电球无被动
        break;
      case 'frost': {
        newState.playerBlock += orb.passiveAmount;
        log.push(`寒霜球被动：+${orb.passiveAmount} 格挡`);
        break;
      }
      case 'dark': {
        // 暗影球：evokeAmount 累积 passiveAmount（基础 6 + focus）
        const orbIdx = newState.orbs.indexOf(orb);
        newState.orbs = newState.orbs.map((o, i) =>
          i === orbIdx ? { ...o, evokeAmount: o.evokeAmount + o.passiveAmount } : o
        );
        log.push(`暗影球被动：累积 ${orb.passiveAmount} 伤害`);
        break;
      }
      case 'plasma': {
        newState.energy += orb.passiveAmount;
        log.push(`等离子球被动：+${orb.passiveAmount} 能量`);
        break;
      }
    }
  }

  if (log.length > 0) {
    newState.combatLog = [...newState.combatLog, ...log.map(t => ({ text: t, type: 'buff' as const }))];
  }
  return newState;
}

// 移除指定位置的能量球（用于 Evoke 比 Fission 等的 selective 移除）
export function removeOrbAt(state: CombatState, index: number): CombatState {
  return { ...state, orbs: state.orbs.filter((_, i) => i !== index) };
}

// 增加最大能量球槽位
export function increaseMaxOrbs(state: CombatState, amount: number): CombatState {
  return { ...state, maxOrbs: state.maxOrbs + amount };
}
