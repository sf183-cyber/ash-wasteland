import type {
  CombatState,
  CardInstance,
  CardDef,
  EnemyInstance,
  PlayerState,
  RelicInstance,
  LogEntry,
  CardSelectState,
  CardReplay,
  OrbType,
} from '../../types';
import { RNG } from '../../rng';
import { nextCardUid } from './cardIds';
export { nextCardUid, reserveCardUids } from './cardIds';
import {
  applyBuff, hasBuff, getBuff, setBuff, tryArtifact, removeBuff, decrementBuff, gainFocus,
} from './buffs';
import {
  calcPlayerAttackDamage, calcPlayerBlock, dealDamageToEnemy, enemyHitText,
} from './damage';
import { channelOrb, evokeRightmostOrb, increaseMaxOrbs } from './orbs';
import { enterStance, getStanceDamageMultiplier, addMantra } from './stances';
import { getCard, getCardsForCharacter, getColorlessRewardPool, ALL_CARDS } from '../../data/cards';
import { sweepDeadEnemies, reflectEnemyThorns, resolveAttackReactions, TIME_WARP_TRIGGER, TIME_WARP_STRENGTH } from './enemies';
import {
  dispatchOnPlayCardRelics, dispatchOnKillRelics, dispatchOnDiscardRelics,
  hasRelic, getRelicCounter, setRelicCounter,
} from '../relics';

// ============================================================
// 卡牌打出逻辑
// 处理所有卡牌效果（damage/block/draw/energy/buff/debuff）
// 自定义卡牌机制通过 custom switch 处理
// ============================================================

// 由卡牌定义生成一张实例（可选：已升级 / 本回合费用为 0 / 本场战斗费用为 0）
function makeInstance(
  def: CardDef,
  opts: { upgraded?: boolean; free?: boolean; freeThisCombat?: boolean } = {}
): CardInstance {
  return {
    ...def,
    uid: nextCardUid(),
    upgraded: !!opts.upgraded,
    upgradeCount: opts.upgraded ? 1 : 0,
    ...(opts.free ? { costThisTurn: 0 } : {}),
    ...(opts.freeThisCombat ? { costOverride: 0 } : {}),
  };
}

export function getCardKeywords(card: CardInstance) {
  return card.upgraded ? { ...card.keywords, ...card.upgradedKeywords } : { ...card.keywords };
}

// 检查卡牌是否可打出
export function canPlayCard(
  card: CardInstance,
  state: CombatState
): { ok: boolean; reason?: string } {
  if (state.endTurnRequested || state.cardSelect || state.potionChoices) return { ok: false, reason: '当前行动还在结算' };
  // 不可打出（蓝蜡烛：诅咒牌例外）
  if (getCardKeywords(card).unplayable) {
    const blueCandleCurse = card.type === 'curse' && hasRelic(state.relics, 'blue_candle');
    if (!blueCandleCurse) return { ok: false, reason: '此牌不可打出' };
  }

  // 缠绕：不能打出攻击牌
  if (card.type === 'attack' && hasBuff(state.playerBuffs, 'entangled')) {
    return { ok: false, reason: '缠绕：本回合不能打出攻击牌' };
  }

  // 常态（诅咒）：本回合不能再打出超过 3 张牌
  if (state.hand.some(c => c.id === 'normality') && state.cardsPlayedThisTurn >= 3) {
    return { ok: false, reason: '常态：本回合最多打出 3 张牌' };
  }

  // 天鹅绒项圈：每回合最多打出 6 张牌
  if (state.cardsPlayedThisTurn >= (state.maxCardsPerTurn ?? Number.POSITIVE_INFINITY)) {
    return { ok: false, reason: `天鹅绒项圈：本回合最多打出 ${state.maxCardsPerTurn} 张牌` };
  }

  // 费用检查（X 费用牌 cost=-1，只要 energy > 0 即可）
  const cost = getCardCost(card, state);
  if (cost === -1) {
    if (state.energy <= 0) return { ok: false, reason: '能量不足' };
  } else if (cost > state.energy) {
    return { ok: false, reason: '能量不足' };
  }

  return { ok: true };
}

// 计算卡牌实际费用
export function getCardCost(card: CardInstance, state: CombatState): number {
  const override = card.costOverride ?? card.costThisTurn;
  const base = override ?? (card.upgraded ? card.costOverrideOnUpgrade ?? card.cost : card.cost);
  const price = card.id === 'eviscerate' ? Math.max(0, base - (state.discardedThisTurn ?? 0)) : base;
  if (override !== undefined) return price;
  if (card.type === 'skill' && hasBuff(state.playerBuffs, 'corruption')) return 0;
  return price > 1 && hasBuff(state.playerBuffs, 'enlightenment') ? 1 : price;
}

export function previewTargetedAttack(card: CardInstance, state: CombatState, target: EnemyInstance) {
  const effects = card.upgraded && card.upgradedEffects ? card.upgradedEffects : card.effects;
  const cost = getCardCost(card, state);
  if (card.type !== 'attack' || card.target !== 'enemy' || cost === -1 || !effects.damage || effects.custom) return;
  const buff = (id: Parameters<typeof getBuff>[1]) => getBuff(state.playerBuffs, id);
  const repeats = buff('duplication') || buff('double_tap') || (buff('echo_form') && !state.cardsPlayedThisTurn) || (
    cost >= 2 && hasRelic(state.relics, 'necronomicon') && !buff('necronomicon_used')
  );
  // These effects can add damage, change the target, or modify a later hit.
  if (repeats || hasRelic(state.relics, 'pen_nib') || hasBuff(target.buffs, 'curl_up') || hasBuff(target.buffs, 'mode_shift')) return;

  const bonus = (card.id === 'shiv' ? buff('accuracy') : 0) + buff('wreath_of_flame') + buff('akabeko');
  const multiplier = buff('phantasmal_killer') || buff('pen_nib_charged') ? 2 : 1;
  const base = Math.floor(effects.damage * getStanceDamageMultiplier(state.stance, 'player')) * multiplier + bonus;
  let enemy = target;
  let blocked = 0;
  for (let hit = 0; hit < (effects.hits || 1) && enemy.currentHp > 0; hit++) {
    const damage = calcPlayerAttackDamage(base, state.playerBuffs, enemy, { strengthMultiplier: effects.strengthMultiplier });
    const result = dealDamageToEnemy(enemy, damage, { attack: true });
    enemy = result.enemy;
    blocked += result.blocked;
  }
  return { damage: target.currentHp - Math.max(0, enemy.currentHp), blocked, lethal: enemy.currentHp <= 0 };
}

export function discardHandCards(state: CombatState, cards: CardInstance[], log: LogEntry[]): CombatState {
  if (cards.length === 0) return state;
  const selected = new Set(cards.map(card => card.uid));
  const actual = state.hand.filter(card => selected.has(card.uid));
  if (actual.length === 0) return state;
  let next = dispatchOnDiscardRelics({
    ...state,
    hand: state.hand.filter(card => !selected.has(card.uid)),
    discardPile: [...state.discardPile, ...actual],
    discardedThisTurn: (state.discardedThisTurn ?? 0) + actual.length,
  }, actual.length, log);
  const energy = actual.reduce((sum, card) => sum + (card.id === 'tactician' ? (card.upgraded ? 2 : 1) : 0), 0);
  if (energy) {
    next = { ...next, energy: next.energy + energy };
    log.push({ text: '战术家：+' + energy + ' 能量', type: 'buff' });
  }
  return next;
}

export function exhaustCards(state: CombatState, cards: CardInstance[], log: LogEntry[], rng?: RNG): CombatState {
  if (cards.length === 0) return state;
  const block = getBuff(state.playerBuffs, 'feel_no_pain') * cards.length;
  const draw = getBuff(state.playerBuffs, 'dark_embrace') * cards.length;
  let next = { ...state, exhaustPile: [...state.exhaustPile, ...cards], playerBlock: state.playerBlock + block };
  if (block > 0) log.push({ text: '痛觉缺失：+' + block + ' 格挡', type: 'block' });
  if (draw > 0) next = drawCards(next, draw, log, rng);
  const curses = cards.filter(card => card.id === 'necronomicurse');
  if (curses.length) {
    next = { ...next, hand: [...next.hand, ...curses.map(card => makeInstance(card))] };
    log.push({ text: '死灵之诅咒：生成新的副本', type: 'debuff' });
  }
  return next;
}

// 确认选牌后执行待定效果（discard/exhaust/putOnTop/returnToHand + 后续抽牌）
export function resolveCardSelect(state: CombatState, rng: RNG): CombatState {
  if (!state.cardSelect) return state;
  const sel = state.cardSelect;
  const source: 'hand' | 'discard' = sel.source || 'hand';
  const selectedUids: string[] = sel.selected;
  const reason = sel.reason;
  const pendingEffects = sel.pendingEffects || {};

  let newState = { ...state, combatLog: [...state.combatLog] };
  const log: LogEntry[] = [];

  // 从来源中取出选中的牌
  const sourcePile = source === 'hand' ? newState.hand : newState.discardPile;
  const selectedCards = sourcePile.filter(c => selectedUids.includes(c.uid));
  const remainingPile = sourcePile.filter(c => !selectedUids.includes(c.uid));

  if (source === 'discard') newState.discardPile = remainingPile;
  else if (reason !== 'discard') newState.hand = remainingPile;

  // 根据原因处理选中的牌
  switch (reason) {
    case 'discard':
      newState = source === 'hand'
        ? discardHandCards(newState, selectedCards, log)
        : { ...newState, discardPile: [...newState.discardPile, ...selectedCards] };
      log.push({ text: `弃了 ${selectedCards.length} 张牌`, type: 'system' });
      // discardAndDraw：弃牌后抽等量
      if (pendingEffects.discardAndDraw) {
        const drawCount = selectedCards.length;
        newState = drawCards(newState, drawCount, log, rng);
        log.push({ text: `抽了 ${drawCount} 张牌`, type: 'system' });
      }
      // 额外抽牌效果（如 Survival Tactics 的 draw）
      if (pendingEffects.draw) {
        newState = drawCards(newState, pendingEffects.draw, log, rng);
      }
      break;
    case 'exhaust':
      newState = exhaustCards(newState, selectedCards, log, rng);
      log.push({ text: '消耗了 ' + selectedCards.length + ' 张牌', type: 'system' });
      break;
    case 'return_to_hand':
      newState.hand = [...newState.hand, ...selectedCards];
      log.push({ text: `回收了 ${selectedCards.length} 张牌到手牌`, type: 'system' });
      break;
    case 'put_on_top':
      // 放到抽牌堆顶（数组末尾 = 顶部，因为 drawCards 用 pop）
      newState.drawPile = [...newState.drawPile, ...selectedCards];
      log.push({ text: `放了 ${selectedCards.length} 张牌到抽牌堆顶`, type: 'system' });
      break;
  }

  // 将 limbo 中的源牌移入弃牌堆（除非有 exhaust 关键词）
  const limboCards = newState.limboPile;
  newState.limboPile = [];
  for (const card of limboCards) newState = settlePlayedCard(newState, card, log, rng);
  newState.cardSelect = null;
  newState.combatLog = [...newState.combatLog, ...log].slice(-50);
  return resumeEcho(newState, rng);
}

function resumeEcho(state: CombatState, rng: RNG): CombatState {
  const echo = state.pendingEcho;
  if (!echo || state.cardSelect || state.potionChoices) return state;
  const next = { ...state, pendingEcho: undefined };
  if (state.endTurnRequested || state.playerHp <= 0 || !state.enemies.some(enemy => !enemy.isDead && enemy.currentHp > 0)) return next;
  return playCard(next, echo.card.uid, echo.targetUid, undefined, next.relics, rng, echo);
}

// 主入口：打出一张牌
export function playCard(
  state: CombatState,
  cardUid: string,
  targetUid: string | null,
  _player: PlayerState | undefined,
  relics: RelicInstance[],
  rng: RNG,
  replay?: CardReplay,
  fromDrawPile = false,
): CombatState {
  let newState = { ...state, combatLog: [...state.combatLog] };
  // 遗物派发统一读 state.relics；调用方传入的 relics 作为权威来源同步进来，
  // 保持与改造前一致的语义（原先 relic 触发用的是这个参数）
  if (relics && relics !== newState.relics) {
    newState.relics = relics;
  }
  const cardIdx = newState.hand.findIndex(c => c.uid === cardUid);
  const sourceCard = replay?.card ?? newState.hand[cardIdx];
  if (!sourceCard) return state;
  const card = { ...sourceCard };
  if (!replay && !canPlayCard(card, newState).ok) return state;

  const live = (enemy: EnemyInstance) => !enemy.isDead && enemy.currentHp > 0;
  let target = targetUid ? newState.enemies.find(enemy => enemy.uid === targetUid && live(enemy)) ?? null : null;
  if (!target && replay && card.target === 'enemy') target = newState.enemies.find(live) ?? null;
  if (card.target === 'enemy' && !target) return state;

  const cost = replay?.cost ?? getCardCost(card, newState);
  const xValue = replay?.xValue ?? (cost === -1 ? newState.energy : 0);
  if (!replay) {
    newState.energy = cost === -1 ? 0 : newState.energy - cost;
    newState.hand = newState.hand.filter((_, i) => i !== cardIdx);
  }

  const effects = card.upgraded && card.upgradedEffects ? { ...card.upgradedEffects } : { ...card.effects };
  const log: LogEntry[] = [];
  if (replay) log.push({ text: '回声形态：再次结算「' + card.name + '」', type: 'buff' });
  if (!replay && !fromDrawPile && state.cardsPlayedThisTurn === 0 && hasBuff(newState.playerBuffs, 'echo_form')) {
    newState.pendingEcho = { card, targetUid, xValue, cost };
  }

  // 痛苦（诅咒）：在手牌中时，每打出其他一张牌就失去 1 点生命
  const pains = newState.hand.filter(c => c.id === 'pain').length;
  if (pains > 0) {
    newState.playerHp -= pains;
    log.push({ text: `痛苦：失去 ${pains} 点生命`, type: 'damage' });
  }

  // 「让这张牌结算两次」的两个来源：复制药水 / 双击
  // 实现方式：把一次性数值整体翻倍（多段攻击翻倍段数，单体攻击补上 hits=2）
  // 注意：custom 自定义效果不参与翻倍
  const dupPotion = !replay && hasBuff(newState.playerBuffs, 'duplication');
  const doubleTap = !replay && card.type === 'attack' && getBuff(newState.playerBuffs, 'double_tap') > 0;
  // 死灵之书：每回合第一张费用 ≥2 的攻击牌结算两次。
  // 用 necronomicon_used 做「本回合已用」标记，由 decayPlayerBuffs 在回合结束时清除。
  const necronomicon = !replay && card.type === 'attack'
    && cost >= 2
    && hasRelic(newState.relics, 'necronomicon')
    && !hasBuff(newState.playerBuffs, 'necronomicon_used');
  if (necronomicon) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'necronomicon_used', 1);
  }
  const burst = !replay && card.type === 'skill' && getBuff(newState.playerBuffs, 'burst') > 0;
  const amplify = !replay && card.type === 'power' && getBuff(newState.playerBuffs, 'amplify') > 0;
  if (dupPotion || doubleTap || burst || amplify || necronomicon) {
    if (dupPotion) {
      newState.playerBuffs = removeBuff(newState.playerBuffs, 'duplication');
      log.push({ text: '复制药水：此牌将结算两次', type: 'buff' });
    }
    if (doubleTap) {
      newState.playerBuffs = decrementBuff(newState.playerBuffs, 'double_tap', 1);
      log.push({ text: '双击：此牌将结算两次', type: 'buff' });
    }
    if (burst) {
      newState.playerBuffs = decrementBuff(newState.playerBuffs, 'burst', 1);
      log.push({ text: '爆发：此牌将结算两次', type: 'buff' });
    }
    if (amplify) {
      newState.playerBuffs = decrementBuff(newState.playerBuffs, 'amplify', 1);
      log.push({ text: '放大：此牌将结算两次', type: 'buff' });
    }
    const scale = effects as unknown as Record<string, number | undefined>;
    const scaleKeys = [
      'hits', 'randomHits', 'block', 'draw', 'energyGain', 'strength', 'dexterity', 'focus',
      'vulnerable', 'weak', 'frail', 'poison', 'artifact', 'buffer', 'intangible', 'regen',
      'thorns', 'metallicize', 'selfDamage', 'heal', 'discard', 'exhaustFromHand',
      'returnToHand', 'putOnTop', 'discardAndDraw', 'channelLightning', 'channelFrost',
      'channelDark', 'channelPlasma', 'maxHpGain', 'maxHpLoss', 'strengthDown', 'dexterityDown',
    ];
    for (const k of scaleKeys) {
      const v = scale[k];
      if (typeof v === 'number') scale[k] = v * 2;
    }
    if (effects.damage && !effects.hits) effects.hits = 2;
  }

  // 触发 on_play_card / on_attack 遗物（统一走 relic 派发层）
  newState = dispatchOnPlayCardRelics(newState, card, log);
  const storm = getBuff(newState.playerBuffs, 'storm');
  if (card.type === 'power' && storm > 0) newState = channelOrb(newState, 'lightning', storm, rng);

  // Rage 触发：打出攻击牌时获 N 格挡
  if (card.type === 'attack') {
    const rage = getBuff(newState.playerBuffs, 'rage');
    if (rage > 0) {
      newState.playerBlock += rage * 3;
      log.push({ text: `愤怒：+${rage * 3} 格挡`, type: 'block' });
    }
    // Ghost Armor / After Image 等
    const afterImage = getBuff(newState.playerBuffs, 'after_image');
    if (afterImage > 0) {
      newState.playerBlock += afterImage;
      log.push({ text: `残像：+${afterImage} 格挡`, type: 'block' });
    }
  }

  // 激怒（哥布林贵族的「怒吼」）：玩家每打出一张技能牌，拥有激怒的敌人获得等量力量
  if (card.type === 'skill') {
    for (const e of newState.enemies) {
      const enrage = getBuff(e.buffs, 'enrage');
      if (e.isDead || enrage <= 0) continue;
      newState.enemies = newState.enemies.map(x =>
        x.uid === e.uid ? { ...x, buffs: applyBuff(x.buffs, 'strength', enrage) } : x
      );
      log.push({ text: `${e.def.name} 激怒：+${enrage} 力量`, type: 'buff' });
    }
  }

  // ----- 应用效果 -----
  // 1. 伤害（攻击牌）
  if (effects.damage && effects.damage > 0) {
    const hits = effects.hits || 1;
    const stanceMult = getStanceDamageMultiplier(newState.stance, 'player');

    // 攻击牌的全局增伤 / 翻倍
    let dmgBonus = 0;
    let dmgMult = 1;
    if (card.type === 'attack') {
      // 精准：暗影匕首（shiv）额外伤害
      if (card.id === 'shiv') dmgBonus = getBuff(newState.playerBuffs, 'accuracy');
      // 火焰花环：下一张攻击牌额外伤害（用掉即消耗）
      const wreath = getBuff(newState.playerBuffs, 'wreath_of_flame');
      if (wreath > 0) {
        dmgBonus += wreath;
        newState.playerBuffs = removeBuff(newState.playerBuffs, 'wreath_of_flame');
        log.push({ text: `火焰花环：本张攻击牌 +${wreath} 伤害`, type: 'buff' });
      }
      // 幻影杀手：下一张攻击牌伤害翻倍（用掉即消耗）
      if (hasBuff(newState.playerBuffs, 'phantasmal_killer')) {
        dmgMult = 2;
        newState.playerBuffs = removeBuff(newState.playerBuffs, 'phantasmal_killer');
        log.push({ text: '幻影杀手：本张攻击牌伤害翻倍', type: 'buff' });
      }
      // 赤牛：本场第一次攻击额外 +8 伤害（用掉即消耗）
      const akabeko = getBuff(newState.playerBuffs, 'akabeko');
      if (akabeko > 0) {
        dmgBonus += akabeko;
        newState.playerBuffs = removeBuff(newState.playerBuffs, 'akabeko');
        log.push({ text: `赤牛：本场第一次攻击 +${akabeko} 伤害`, type: 'buff' });
      }
      // 笔尖：每第 10 次攻击伤害翻倍（由遗物层挂 pen_nib_charged，用掉即消耗）
      if (hasBuff(newState.playerBuffs, 'pen_nib_charged')) {
        dmgMult = Math.max(dmgMult, 2);
        newState.playerBuffs = removeBuff(newState.playerBuffs, 'pen_nib_charged');
        log.push({ text: '笔尖：本次攻击伤害翻倍', type: 'crit' });
      }
      // 化学试剂 X：X 费牌的伤害翻倍（格挡部分在 block 结算处同样翻倍）
      if (card.cost === -1 && hasRelic(newState.relics, 'chemical_x')) {
        dmgMult *= 2;
        log.push({ text: '化学试剂 X：X 费牌伤害翻倍', type: 'buff' });
      }
    }
    // 用于「淬毒」判断哪些敌人吃到了未格挡伤害
    const hpBefore = new Map(newState.enemies.map(e => [e.uid, e.currentHp]));

    if (card.target === 'all_enemies') {
      // 全体敌人
      for (let h = 0; h < hits; h++) {
        const targets = newState.enemies.map(e => ({ ...e }));
        for (const t of targets) {
          if (t.isDead) continue;
          let baseDmg = effects.damage!;
          // 姿态倍率（仅攻击牌）
          if (card.type === 'attack') baseDmg = Math.floor(baseDmg * stanceMult) * dmgMult + dmgBonus;
          const dmg = calcPlayerAttackDamage(baseDmg, newState.playerBuffs, t, {
            strengthMultiplier: effects.strengthMultiplier,
          });
          const result = dealDamageToEnemy(t, dmg, { attack: card.type === 'attack' });
          newState.enemies = newState.enemies.map(e => e.uid === t.uid ? result.enemy : e);
          log.push({ text: enemyHitText(card.name, t.def.name, result), type: 'damage' });
          if (card.type === 'attack') newState = reflectEnemyThorns(newState, result.enemy, log);
        }
      }
    } else if (card.target === 'random_enemy') {
      // 随机敌人多段
      const totalHits = effects.randomHits || hits;
      for (let h = 0; h < totalHits; h++) {
        const aliveEnemies = newState.enemies.filter(e => !e.isDead);
        if (aliveEnemies.length === 0) break;
        const t = aliveEnemies[Math.floor(rng.next() * aliveEnemies.length)];
        let baseDmg = effects.damage!;
        if (card.type === 'attack') baseDmg = Math.floor(baseDmg * stanceMult) * dmgMult + dmgBonus;
        const dmg = calcPlayerAttackDamage(baseDmg, newState.playerBuffs, t, {
          strengthMultiplier: effects.strengthMultiplier,
        });
        const result = dealDamageToEnemy({ ...t }, dmg, { attack: card.type === 'attack' });
        newState.enemies = newState.enemies.map(e => e.uid === t.uid ? result.enemy : e);
        log.push({ text: enemyHitText(card.name, t.def.name, result), type: 'damage' });
        if (card.type === 'attack') newState = reflectEnemyThorns(newState, result.enemy, log);
      }
    } else if (target) {
      // 单体敌人
      for (let h = 0; h < hits; h++) {
        // 每段都从数组里取「当前」的敌人。
        // 直接复用打牌前的 target 快照，会在第 2 段把第 1 段扣掉的血写回去
        // （= 多段伤害只生效一段：双重打击 5×2 实测只掉 5 血）。
        const cur = newState.enemies.find(e => e.uid === target.uid);
        if (!cur || cur.isDead || cur.currentHp <= 0) break;
        let baseDmg = effects.damage!;
        if (card.type === 'attack') baseDmg = Math.floor(baseDmg * stanceMult) * dmgMult + dmgBonus;
        const dmg = calcPlayerAttackDamage(baseDmg, newState.playerBuffs, cur, {
          strengthMultiplier: effects.strengthMultiplier,
        });
        const result = dealDamageToEnemy({ ...cur }, dmg, { attack: card.type === 'attack' });
        newState.enemies = newState.enemies.map(e => e.uid === cur.uid ? result.enemy : e);
        log.push({ text: enemyHitText(card.name, cur.def.name, result), type: 'damage' });
        if (card.type === 'attack') newState = reflectEnemyThorns(newState, result.enemy, log);
      }
    }

    // 淬毒：本张攻击牌造成过未格挡伤害的敌人获得 1 层中毒
    const envenom = getBuff(newState.playerBuffs, 'envenom');
    if (card.type === 'attack' && envenom > 0) {
      for (const e of newState.enemies) {
        const before = hpBefore.get(e.uid);
        if (before !== undefined && e.currentHp < before) {
          newState.enemies = newState.enemies.map(x =>
            x.uid === e.uid ? { ...x, buffs: applyBuff(x.buffs, 'poison', envenom) } : x
          );
          log.push({ text: `淬毒：${e.def.name} +${envenom} 层中毒`, type: 'debuff' });
        }
      }
    }
  }

  // 2. 格挡
  if (effects.block && effects.custom !== 'feel_no_pain' && effects.custom !== 'second_wind') {
    const blockAmt = calcPlayerBlock(effects.block, newState.playerBuffs);
    newState.playerBlock += blockAmt;
    log.push({ text: `${card.name}：+${blockAmt} 格挡`, type: 'block' });
    // Juggernaut：获得格挡时对随机敌人造成伤害
    const juggernaut = getBuff(newState.playerBuffs, 'juggernaut');
    if (juggernaut > 0) {
      const alive = newState.enemies.filter(e => !e.isDead);
      if (alive.length > 0) {
        const t = alive[Math.floor(rng.next() * alive.length)];
        const result = dealDamageToEnemy({ ...t }, juggernaut, { attack: false });
        newState.enemies = newState.enemies.map(e => e.uid === t.uid ? result.enemy : e);
        log.push({ text: `重装：${t.def.name} 受 ${juggernaut} 点伤害`, type: 'damage' });
      }
    }
  }

  // 3. 抽牌
  if (effects.draw && effects.custom !== 'dark_embrace') {
    newState = drawCards(newState, effects.draw, log, rng);
  }

  // 4. 能量
  if (effects.energyGain) {
    newState.energy += effects.energyGain;
    log.push({ text: `+${effects.energyGain} 能量`, type: 'buff' });
  }
  if (effects.energyLoss) {
    newState.energy -= effects.energyLoss;
  }

  // 5. 力量/敏捷/集中
  if (effects.strength) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'strength', effects.strength);
    log.push({ text: `+${effects.strength} 力量`, type: 'buff' });
  }
  if (effects.dexterity) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'dexterity', effects.dexterity);
    log.push({ text: `+${effects.dexterity} 敏捷`, type: 'buff' });
  }
  if (effects.focus) {
    const before = getBuff(newState.playerBuffs, 'focus');
    newState.playerBuffs = gainFocus(newState.playerBuffs, effects.focus, effects.custom === 'biased_cognition');
    const gained = getBuff(newState.playerBuffs, 'focus') - before;
    if (gained) log.push({ text: '集中变化 ' + gained, type: 'buff' });
  }

  // 6. 给敌人施加 debuff
  if (effects.vulnerable || effects.weak || effects.frail || effects.poison) {
    // 只记 uid，施加时再从数组里取当前敌人。
    // 用打牌前的 target 快照会把「刚刚造成的伤害」覆盖回去
    // （= 痛击/上勾拳/毒刺 这类「伤害 + debuff」的卡实测 0 伤害）。
    let targetUids: string[] = card.target === 'all_enemies'
      ? newState.enemies.filter(e => !e.isDead).map(e => e.uid)
      : target ? [target.uid] : [];
    // random_enemy（如弹跳药瓶）：按 randomHits 次数随机挑敌人，同一敌人可被重复命中
    if (card.target === 'random_enemy') {
      const hitTimes = effects.randomHits || effects.hits || 1;
      targetUids = [];
      for (let i = 0; i < hitTimes; i++) {
        const alive = newState.enemies.filter(e => !e.isDead && e.currentHp > 0);
        if (alive.length === 0) break;
        targetUids.push(alive[Math.floor(rng.next() * alive.length)].uid);
      }
    }
    const landedOn: EnemyInstance[] = [];
    // 蛇怪头骨：施加中毒时额外 +N 层（遗物层挂了 poison_bonus buff）
    const poisonBonus = getBuff(newState.playerBuffs, 'poison_bonus');
    const debuffEffects = poisonBonus > 0 && effects.poison
      ? { ...effects, poison: effects.poison + poisonBonus }
      : effects;
    for (const uid of targetUids) {
      const t = newState.enemies.find(e => e.uid === uid);
      if (!t || t.isDead) continue;
      const updated = applyEnemyDebuff({ ...t }, debuffEffects, log);
      // 工件抵消时 buff 不会变化，据此判断"是否真的挂上了负面效果"
      const landed = updated.buffs.some(u => {
        const old = t.buffs.find(b => b.id === u.id);
        return !old || u.amount > old.amount;
      });
      if (landed) landedOn.push(updated);
      newState.enemies = newState.enemies.map(e => e.uid === uid ? updated : e);
    }
    // 施虐本性：每当你对敌人施加负面效果，该敌人受到伤害
    const sadistic = getBuff(newState.playerBuffs, 'sadistic_nature');
    if (sadistic > 0) {
      for (const t of landedOn) {
        const r = dealDamageToEnemy({ ...t }, sadistic, { attack: false });
        newState.enemies = newState.enemies.map(e => (e.uid === t.uid ? r.enemy : e));
        log.push({ text: `施虐本性：${t.def.name} 受 ${sadistic} 点伤害`, type: 'damage' });
      }
    }
  }

  // 7. 自身 buff（vulnerable/weak/frail 给自己，如 Reckless Charge, Power Through）
  if (effects.vulnerable && (card.target === 'self' || card.target === 'none')) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'vulnerable', effects.vulnerable);
  }
  if (effects.weak && card.target === 'self') {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'weak', effects.weak);
  }

  // 能力牌的永久 buff（thorns, metallicize, regen, artifact, buffer, intangible 等）
  if (effects.thorns) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'thorns', effects.thorns);
  }
  if (effects.metallicize) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'metallicize', effects.metallicize);
  }
  if (effects.regen) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'regen', effects.regen);
  }
  if (effects.artifact) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'artifact', effects.artifact);
  }
  if (effects.buffer) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'buffer', effects.buffer);
  }
  if (effects.intangible) {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'intangible_player', effects.intangible);
  }

  // 8. 自身伤害/治疗
  if (effects.selfDamage) {
    newState.playerHp -= effects.selfDamage;
    log.push({ text: `失去 ${effects.selfDamage} 生命`, type: 'damage' });
  }
  if (effects.heal) {
    newState.playerHp = Math.min(newState.playerMaxHp, newState.playerHp + effects.heal);
    log.push({ text: `回复 ${effects.heal} 生命`, type: 'buff' });
  }
  if (effects.maxHpGain) {
    newState.playerMaxHp += effects.maxHpGain;
    newState.playerHp += effects.maxHpGain;
  }

  // 9. 弃牌/抽牌堆操作（需要玩家选牌时进入 cardSelect 模式）
  const exhaustFromHand = effects.exhaustFromHand ?? (effects.custom === 'true_grit_choose' ? 1 : 0);
  const needsCardSelect =
    (effects.discardAndDraw && newState.hand.length > 0) ||
    (effects.discard && newState.hand.length > 0) ||
    (exhaustFromHand && newState.hand.length > 0) ||
    (effects.returnToHand && newState.discardPile.length > 0) ||
    (effects.putOnTop && newState.discardPile.length > 0);

  if (needsCardSelect) {
    // 确定选牌来源和数量
    let source: 'hand' | 'discard' = 'hand';
    let count = 0;
    let reason: CardSelectState['reason'] = 'discard';
    let prompt = '';

    if (effects.discardAndDraw) {
      // Second Wind：弃任意张手牌后抽等量
      count = effects.discardAndDraw;
      reason = 'discard';
      prompt = `选择弃 ${count} 张手牌（之后抽等量）`;
    } else if (effects.discard) {
      count = effects.discard;
      reason = 'discard';
      prompt = `选择弃 ${count} 张手牌`;
    } else if (exhaustFromHand) {
      count = exhaustFromHand;
      reason = 'exhaust';
      prompt = `选择消耗 ${count} 张手牌`;
    } else if (effects.returnToHand) {
      source = 'discard';
      count = effects.returnToHand;
      reason = 'return_to_hand';
      prompt = `选择 ${count} 张弃牌堆中的牌回到手牌`;
    } else if (effects.putOnTop) {
      source = 'discard';
      count = effects.putOnTop;
      reason = 'put_on_top';
      prompt = `选择 ${count} 张弃牌堆中的牌放到抽牌堆顶`;
    }

    // Only the physical card waits in limbo. A repeated play has no second card to move.
    if (!replay) newState.limboPile = [...newState.limboPile, card];
    if (count >= 0) count = Math.min(count, source === 'hand' ? newState.hand.length : newState.discardPile.length);
    newState.cardSelect = {
      reason,
      count,
      allowCancel: false,
      prompt,
      selected: [],
      sourceCardUid: card.uid,
      source,
      pendingEffects: { discardAndDraw: !!effects.discardAndDraw },
    };

    return finalizeCardPlay(newState, card, log, rng);
  }

  // 10. 能量球（Defect）
  if (effects.custom === 'electrodynamics') {
    newState.playerBuffs = applyBuff(newState.playerBuffs, 'electrodynamics', 1);
    log.push({ text: '电动力学：闪电现在命中所有敌人。', type: 'buff' });
  }
  if (effects.channelLightning) {
    newState = channelOrb(newState, 'lightning', effects.channelLightning, rng);
    log.push({ text: `引导 ${effects.channelLightning} 颗闪电球`, type: 'buff' });
  }
  if (effects.channelFrost) {
    newState = channelOrb(newState, 'frost', effects.channelFrost, rng);
    log.push({ text: `引导 ${effects.channelFrost} 颗寒霜球`, type: 'buff' });
  }
  if (effects.channelDark) {
    newState = channelOrb(newState, 'dark', effects.channelDark, rng);
    log.push({ text: `引导 ${effects.channelDark} 颗暗影球`, type: 'buff' });
  }
  if (effects.channelPlasma) {
    newState = channelOrb(newState, 'plasma', effects.channelPlasma, rng);
    log.push({ text: `引导 ${effects.channelPlasma} 颗等离子球`, type: 'buff' });
  }
  if (effects.evoke) {
    newState = evokeRightmostOrb(newState, rng, effects.custom === 'dualcast' ? effects.customValue ?? 2 : 1);
  }

  // 11. 姿态（Watcher）
  if (effects.enterStance) {
    const prevStance = newState.stance;
    newState = enterStance(newState, effects.enterStance);
    // 紫莲花：每次离开平静姿态额外 +1 能量
    if (prevStance === 'calm' && newState.stance !== 'calm' && hasRelic(newState.relics, 'violet_lotus')) {
      newState.energy += 1;
      log.push({ text: '紫莲花：离开平静姿态 +1 能量', type: 'buff' });
    }
  }

  // 12. 自定义机制
  newState = applyCustomEffects(newState, card, effects, target, xValue, log, rng);

  // 六芒诅咒（神选者）：每打出一张非攻击牌，将 1 张「虚无」洗入抽牌堆
  if (card.type !== 'attack' && hasBuff(newState.playerBuffs, 'hex')) {
    const dazed = getCard('dazed');
    if (dazed) {
      const inst: CardInstance = { ...dazed, uid: nextCardUid(), upgraded: false, upgradeCount: 0 };
      const at = rng.int(0, newState.drawPile.length);
      newState.drawPile = [
        ...newState.drawPile.slice(0, at),
        inst,
        ...newState.drawPile.slice(at),
      ];
      log.push({ text: '六芒诅咒：1 张「虚无」洗入抽牌堆', type: 'debuff' });
    }
  }

  if (!replay) newState = settlePlayedCard(newState, card, log, rng);
  const finalized = finalizeCardPlay(newState, card, log, rng);
  return fromDrawPile ? finalized : resumeEcho(finalized, rng);
}

function settlePlayedCard(state: CombatState, card: CardInstance, log: LogEntry[], rng: RNG): CombatState {
  if (card.type === 'power') return state;
  let next = state;
  const keywords = getCardKeywords(card);
  const candle = card.type === 'curse' && hasRelic(next.relics, 'blue_candle');
  if (candle) {
    next = { ...next, playerHp: next.playerHp - 1 };
    log.push({ text: '蓝蜡烛：失去 1 点生命', type: 'damage' });
  }
  const exhaust = keywords.exhaust || (card.type === 'skill' && hasBuff(next.playerBuffs, 'corruption'));
  const spoon = exhaust && !candle && hasRelic(next.relics, 'strange_spoon') && rng.next() < 0.5;
  if (candle || (exhaust && !spoon)) {
    log.push({ text: card.name + ' 被消耗', type: 'system' });
    return exhaustCards(next, [card], log, rng);
  }
  if (spoon) log.push({ text: '奇异之勺：' + card.name + ' 未被消耗', type: 'buff' });
  return { ...next, discardPile: [...next.discardPile, card] };
}

function finalizeCardPlay(state: CombatState, card: CardInstance, log: LogEntry[], rng: RNG): CombatState {
  let newState = { ...state };
  // 统计
  newState.cardsPlayedThisTurn += 1;
  newState.cardsPlayedThisCombat += 1;
  if (card.type === 'attack') newState.attacksPlayedThisTurn += 1;
  if (card.type === 'skill') newState.skillsPlayedThisTurn += 1;
  if (card.type === 'power') {
    newState.powersPlayedThisCombat += 1;
    // 散热：每打出一张能力牌抽牌
    const heatsinks = getBuff(newState.playerBuffs, 'heatsinks');
    if (heatsinks > 0) {
      newState = drawCards(newState, heatsinks, log, rng);
      log.push({ text: `散热：抽 ${heatsinks} 张牌`, type: 'system' });
    }
    // Force Field 费用减少：每打出能力牌永久 -1 费用
    // 实际 StS: Force Field 每打出一张能力牌，本战斗内 Force Field 费用 -1
  }

  // 华彩：每回合每打出 5 张牌，对所有敌人造成一次伤害
  const panache = getBuff(newState.playerBuffs, 'panache');
  if (panache > 0 && newState.cardsPlayedThisTurn % 5 === 0) {
    for (const t of newState.enemies.filter(e => !e.isDead && e.currentHp > 0)) {
      const r = dealDamageToEnemy({ ...t }, panache, { attack: false });
      newState.enemies = newState.enemies.map(e => (e.uid === t.uid ? r.enemy : e));
    }
    log.push({ text: `华彩：全体敌人受 ${panache} 点伤害`, type: 'damage' });
  }

  // 千刀万剐：每打出一张牌，对所有敌人造成一次伤害
  const cuts = getBuff(newState.playerBuffs, 'thousand_cuts');
  if (cuts > 0) {
    for (const t of newState.enemies.filter(e => !e.isDead && e.currentHp > 0)) {
      const r = dealDamageToEnemy({ ...t }, cuts, { attack: false });
      newState.enemies = newState.enemies.map(e => (e.uid === t.uid ? r.enemy : e));
    }
    log.push({ text: `千刀万剐：全体敌人受 ${cuts} 点伤害`, type: 'damage' });
  }

  // ============================================================
  // 时空扭曲（时间吞噬者）：每打出 12 张牌 → 你的回合立即结束 + 它获得 2 力量
  // 计数**整场累计**（不随回合重置），触发后归零重新计数。
  // 引擎层跑不了「敌人回合」，所以置 endTurnRequested 交给 store 处理
  // （与 pendingDeckAdds / autoPotionUsed 同一套交接模式）。
  // ============================================================
  {
    const twIdx = newState.enemies.findIndex(e => !e.isDead && e.def.customAi === 'time_eater');
    if (twIdx >= 0) {
      const tw = newState.enemies[twIdx];
      const played = getBuff(tw.buffs, 'time_warp') + 1;
      const enemies = [...newState.enemies];
      if (played >= TIME_WARP_TRIGGER) {
        enemies[twIdx] = {
          ...tw,
          // 归零重新计数（用 setBuff 才能保留 0 层条目）
          buffs: applyBuff(setBuff(tw.buffs, 'time_warp', 0), 'strength', TIME_WARP_STRENGTH),
        };
        newState = { ...newState, enemies, endTurnRequested: true };
        log.push({
          text: `时空扭曲：第 ${TIME_WARP_TRIGGER} 张牌打出，你的回合立即结束（时间吞噬者 +${TIME_WARP_STRENGTH} 力量）`,
          type: 'crit',
        });
      } else {
        enemies[twIdx] = { ...tw, buffs: setBuff(tw.buffs, 'time_warp', played) };
        newState = { ...newState, enemies };
      }
    }
  }

  // 好奇（觉醒者）：玩家每打出一张能力牌，它获得 X 力量（wiki Curiosity）
  if (card.type === 'power') {
    let gained = 0;
    const enemies = newState.enemies.map(e => {
      const cur = e.isDead ? 0 : getBuff(e.buffs, 'curiosity');
      if (cur <= 0) return e;
      gained += cur;
      return { ...e, buffs: applyBuff(e.buffs, 'strength', cur) };
    });
    if (gained > 0) {
      newState = { ...newState, enemies };
      log.push({ text: `好奇：觉醒者因你打出能力牌获得 ${gained} 力量`, type: 'buff' });
    }
  }

  // 移除死亡敌人
  newState = cleanupDeadEnemies(newState, log, rng);

  // 反应（蠕动团）：本张牌对它造成过攻击伤害 → 重掷意图
  newState = resolveAttackReactions(newState, rng);

  newState.combatLog = [...newState.combatLog, ...log].slice(-50); // 限制日志长度
  return newState;
}

// 应用敌人 debuff（含 artifact 抵消）
function applyEnemyDebuff(
  enemy: EnemyInstance,
  effects: { vulnerable?: number; weak?: number; frail?: number; poison?: number },
  log: LogEntry[]
): EnemyInstance {
  // Artifact 抵消 debuff
  let buffs = enemy.buffs;
  const debuffsToApply: { id: string; amount: number }[] = [];
  if (effects.vulnerable) debuffsToApply.push({ id: 'vulnerable', amount: effects.vulnerable });
  if (effects.weak) debuffsToApply.push({ id: 'weak', amount: effects.weak });
  if (effects.frail) debuffsToApply.push({ id: 'frail', amount: effects.frail });
  if (effects.poison) debuffsToApply.push({ id: 'poison', amount: effects.poison });

  for (const d of debuffsToApply) {
    const art = tryArtifact(buffs);
    buffs = art.buffs;
    if (art.blocked) {
      log.push({ text: `${enemy.def.name} 的工件抵消了 ${d.id}`, type: 'system' });
    } else {
      buffs = applyBuff(buffs, d.id as any, d.amount);
      log.push({ text: `${enemy.def.name}：+${d.amount} ${debuffName(d.id)}`, type: 'debuff' });
    }
  }

  return { ...enemy, buffs };
}

function debuffName(id: string): string {
  const map: Record<string, string> = {
    vulnerable: '易伤',
    weak: '虚弱',
    frail: '沉重',
    poison: '中毒',
  };
  return map[id] || id;
}

// 抽牌（含抽牌堆/弃牌堆循环）
export function drawCards(state: CombatState, count: number, log: LogEntry[], rng?: RNG): CombatState {
  const random = rng ?? new RNG(state.turn + 173 * state.cardsPlayedThisTurn);
  let newState = { ...state, drawPile: [...state.drawPile], hand: [...state.hand], discardPile: [...state.discardPile] };

  // No Draw 检查
  if (hasBuff(newState.playerBuffs, 'no_draw')) {
    log.push({ text: '不能抽牌', type: 'system' });
    return newState;
  }

  for (let i = 0; i < count; i++) {
    if (newState.drawPile.length === 0) {
      if (newState.discardPile.length === 0) break;
      // 弃牌堆洗入抽牌堆
      newState.drawPile = newState.discardPile;
      newState.discardPile = [];
      random.shuffle(newState.drawPile);
      // 日晷：每 3 次洗牌 +2 能量
      if (hasRelic(newState.relics, 'sundial')) {
        const n = (getRelicCounter(newState.relics, 'sundial') + 1) % 3;
        newState.relics = setRelicCounter(newState.relics, 'sundial', n);
        if (n === 0) {
          newState.energy += 2;
          log.push({ text: '日晷：洗牌 3 次 → +2 能量', type: 'buff' });
        }
      }
      log.push({ text: '弃牌堆洗入抽牌堆', type: 'system' });
    }
    const card = newState.drawPile.pop();
    if (card) {
      // 困惑（蛇蜥）：抽到的牌费用随机化为 0-3，抽定后不再变化
      const drawn = hasBuff(newState.playerBuffs, 'confused')
        ? { ...card, costThisTurn: random.int(0, 3) }
        : card;
      newState.hand = [...newState.hand, drawn];
      const isJunk = card.type === 'status' || card.type === 'curse';
      // Evolve: 抽到状态/诅咒时多抽 1（仅在本次抽牌循环内额外加 1，不重置 i 避免死循环）
      if (isJunk && hasBuff(newState.playerBuffs, 'evolve')) {
        count += 1; // 扩大本次抽牌总数，下一轮循环会多抽一张
      }
      // 虚空：抽到时失去 1 点能量
      if (card.id === 'void') {
        newState.energy = Math.max(0, newState.energy - 1);
        log.push({ text: '虚空：失去 1 点能量', type: 'debuff' });
      }
      // 火焰吐息：每抽到一张状态/诅咒牌，对所有敌人造成伤害
      if (isJunk) {
        const fb = getBuff(newState.playerBuffs, 'fire_breathing');
        if (fb > 0) {
          for (const t of newState.enemies.filter(e => !e.isDead && e.currentHp > 0)) {
            const dealt = dealDamageToEnemy({ ...t }, fb, { attack: false });
            newState.enemies = newState.enemies.map(e => (e.uid === t.uid ? dealt.enemy : e));
          }
          log.push({ text: `火焰吐息：全体敌人受 ${fb} 点伤害`, type: 'damage' });
        }
      }
    }
  }

  return newState;
}

// on_play_card / on_attack 遗物已迁到 src/engine/relics.ts 的派发层
// （dispatchOnPlayCardRelics / dispatchOnAttackRelics），原先逐个 relic.id 硬编码的实现已删除。

/**
 * 兑现遗物要求的补抽（哥布林之角、百年谜题等）。
 * 遗物层不 import 本模块（避免循环依赖），所以统一用 pendingRelicDraw 这个通道传递，
 * 由持有 drawCards 的调用方在合适的时机兑现。
 */
export function flushRelicDraws(state: CombatState, log?: LogEntry[], rng?: RNG): CombatState {
  const n = state.pendingRelicDraw ?? 0;
  if (n <= 0) return state;
  const cleared = { ...state, pendingRelicDraw: 0 };
  return drawCards(cleared, n, log ?? [], rng);
}

// 应用自定义卡牌效果（whirlwind, body_slam, limit_break, demon_form 等）
function applyCustomEffects(
  state: CombatState,
  card: CardInstance,
  effects: any,
  target: EnemyInstance | null,
  xValue: number,
  log: LogEntry[],
  rng: RNG
): CombatState {
  let newState = state;
  // 蓝蜡烛打出的诅咒只失去生命并消耗，不结算其自身效果
  if (card.type === 'curse' && hasRelic(state.relics, 'blue_candle')) return newState;
  const custom = effects.custom as string | undefined;
  if (!custom) return newState;

  switch (custom) {
    case 'demon_form':
      // 已通过 power 处理？demon_form 是 power，每回合开始 +2 力量
      // 实际打牌时无额外效果，buff 'demon_form' 在 tickPlayerBuffsTurnStart 处理
      break;

    case 'barricade':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'barricade', 1);
      log.push({ text: '设置路障：格挡不再重置', type: 'buff' });
      break;

    case 'limit_break':
      // 力量翻倍
      const str = getBuff(newState.playerBuffs, 'strength');
      if (str > 0) {
        newState.playerBuffs = applyBuff(newState.playerBuffs, 'strength', str);
        log.push({ text: `突破极限：力量翻倍 (+${str})`, type: 'buff' });
      }
      break;

    // ============================================================
    // 铁甲战士
    // ============================================================
    case 'rage': {
      // 本回合每打出一张攻击牌就获得 N 格挡（由 playCard 的攻击牌分支结算）
      const amt = effects.customValue ?? 3;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'rage', amt);
      log.push({ text: `愤怒：本回合攻击牌 +${amt} 格挡`, type: 'buff' });
      break;
    }

    case 'entrench': {
      const before = newState.playerBlock;
      newState.playerBlock *= 2;
      log.push({ text: `巩固：格挡 ${before} → ${newState.playerBlock}`, type: 'block' });
      break;
    }

    case 'disarm': {
      const t = target ? newState.enemies.find(e => e.uid === target.uid) : undefined;
      if (t) {
        const loss = effects.customValue ?? 2;
        const art = tryArtifact(t.buffs);
        let buffs = art.buffs;
        if (art.blocked) {
          log.push({ text: `${t.def.name} 的工件抵消了缴械`, type: 'buff' });
        } else {
          buffs = setBuff(buffs, 'strength', Math.max(0, getBuff(buffs, 'strength') - loss));
          log.push({ text: `缴械：${t.def.name} 失去 ${loss} 点力量`, type: 'debuff' });
        }
        newState.enemies = newState.enemies.map(e => (e.uid === t.uid ? { ...t, buffs } : e));
      }
      break;
    }

    case 'dual_wield': {
      const copies = effects.customValue ?? 1;
      const pool = newState.hand.filter(c => c.type === 'attack' || c.type === 'power');
      if (pool.length === 0) {
        log.push({ text: '双持：手牌中没有攻击牌或能力牌', type: 'system' });
        break;
      }
      const src = rng.pick(pool);
      const added: CardInstance[] = Array.from({ length: copies }, () => ({ ...src, uid: nextCardUid() }));
      newState.hand = [...newState.hand, ...added];
      log.push({ text: `双持：复制了 ${copies} 份「${src.name}」`, type: 'system' });
      break;
    }

    case 'infernal_blade': {
      const pool = getCardsForCharacter(newState.characterId)
        .filter(c => c.type === 'attack' && c.rarity !== 'basic' && c.rarity !== 'special');
      if (pool.length === 0) break;
      const def = rng.pick(pool);
      newState.hand = [
        ...newState.hand,
        { ...def, uid: nextCardUid(), upgraded: false, upgradeCount: 0, costThisTurn: 0 },
      ];
      log.push({ text: `地狱之刃：加入「${def.name}」（本回合费用 0）`, type: 'system' });
      break;
    }

    case 'fire_breathing': {
      const dmg = effects.customValue ?? 6;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'fire_breathing', dmg);
      log.push({ text: `火焰吐息：抽到状态/诅咒牌时全体敌人受 ${dmg} 伤害`, type: 'buff' });
      break;
    }

    case 'corruption':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'corruption', 1);
      log.push({ text: '腐化：技能牌费用变为 0，打出后消耗', type: 'buff' });
      break;

    case 'true_grit': {
      if (newState.hand.length === 0) break;
      const picked = rng.pick(newState.hand);
      newState.hand = newState.hand.filter(entry => entry.uid !== picked.uid);
      newState = exhaustCards(newState, [picked], log, rng);
      log.push({ text: `坚毅：消耗「${picked.name}」`, type: 'system' });
      break;
    }

    case 'true_grit_choose':
      break;

    case 'second_wind': {
      const exhausted = newState.hand.filter(entry => entry.type !== 'attack');
      newState.hand = newState.hand.filter(entry => entry.type === 'attack');
      const block = calcPlayerBlock(effects.block ?? 5, newState.playerBuffs) * exhausted.length;
      newState.playerBlock += block;
      newState = exhaustCards(newState, exhausted, log, rng);
      log.push({ text: `喘息：消耗 ${exhausted.length} 张牌，获得 ${block} 格挡`, type: 'block' });
      break;
    }

    case 'double_tap': {
      const times = effects.customValue ?? 1;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'double_tap', times);
      log.push({ text: `双击：接下来 ${times} 张攻击牌结算两次`, type: 'buff' });
      break;
    }

    case 'juggernaut': {
      const amount = effects.damage ?? 5;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'juggernaut', amount);
      log.push({ text: `巨像：每获得格挡时对随机敌人造成 ${amount} 伤害`, type: 'buff' });
      break;
    }

    case 'exhume': {
      const pool = newState.exhaustPile.filter(c => c.id !== 'exhume');
      if (pool.length === 0) {
        log.push({ text: '挖掘：消耗堆里没有可回收的牌', type: 'system' });
        break;
      }
      const pick = rng.pick(pool);
      newState.exhaustPile = newState.exhaustPile.filter(c => c.uid !== pick.uid);
      newState.hand = [...newState.hand, pick];
      log.push({ text: `挖掘：取回「${pick.name}」`, type: 'system' });
      break;
    }

    case 'havoc': {
      const top = newState.drawPile[newState.drawPile.length - 1];
      if (!top) {
        log.push({ text: '浩劫：抽牌堆是空的', type: 'system' });
        break;
      }
      newState = { ...newState, drawPile: newState.drawPile.slice(0, -1) };
      if (canPlayCard({ ...top, costThisTurn: 0 }, newState).ok) {
        newState = { ...newState, hand: [...newState.hand, { ...top, costThisTurn: 0 }] };
        const firstAlive = newState.enemies.find(e => !e.isDead && e.currentHp > 0);
        newState = playCard(
          newState,
          top.uid,
          top.target === 'enemy' ? (firstAlive?.uid ?? null) : null,
          undefined,
          newState.relics,
          rng,
          undefined,
          true,
        );
        // 浩劫打出的牌随后被消耗
        if (top.type !== 'power' && !newState.exhaustPile.some(entry => entry.uid === top.uid)) {
          newState = exhaustCards({
            ...newState,
            discardPile: newState.discardPile.filter(entry => entry.uid !== top.uid),
            limboPile: newState.limboPile.filter(entry => entry.uid !== top.uid),
          }, [top], log, rng);
        }
        log.push({ text: `浩劫：打出了「${top.name}」${top.type === 'power' ? '' : '并消耗'}`, type: 'system' });
      } else {
        newState = exhaustCards(newState, [top], log, rng);
        log.push({ text: `浩劫：「${top.name}」无法打出，直接消耗`, type: 'system' });
      }
      break;
    }

    // ============================================================
    // 无色牌
    // ============================================================
    case 'discovery': {
      const pool = getCardsForCharacter(newState.characterId)
        .filter(c => c.rarity !== 'basic' && c.rarity !== 'special');
      if (pool.length === 0) break;
      const def = rng.pick(pool);
      newState.hand = [...newState.hand, makeInstance(def, { free: true })];
      log.push({ text: `发现：「${def.name}」（本回合费用 0）`, type: 'system' });
      break;
    }

    case 'dark_shackles': {
      const t = target ? newState.enemies.find(e => e.uid === target.uid) : undefined;
      if (t) {
        const loss = effects.customValue ?? 9;
        const art = tryArtifact(t.buffs);
        let buffs = art.buffs;
        if (art.blocked) {
          log.push({ text: `${t.def.name} 的工件抵消了暗黑枷锁`, type: 'buff' });
        } else {
          buffs = setBuff(buffs, 'strength', Math.max(0, getBuff(buffs, 'strength') - loss));
          // 记下被夺走的力量，敌人回合结束时归还（buffs.decayEnemyBuffs 处理）
          buffs = applyBuff(buffs, 'shackled', loss);
          log.push({ text: `暗黑枷锁：${t.def.name} 本回合失去 ${loss} 点力量`, type: 'debuff' });
        }
        newState.enemies = newState.enemies.map(e => (e.uid === t.uid ? { ...t, buffs } : e));
      }
      break;
    }

    case 'enlightenment': {
      let changed = 0;
      newState.hand = newState.hand.map(card => {
        if (getCardCost(card, newState) > 1) { changed++; return { ...card, costThisTurn: 1 }; }
        return card;
      });
      log.push({ text: `启蒙：本回合手牌中 ${changed} 张牌费用降为 1`, type: 'buff' });
      break;
    }

    case 'enlightenment_combat':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'enlightenment', 1);
      log.push({ text: '启蒙（升级）：本场战斗内费用降为 1', type: 'buff' });
      break;

    case 'forethought':
    case 'forethought_all': {
      const count = custom === 'forethought_all' ? newState.hand.length : 1;
      const picked = newState.hand.slice(0, count);
      if (picked.length === 0) break;
      newState.hand = newState.hand.slice(picked.length);
      // 抽牌堆索引 0 = 堆底（drawCards 用 pop 从末尾抽）
      newState.drawPile = [...picked.map(c => ({ ...c, costOverride: 0 })), ...newState.drawPile];
      log.push({ text: `预先考虑：${picked.length} 张牌置于抽牌堆底（打出前费用 0）`, type: 'system' });
      break;
    }

    case 'jack_of_all_trades': {
      const n = effects.customValue ?? 1;
      const pool = getColorlessRewardPool();
      const added: CardInstance[] = [];
      for (let i = 0; i < n && pool.length > 0; i++) {
        added.push(makeInstance(rng.pick(pool)));
      }
      newState.hand = [...newState.hand, ...added];
      log.push({ text: `万事通：加入 ${added.length} 张随机无色牌`, type: 'system' });
      break;
    }

    case 'madness': {
      const pool = newState.hand.filter(c => (c.costOverride ?? c.cost) > 0);
      if (pool.length === 0) {
        log.push({ text: '疯狂：手牌中没有可减费的牌', type: 'system' });
        break;
      }
      const pick = rng.pick(pool);
      newState.hand = newState.hand.map(c => (c.uid === pick.uid ? { ...c, costOverride: 0 } : c));
      log.push({ text: `疯狂：「${pick.name}」本场战斗费用降为 0`, type: 'buff' });
      break;
    }

    case 'mind_blast': {
      const t = target ? newState.enemies.find(e => e.uid === target.uid) : undefined;
      if (t) {
        const base = newState.drawPile.length;
        const stanceMult = getStanceDamageMultiplier(newState.stance, 'player');
        const dmg = calcPlayerAttackDamage(Math.floor(base * stanceMult), newState.playerBuffs, t);
        const result = dealDamageToEnemy({ ...t }, dmg, { attack: card.type === 'attack' });
        newState.enemies = newState.enemies.map(e => (e.uid === t.uid ? result.enemy : e));
        log.push({ text: `${enemyHitText('思维爆破', t.def.name, result)}（抽牌堆 ${base} 张）`, type: 'damage' });
      }
      break;
    }

    case 'apotheosis': {
      const before = newState.hand.filter(c => !c.upgraded).length;
      newState.hand = newState.hand.map(c => (c.upgraded ? c : { ...c, upgraded: true, upgradeCount: c.upgradeCount + 1 }));
      log.push({ text: `神化：升级手牌中 ${before} 张牌`, type: 'buff' });
      break;
    }

    case 'chrysalis':
    case 'metamorphosis': {
      const n = effects.customValue ?? 3;
      const wantSkill = custom === 'chrysalis';
      const pool = getCardsForCharacter(newState.characterId).filter(c =>
        (wantSkill ? c.type === 'skill' : c.type === 'attack') && c.rarity !== 'basic' && c.rarity !== 'special'
      );
      const added: CardInstance[] = [];
      for (let i = 0; i < n && pool.length > 0; i++) {
        added.push(makeInstance(rng.pick(pool), { freeThisCombat: true }));
      }
      newState.drawPile = [...newState.drawPile, ...added];
      log.push({ text: `${card.name}：${added.length} 张${wantSkill ? '技能' : '攻击'}牌加入抽牌堆（本场战斗费用 0）`, type: 'system' });
      break;
    }

    case 'magnetism':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'magnetism', 1);
      log.push({ text: '磁性：每回合开始获得 1 张随机无色牌', type: 'buff' });
      break;

    case 'mayhem':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'mayhem', 1);
      log.push({ text: '混乱：每回合开始自动打出抽牌堆顶的牌', type: 'buff' });
      break;

    case 'panache': {
      const dmg = effects.customValue ?? 10;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'panache', dmg);
      log.push({ text: `华彩：每回合打出 5 张牌时全体敌人受 ${dmg} 伤害`, type: 'buff' });
      break;
    }

    case 'sadistic_nature': {
      const dmg = effects.customValue ?? 5;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'sadistic_nature', dmg);
      log.push({ text: `施虐本性：施加负面效果时造成 ${dmg} 伤害`, type: 'buff' });
      break;
    }

    case 'secret_technique': {
      const pool = newState.drawPile.filter(c => c.type === 'skill');
      if (pool.length === 0) {
        log.push({ text: '秘术：抽牌堆中没有技能牌', type: 'system' });
        break;
      }
      const pick = rng.pick(pool);
      newState.drawPile = newState.drawPile.filter(c => c.uid !== pick.uid);
      newState.hand = [...newState.hand, pick];
      log.push({ text: `秘术：取回「${pick.name}」`, type: 'system' });
      break;
    }

    case 'the_bomb': {
      const dmg = effects.customValue ?? 40;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'the_bomb', 3);
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'the_bomb_damage', dmg);
      log.push({ text: `炸弹：3 回合后对所有敌人造成 ${dmg} 伤害`, type: 'buff' });
      break;
    }

    case 'transmutation':
    case 'transmutation_upgraded': {
      const pool = getColorlessRewardPool();
      const upgradedCard = custom === 'transmutation_upgraded';
      const added: CardInstance[] = [];
      for (let i = 0; i < xValue && pool.length > 0; i++) {
        added.push(makeInstance(rng.pick(pool), { upgraded: upgradedCard, free: true }));
      }
      newState.hand = [...newState.hand, ...added];
      log.push({ text: `质变：加入 ${added.length} 张随机无色牌（本回合费用 0）`, type: 'system' });
      break;
    }

    case 'violence': {
      const n = effects.customValue ?? 3;
      const pool = newState.drawPile.filter(c => c.type === 'attack');
      const added: CardInstance[] = [];
      for (let i = 0; i < n && pool.length > 0; i++) {
        const pick = rng.pick(pool);
        pool.splice(pool.indexOf(pick), 1);
        added.push(pick);
      }
      if (added.length > 0) {
        const ids = new Set(added.map(c => c.uid));
        newState.drawPile = newState.drawPile.filter(c => !ids.has(c.uid));
        newState.hand = [...newState.hand, ...added];
      }
      log.push({ text: `暴力：从抽牌堆取出 ${added.length} 张攻击牌`, type: 'system' });
      break;
    }

    // ============================================================
    // 静默猎手
    // ============================================================
    case 'outmaneuver': {
      const energy = effects.customValue ?? 2;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'outmaneuver', energy);
      log.push({ text: `智取：下回合 +${energy} 能量`, type: 'buff' });
      break;
    }

    case 'piercing_wail': {
      const loss = effects.customValue ?? 6;
      for (const t of newState.enemies.filter(e => !e.isDead && e.currentHp > 0)) {
        const art = tryArtifact(t.buffs);
        let buffs = art.buffs;
        if (!art.blocked) {
          buffs = setBuff(buffs, 'strength', Math.max(0, getBuff(buffs, 'strength') - loss));
          buffs = applyBuff(buffs, 'shackled', loss);
        }
        newState.enemies = newState.enemies.map(e => (e.uid === t.uid ? { ...t, buffs } : e));
      }
      log.push({ text: `刺耳哀嚎：全体敌人本回合失去 ${loss} 点力量`, type: 'debuff' });
      break;
    }

    case 'accuracy': {
      const bonus = effects.customValue ?? 4;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'accuracy', bonus);
      log.push({ text: `精准：暗影匕首 +${bonus} 伤害`, type: 'buff' });
      break;
    }

    case 'calculated_gamble': {
      const n = newState.hand.length;
      if (n > 0) {
        newState = discardHandCards(newState, newState.hand, log);
        newState = drawCards(newState, n, log, rng);
      }
      log.push({ text: `计算赌博：弃掉并重抽 ${n} 张牌`, type: 'system' });
      break;
    }

    case 'caltrops': {
      const thorns = effects.customValue ?? 3;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'thorns', thorns);
      log.push({ text: `铁蒺藜：受到攻击时反伤 ${thorns}`, type: 'buff' });
      break;
    }

    case 'distraction': {
      const pool = getCardsForCharacter(newState.characterId)
        .filter(c => c.type === 'skill' && c.rarity !== 'basic' && c.rarity !== 'special');
      if (pool.length === 0) break;
      const def = rng.pick(pool);
      newState.hand = [...newState.hand, makeInstance(def, { free: true })];
      log.push({ text: `分心：「${def.name}」（本回合费用 0）`, type: 'system' });
      break;
    }

    case 'expertise': {
      const targetSize = effects.customValue ?? 6;
      const need = Math.max(0, targetSize - newState.hand.length);
      if (need > 0) {
        newState = drawCards(newState, need, log, rng);
        log.push({ text: `专业知识：抽 ${need} 张牌`, type: 'system' });
      }
      break;
    }

    case 'infinite_blades':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'infinite_blades', 1);
      log.push({ text: '无尽之刃：每回合开始获得 1 张暗影匕首', type: 'buff' });
      break;

    case 'noxious_fumes': {
      const poison = effects.customValue ?? 2;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'noxious_fumes', poison);
      log.push({ text: `毒雾：每回合开始对全体敌人施加 ${poison} 层中毒`, type: 'buff' });
      break;
    }

    case 'setup': {
      const idx = newState.hand.findIndex(c => c.id !== 'setup');
      if (idx === -1) {
        log.push({ text: '布局：手牌中没有可放置的牌', type: 'system' });
        break;
      }
      const picked = newState.hand[idx];
      newState.hand = newState.hand.filter((_, i) => i !== idx);
      newState.drawPile = [...newState.drawPile, { ...picked, costOverride: 0 }];
      log.push({ text: `布局：「${picked.name}」置于抽牌堆顶（打出前费用 0）`, type: 'system' });
      break;
    }

    case 'well_laid_plans': {
      const n = effects.customValue ?? 1;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'equilibrium', n);
      log.push({ text: `周密计划：回合结束时保留 ${n} 张牌`, type: 'buff' });
      break;
    }

    case 'thousand_cuts': {
      const dmg = effects.customValue ?? 1;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'thousand_cuts', dmg);
      log.push({ text: `千刀万剐：每打出一张牌全体敌人受 ${dmg} 伤害`, type: 'buff' });
      break;
    }

    case 'alchemize':
      newState.potionGrants += 1;
      log.push({ text: '炼金：获得 1 瓶随机药水', type: 'system' });
      break;

    case 'bullet_time':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'no_draw', 1);
      newState.hand = newState.hand.map(c => ({ ...c, costThisTurn: 0 }));
      log.push({ text: '子弹时间：本回合不再抽牌，手牌费用降为 0', type: 'buff' });
      break;

    case 'burst': {
      const n = effects.customValue ?? 1;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'burst', n);
      log.push({ text: `爆发：本回合接下来 ${n} 张技能牌结算两次`, type: 'buff' });
      break;
    }

    case 'envenom':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'envenom', 1);
      log.push({ text: '淬毒：攻击造成未格挡伤害时施加 1 层中毒', type: 'buff' });
      break;

    case 'nightmare': {
      const copies = effects.customValue ?? 3;
      const pool = newState.hand.filter(c => c.id !== 'nightmare');
      if (pool.length === 0) {
        log.push({ text: '噩梦：手牌中没有可复制的牌', type: 'system' });
        break;
      }
      const pick = rng.pick(pool);
      // BuffStack 只有 id/amount，这里用 id 携带被复制的卡牌 id（下一回合开始时兑现）
      newState.playerBuffs = applyBuff(newState.playerBuffs, `nightmare:${pick.id}` as never, copies);
      log.push({ text: `噩梦：下回合获得 ${copies} 张「${pick.name}」`, type: 'buff' });
      break;
    }

    case 'phantasmal_killer':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'phantasmal_killer', 1);
      log.push({ text: '幻影杀手：下一张攻击牌伤害翻倍', type: 'buff' });
      break;

    case 'storm_of_steel': {
      const discarded = newState.hand.length;
      newState = discardHandCards(newState, newState.hand, log);
      const shivDef = getCard('shiv');
      if (shivDef && discarded > 0) {
        newState.hand = Array.from({ length: discarded }, () => makeInstance(shivDef));
      }
      log.push({ text: `钢铁风暴：弃掉 ${discarded} 张牌，加入等量暗影匕首`, type: 'system' });
      break;
    }

    case 'tools':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'tools', 1);
      log.push({ text: '行业工具：每回合开始抽 1 张并弃 1 张', type: 'buff' });
      break;

    case 'wraith_form': {
      const intangible = effects.customValue ?? 2;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'intangible_player', intangible);
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'wraith_form', 1);
      log.push({ text: `幽魂形态：+${intangible} 层无形，每回合结束 -1 敏捷`, type: 'buff' });
      break;
    }

    // ============================================================
    // 缺陷机器人
    // ============================================================
    case 'recursion': {
      const last = newState.orbs[newState.orbs.length - 1];
      if (!last) {
        log.push({ text: '递归：没有能量球可引发', type: 'system' });
        break;
      }
      const orbType = last.type;
      newState = evokeRightmostOrb(newState, rng);
      newState = channelOrb(newState, orbType, 1, rng);
      log.push({ text: `递归：引发并重新引导 1 个 ${orbType} 球`, type: 'buff' });
      break;
    }

    case 'stack': {
      const bonus = effects.customValue ?? 0;
      const amount = calcPlayerBlock(newState.discardPile.length + bonus, newState.playerBuffs);
      newState.playerBlock += amount;
      log.push({ text: `堆叠：+${amount} 格挡（弃牌堆 ${newState.discardPile.length} 张）`, type: 'block' });
      break;
    }

    case 'blizzard': {
      const mult = effects.customValue ?? 2;
      const base = (newState.orbsChanneled?.frost ?? 0) * mult;
      if (base > 0) {
        const stanceMult = getStanceDamageMultiplier(newState.stance, 'player');
        for (const t of newState.enemies.filter(e => !e.isDead && e.currentHp > 0)) {
          const dmg = calcPlayerAttackDamage(Math.floor(base * stanceMult), newState.playerBuffs, t);
          const result = dealDamageToEnemy({ ...t }, dmg, { attack: card.type === 'attack' });
          newState.enemies = newState.enemies.map(e => (e.uid === t.uid ? result.enemy : e));
          log.push({ text: enemyHitText('暴风雪', t.def.name, result), type: 'damage' });
        }
      } else {
        log.push({ text: '暴风雪：本场尚未引导过冰霜球', type: 'system' });
      }
      break;
    }

    case 'aggregate': {
      const per = Math.max(1, effects.customValue ?? 4);
      const gain = Math.floor(newState.drawPile.length / per);
      newState.energy += gain;
      log.push({ text: `聚合：抽牌堆 ${newState.drawPile.length} 张 → +${gain} 能量`, type: 'buff' });
      break;
    }

    case 'chaos': {
      const n = effects.customValue ?? 1;
      const types: OrbType[] = ['lightning', 'frost', 'dark', 'plasma'];
      for (let i = 0; i < n; i++) {
        newState = channelOrb(newState, types[Math.floor(rng.next() * types.length)], 1, rng);
      }
      log.push({ text: `混沌：引导 ${n} 个随机能量球`, type: 'buff' });
      break;
    }

    case 'chill': {
      const n = newState.enemies.filter(e => !e.isDead && e.currentHp > 0).length;
      if (n > 0) {
        newState = channelOrb(newState, 'frost', n, rng);
        log.push({ text: `寒流：引导 ${n} 个冰霜球`, type: 'buff' });
      }
      break;
    }

    case 'recycle': {
      const pool = newState.hand.filter(c => c.id !== 'recycle');
      if (pool.length === 0) {
        log.push({ text: '回收：手牌中没有可消耗的牌', type: 'system' });
        break;
      }
      const pick = pool.reduce((a, b) => (getCardCost(b, newState) > getCardCost(a, newState) ? b : a));
      const gain = Math.max(0, getCardCost(pick, newState));
      newState.hand = newState.hand.filter(c => c.uid !== pick.uid);
      newState = exhaustCards(newState, [pick], log, rng);
      newState.energy += gain;
      log.push({ text: `回收：消耗「${pick.name}」→ +${gain} 能量`, type: 'buff' });
      break;
    }

    case 'white_noise': {
      const pool = getCardsForCharacter(newState.characterId)
        .filter(c => c.type === 'power' && c.rarity !== 'basic' && c.rarity !== 'special');
      if (pool.length === 0) break;
      const def = rng.pick(pool);
      newState.hand = [...newState.hand, makeInstance(def, { free: true })];
      log.push({ text: `白噪：「${def.name}」（本回合费用 0）`, type: 'system' });
      break;
    }

    case 'capacitor': {
      const n = effects.customValue ?? 2;
      newState = increaseMaxOrbs(newState, n);
      log.push({ text: `电容器：能量球槽位 +${n}`, type: 'buff' });
      break;
    }

    case 'heatsinks': {
      const n = effects.customValue ?? 1;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'heatsinks', n);
      log.push({ text: `散热：每打出一张能力牌抽 ${n} 张`, type: 'buff' });
      break;
    }

    case 'hello_world':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'hello_world', 1);
      log.push({ text: '你好世界：每回合开始获得 1 张随机普通牌', type: 'buff' });
      break;

    case 'loop': {
      const n = effects.customValue ?? 1;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'loop', n);
      log.push({ text: `循环：每回合开始触发最右侧能量球被动 ${n} 次`, type: 'buff' });
      break;
    }

    case 'self_repair':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'self_repair', 1);
      log.push({ text: '自我修复：战斗结束时回复 7 点生命', type: 'buff' });
      break;

    case 'amplify': {
      const n = effects.customValue ?? 1;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'amplify', n);
      log.push({ text: `放大：本回合接下来 ${n} 张能力牌结算两次`, type: 'buff' });
      break;
    }

    case 'fission': {
      const n = newState.orbs.length;
      newState = { ...newState, orbs: [] };
      newState.energy += n;
      if (n > 0) newState = drawCards(newState, n, log, rng);
      log.push({ text: `裂变：移除 ${n} 个能量球 → +${n} 能量并抽 ${n} 张牌`, type: 'buff' });
      break;
    }

    case 'seek': {
      const n = effects.customValue ?? 3;
      const top = newState.drawPile.slice(-n);
      if (top.length === 0) {
        log.push({ text: '搜寻：抽牌堆是空的', type: 'system' });
        break;
      }
      const pick = rng.pick(top);
      newState.drawPile = newState.drawPile.filter(c => c.uid !== pick.uid);
      newState.hand = [...newState.hand, pick];
      log.push({ text: `搜寻：从顶部 ${top.length} 张中取回「${pick.name}」`, type: 'system' });
      break;
    }

    case 'creative_ai':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'creative_ai', 1);
      log.push({ text: '创意AI：每回合开始获得 1 张随机能力牌', type: 'buff' });
      break;

    case 'machine_learning':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'machine_learning', effects.customValue ?? 1);
      log.push({ text: '机器学习：每回合额外抽牌', type: 'buff' });
      break;

    // ============================================================
    // 观者
    // ============================================================
    case 'pressure_points': {
      const marks = effects.customValue ?? 8;
      for (const t of newState.enemies.filter(e => !e.isDead && e.currentHp > 0)) {
        const existing = getBuff(t.buffs, 'marked');
        const buffs = applyBuff(t.buffs, 'marked', marks);
        // 已有的印记层数造成等量伤害（本次新加的不算）
        const next: EnemyInstance = existing > 0
          ? { ...t, buffs, currentHp: t.currentHp - existing }
          : { ...t, buffs };
        newState.enemies = newState.enemies.map(x => (x.uid === t.uid ? next : x));
        log.push({ text: `压迫点：${t.def.name} 印记 ${existing + marks} 层，失去 ${existing} 生命`, type: 'damage' });
      }
      break;
    }

    case 'foreign_influence': {
      const pool = ALL_CARDS.filter(c =>
        c.type === 'attack' && c.rarity !== 'basic' && c.rarity !== 'special'
      );
      if (pool.length === 0) break;
      const def = rng.pick(pool);
      const free = (effects.customValue ?? 0) > 0;
      newState.hand = [...newState.hand, makeInstance(def, { free })];
      log.push({ text: `外来影响：加入「${def.name}」${free ? '（本回合费用 0）' : ''}`, type: 'system' });
      break;
    }

    case 'indignation': {
      const vul = effects.customValue ?? 3;
      if (newState.stance === 'wrath') {
        for (const t of newState.enemies.filter(e => !e.isDead)) {
          const updated = applyEnemyDebuff({ ...t }, { vulnerable: vul }, log);
          newState.enemies = newState.enemies.map(e => (e.uid === t.uid ? updated : e));
        }
        log.push({ text: `愤慨：全体敌人 +${vul} 层易伤`, type: 'debuff' });
      } else {
        newState = enterStance(newState, 'wrath');
        log.push({ text: '愤慨：进入怒火姿态', type: 'buff' });
      }
      break;
    }

    case 'pray': {
      const mantra = effects.customValue ?? 3;
      newState = addMantra(newState, mantra);
      const insight = getCard('insight');
      if (insight) newState.drawPile = [...newState.drawPile, makeInstance(insight)];
      log.push({ text: `祈祷：+${mantra} 诵经，洗入 1 张洞察`, type: 'buff' });
      break;
    }

    case 'mantra': {
      const m = effects.customValue ?? 5;
      newState = addMantra(newState, m);
      log.push({ text: `崇拜：+${m} 诵经`, type: 'buff' });
      break;
    }

    case 'wreath_of_flame': {
      const bonus = effects.customValue ?? 5;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'wreath_of_flame', bonus);
      log.push({ text: `火焰花环：下一张攻击牌 +${bonus} 伤害`, type: 'buff' });
      break;
    }

    case 'battle_hymn':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'battle_hymn', 1);
      log.push({ text: '战斗圣歌：每回合开始获得 1 张神击', type: 'buff' });
      break;

    case 'foresight': {
      const n = effects.customValue ?? 3;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'foresight', n);
      log.push({ text: `先见：每回合开始预知 ${n} 张`, type: 'buff' });
      break;
    }

    case 'like_water': {
      const n = effects.customValue ?? 5;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'like_water', n);
      log.push({ text: `如水：平静姿态下回合结束获得 ${n} 格挡`, type: 'buff' });
      break;
    }

    case 'mental_fortress': {
      const n = effects.customValue ?? 4;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'mental_fortress', n);
      log.push({ text: `精神堡垒：每次改变姿态获得 ${n} 格挡`, type: 'buff' });
      break;
    }

    case 'nirvana': {
      const n = effects.customValue ?? 1;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'nirvana', n);
      log.push({ text: `涅槃：每次预知获得 ${n} 层诵经`, type: 'buff' });
      break;
    }

    case 'study':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'study', 1);
      log.push({ text: '研习：每回合开始洗入 1 张洞察', type: 'buff' });
      break;

    case 'alpha': {
      const beta = getCard('beta');
      if (beta) newState.drawPile = [...newState.drawPile, makeInstance(beta)];
      log.push({ text: '阿尔法：洗入 1 张贝塔', type: 'system' });
      break;
    }

    case 'judgment': {
      const threshold = effects.customValue ?? 30;
      const t = target ? newState.enemies.find(e => e.uid === target.uid) : undefined;
      if (t && t.currentHp > 0 && t.currentHp <= threshold) {
        newState.enemies = newState.enemies.map(e => (e.uid === t.uid ? { ...e, currentHp: 0 } : e));
        log.push({ text: `审判：${t.def.name} 被直接抹除`, type: 'damage' });
      } else if (t) {
        log.push({ text: `审判：${t.def.name} 生命高于 ${threshold}，无效`, type: 'system' });
      }
      break;
    }

    case 'omniscience': {
      if (newState.drawPile.length === 0) {
        log.push({ text: '全知：抽牌堆是空的', type: 'system' });
        break;
      }
      const pick = rng.pick(newState.drawPile);
      newState = { ...newState, drawPile: newState.drawPile.filter(c => c.uid !== pick.uid) };
      // 从抽牌堆拿出并连打两次
      for (let i = 0; i < 2; i++) {
        const uidI = `${pick.uid}_omni${i}`;
        newState = { ...newState, hand: [...newState.hand, { ...pick, uid: uidI, costThisTurn: 0 }] };
        const alive = newState.enemies.find(e => !e.isDead && e.currentHp > 0);
        newState = playCard(
          newState,
          uidI,
          pick.target === 'enemy' ? (alive?.uid ?? null) : null,
          undefined,
          newState.relics,
          rng
        );
        newState = { ...newState, discardPile: newState.discardPile.filter(c => c.uid !== uidI) };
      }
      newState.exhaustPile = [...newState.exhaustPile, pick];
      log.push({ text: `全知：将「${pick.name}」打出两次并消耗`, type: 'system' });
      break;
    }

    case 'scrawl': {
      const need = Math.max(0, 10 - newState.hand.length); // 手牌上限按 10 计
      if (need > 0) newState = drawCards(newState, need, log, rng);
      log.push({ text: `涂鸦：抽 ${need} 张牌至手牌上限`, type: 'system' });
      break;
    }

    case 'spirit_shield': {
      const per = effects.customValue ?? 3;
      const amount = calcPlayerBlock(newState.hand.length * per, newState.playerBuffs);
      newState.playerBlock += amount;
      log.push({ text: `灵盾：+${amount} 格挡（手牌 ${newState.hand.length} 张）`, type: 'block' });
      break;
    }

    case 'vault':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'extra_turn', 1);
      log.push({ text: '穹顶：本回合结束后再进行一个额外回合', type: 'buff' });
      break;

    case 'wish': {
      // 三选一（板甲 / 力量 / 金币）：战斗中金币无法结算，这里给板甲
      const n = effects.customValue ?? 6;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'plated_armor', n);
      log.push({ text: `愿望：+${n} 板甲`, type: 'buff' });
      break;
    }

    case 'deva_form':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'deva_form', 1);
      log.push({ text: '天神形态：每回合开始获得能量，且逐回合递增', type: 'buff' });
      break;

    case 'devotion': {
      const n = effects.customValue ?? 2;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'devotion', n);
      log.push({ text: `虔诚：每回合开始 +${n} 诵经`, type: 'buff' });
      break;
    }

    case 'beta': {
      const omega = getCard('omega');
      if (omega) newState.drawPile = [...newState.drawPile, makeInstance(omega)];
      log.push({ text: '贝塔：洗入 1 张欧米伽', type: 'system' });
      break;
    }

    case 'omega': {
      const dmg = effects.customValue ?? 50;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'omega', dmg);
      log.push({ text: `欧米伽：每回合结束对全体敌人造成 ${dmg} 伤害`, type: 'buff' });
      break;
    }

    case 'heavy_blade':
      // 已通过 strengthMultiplier 处理
      break;

    case 'body_slam':
      // 伤害 = 当前格挡
      const slamDmg = newState.playerBlock;
      if (target) {
        const dmg = calcPlayerAttackDamage(slamDmg, newState.playerBuffs, target);
        const result = dealDamageToEnemy({ ...target }, dmg, { attack: true });
        newState.enemies = newState.enemies.map(e => e.uid === target.uid ? result.enemy : e);
        log.push({ text: enemyHitText(card.name, target.def.name, result), type: 'damage' });
      }
      break;

    case 'whirlwind':
      // X 费用，每点能量 5/8 伤，全体敌人
      // xValue 已在打牌前记录
      const whirlwindDmg = (card.upgraded ? 8 : 5) * xValue;
      if (xValue > 0) {
        const stanceMult = getStanceDamageMultiplier(newState.stance, 'player');
        const baseDmg = Math.floor(whirlwindDmg * stanceMult);
        for (const t of newState.enemies.filter(e => !e.isDead)) {
          const dmg = calcPlayerAttackDamage(baseDmg, newState.playerBuffs, t);
          const result = dealDamageToEnemy({ ...t }, dmg, { attack: card.type === 'attack' });
          newState.enemies = newState.enemies.map(e => e.uid === t.uid ? result.enemy : e);
          log.push({ text: enemyHitText(card.name, t.def.name, result), type: 'damage' });
        }
      }
      break;

    case 'anger':
      // 加一张副本到弃牌堆
      const copy: CardInstance = {
        ...card,
        uid: nextCardUid(),
        upgraded: card.upgraded,
      };
      newState.discardPile = [...newState.discardPile, copy];
      log.push({ text: `愤怒：弃牌堆加入副本`, type: 'system' });
      break;

    case 'armaments':
      // 升级手牌中 1 张（使用 seeded RNG 选一张可升级的）
      {
        const upgradable = newState.hand.filter(c => !c.upgraded);
        if (upgradable.length > 0) {
          const target = rng.pick(upgradable);
          newState.hand = newState.hand.map(c => c.uid === target.uid ? { ...c, upgraded: true } : c);
          log.push({ text: `武装：升级 ${target.name}`, type: 'buff' });
        } else {
          log.push({ text: `武装：手牌无可升级卡牌`, type: 'system' });
        }
      }
      break;

    case 'armaments_all':
      // 升级手牌中所有卡牌
      {
        const upgradable = newState.hand.filter(c => !c.upgraded);
        newState.hand = newState.hand.map(c => c.upgraded ? c : { ...c, upgraded: true });
        log.push({ text: `武装：升级手牌中 ${upgradable.length} 张卡牌`, type: 'buff' });
      }
      break;

    case 'wild_strike':
      // 加一张 Wound 到抽牌堆顶
      {
        const woundDef = getCard('wound');
        if (woundDef) {
          const wound: CardInstance = {
            ...woundDef,
            uid: nextCardUid(),
            upgraded: false,
            upgradeCount: 0,
          };
          // 放到抽牌堆顶（数组末尾是顶部，因为 drawCards 用 pop）
          newState.drawPile = [...newState.drawPile, wound];
          log.push({ text: `野性打击：抽牌堆加入伤口`, type: 'system' });
        }
      }
      break;

    case 'power_through':
      // 加 2 张 Wound 到手牌, +15 格挡（block 已通过 effects.block 处理）
      {
        const woundDef = getCard('wound');
        if (woundDef) {
          for (let i = 0; i < 2; i++) {
            const wound: CardInstance = {
              ...woundDef,
              uid: nextCardUid(),
              upgraded: false,
              upgradeCount: 0,
            };
            newState.hand = [...newState.hand, wound];
          }
          log.push({ text: `强闯：手牌加入 2 张伤口`, type: 'system' });
        }
      }
      break;

    // ===== Silent 自定义 =====
    case 'blade_dance':
      // 加 3 张 Shiv 到手牌
      {
        const shivDef = getCard('shiv');
        if (shivDef) {
          for (let i = 0; i < 3; i++) {
            const shiv: CardInstance = {
              ...shivDef,
              uid: nextCardUid(),
              upgraded: false,
              upgradeCount: 0,
            };
            newState.hand = [...newState.hand, shiv];
          }
          log.push({ text: `刀刃之舞：手牌加入 3 张暗影匕首`, type: 'system' });
        }
      }
      break;

    case 'catalyst':
      // 中毒层数 ×2 (升级 ×3)
      if (target) {
        const poison = getBuff(target.buffs, 'poison');
        const mult = card.upgraded ? 3 : 2;
        const newPoison = poison * mult;
        const updated = { ...target, buffs: target.buffs.map(b => b.id === 'poison' ? { ...b, amount: newPoison } : b) };
        newState.enemies = newState.enemies.map(e => e.uid === target.uid ? updated : e);
        log.push({ text: `催化：${target.def.name} 中毒 ×${mult}`, type: 'debuff' });
      }
      break;

    case 'corpse_explosion':
      // 给敌人加上 corpse_explosion 标记
      if (target) {
        const updated = { ...target, buffs: applyBuff(target.buffs, 'corpse_explosion', 6 + (card.upgraded ? 3 : 0)) };
        newState.enemies = newState.enemies.map(e => e.uid === target.uid ? updated : e);
      }
      break;

    case 'feel_no_pain':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'feel_no_pain', effects.customValue ?? effects.block ?? 3);
      break;
    case 'dark_embrace':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'dark_embrace', 1);
      break;
    case 'sneaky_strike':
      if ((newState.discardedThisTurn ?? 0) > 0) {
        newState.energy += 2;
        log.push({ text: '偷袭：返还 2 点能量', type: 'buff' });
      }
      break;
    case 'charge_battery':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'outmaneuver', 1);
      break;
    case 'exit_stance': {
      const wasCalm = newState.stance === 'calm';
      newState = enterStance(newState, 'empty');
      if (wasCalm && hasRelic(newState.relics, 'violet_lotus')) newState.energy += 1;
      break;
    }
    case 'end_turn':
      newState.endTurnRequested = true;
      break;

    // ===== Defect 自定义 =====
    case 'echo_form':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'echo_form', 1);
      log.push({ text: `回声形态：本回合首张牌打出两次`, type: 'buff' });
      break;

    case 'biased_cognition':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'biased_cognition', 1);
      log.push({ text: '偏见认知：本场战斗封锁其他来源的集中', type: 'buff' });
      break;

    case 'static_discharge':
      // 受攻击时引 1 闪电
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'static_discharge', card.upgraded ? 2 : 1);
      break;

    case 'storm':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'storm', 1);
      break;

    // ===== Watcher 自定义 =====
    case 'blasphemy':
      // 进入 Divinity, 回合结束死亡（通过特殊标记 buff）
      newState = enterStance(newState, 'divinity');
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'blasphemy_death', 1);
      log.push({ text: '渎神：进入神格，回合结束将死亡', type: 'crit' });
      break;

    case 'worship':
      newState = enterStance(newState, 'divinity');
      break;

    case 'meditate':
      // 进入平静，保留 N 张手牌（通过 equilibrium buff 实现）
      newState = enterStance(newState, 'calm');
      const retainCount = effects.customValue || 1;
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'equilibrium', retainCount);
      log.push({ text: `冥想：进入平静，保留 ${retainCount} 张手牌`, type: 'buff' });
      break;

    case 'master_reality':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'master_reality', 1);
      break;

    case 'establishment':
      newState.playerBuffs = applyBuff(newState.playerBuffs, 'establishment', 1);
      break;

    // ===== 通用 =====
    case 'secret_weapon':
      // 从抽牌堆选 1 张攻击牌加入手牌
      {
        const attacks = newState.drawPile.filter(c => c.type === 'attack');
        if (attacks.length > 0) {
          const target = rng.pick(attacks);
          newState.drawPile = newState.drawPile.filter(c => c.uid !== target.uid);
          newState.hand = [...newState.hand, target];
          log.push({ text: `秘密武器：从抽牌堆抽出 ${target.name}`, type: 'system' });
        } else {
          log.push({ text: `秘密武器：抽牌堆无攻击牌`, type: 'system' });
        }
      }
      break;

    case 'special_weapon':
      // 同 secret_weapon（兼容别名）
      {
        const attacks = newState.drawPile.filter(c => c.type === 'attack');
        if (attacks.length > 0) {
          const target = rng.pick(attacks);
          newState.drawPile = newState.drawPile.filter(c => c.uid !== target.uid);
          newState.hand = [...newState.hand, target];
          log.push({ text: `从抽牌堆抽出 ${target.name}`, type: 'system' });
        }
      }
      break;
  }

  return newState;
}

// 清理死亡敌人：先结算尸体爆炸 / on_kill 遗物，再统一走到 sweepDeadEnemies
function cleanupDeadEnemies(state: CombatState, log: LogEntry[], rng: RNG): CombatState {
  const dying = state.enemies.filter(e => e.currentHp <= 0 && !e.isDead);
  let newState = { ...state };

  for (const d of dying) {
    // Corpse Explosion: 死亡时对其他敌人造成伤害
    const ce = getBuff(d.buffs, 'corpse_explosion');
    if (ce && ce > 0) {
      const dmg = d.maxHp;
      const others = newState.enemies.filter(e => e.uid !== d.uid && !e.isDead && e.currentHp > 0);
      for (const o of others) {
        const result = dealDamageToEnemy({ ...o }, dmg, { attack: false });
        newState.enemies = newState.enemies.map(e => e.uid === o.uid ? result.enemy : e);
      }
      log.push({ text: `尸体爆炸：${d.def.name} 最大生命 ${dmg} 伤害`, type: 'damage' });
    }

    // on_kill 遗物触发（哥布林之角等），并兑现它要求的补抽
    newState = dispatchOnKillRelics(newState, log);
    newState = flushRelicDraws(newState, log, rng);
  }

  // 统一清扫（Boss 阶段切换 + 标记 isDead + 从数组移除 + 击败日志）
  return sweepDeadEnemies(newState, log);
}

// on_kill 遗物已迁到 src/engine/relics.ts 的 dispatchOnKillRelics
