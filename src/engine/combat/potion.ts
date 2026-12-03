// ============================================================
// 药水结算 — 统一走战斗引擎（纯函数）
// ------------------------------------------------------------
// 修复前 store.usePotion 直接裸改 combat 字段，导致：
//   · 格挡不吃敏捷/沉重（+12 就是 +12）
//   · 直伤直接扣 currentHp，无视敌人格挡与易伤
//   · debuff 不经过「工件」抵消
//   · 42 种药水里有 28 种的 effect.custom 完全没有实现（空壳）
//   · 用伤害药水打死最后一个敌人后战斗不会结束
// 现在全部收敛到这里，store 只负责调用 + 同步玩家层状态。
// ============================================================

import type {
  CombatState, CardInstance, CardDef, EnemyInstance, LogEntry,
  PlayerState, PotionDef, PotionEffect, StanceId,
} from '../../types';
import { RNG } from '../../rng';
import { applyBuff, getBuff, decrementBuff, gainFocus } from './buffs';
import { calcPlayerAttackDamage, calcPlayerBlock, dealDamageToEnemy, enemyHitText } from './damage';
import { drawCards, nextCardUid, canPlayCard, playCard } from './cards';
import { channelOrb, increaseMaxOrbs } from './orbs';
import { enterStance } from './stances';
import { sweepDeadEnemies } from './enemies';
import { getCard, getCardsForCharacter, getColorlessRewardPool } from '../../data/cards';

export interface PotionOutcome {
  combat: CombatState;
  log: LogEntry[];
  /** 烟雾弹：逃离战斗（非 Boss 战） */
  escaped: boolean;
  /** 果汁：最大生命 +N（由 store 应用到玩家） */
  maxHpGain: number;
  /** 熵变之酿：填满空的药水槽（由 store 处理） */
  refillPotionSlots: boolean;
  /** 仍未实现的机制（便于追踪） */
  unhandled?: string;
}

// ------------------------------------------------------------
// 辅助
// ------------------------------------------------------------
function makeCardInstance(def: CardDef, upgraded = false, free = false): CardInstance {
  return {
    ...def,
    uid: nextCardUid(),
    upgraded,
    upgradeCount: upgraded ? 1 : 0,
    ...(free ? { costThisTurn: 0 } : {}),
  };
}

function addCardToHand(state: CombatState, def: CardDef, opts: { upgraded?: boolean; free?: boolean } = {}): CombatState {
  return { ...state, hand: [...state.hand, makeCardInstance(def, opts.upgraded, opts.free)] };
}

function addCardByIdToHand(state: CombatState, cardId: string, count: number, upgraded = false): CombatState {
  const def = getCard(cardId);
  if (!def) return state;
  let next = state;
  for (let i = 0; i < count; i++) next = addCardToHand(next, def, { upgraded });
  return next;
}

/** 从池子里不放回地抽 n 张（药水的「三选一」） */
function pickDistinctCards(pool: CardDef[], n: number, rng: RNG): CardDef[] {
  const rest = [...pool];
  const out: CardDef[] = [];
  while (out.length < n && rest.length > 0) {
    const idx = rng.int(0, rest.length - 1);
    out.push(rest.splice(idx, 1)[0]);
  }
  return out;
}

// 对敌人施加 debuff（每次施加都消耗一层「工件」）
function debuffEnemy(enemy: EnemyInstance, e: PotionEffect, log: LogEntry[]): EnemyInstance {
  let en: EnemyInstance = { ...enemy, buffs: [...enemy.buffs] };
  let artifact = getBuff(en.buffs, 'artifact');

  const blocked = (label: string): boolean => {
    if (artifact > 0) {
      artifact -= 1;
      en = { ...en, buffs: decrementBuff(en.buffs, 'artifact', 1) };
      log.push({ text: `${en.def.name} 的工件抵消了${label}`, type: 'buff' });
      return true;
    }
    return false;
  };

  if (e.vulnerable && !blocked('易伤')) en = { ...en, buffs: applyBuff(en.buffs, 'vulnerable', e.vulnerable) };
  if (e.weak && !blocked('虚弱')) en = { ...en, buffs: applyBuff(en.buffs, 'weak', e.weak) };
  if (e.frail && !blocked('脆弱')) en = { ...en, buffs: applyBuff(en.buffs, 'frail', e.frail) };
  if (e.poison && !blocked('中毒')) en = { ...en, buffs: applyBuff(en.buffs, 'poison', e.poison) };

  return en;
}

function stubPlayer(state: CombatState): PlayerState {
  return {
    character: state.characterId,
    hp: state.playerHp,
    maxHp: state.playerMaxHp,
    gold: 0,
    deck: [],
    relics: state.relics,
    potions: [],
    potionSlots: 3,
  };
}

// 打出抽牌堆顶 N 张（蒸馏混沌）
function playTopCards(state: CombatState, count: number, rng: RNG, log: LogEntry[]): CombatState {
  let c = state;
  for (let i = 0; i < count; i++) {
    const top = c.drawPile[c.drawPile.length - 1];
    if (!top) break;
    c = { ...c, drawPile: c.drawPile.slice(0, -1), hand: [...c.hand, top] };
    const inHand = c.hand.find(x => x.uid === top.uid);
    const alive = c.enemies.filter(x => !x.isDead);
    if (inHand && canPlayCard(inHand, c).ok) {
      const targetUid = inHand.target === 'enemy' ? (alive[0]?.uid ?? null) : null;
      log.push({ text: `打出抽牌堆顶的「${inHand.name}」`, type: 'system' });
      c = playCard(c, inHand.uid, targetUid, stubPlayer(c), c.relics, rng);
    } else {
      log.push({ text: `抽牌堆顶的「${top.name}」无法打出，留在手中`, type: 'system' });
    }
  }
  return c;
}

// ------------------------------------------------------------
// 主入口
// ------------------------------------------------------------
export function applyPotionToCombat(
  combatIn: CombatState,
  potion: PotionDef,
  targetUid: string | null,
  rng: RNG
): PotionOutcome {
  let c: CombatState = {
    ...combatIn,
    combatLog: [...combatIn.combatLog],
    playerBuffs: [...combatIn.playerBuffs],
  };
  const log: LogEntry[] = [];
  const e = potion.effect;

  let escaped = false;
  let maxHpGain = 0;
  let refillPotionSlots = false;
  let unhandled: string | undefined;

  const target = targetUid ? c.enemies.find(x => x.uid === targetUid && !x.isDead) ?? null : null;
  const targets = e.targetable === 'all_enemies'
    ? c.enemies.filter(x => !x.isDead)
    : target ? [target] : [];

  log.push({ text: `使用 ${potion.name}`, type: 'system' });

  // ---------- 1. 通用字段 ----------
  if (e.heal) {
    const before = c.playerHp;
    c.playerHp = Math.min(c.playerMaxHp, c.playerHp + e.heal);
    log.push({ text: `回复 ${c.playerHp - before} 点生命`, type: 'buff' });
  }
  if (e.energy) {
    c.energy += e.energy;
    log.push({ text: `+${e.energy} 能量`, type: 'buff' });
  }
  if (e.block) {
    const gained = calcPlayerBlock(e.block, c.playerBuffs);
    c.playerBlock += gained;
    log.push({ text: `+${gained} 格挡`, type: 'block' });
  }
  if (e.strength) c.playerBuffs = applyBuff(c.playerBuffs, 'strength', e.strength);
  if (e.dexterity) c.playerBuffs = applyBuff(c.playerBuffs, 'dexterity', e.dexterity);
  if (e.focus) c.playerBuffs = gainFocus(c.playerBuffs, e.focus);
  // 临时属性：立即生效，回合开始扣回（buffs.ts 处理 strength_down / dexterity_down）
  if (e.strengthDown) c.playerBuffs = applyBuff(c.playerBuffs, 'strength_down', e.strengthDown);
  if (e.dexterityDown) c.playerBuffs = applyBuff(c.playerBuffs, 'dexterity_down', e.dexterityDown);
  if (e.draw) c = drawCards(c, e.draw, log, rng);
  if (e.cure) {
    const before = c.playerBuffs.length;
    c.playerBuffs = c.playerBuffs.filter(b => !['vulnerable', 'weak', 'frail'].includes(String(b.id)));
    if (before !== c.playerBuffs.length) log.push({ text: '移除了自身的负面状态', type: 'buff' });
  }
  if (e.channelLightning) c = channelOrb(c, 'lightning', e.channelLightning, rng);
  if (e.channelFrost) c = channelOrb(c, 'frost', e.channelFrost, rng);
  if (e.enterStance) c = enterStance(c, e.enterStance);

  // ---------- 2. 对敌伤害（吃敌人格挡与易伤，不吃玩家力量/虚弱） ----------
  if (e.damage) {
    for (const t of targets) {
      const dmg = calcPlayerAttackDamage(e.damage, [], t, { ignoreWeak: true });
      const r = dealDamageToEnemy(t, dmg, { attack: false });
      c.enemies = c.enemies.map(x => (x.uid === t.uid ? r.enemy : x));
      log.push({ text: enemyHitText(potion.name, t.def.name, r), type: 'damage' });
    }
  }

  // ---------- 3. 对敌 debuff（经过工件） ----------
  if (e.vulnerable || e.weak || e.frail || e.poison) {
    for (const t of targets) {
      const updated = debuffEnemy(t, e, log);
      c.enemies = c.enemies.map(x => (x.uid === t.uid ? updated : x));
    }
  }

  // ---------- 4. 自定义机制 ----------
  switch (e.custom) {
    // 选牌类：原版是「3 选 1」。生成候选交给 UI，选完由 resolvePotionChoice 加入手牌。
    case 'attack_potion':
    case 'skill_potion':
    case 'power_potion': {
      const type: CardDef['type'] = e.custom === 'attack_potion' ? 'attack'
        : e.custom === 'skill_potion' ? 'skill' : 'power';
      const pool = getCardsForCharacter(c.characterId).filter(cd =>
        cd.type === type && cd.rarity !== 'basic' && cd.rarity !== 'special'
      );
      const choices = pickDistinctCards(pool, 3, rng);
      if (choices.length === 0) {
        log.push({ text: '没有可用的卡牌', type: 'system' });
      } else {
        c = { ...c, potionChoices: choices };
        log.push({ text: `从 ${choices.length} 张牌中选择一张加入手牌`, type: 'system' });
      }
      break;
    }
    case 'colorless_potion': {
      const choices = pickDistinctCards(getColorlessRewardPool(), 3, rng);
      if (choices.length === 0) {
        log.push({ text: '没有可用的无色牌', type: 'system' });
      } else {
        c = { ...c, potionChoices: choices };
        log.push({ text: `从 ${choices.length} 张无色牌中选择一张加入手牌`, type: 'system' });
      }
      break;
    }
    case 'upgrade_hand': {
      c = {
        ...c,
        hand: c.hand.map(card => ({ ...card, upgraded: true, upgradeCount: card.upgradeCount + 1 })),
      };
      log.push({ text: '升级了手牌中的所有牌', type: 'buff' });
      break;
    }
    case 'heal_percent_20': {
      const before = c.playerHp;
      const amount = Math.floor(c.playerMaxHp * 0.2);
      c.playerHp = Math.min(c.playerMaxHp, c.playerHp + amount);
      log.push({ text: `回复 ${c.playerHp - before} 点生命`, type: 'buff' });
      break;
    }
    case 'add_miracle_2':
      c = addCardByIdToHand(c, 'miracle', 2);
      log.push({ text: '加入 2 张「奇迹」', type: 'system' });
      break;

    case 'add_shiv_3_upgraded':
      c = addCardByIdToHand(c, 'shiv', 3, true);
      log.push({ text: '加入 3 张已升级的「飞刀」', type: 'system' });
      break;

    case 'artifact_1':
      c.playerBuffs = applyBuff(c.playerBuffs, 'artifact', 1);
      log.push({ text: '+1 工件', type: 'buff' });
      break;

    case 'plated_armor_4':
      c.playerBuffs = applyBuff(c.playerBuffs, 'plated_armor', 4);
      log.push({ text: '+4 板甲', type: 'buff' });
      break;

    case 'thorns_3':
      c.playerBuffs = applyBuff(c.playerBuffs, 'thorns', 3);
      log.push({ text: '+3 荆棘', type: 'buff' });
      break;

    case 'regen_5':
      c.playerBuffs = applyBuff(c.playerBuffs, 'regen', 5);
      log.push({ text: '+5 再生', type: 'buff' });
      break;

    case 'metallicize_6':
      c.playerBuffs = applyBuff(c.playerBuffs, 'metallicize', 6);
      log.push({ text: '+6 金属化', type: 'buff' });
      break;

    case 'intangible_1':
      c.playerBuffs = applyBuff(c.playerBuffs, 'intangible_player', 1);
      log.push({ text: '+1 无形', type: 'buff' });
      break;

    case 'ritual_1':
      c.playerBuffs = applyBuff(c.playerBuffs, 'ritual', 1);
      log.push({ text: '+1 仪式（每回合开始获得力量）', type: 'buff' });
      break;

    case 'orb_slots_2':
      c = increaseMaxOrbs(c, 2);
      log.push({ text: '能量球槽位 +2', type: 'buff' });
      break;

    case 'channel_dark_per_slot':
      c = channelOrb(c, 'dark', c.maxOrbs, rng);
      log.push({ text: `为 ${c.maxOrbs} 个槽位引导暗影球`, type: 'buff' });
      break;

    case 'max_hp_gain_5':
      maxHpGain = 5;
      log.push({ text: '最大生命 +5', type: 'buff' });
      break;

    case 'entropic_brew':
      refillPotionSlots = true;
      log.push({ text: '空的药水槽被随机药水填满', type: 'system' });
      break;

    case 'escape':
      escaped = true;
      log.push({ text: '你扔出烟雾弹，逃离了战斗', type: 'system' });
      break;

    case 'stance_potion': {
      const stance: StanceId = rng.next() < 0.5 ? 'calm' : 'wrath';
      c = enterStance(c, stance);
      break;
    }

    case 'duplicate_next_1':
      c.playerBuffs = applyBuff(c.playerBuffs, 'duplication', 1);
      log.push({ text: '下一张打出的牌将结算两次', type: 'buff' });
      break;

    case 'snecko_oil': {
      // 抽牌已由 effect.draw 处理，这里把现有手牌费用随机化
      c = {
        ...c,
        hand: c.hand.map(card => ({ ...card, costThisTurn: rng.int(0, 3) })),
      };
      log.push({ text: '手牌费用被随机化', type: 'debuff' });
      break;
    }

    case 'gamblers_brew': {
      // 弃任意数量，然后抽等量（复用战斗选牌流程，count=-1 表示任意数量）
      if (c.hand.length === 0) {
        log.push({ text: '手牌为空，无需弃牌', type: 'system' });
        break;
      }
      c = {
        ...c,
        cardSelect: {
          reason: 'discard',
          count: -1,
          allowCancel: true,
          prompt: '选择要弃掉的牌（弃多少抽多少）',
          selected: [],
          pendingEffects: { discardAndDraw: true },
        },
      };
      log.push({ text: '等待选择要弃掉的牌', type: 'system' });
      break;
    }

    case 'exhaust_hand_any': {
      // 消耗任意数量的手牌（复用战斗选牌流程）
      if (c.hand.length === 0) {
        log.push({ text: '手牌为空', type: 'system' });
        break;
      }
      c = {
        ...c,
        cardSelect: {
          reason: 'exhaust',
          count: -1,
          allowCancel: true,
          prompt: '选择要消耗的牌（任意数量）',
          selected: [],
        },
      };
      log.push({ text: '等待选择要消耗的牌', type: 'system' });
      break;
    }

    case 'liquid_memories': {
      // 原版：从弃牌堆自选 1 张回到手牌 → 走通用选牌流程（source='discard'）
      const candidates = c.discardPile.filter(card => card.type === 'attack' || card.type === 'skill');
      if (candidates.length === 0) {
        log.push({ text: '弃牌堆中没有可回收的牌', type: 'system' });
      } else {
        c = {
          ...c,
          cardSelect: {
            reason: 'return_to_hand',
            count: 1,
            allowCancel: false,
            prompt: '选择弃牌堆中的一张牌回到手牌',
            selected: [],
            source: 'discard',
          } as CombatState['cardSelect'],
        };
      }
      break;
    }

    case 'play_top_3':
      c = playTopCards(c, 3, rng, log);
      break;

    case 'fairy_in_a_bottle':
      // 瓶中仙子：效果在伤害管线里（濒死自动复活，见 damage.ts::dealDamageToPlayer）
      log.push({ text: '瓶中仙子：在濒死时会自动生效', type: 'system' });
      break;

    default:
      if (e.custom) {
        unhandled = e.custom;
        log.push({ text: `[未实现] 药水机制「${e.custom}」`, type: 'system' });
      }
      break;
  }

  // ---------- 5. 收尾：统一清扫死亡敌人 ----------
  c = sweepDeadEnemies(c, log);
  c = { ...c, combatLog: [...c.combatLog, ...log].slice(-50) };

  return { combat: c, log, escaped, maxHpGain, refillPotionSlots, unhandled };
}

/**
 * 兑现「三选一」药水的选择结果：把选中的牌以 0 费加入手牌。
 * 由 store 在玩家点选候选卡时调用。
 */
export function resolvePotionChoice(state: CombatState, index: number): CombatState {
  const choices = state.potionChoices;
  if (!choices || !choices[index]) return state;
  const def = choices[index];
  const next = addCardToHand({ ...state, potionChoices: null }, def, { free: true });
  return {
    ...next,
    combatLog: [
      ...next.combatLog,
      { text: `${def.name} 加入手牌（本回合费用 0）`, type: 'system' as const },
    ].slice(-50),
  };
}
