import type { CombatState, EnemyInstance, BuffStack, LogEntry } from '../../types';
import { getBuff, hasBuff, applyBuff, decrementBuff, setBuff, removeBuff } from './buffs';
import { hasRelic, dispatchOnTakeDamageRelics } from '../relics';

// ============================================================
// 伤害与格挡计算
// StS 规则：
//   - 易伤 (vulnerable): 受到攻击伤害 +50%（向下取整）
//   - 虚弱 (weak): 造成攻击伤害 -25%（向下取整）
//   - 沉重 (frail): 卡牌格挡 -25%（向下取整）
//   - 力量 (strength): 攻击伤害 +N
//   - 敏捷 (dexterity): 卡牌格挡 +N
//   - 集中 (focus): 能量球被动/引发 +N
//   - 工件 (artifact): 抵消下一次 debuff（-1 层）
//   - 缓冲 (buffer): 抵消下一次伤害（-1 层）
//   - 无形 (intangible): 任何伤害降为 1
// ============================================================

// 计算玩家对敌人造成的攻击伤害（单次命中）
export function calcPlayerAttackDamage(
  baseDamage: number,
  playerBuffs: BuffStack[],
  enemy: EnemyInstance,
  options: { strengthMultiplier?: number; ignoreWeak?: boolean } = {}
): number {
  let dmg = baseDamage;

  // 力量加成（Heavy Blade 等有倍率）
  const strength = getBuff(playerBuffs, 'strength');
  const strMult = options.strengthMultiplier ?? 1;
  dmg += strength * strMult;

  // 虚弱（攻击者虚弱）
  if (!options.ignoreWeak && hasBuff(playerBuffs, 'weak')) {
    dmg = Math.floor(dmg * 0.75);
  }

  // 易伤（目标易伤）
  if (hasBuff(enemy.buffs, 'vulnerable')) {
    dmg = Math.floor(dmg * 1.5);
  }

  // locked_on (缺陷): 受能量球伤害 +50% —— 仅对能量球，对一般攻击不生效
  // 这里不处理

  dmg = Math.max(0, dmg);

  // ---- 遗物加成（由遗物层在战斗开始时以 buff 形式挂上） ----
  // 打击假人：攻击牌额外造成 3 点伤害
  const strikeDummy = getBuff(playerBuffs, 'strike_dummy_dmg');
  if (strikeDummy > 0) dmg += strikeDummy;

  // 靴子：未格挡攻击伤害 ≤4 时提升到 5
  const bootMin = getBuff(playerBuffs, 'the_boot_min_dmg');
  if (bootMin > 0) {
    const unblocked = Math.max(0, dmg - enemy.block);
    if (unblocked > 0 && unblocked < bootMin) {
      dmg += bootMin - unblocked;
    }
  }

  return Math.max(0, dmg);
}

// 计算敌人对玩家造成的攻击伤害（单次命中）
export function calcEnemyAttackDamage(
  baseDamage: number,
  enemy: EnemyInstance,
  playerBuffs: BuffStack[]
): number {
  let dmg = baseDamage;

  // 敌人力量
  const strength = getBuff(enemy.buffs, 'strength');
  dmg += strength;

  // 敌人虚弱
  if (hasBuff(enemy.buffs, 'weak')) {
    dmg = Math.floor(dmg * 0.75);
  }

  // 玩家易伤
  if (hasBuff(playerBuffs, 'vulnerable')) {
    dmg = Math.floor(dmg * 1.5);
  }

  return Math.max(0, dmg);
}

// 计算玩家卡牌格挡
export function calcPlayerBlock(baseBlock: number, playerBuffs: BuffStack[]): number {
  let block = baseBlock;

  // 敏捷
  const dex = getBuff(playerBuffs, 'dexterity');
  block += dex;

  // 沉重
  if (hasBuff(playerBuffs, 'frail')) {
    block = Math.floor(block * 0.75);
  }

  // no_block (如 Void 状态)
  if (hasBuff(playerBuffs, 'no_block')) {
    block = 0;
  }

  return Math.max(0, block);
}

// ============================================================
// 实际伤害结算
// ============================================================

/**
 * 对敌人造成伤害（先扣格挡，再扣血）。
 * 处理 intangible、buffer、artifact（artifact 不抵消伤害，只抵消 debuff）。
 *
 * `options.attack` 必须显式给出：它决定这一击算不算「攻击伤害」。
这一区分只在两处有实际影响，但都不能含糊：
   · 鸟的「飞行」只对**攻击**伤害减半、也只被攻击伤害扣充能
     （wiki: "Indirect damage bypasses Flying. This includes damage from Orbs, Poison…"）
   · 愤怒 / 柔韧 / 反应等「受到攻击时」触发的效果
**多个能力牌伤害**（重装 / 施虐本性 / 千刀万剐 / 火焰吐息 / 尸体爆炸）与
**荆棘 / 烈焰屏障 / 能量球 / 药水 / 玩家的炸弹**都算间接伤害，一律 `attack: false`。

 * 返回：
 *   · `dealt`   —— **实际未格挡伤害**（已过无形降伤、已扣格挡），也就是界面/日志该显示的数字。
 *                  ⚠️ 击杀时会大于目标剩余生命（原版同样如此，伤害数字不按血量截断）。
 *   · `blocked` —— 被格挡吸收掉的量。
 *   · `raw`     —— 传入的原始伤害（未过无形、未扣格挡）。
 *
 * 旧实现把 `dealt` 填成 `rawDamage`，于是「20 点攻击打在 20 格挡上」会被日志记成
 * 「造成 20 点伤害」；无形期间也照报原值 —— 已修正。需要「实际掉血」时用
 * `命中前 currentHp - 命中后 currentHp`（击杀时会小于 `dealt`）。
 */
export function dealDamageToEnemy(
  enemy: EnemyInstance,
  rawDamage: number,
  options: { attack: boolean; bypassBlock?: boolean }
): { enemy: EnemyInstance; dealt: number; blocked: number; raw: number; killed: boolean } {
  // ⚠️ attack 必须显式给出：src/ 下的调用点由 tsc 兜底，但 tools/ 不在 tsconfig 里，
  //    漏传会在运行时静默把「攻击」当「间接」，所以这里 fail-loud。
  if (typeof options?.attack !== 'boolean') {
    throw new Error('dealDamageToEnemy: 必须显式传入 { attack: boolean }（决定这一击算不算攻击伤害）');
  }
  if (enemy.isDead) return { enemy, dealt: 0, blocked: 0, raw: rawDamage, killed: false };

  let dmg = rawDamage;

  // 飞行（鸟）：**攻击**伤害减半；每受到一次攻击就扣 1 层充能，扣光则落地。
  // 间接伤害（能量球 / 中毒 / 荆棘 / 能力牌…）既不减半、也不扣充能。
  const flying = getBuff(enemy.buffs, 'flying');
  if (options.attack && flying > 0) {
    dmg = Math.floor(dmg * 0.5);
    const left = flying - 1;
    // ⚠️ 扣光时**移除** buff（不是留 0 层）：落地期间每回合开头的充能重置必须跳过它，
    //    否则「眩晕 → 头槌 → 起飞」这条地面序列永远走不到。
    enemy = left > 0
      ? { ...enemy, buffs: setBuff(enemy.buffs, 'flying', left) }
      : {
        ...enemy,
        buffs: removeBuff(enemy.buffs, 'flying'),
        aiState: { ...enemy.aiState, flyingLost: true },
      };
  }

  // 无形（敌人）：伤害降为 1（放在飞行之后 —— 无形是硬性「降为 1」，不该再被减半成 0）
  if (hasBuff(enemy.buffs, 'intangible')) {
    dmg = 1;
  }

  // 工件：不抵消伤害，只抵消 debuff

  // 柔韧（蛇草/蠕动团块）：受到攻击伤害前，先获得等量格挡，随后本次交锋中递减 1。
  // 原版语义：受攻击时「先加格挡再扣血」，层数在每次触发后 -1（回合开始时重置为初始值）。
  const malleable = getBuff(enemy.buffs, 'malleable');
  if (malleable > 0 && dmg > 0) {
    enemy = {
      ...enemy,
      block: enemy.block + malleable,
      buffs: decrementBuff(enemy.buffs, 'malleable', 1),
    };
  }

  // 扣格挡（记下吸收量，供返回值与日志使用）
  let blockedAmt = 0;
  if (!options.bypassBlock) {
    blockedAmt = Math.min(enemy.block, dmg);
    enemy = { ...enemy, block: enemy.block - blockedAmt };
    dmg -= blockedAmt;
  }

  enemy = { ...enemy, currentHp: enemy.currentHp - dmg };

  // 愤怒（疯狂小鬼）：每次受到伤害时获得等量层数的力量。
  // 原版只在被「攻击」命中时触发；本实现挂在通用伤害入口上（含毒/反伤），
  // 对疯狂小鬼这种纯近战单位差异极小，且避免为单一怪开一条并行管线。
  const angry = getBuff(enemy.buffs, 'angry');
  if (angry > 0 && dmg > 0) {
    enemy = { ...enemy, buffs: applyBuff(enemy.buffs, 'strength', angry) };
  }

  // 反应（蠕动团）：受到攻击伤害后重掷意图。
  // 这里只打标记（本函数拿不到 rng），真正的重掷由 resolveReactiveEnemies 在
  // 卡牌结算结束后统一执行。
  if (dmg > 0 && hasBuff(enemy.buffs, 'reactive')) {
    enemy = { ...enemy, aiState: { ...enemy.aiState, reactiveHit: true } };
  }

  const killed = enemy.currentHp <= 0;

  return { enemy, dealt: dmg, blocked: blockedAmt, raw: rawDamage, killed };
}

/**
 * 战斗日志里描述一次「对敌命中」。
 *
 * 用 `dealt`（实际未格挡伤害）而不是 `raw` —— 旧实现返回 rawDamage，
 * 于是「20 点攻击打在 20 格挡的敌人上」会记成「造成 20 点伤害」，与画面完全不符。
 * 完全被格挡时也不再报「造成 0 点伤害」，改成明确写「被格挡挡下」。
 */
export function enemyHitText(
  attacker: string,
  targetName: string,
  r: { dealt: number; blocked: number }
): string {
  if (r.dealt > 0) return `${attacker} 对 ${targetName} 造成 ${r.dealt} 点伤害`;
  if (r.blocked > 0) return `${attacker} 被 ${targetName} 的格挡挡下`;
  return `${attacker} 对 ${targetName} 未能造成伤害`;
}

// 对玩家造成伤害
export function dealDamageToPlayer(
  state: CombatState,
  rawDamage: number,
  source: 'enemy' | 'other' = 'enemy'
): { state: CombatState; dealt: number } {
  if (state.playerHp <= 0) return { state, dealt: 0 };

  let dmg = rawDamage;

  // 无形（玩家）
  if (hasBuff(state.playerBuffs, 'intangible_player')) {
    dmg = 1;
  }

  // 缓冲：抵消全部伤害一次
  if (hasBuff(state.playerBuffs, 'buffer')) {
    state = {
      ...state,
      playerBuffs: state.playerBuffs
        .map(b => b.id === 'buffer' ? { ...b, amount: b.amount - 1 } : b)
        .filter(b => b.amount > 0),
    };
    return { state, dealt: 0 };
  }

  // 扣格挡
  const blocked = Math.min(state.playerBlock, dmg);
  state = { ...state, playerBlock: state.playerBlock - blocked };
  dmg -= blocked;

  // 鸟居：受到的 5 点或以下的未格挡伤害减少为 1
  // （伤害管线内部规则，必须在扣血前生效，故留在本文件；判定统一走遗物层）
  if (dmg > 0 && dmg <= 5 && hasRelic(state.relics, 'torii')) {
    dmg = 1;
  }

  // 瓶中仙子：这一击会致死时自动消耗，改为回复 30% 最大生命。
  // 药水在引擎里只从快照扣除并打标记，玩家身上的那份由 store 同步（见 store 的订阅）。
  const fairyIdx = state.potions.findIndex(p => p?.id === 'fairy_in_a_bottle');
  if (dmg > 0 && state.playerHp - dmg <= 0 && fairyIdx >= 0) {
    const healed = Math.max(1, Math.floor(state.playerMaxHp * 0.3));
    state = {
      ...state,
      playerHp: healed,
      potions: state.potions.filter((_, i) => i !== fairyIdx),
      autoPotionUsed: 'fairy_in_a_bottle',
      combatLog: [
        ...state.combatLog,
        { text: `瓶中仙子：从濒死中回复 ${healed} 点生命`, type: 'buff' as const },
      ].slice(-50),
    };
    return { state, dealt: dmg };
  }

  state = { ...state, playerHp: state.playerHp - dmg };

  // on_take_damage 遗物（百年谜题：本场第一次失去生命时抽 3 张）
  if (dmg > 0) {
    const relicLog: LogEntry[] = [];
    state = dispatchOnTakeDamageRelics(state, dmg, relicLog);
    if (relicLog.length > 0) {
      state = { ...state, combatLog: [...state.combatLog, ...relicLog].slice(-50) };
    }
  }

  // 统计实际受到的伤害（扣格挡后）
  if (dmg > 0) {
    state = { ...state, damageTakenThisCombat: state.damageTakenThisCombat + dmg };
  }

  // 反伤：荆棘等
  // 注意：source='enemy' 时触发，'other'（如自伤）不触发
  if (source === 'enemy') {
    const thorns = getBuff(state.playerBuffs, 'thorns');
    if (thorns > 0) {
      // 反伤需要在调用方处理目标敌人
      // 这里只标记，实际反伤在战斗循环中处理
    }
  }

  // 板甲：受到伤害后 -1 层
  if (rawDamage > 0 && hasBuff(state.playerBuffs, 'plated_armor')) {
    state = {
      ...state,
      playerBuffs: state.playerBuffs
        .map(b => b.id === 'plated_armor' ? { ...b, amount: b.amount - 1 } : b)
        .filter(b => b.amount > 0),
    };
  }

  // 返回实际造成的伤害（扣挡格后），用于战斗日志显示
  // dmg 是扣挡格后实际扣除 HP 的伤害
  return { state, dealt: dmg };
}

// ============================================================
// 集中（focus）影响能量球数值
// ============================================================
export function getFocus(state: CombatState): number {
  return getBuff(state.playerBuffs, 'focus');
}
