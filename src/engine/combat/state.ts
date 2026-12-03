// ============================================================
// 战斗状态机 — 初始化、回合流程、战斗结束判断
// ============================================================

import type {
  CombatState, EnemyInstance, PlayerState,
  CharacterId, CardInstance,
} from '../../types';
import { RNG } from '../../rng';
import {
  pickNextMove, setIntentFromNextMove, executeEnemyTurn, sweepDeadEnemies,
  tickLifeLinkRevives, GREMLIN_KINDS, NEMESIS_INTANGIBLE_START, resetPerTurnEnemyCounters,
} from './enemies';
import { drawCards, nextCardUid, playCard, flushRelicDraws, discardHandCards, exhaustCards, getCardKeywords } from './cards';
import {
  applyBuff, hasBuff, getBuff, setBuff, removeBuff, decrementBuff,
  decayPlayerBuffs, decayEnemyBuffs,
  tickPlayerBuffsTurnStart, tickPlayerBuffsTurnEnd, tickEnemyBuffsTurnStart,
} from './buffs';
import { grantPlasmaEnergy, triggerOrbPassives } from './orbs';
import { addMantra } from './stances';
import { dealDamageToEnemy } from './damage';
import {
  applyPassiveCombatRelics, applyCombatStartRelics, refreshDynamicPassiveRelics,
  dispatchTurnStartRelics, dispatchTurnEndRelics, applyAfterInitialDrawRelics,
  applyOnCombatInitRelics, getCombatEndHeal, computeRelicFlags,
} from '../relics';
import { getCharacter, getRunResources } from '../../data/characters';
import { getCard, getColorlessRewardPool, getCardsForCharacter } from '../../data/cards';

// 初始化战斗
export function initCombat(
  player: PlayerState,
  enemies: EnemyInstance[],
  rng: RNG,
  ascension: number = 0
): CombatState {
  const charDef = getCharacter(player.character);
  const { energy: maxEnergy, draw: drawCount } = getRunResources(charDef, player.runMode ?? 'relaxed');

  // 复制牌组并洗牌
  const deck = player.deck.map(c => ({ ...c }));
  rng.shuffle(deck);

  // 初始战斗状态
  let state: CombatState = {
    playerHp: player.hp,
    playerMaxHp: player.maxHp,
    playerBlock: 0,
    playerBuffs: [],
    energy: maxEnergy,
    maxEnergy,
    drawPile: deck,
    hand: [],
    discardPile: [],
    exhaustPile: [],
    limboPile: [],
    enemies,
    turn: 1,
    isPlayerTurn: true,
    combatLog: [{ text: '战斗开始！', type: 'system' }],
    orbs: [],
    maxOrbs: 3,
    focus: 0,
    orbsChanneled: { lightning: 0, frost: 0, dark: 0, plasma: 0 },
    stance: 'none',
    mantra: 0,
    animating: false,
    pendingAction: null,
    cardSelect: null,
    cardsPlayedThisTurn: 0,
    discardedThisTurn: 0,
    cardsPlayedThisCombat: 0,
    attacksPlayedThisTurn: 0,
    skillsPlayedThisTurn: 0,
    powersPlayedThisCombat: 0,
    damageDealtThisCombat: 0,
    damageTakenThisCombat: 0,
    goldGainedThisCombat: 0,
    goldStolen: 0,
    retainedHand: [],
    characterId: player.character,
    ascension: Math.max(0, Math.floor(ascension) || 0),
    drawPerTurnBonus: 0,
    baseDrawPerTurn: drawCount,
    firstTurnDrawBonus: 0,
    pendingRelicDraw: 0,
    maxCardsPerTurn: Number.POSITIVE_INFINITY,
    relics: player.relics,
    potionGrants: 0,
    potions: player.potions,
    autoPotionUsed: null,
    potionChoices: null,
    pendingDeckAdds: [],
  };

  // 常驻遗物（整场有效）：把 maxEnergy / drawPerTurnBonus 等一次性抬上去。
  // 必须在下面设置 energy 之前调用，否则「每回合+1能量」的 Boss 遗物会丢第一回合。
  state = applyPassiveCombatRelics(state);
  state.energy = state.maxEnergy;

  // 战斗开始的一次性遗物（只影响第一回合）
  state = applyCombatStartRelics(state);

  // 与触发时机无关、按遗物自身状态结算的遗物（吉里亚）
  state = applyOnCombatInitRelics(state);

  // 角色专属战斗开始效果
  state = grantPlasmaEnergy(applyCharacterCombatStart(state, player.character));

  // Innate 卡牌优先抽到手牌
  const innateCards = state.drawPile.filter(card => getCardKeywords(card).innate);
  const nonInnate = state.drawPile.filter(card => !getCardKeywords(card).innate);
  state.drawPile = nonInnate;
  state.hand = innateCards;

  // 抽剩余的牌（含遗物给的「仅第一回合」额外抽牌，如蛇戒/准备袋）
  const need = Math.max(0, drawCount + state.firstTurnDrawBonus - innateCards.length);
  state = drawCards(state, need, [], rng);

  // 首回合手牌抽完后的遗物（赌徒筹码）——必须在此处，之前手牌是空的
  state = applyAfterInitialDrawRelics(state, rng);

  // 设置敌人意图。
  // 没有声明 firstMove 的敌人，开局招式由 AI 决定 —— 否则 nextMoveId 为空，
  // executeEnemyTurn 里「按 nextMoveId 找 usedMove」会落空，首回合的招式 custom
  // 被静默跳过（尖塔增生的「收束」、蠕动团的「寄生」都是这么漏掉的）。
  state.enemies = state.enemies.map(e => {
    // 带 patternOffset 的个体（哨兵精英战中间那只）也必须走 AI 决策，
    // 否则 firstMove 会把它的起手顺序覆盖回和另外两只一样。
    const byAi = !e.nextMoveId || typeof e.aiState?.patternOffset === 'number';
    return setIntentFromNextMove(byAi ? pickNextMove(e, rng, state.ascension) : e);
  });

  return state;
}

// 遗物层已全部迁到 src/engine/relics.ts：
//   applyPassiveCombatRelics / applyCombatStartRelics / dispatchTurnStartRelics /
//   dispatchTurnEndRelics / dispatchOnPlayCardRelics / dispatchOnAttackRelics /
//   dispatchOnKillRelics / dispatchOnTakeDamageRelics / getCombatEndHeal
// 原先这里逐个 relic.id 硬编码的实现已删除，避免「数据写了 custom、引擎没有分支」的静默失效。

// 加 Miracle 卡（奇迹）已由遗物层 add_miracle / add_miracle_3 handler 统一处理。

// 角色专属战斗开始效果（目前由初始遗物承担，保留钩子）
function applyCharacterCombatStart(state: CombatState, _char: CharacterId): CombatState {
  return state;
}

// 回合开始遗物触发（如 Vajra 每回合开始 +1 力量，Oddly Smooth Stone 每回合开始 +1 格挡等）
// 回合结束（玩家点击"结束回合"）
// ============================================================
// 分步执行版：用于异步播放敌人回合动画
// ============================================================

// 步骤A：玩家回合结束处理（buff触发、弃牌、清格挡、敌人回合开始buff）
export function prepareEnemyTurn(state: CombatState, rng?: RNG): CombatState {
  if (!state.isPlayerTurn) return state;
  let newState = { ...state, combatLog: [...state.combatLog] };
  const log: { text: string; type: 'info' | 'damage' | 'block' | 'buff' | 'debuff' | 'system' | 'crit' }[] = [];

  newState.isPlayerTurn = false;
  newState.endTurnRequested = false;
  log.push({ text: '--- 敌人回合 ---', type: 'system' });

  // 1. 玩家回合结束 buff 触发
  newState = tickPlayerBuffsTurnEnd(newState);

  // 1.5 手牌中的状态牌/诅咒结算 + 炸弹倒计时
  newState = tickHandJunkCards(newState, log);
  newState = tickTheBomb(newState, log);

  // Blasphemy：回合结束直接死亡
  if (hasBuff(newState.playerBuffs, 'blasphemy_death')) {
    newState.playerHp = 0;
    log.push({ text: '渎神代价：你死亡了', type: 'crit' });
  }

  // 1.7 回合结束遗物（秘银、角状道钉、快乐花、孙子兵法、石头日历、插入器）
  newState = dispatchTurnEndRelics(newState);

  // Exhaust expiring cards first, then give each remaining card exactly one destination.
  const ethereal = newState.hand.filter(card => getCardKeywords(card).ethereal);
  if (ethereal.length) {
    const expired = new Set(ethereal.map(card => card.uid));
    newState = exhaustCards({ ...newState, hand: newState.hand.filter(card => !expired.has(card.uid)) }, ethereal, log, rng);
  }
  const flags = computeRelicFlags(newState.relics);
  const retainAll = flags.retainHandCount === -1;
  let allowance = getBuff(newState.playerBuffs, 'equilibrium');
  const retainDiscount = getBuff(newState.playerBuffs, 'establishment');
  const retained: CardInstance[] = [];
  const discarded: CardInstance[] = [];
  for (const card of newState.hand) {
    const hasRetain = !!getCardKeywords(card).retain;
    if (retainAll || hasRetain || allowance > 0) {
      if (!retainAll && !hasRetain) allowance--;
      retained.push(retainDiscount > 0 ? discountRetainedCard(card, retainDiscount) : card);
    } else {
      discarded.push(card);
    }
  }
  newState = { ...newState, hand: [], retainedHand: retained, discardPile: [...newState.discardPile, ...discarded] };

  // 4. 能量球被动触发
  newState = triggerOrbPassives(newState, rng);

  // 5. 不清空挡格！挡格应在下一回合玩家开始时清除（startNewTurn），而非敌人回合开始
  // 否则挡格无法抵挡敌人攻击

  // 6. 衰减玩家 buff
  newState = decayPlayerBuffs(newState);

  // 7. 敌人回合开始：触发敌人 poison/regen
  // 充能型 buff（鸟的飞行）的每回合回满，必须在 tickEnemyBuffsTurnStart 之后
  newState.enemies = newState.enemies.map(e => resetPerTurnEnemyCounters(tickEnemyBuffsTurnStart(e)));

  // 7.5 中毒可能致死：必须在这里清扫，否则 0 血敌人仍会参与接下来的敌人行动，
  // 且 isCombatOver 无法判定胜利（表现为战斗卡死）。
  newState = sweepDeadEnemies(newState, log);

  newState.combatLog = [...newState.combatLog, ...log].slice(-50);
  return newState;
}

function discountRetainedCard(card: CardInstance, amount: number): CardInstance {
  const cost = card.costOverride ?? (card.upgraded ? card.costOverrideOnUpgrade ?? card.cost : card.cost);
  return cost >= 0 ? { ...card, costOverride: Math.max(0, cost - amount) } : card;
}

// 步骤B：执行单个敌人的行动（返回新状态）
export function executeOneEnemyAction(state: CombatState, enemyUid: string, rng: RNG): CombatState {
  const enemy = state.enemies.find(e => e.uid === enemyUid);
  if (!enemy || enemy.isDead) return state;
  // 荆棘/烈焰屏障等反伤可能杀死敌人，立刻清扫以便调用方第一时间拿到战斗结果
  const next = sweepDeadEnemies(executeEnemyTurn(state, enemy, rng));
  // 兑现敌人回合中触发的遗物补抽（百年谜题）
  return flushRelicDraws(next, undefined, rng);
}

// 步骤C：敌人回合结束处理（衰减debuff、选招式、设意图、清理死亡、进入新回合）
export function finishEnemyTurn(state: CombatState, rng: RNG): CombatState {
  let newState = { ...state, combatLog: [...state.combatLog] };

  // 9. 敌人回合结束：衰减敌人 debuff、选下回合招式
  newState.enemies = newState.enemies.map(e => {
    const decayed = decayEnemyBuffs(e);
    // 把「场上还有几个同伴」带给 customAi（盾牌小鬼单挑时要改用盾击）
    const allyCount = newState.enemies.filter(x => !x.isDead && x.uid !== e.uid).length;
    // 小鬼头目的 AI 要按「场上还有几只小鬼」分档（wiki 给了三套概率）
    const gremlinCount = newState.enemies.filter(x =>
      !x.isDead && GREMLIN_KINDS.includes(x.def.id)).length;
    return pickNextMove(
      { ...decayed, aiState: { ...decayed.aiState, allyCount, gremlinCount } },
      rng,
      newState.ascension,
    );
  });

  // 9.5 复仇女神：每两个它的回合获得 1 层「无形」（wiki: Intangible every other turn,
  //     从第 2 个回合起生效 → 在「它第 1/3/5…个回合结束时」叠加 1 层）。
  //     必须放在 decayEnemyBuffs **之后** —— 否则刚加上的那层会被同一次衰减立刻扣掉。
  newState.enemies = newState.enemies.map(e => {
    if (e.isDead || e.def.customAi !== 'nemesis') return e;
    const turnsTaken = e.moveHistory.length;
    return turnsTaken % 2 === NEMESIS_INTANGIBLE_START
      ? { ...e, buffs: applyBuff(e.buffs, 'intangible', 1) }
      : e;
  });

  // 9.7 生命链接（暗灵）复活计时：必须在设意图之前跑，复活的那只才会有正常意图
  newState = tickLifeLinkRevives(newState);

  // 10. 设置敌人意图
  newState.enemies = newState.enemies.map(e => setIntentFromNextMove(e));

  // 11. 清理死亡敌人（统一清扫：标记 isDead + Boss 阶段切换）
  newState = sweepDeadEnemies(newState);

  // 检查玩家死亡
  if (newState.playerHp <= 0) {
    newState.combatLog = [...newState.combatLog, { text: '你倒下了...', type: 'crit' }];
    return newState;
  }

  // 12. 进入新回合
  newState = startNewTurn(newState, rng);
  return newState;
}

export function endTurn(state: CombatState, rng: RNG): CombatState {
  // 保留同步版本（用于兼容）
  let newState = prepareEnemyTurn(state, rng);
  for (const enemy of newState.enemies) {
    if (enemy.isDead) continue;
    newState = executeEnemyTurn(newState, enemy, rng);
    if (newState.playerHp <= 0) break;
  }
  return finishEnemyTurn(newState, rng);
}

function startNewTurn(state: CombatState, rng?: RNG): CombatState {
  let newState = { ...state, combatLog: [...state.combatLog] };
  newState.turn += 1;
  newState.isPlayerTurn = true;

  const log: { text: string; type: 'info' | 'damage' | 'block' | 'buff' | 'debuff' | 'system' | 'crit' }[] = [];
  log.push({ text: `--- 第 ${newState.turn} 回合 ---`, type: 'system' });

  // 重置能量
  newState = grantPlasmaEnergy({ ...newState, energy: newState.maxEnergy });

  // 孙子兵法：上回合未打出攻击牌 → 本回合 +1 能量（一次性）
  if (hasBuff(newState.playerBuffs, 'art_of_war')) {
    newState.energy += 1;
    newState.playerBuffs = removeBuff(newState.playerBuffs, 'art_of_war');
    log.push({ text: '孙子兵法：+1 能量', type: 'buff' });
  }

  // 重置格挡（除非有 Barricade，或持有卡钳「格挡不再衰减」）
  const relicFlags = computeRelicFlags(newState.relics);
  if (!hasBuff(newState.playerBuffs, 'barricade') && !relicFlags.keepBlock) {
    newState.playerBlock = 0;
  }

  // 玩家回合开始 buff 触发（regen, demon_form, brutality 等）
  newState = tickPlayerBuffsTurnStart(newState);

  // 应用回合开始遗物（达玛茹鼓、每回合力量/敏捷/格挡等）
  newState = dispatchTurnStartRelics(newState);

  // 动态被动遗物（红骷髅：按当前血量决定是否 +3 力量）
  newState = refreshDynamicPassiveRelics(newState);

  // 每回合打出牌数上限（天鹅绒项圈）
  newState.maxCardsPerTurn = relicFlags.maxCardsPerTurn;

  // 抽牌（保留手牌 + 新抽）
  const charDef = getCharacter(newState.characterId);
  let drawCount = (newState.baseDrawPerTurn ?? charDef.drawPerTurn) + newState.drawPerTurnBonus;
  // 机器学习：每回合额外抽牌
  drawCount += getBuff(newState.playerBuffs, 'machine_learning');
  newState.hand = [...newState.retainedHand];
  newState.retainedHand = [];
  // No Draw buff：跳过抽牌阶段
  if (!hasBuff(newState.playerBuffs, 'no_draw')) {
    newState = drawCards(newState, drawCount, log, rng);
  }

  // 重置统计
  newState.cardsPlayedThisTurn = 0;
  newState.discardedThisTurn = 0;
  newState.attacksPlayedThisTurn = 0;
  newState.skillsPlayedThisTurn = 0;

  // 磁性 / 混乱：回合开始的无色牌与自动出牌（放在统计重置之后，出牌才会计入本回合）
  newState = tickTurnStartPowers(newState, rng, log);

  newState.combatLog = [...newState.combatLog, ...log].slice(-50);
  return newState;
}

// ============================================================
// 手牌中的状态牌 / 诅咒：玩家回合结束时结算
// 这些牌都不可打出，所以不会被 playCard 覆盖，必须在这里统一处理
// ============================================================
type TurnLog = { text: string; type: 'info' | 'damage' | 'block' | 'buff' | 'debuff' | 'system' | 'crit' }[];

function tickHandJunkCards(state: CombatState, log: TurnLog): CombatState {
  let newState = { ...state };
  const hand = newState.hand;
  const countOf = (id: string) => hand.filter(c => c.id === id).length;

  // 燃烧 / 腐朽：回合结束时按 selfDamage 受到伤害
  const burnDmg = hand
    .filter(c => c.id === 'burn' || c.id === 'decay')
    .reduce((sum, c) => {
      const eff = c.upgraded && c.upgradedEffects ? c.upgradedEffects : c.effects;
      return sum + (eff.selfDamage ?? 0);
    }, 0);
  if (burnDmg > 0) {
    newState.playerHp -= burnDmg;
    log.push({ text: `燃烧/腐朽：失去 ${burnDmg} 点生命`, type: 'damage' });
  }

  // 怀疑：获得 1 层虚弱
  const doubt = countOf('doubt');
  if (doubt > 0) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'weak', doubt);
    log.push({ text: `怀疑：获得 ${doubt} 层虚弱`, type: 'debuff' });
  }

  // 羞耻：获得 1 层沉重
  const shame = countOf('shame');
  if (shame > 0) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'frail', shame);
    log.push({ text: `羞耻：获得 ${shame} 层沉重`, type: 'debuff' });
  }

  // 悔恨：失去等同于手牌数量的生命
  const regret = countOf('regret');
  if (regret > 0) {
    const lost = hand.length * regret;
    newState.playerHp -= lost;
    log.push({ text: `悔恨：失去 ${lost} 点生命`, type: 'damage' });
  }

  // 骄傲：把副本置于抽牌堆顶（drawPile 末尾 = 堆顶）
  const prides = hand.filter(c => c.id === 'pride');
  if (prides.length > 0) {
    newState.drawPile = [...newState.drawPile, ...prides.map(c => ({ ...c, uid: nextCardUid() }))];
    log.push({ text: `骄傲：${prides.length} 张副本置于抽牌堆顶`, type: 'debuff' });
  }

  return newState;
}

// 炸弹：倒计时归零时对全体敌人造成伤害
function tickTheBomb(state: CombatState, log: TurnLog): CombatState {
  let newState = state;
  const bomb = getBuff(newState.playerBuffs, 'the_bomb');
  if (bomb <= 0) return newState;

  const remaining = bomb - 1;
  newState = { ...newState, playerBuffs: decrementBuff(newState.playerBuffs, 'the_bomb', 1) };
  if (remaining > 0) {
    log.push({ text: `炸弹倒计时：还剩 ${remaining} 回合`, type: 'system' });
    return newState;
  }

  const dmg = getBuff(newState.playerBuffs, 'the_bomb_damage') || 40;
  newState = { ...newState, playerBuffs: removeBuff(newState.playerBuffs, 'the_bomb_damage') };
  for (const t of newState.enemies.filter(e => !e.isDead && e.currentHp > 0)) {
    const r = dealDamageToEnemy({ ...t }, dmg, { attack: false });
    newState = { ...newState, enemies: newState.enemies.map(e => (e.uid === t.uid ? r.enemy : e)) };
  }
  log.push({ text: `炸弹引爆：全体敌人受 ${dmg} 点伤害`, type: 'damage' });
  return newState;
}

// ============================================================
// 预知：查看抽牌堆顶 N 张，弃掉其中的状态/诅咒牌（无选牌 UI 时的择劣近似）
// 涅槃：每次预知获得诵经
// ============================================================
function scryTop(state: CombatState, n: number, log: TurnLog): CombatState {
  let newState = state;
  const topN = newState.drawPile.slice(-n);
  const junk = topN.filter(c => c.type === 'status' || c.type === 'curse');
  if (junk.length > 0) {
    const ids = new Set(junk.map(c => c.uid));
    newState = {
      ...newState,
      drawPile: newState.drawPile.filter(c => !ids.has(c.uid)),
      discardPile: [...newState.discardPile, ...junk],
    };
  }
  log.push({ text: `预知 ${n} 张：弃掉 ${junk.length} 张状态/诅咒牌`, type: 'system' });

  const nirvana = getBuff(newState.playerBuffs, 'nirvana');
  if (nirvana > 0) newState = addMantra(newState, nirvana);
  return newState;
}

// 回合开始的能力牌效果：智取 / 无尽之刃 / 毒雾 / 行业工具 / 噩梦 / 磁性 / 混乱
function tickTurnStartPowers(state: CombatState, rng: RNG | undefined, log: TurnLog): CombatState {
  let newState = state;

  const addToHand = (card: CardInstance): CombatState => ({
    ...newState,
    hand: [...newState.hand, card],
  });

  // 智取：本回合获得额外能量
  const outmaneuver = getBuff(newState.playerBuffs, 'outmaneuver');
  if (outmaneuver > 0) {
    newState = {
      ...newState,
      energy: newState.energy + outmaneuver,
      playerBuffs: removeBuff(newState.playerBuffs, 'outmaneuver'),
    };
    log.push({ text: `智取：+${outmaneuver} 能量`, type: 'buff' });
  }

  // 无尽之刃：加入 1 张暗影匕首
  if (hasBuff(newState.playerBuffs, 'infinite_blades')) {
    const shiv = getCard('shiv');
    if (shiv) {
      newState = addToHand({ ...shiv, uid: nextCardUid(), upgraded: false, upgradeCount: 0 });
      log.push({ text: '无尽之刃：加入 1 张暗影匕首', type: 'system' });
    }
  }

  // 毒雾：对全体敌人施加中毒
  const fumes = getBuff(newState.playerBuffs, 'noxious_fumes');
  if (fumes > 0) {
    newState = {
      ...newState,
      enemies: newState.enemies.map(e => (e.isDead ? e : { ...e, buffs: applyBuff(e.buffs, 'poison', fumes) })),
    };
    log.push({ text: `毒雾：全体敌人 +${fumes} 层中毒`, type: 'debuff' });
  }

  // 行业工具：抽 1 张，弃 1 张
  if (hasBuff(newState.playerBuffs, 'tools')) {
    newState = drawCards(newState, 1, log, rng);
    if (newState.hand.length > 0) {
      const pick = rng ? rng.pick(newState.hand) : newState.hand[0];
      newState = discardHandCards(newState, [pick], log);
      log.push({ text: `行业工具：弃掉「${pick.name}」`, type: 'system' });
    }
  }

  // 噩梦：兑现上一回合选定的复制（卡牌 id 存放在 buff id 里）
  const nightmareBuff = newState.playerBuffs.find(b => String(b.id).startsWith('nightmare:'));
  if (nightmareBuff) {
    const def = getCard(String(nightmareBuff.id).slice('nightmare:'.length));
    if (def) {
      const added: CardInstance[] = Array.from({ length: nightmareBuff.amount }, () => ({
        ...def, uid: nextCardUid(), upgraded: false, upgradeCount: 0,
      }));
      newState = { ...newState, hand: [...newState.hand, ...added] };
      log.push({ text: `噩梦：加入 ${added.length} 张「${def.name}」`, type: 'system' });
    }
    newState = { ...newState, playerBuffs: removeBuff(newState.playerBuffs, nightmareBuff.id) };
  }

  // 先见：预知（弃掉抽牌堆顶若干张中的状态/诅咒）
  const foresight = getBuff(newState.playerBuffs, 'foresight');
  if (foresight > 0) newState = scryTop(newState, foresight, log);

  // 战斗圣歌：加入 1 张神击
  if (hasBuff(newState.playerBuffs, 'battle_hymn')) {
    const smite = getCard('smite');
    if (smite) {
      newState = addToHand({ ...smite, uid: nextCardUid(), upgraded: false, upgradeCount: 0 });
      log.push({ text: '战斗圣歌：加入 1 张神击', type: 'system' });
    }
  }

  // 研习：洗入 1 张洞察
  if (hasBuff(newState.playerBuffs, 'study')) {
    const insight = getCard('insight');
    if (insight) {
      newState = {
        ...newState,
        drawPile: [...newState.drawPile, { ...insight, uid: nextCardUid(), upgraded: false, upgradeCount: 0 }],
      };
      log.push({ text: '研习：洗入 1 张洞察', type: 'system' });
    }
  }

  // 虔诚：获得诵经
  const devotion = getBuff(newState.playerBuffs, 'devotion');
  if (devotion > 0) {
    newState = addMantra(newState, devotion);
    log.push({ text: `虔诚：+${devotion} 诵经`, type: 'buff' });
  }

  // 天神形态：获得能量，且每回合获取量 +1
  const deva = getBuff(newState.playerBuffs, 'deva_form');
  if (deva > 0) {
    newState = {
      ...newState,
      energy: newState.energy + deva,
      playerBuffs: setBuff(newState.playerBuffs, 'deva_form', deva + 1),
    };
    log.push({ text: `天神形态：+${deva} 能量`, type: 'buff' });
  }

  // 你好世界：加入 1 张随机普通牌
  if (hasBuff(newState.playerBuffs, 'hello_world')) {
    const pool = getCardsForCharacter(newState.characterId).filter(c => c.rarity === 'common');
    if (pool.length > 0) {
      const def = rng ? rng.pick(pool) : pool[0];
      newState = addToHand({ ...def, uid: nextCardUid(), upgraded: false, upgradeCount: 0 });
      log.push({ text: `你好世界：加入「${def.name}」`, type: 'system' });
    }
  }

  // 创意AI：加入 1 张随机能力牌
  if (hasBuff(newState.playerBuffs, 'creative_ai')) {
    const pool = getCardsForCharacter(newState.characterId)
      .filter(c => c.type === 'power' && c.rarity !== 'basic' && c.rarity !== 'special');
    if (pool.length > 0) {
      const def = rng ? rng.pick(pool) : pool[0];
      newState = addToHand({ ...def, uid: nextCardUid(), upgraded: false, upgradeCount: 0 });
      log.push({ text: `创意AI：加入「${def.name}」`, type: 'system' });
    }
  }

  // 循环：每回合触发最右侧能量球的被动
  const loop = getBuff(newState.playerBuffs, 'loop');
  if (loop > 0 && newState.orbs.length > 0) {
    const rightmost = newState.orbs[newState.orbs.length - 1];
    for (let i = 0; i < loop; i++) {
      const idx = newState.orbs.length - 1;
      switch (rightmost.type) {
        case 'frost':
          newState = { ...newState, playerBlock: newState.playerBlock + rightmost.passiveAmount };
          break;
        case 'dark':
          newState = {
            ...newState,
            orbs: newState.orbs.map((o, k) => (k === idx ? { ...o, evokeAmount: o.evokeAmount + o.passiveAmount } : o)),
          };
          break;
        case 'plasma':
          newState = { ...newState, energy: newState.energy + rightmost.passiveAmount };
          break;
        default:
          break;
      }
    }
    log.push({ text: `循环：触发最右侧 ${rightmost.type} 球被动 ${loop} 次`, type: 'buff' });
  }

  // 磁性：每回合开始将 1 张随机无色牌加入手牌
  if (hasBuff(newState.playerBuffs, 'magnetism')) {
    const pool = getColorlessRewardPool();
    if (pool.length > 0) {
      const def = rng ? rng.pick(pool) : pool[0];
      newState = addToHand({ ...def, uid: nextCardUid(), upgraded: false, upgradeCount: 0 });
      log.push({ text: `磁性：加入「${def.name}」`, type: 'system' });
    }
  }

  // 混乱：每回合开始自动打出抽牌堆顶的牌
  if (hasBuff(newState.playerBuffs, 'mayhem') && rng) {
    const top = newState.drawPile[newState.drawPile.length - 1];
    if (top) {
      newState = {
        ...newState,
        drawPile: newState.drawPile.slice(0, -1),
        hand: [...newState.hand, { ...top, costThisTurn: 0 }],
      };
      const alive = newState.enemies.find(e => !e.isDead && e.currentHp > 0);
      newState = playCard(
        newState,
        top.uid,
        top.target === 'enemy' ? (alive?.uid ?? null) : null,
        undefined,
        newState.relics,
        rng
      );
      log.push({ text: `混乱：自动打出「${top.name}」`, type: 'system' });
    }
  }

  return newState;
}

// 判断战斗是否结束
export function isCombatOver(state: CombatState): 'victory' | 'defeat' | null {
  if (state.playerHp <= 0) return 'defeat';
  if (state.enemies.length === 0 || state.enemies.every(e => e.isDead || e.isEscaped)) {
    return 'victory';
  }
  return null;
}

// 战斗结束清理（应用战斗结束遗物，如 Burning Blood 回血）
export function applyCombatEndRelics(
  player: PlayerState,
  result: 'victory' | 'defeat',
  combat?: CombatState | null
): PlayerState {
  if (result !== 'victory') return player;

  let newPlayer = { ...player };

  // 战斗结束遗物（燃烧之血 6 / 黑血 12）统一走遗物层，不再逐个 relic.id 硬编码
  const { total } = getCombatEndHeal(newPlayer.relics);
  if (total > 0) {
    newPlayer.hp = Math.min(newPlayer.maxHp, newPlayer.hp + total);
  }

  // 自我修复：战斗结束时回复 7 点生命
  if (combat && getBuff(combat.playerBuffs, 'self_repair') > 0) {
    newPlayer.hp = Math.min(newPlayer.maxHp, newPlayer.hp + 7);
  }

  return newPlayer;
}
