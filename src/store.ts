import { create } from 'zustand';
import type {
  GameState,
  PlayerState,
  CardDef,
  CardInstance,
  RelicDef,
  RelicInstance,
  RelicRarity,
  PotionDef,
  CharacterId,
  MetaProgress,
  EnemyInstance,
  EnemyDef,
  ShopState,
  EventChoice,
  EventOutcome,
  EventSelectState,
  RelicPickupState,
} from './types';
import { RNG, generateSeed, seedFromLabel } from './rng';
import { ANIM, SHAKE_HEAVY_DAMAGE } from './constants/anim';
import { getCharacter } from './data/characters';
import { getCard, getCardsForCharacter, getColorlessRewardPool, CURSE_CARDS } from './data/cards';
import { getEnemiesForAct, getEnemy } from './data/enemies';
import { getRelic, RELICS } from './data/relics';
import { POTIONS, getPotion } from './data/potions';
import { EVENTS } from './data/events';
import {
  generateMap, canVisitNode, getNode, visitMapNode,
} from './engine/mapgen';
import {
  initCombat, playCard, isCombatOver, createEnemy,
  applyCombatEndRelics, nextCardUid,
  resolveCardSelect, applyPotionToCombat, resolvePotionChoice,
} from './engine/combat';
import { prepareEnemyTurn, executeOneEnemyAction, finishEnemyTurn } from './engine/combat/state';
import { generateEncounter } from './engine/combat/encounter';
import { markAsMinion } from './engine/combat/enemies';
import { applyBuff, hasBuff, removeBuff } from './engine/combat/buffs';
import {
  applyRelicOnAcquire, dispatchMetaRelics, computeRelicFlags,
  hasRelic, getRelicCounter, setRelicCounter,
} from './engine/relics';
import type { MetaRelicRequest } from './engine/relics';
import type { RelicFlags } from './engine/relics';
import { SFX } from './utils/sfx';
import { getAscensionMods, scaleEventPenalty } from './engine/ascension';

// ============================================================
// 辅助函数
// ============================================================

function cardDefToInstance(def: CardDef): CardInstance {
  return {
    ...def,
    uid: nextCardUid(),
    upgraded: false,
    upgradeCount: 0,
  };
}

function relicDefToInstance(def: RelicDef): RelicInstance {
  return {
    ...def,
    counter: def.effect.counter ?? 0,
    enabled: true,
  };
}

/**
 * 授予遗物 = 加入 relics + 结算「拾取时」的玩家层收益。
 * 原先三条加遗物的路径都是裸 push，导致 maxHpBonus（草莓/梨子/芒果）与
 * potionSlotsBonus（药水腰带）这两个字段全项目无人消费、装了等于没装。
 * 所有加遗物的入口都必须走这里。
 */
function grantRelic(
  player: PlayerState,
  def: RelicDef
): { player: PlayerState; log: string[]; requests: MetaRelicRequest[] } {
  const inst = relicDefToInstance(def);
  const acquired = applyRelicOnAcquire(player, inst);
  return {
    player: { ...acquired.player, relics: [...acquired.player.relics, inst] },
    log: acquired.log,
    requests: acquired.requests,
  };
}

/**
 * 兑现遗物「拾取时」的请求。
 *  · 立刻结算类（遗物/药水/诅咒/金币/生命）当场生效；
 *  · 需要玩家选牌类返回 pickup，由 RelicPickupOverlay 接手。
 * 「获得遗物」可能再次触发拾取效果（召唤之铃 → 又一个拾取遗物），
 * 因此用队列迭代处理，并用 guard 兜住异常数据导致的死循环。
 */
function settleRelicPickups(
  player: PlayerState,
  requests: MetaRelicRequest[],
  rng: RNG,
  relicName: string
): { player: PlayerState; pickup: RelicPickupState | null; log: string[] } {
  let next = player;
  let pickup: RelicPickupState | null = null;
  const log: string[] = [];
  const queue = [...requests];
  let guard = 0;

  const mk = (
    mode: RelicPickupState['mode'],
    count: number,
    title: string,
    prompt: string,
    choices: CardDef[] = []
  ): RelicPickupState => ({
    relicId: '', relicName, mode, count, choices, title, prompt, selected: [],
  });

  while (queue.length > 0 && guard++ < 16) {
    const req = queue.shift()!;

    switch (req.kind) {
      case 'addRelic': {
        for (let i = 0; i < req.count; i++) {
          const pool = RELICS.filter(r => !next.relics.some(pr => pr.id === r.id));
          if (pool.length === 0) break;
          const def = rng.pick(pool);
          const got = grantRelic(next, def);
          next = got.player;
          log.push(`获得遗物：${def.name}`);
          queue.push(...got.requests);
        }
        break;
      }

      case 'addPotion': {
        for (let i = 0; i < req.count; i++) {
          if (next.potions.length >= next.potionSlots) break;
          const pool = POTIONS.filter(p => !p.character || p.character === next.character);
          if (pool.length === 0) break;
          const def = rng.pick(pool);
          next = { ...next, potions: [...next.potions, def] };
          log.push(`获得药水：${def.name}`);
        }
        break;
      }

      case 'addCurse': {
        for (let i = 0; i < req.count; i++) {
          // 御守：每挡掉一张诅咒消耗 1 次
          const charges = getRelicCounter(next.relics, 'omamori');
          if (charges > 0) {
            next = { ...next, relics: setRelicCounter(next.relics, 'omamori', charges - 1) };
            log.push('御守挡下了一张诅咒');
            continue;
          }
          if (CURSE_CARDS.length === 0) break;
          const def = rng.pick(CURSE_CARDS);
          next = { ...next, deck: [...next.deck, cardDefToInstance(def)] };
          log.push(`获得诅咒：${def.name}`);
        }
        break;
      }

      case 'gainGold': {
        if (computeRelicFlags(next.relics).noGold) break;
        next = { ...next, gold: next.gold + req.amount };
        log.push(`金币 +${req.amount}`);
        break;
      }

      case 'gainLessGold':
        next = { ...next, gold: Math.max(0, next.gold - req.count) };
        break;

      case 'heal':
        next = { ...next, hp: Math.min(next.maxHp, next.hp + req.amount) };
        log.push(`回复 ${req.amount} 点生命`);
        break;

      case 'maxHp':
        next = { ...next, maxHp: next.maxHp + req.amount, hp: next.hp + req.amount };
        log.push(`最大生命 +${req.amount}`);
        break;

      case 'transformBasic': {
        // 潘多拉之盒：把牌组里所有「打击 / 防御」换成同角色的随机牌
        const pool = getCardsForCharacter(next.character)
          .filter(c => c.rarity !== 'basic' && c.rarity !== 'special');
        let n = 0;
        next = {
          ...next,
          deck: next.deck.map(c => {
            const isBasicAttackSkill = c.rarity === 'basic'
              && (c.id.startsWith('strike') || c.id.startsWith('defend'));
            if (!isBasicAttackSkill || pool.length === 0) return c;
            n += 1;
            return cardDefToInstance(rng.pick(pool));
          }),
        };
        log.push(`转化了 ${n} 张打击/防御`);
        break;
      }

      case 'removeCard': {
        const count = Math.min(req.count, next.deck.length - 1);
        if (count <= 0) { log.push('牌组数量不足，未执行移除'); break; }
        pickup = mk('remove', count, '空笼', '选择要移除的卡牌');
        break;
      }

      case 'duplicateCard': {
        const count = Math.min(req.count, next.deck.length);
        if (count <= 0) { log.push('牌组为空，未执行复制'); break; }
        pickup = mk('duplicate', count, '多莉的镜子', '选择要复制的卡牌');
        break;
      }

      case 'upgradeCard': {
        const eligible = next.deck.filter(c => !c.upgraded && !c.infiniteUpgrades);
        const count = Math.min(req.count, eligible.length);
        if (count <= 0) { log.push('没有可升级的卡牌'); break; }
        pickup = mk('upgrade', count, '星象仪', '选择要升级的卡牌');
        break;
      }

      case 'transformUpgrade': {
        const count = Math.min(req.count, next.deck.length);
        if (count <= 0) { log.push('牌组为空，未执行转化'); break; }
        pickup = mk('transform_upgrade', count, '星盘', '选择要转化并升级的卡牌');
        break;
      }

      case 'addCardChoice': {
        const choices = generateCardRewards(next.character, rng, 0);
        if (choices.length === 0) { log.push('没有可加入的卡牌'); break; }
        pickup = mk('addCardChoice', 1, '小房子', '选择一张牌加入牌组', choices);
        break;
      }

      case 'addCardReward':
        // 暂无遗物使用该请求；保留以免类型穷尽性报错
        break;
    }
  }

  return { player: next, pickup, log };
}

function loadMeta(): MetaProgress {
  try {
    const saved = localStorage.getItem('sts_meta');
    if (saved) return JSON.parse(saved);
  } catch {}
  return {
    highestFloor: 0,
    totalWins: 0,
    totalDeaths: 0,
    unlockedCharacters: ['ironclad', 'silent', 'defect', 'watcher'],
    ascension: {
      ironclad: 0,
      silent: 0,
      defect: 0,
      watcher: 0,
    },
    bestScore: 0,
    unlocks: [],
  };
}

function saveMeta(meta: MetaProgress) {
  try {
    localStorage.setItem('sts_meta', JSON.stringify(meta));
  } catch {}
}

// ============================================================
// 跑局存档
// ============================================================
// 原先只有 sts_meta（元进度）与 sts_sfx，**没有任何跑局存档**：
// 浏览器刷新 / 误关标签页 = 整局作废。这里把可序列化的 GameState 切片存下来。
//
// 不存的东西：
//   meta      —— 已单独存 sts_meta
//   actingEnemyUid / playerHitFlash —— 纯动画态
//   rng       —— 类实例，改存内部 state，恢复时用 new RNG(state) 重建
const RUN_KEY = 'sts_run';
const RUN_VERSION = 1;

interface SavedRun {
  v: number;
  rngState: number;
  savedAt: number;
  state: Partial<GameState>;
}

/** 跑局已结束（或还没开始）的阶段，不应该留下存档 */
function isRunOver(phase: GameState['phase']): boolean {
  return phase === 'character_select' || phase === 'victory'
    || phase === 'defeat' || phase === 'boss_victory';
}

function saveRunSnapshot(state: GameStore) {
  if (isRunOver(state.phase)) {
    clearRunSnapshot();
    return;
  }
  try {
    const payload: SavedRun = {
      v: RUN_VERSION,
      rngState: state.rng.getState(),
      savedAt: Date.now(),
      state: {
        phase: state.phase,
        seed: state.seed,
        seedLabel: state.seedLabel,
        act: state.act,
        floor: state.floor,
        map: state.map,
        player: state.player,
        combat: state.combat,
        score: state.score,
        currentEvent: state.currentEvent,
        eventSelect: state.eventSelect,
        eventResult: state.eventResult,
        rewardCards: state.rewardCards,
        rewardRelic: state.rewardRelic,
        rewardGold: state.rewardGold,
        rewardPotion: state.rewardPotion,
        pickedRewards: state.pickedRewards,
        ascension: state.ascension,
        shopState: state.shopState,
        lastCombatResult: state.lastCombatResult,
        lastCombatStats: state.lastCombatStats,
        // 遭遇组进度：不存的话，读档后 combatsThisAct 变 undefined，
        // 会让 Easy Pool 规则从头开始（第 5 场又打新手场）
    combatsThisAct: state.combatsThisAct,
    encounterHistory: state.encounterHistory,
      },
    };
    localStorage.setItem(RUN_KEY, JSON.stringify(payload));
  } catch {
    // 存档失败（配额/隐私模式）不应影响游戏
  }
}

function loadRunSnapshot(): SavedRun | null {
  try {
    const raw = localStorage.getItem(RUN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedRun;
    if (!parsed || parsed.v !== RUN_VERSION || !parsed.state?.player) return null;
    return parsed;
  } catch {
    return null;
  }
}

function clearRunSnapshot() {
  try {
    localStorage.removeItem(RUN_KEY);
  } catch {}
}

export function hasSavedRun(): boolean {
  return loadRunSnapshot() !== null;
}

export interface SavedRunSummary {
  character: CharacterId;
  act: number;
  floor: number;
  hp: number;
  maxHp: number;
  phase: GameState['phase'];
  savedAt: number;
}

/** 给角色选择页展示「继续上次跑局」用的轻量摘要 */
export function getSavedRunSummary(): SavedRunSummary | null {
  const saved = loadRunSnapshot();
  const p = saved?.state?.player;
  if (!saved || !p) return null;
  return {
    character: p.character,
    act: saved.state.act ?? 1,
    floor: saved.state.floor ?? 0,
    hp: p.hp,
    maxHp: p.maxHp,
    phase: saved.state.phase ?? 'map',
    savedAt: saved.savedAt,
  };
}

/**
 * 战斗金币奖励公式（导出以便验证器断言 A2/A3/A13 的削减比例）。
 * @param roll 基础骰点（10–25）
 * @param kind 敌人类型，决定额外金币与飞升倍率
 */
export function computeCombatGold(roll: number, kind: 'monster' | 'elite' | 'boss', ascension: number): number {
  const m = getAscensionMods(ascension);
  const mult = kind === 'boss' ? m.bossGoldMult : kind === 'elite' ? m.eliteGoldMult : m.normalGoldMult;
  const bonus = kind === 'boss' ? 50 : kind === 'elite' ? 25 : 0;
  return Math.floor((roll + bonus) * 1.3 * mult);
}

/**
 * Boss 战后恢复缺失生命的比例应用（A5：100% → 75%）。
 * store 在调用前会先结算其它回血（战斗结束遗物、每场 +10% 生命）。
 */
export function bossVictoryHeal(hp: number, maxHp: number, ascension: number): number {
  const missing = Math.max(0, maxHp - hp);
  return Math.min(maxHp, hp + Math.floor(missing * getAscensionMods(ascension).bossHealMissing));
}

// 根据 Act 和节点类型生成敌人（导出以便验证器直接断言 A20 双 Boss）
//
// 普通战走遭遇组表（data/encounters.ts）：先按权重抽「遭遇组」，再实例化成员。
// 这样不会产生原版不存在的组合，也保留了原版逐组设计的权重曲线。
// Easy/Hard Pool 由 combatsIn 决定（本幕已打过的普通战场次）。
export function spawnEnemies(
  type: 'monster' | 'elite' | 'boss',
  act: number,
  rng: RNG,
  ascension: number
): EnemyInstance[] {
  return spawnEnemiesWithMeta(type, act, rng, ascension, {}).enemies;
}

/** 生成 def.party 声明的随从（每一只独立随机，原版就是「N random X」） */
function rollParty(def: EnemyDef, rng: RNG): EnemyDef[] {
  const spec = def.party;
  if (!spec) return [];
  const out: EnemyDef[] = [];
  for (let i = 0; i < spec.count; i++) {
    const picked = getEnemy(rng.pick(spec.from));
    if (picked) out.push(picked);
  }
  return out;
}

/**
 * spawnEnemies 的带元信息版本：额外返回本次遭遇的**遭遇组 id 与族群标签**，
 * 供 store 记录「最近打过哪几场」，实现原版的
 * 「第一幕互斥规则」与「同一场遭遇 2 场之内不重复」。
 */
export function spawnEnemiesWithMeta(
  type: 'monster' | 'elite' | 'boss',
  act: number,
  rng: RNG,
  ascension: number,
  ctx: { combatsIn?: number; encounterHistory?: string[] }
): {
  enemies: EnemyInstance[];
  tag?: 'louse' | 'slime' | 'gremlin' | 'thief';
  encId?: string;
} {
  if (type === 'boss') {
    const bosses = getEnemiesForAct(act, 'boss');
    const boss = rng.pick(bosses);
    const party = [createEnemy(boss, ascension, rng)];
    // Boss 战同伴（如多努与德卡）：由 def.bossParty 声明
    const pushParty = (b: typeof boss) => {
      for (const id of b.bossParty ?? []) {
        const def = getEnemy(id);
        if (def) party.push(createEnemy(def, ascension, rng));
      }
    };
    pushParty(boss);
    // A20：第三幕双 Boss
    if (getAscensionMods(ascension).doubleBoss && act >= 3 && bosses.length > 1) {
      const second = rng.pick(bosses.filter(b => b.id !== boss.id));
      party.push(createEnemy(second, ascension, rng));
      pushParty(second);
    }
    return { enemies: party };
  }
  if (type === 'elite') {
    const elites = getEnemiesForAct(act, 'elite');
    const elite = rng.pick(elites);
    const party = [createEnemy(elite, ascension, rng)];
    // 精英战自带的随从（wiki: 小鬼头目 alongside 2 random Gremlins、工头 alongside 2 Slavers）
    for (const def of rollParty(elite, rng)) {
      let inst = createEnemy(def, ascension, rng);
      if (elite.party?.minion) inst = markAsMinion(inst, elite.id);
      party.push(inst);
    }
    // 哨兵精英战：三只同场，**中间**那只的招式顺序相反（wiki Sentry：
    // "In the Elite encounter, the middle Sentry instead uses Beam followed by Bolt"）。
    // 不这么做三只会同时「电击」，每回合白塞 6 张茫然，与原版节奏不符。
    if (elite.id === 'sentry' && party.length >= 2) {
      party[1] = { ...party[1], aiState: { ...party[1].aiState, patternOffset: 1 } };
    }
    return { enemies: party };
  }

  // 普通战：按遭遇组生成
  const enc = generateEncounter(
    act, ctx.combatsIn ?? 0, rng, ctx.encounterHistory ?? [], ascension
  );
  if (enc.defs.length > 0) {
    const enemies = enc.defs.map(d => createEnemy(d, ascension, rng));
    // 遭遇组给成员的开局增益（颚虫群的「低吼」）
    const sb = enc.startBuffs;
    if (sb && (sb.strength || sb.block)) {
      for (let i = 0; i < enemies.length; i++) {
        let e = enemies[i];
        if (sb.strength) e = { ...e, buffs: applyBuff(e.buffs, 'strength', sb.strength) };
        if (sb.block) e = { ...e, block: e.block + sb.block };
        enemies[i] = e;
      }
    }
    return { enemies, tag: enc.tag, encId: enc.id };
  }

  // 兜底（遭遇表缺该幕数据时）：退回旧的「独立随机抽 1-2 只」
  const monsters = getEnemiesForAct(act, 'monster');
  const count = act === 1 ? rng.int(1, 2) : rng.int(1, 3);
  const enemies: EnemyInstance[] = [];
  for (let i = 0; i < count; i++) {
    enemies.push(createEnemy(rng.pick(monsters), ascension, rng));
  }
  return { enemies };
}

// 生成卡牌奖励（3 张，按稀有度概率）——导出以便验证器断言 A12 的升级卡出现率
export function generateCardRewards(
  charId: CharacterId,
  rng: RNG,
  ascension: number,
  opts: { prismatic?: boolean; act?: number } = {}
): CardInstance[] {
  // 棱柱碎片：卡牌奖励里出现其他角色的卡
  const allChars: CharacterId[] = ['ironclad', 'silent', 'defect', 'watcher'];
  const charCards = (opts.prismatic ? allChars : [charId])
    .flatMap(id => getCardsForCharacter(id))
    .filter(c => c.rarity !== 'basic' && c.rarity !== 'special');
  const rewards: CardInstance[] = [];
  const asc = getAscensionMods(ascension, charId);
  // 稀有率不随飞升变化（A1–A20 里没有这一条；A6 是「开局损失 10% 生命」）
  const rareChance = 0.12;
  // 原版：第二、三幕的卡牌奖励有约 12.5% 概率直接是升级版；A12 让该概率减半
  const upgradedChance = ((opts.act ?? 1) >= 2 ? 0.125 : 0) * asc.upgradedCardRateMult;

  for (let i = 0; i < 3; i++) {
    // 12% 稀有，38% 罕见，50% 普通
    let pool: CardDef[];
    const r = rng.next();
    if (r < rareChance) {
      pool = charCards.filter(c => c.rarity === 'rare');
    } else if (r < rareChance + 0.38) {
      pool = charCards.filter(c => c.rarity === 'uncommon');
    } else {
      pool = charCards.filter(c => c.rarity === 'common');
    }
    if (pool.length === 0) pool = charCards;
    if (pool.length > 0) {
      const def = rng.pick(pool);
      const isUpgraded = upgradedChance > 0 && rng.next() < upgradedChance;
      rewards.push({
        ...cardDefToInstance(def),
        upgraded: isUpgraded,
        upgradeCount: isUpgraded ? 1 : 0,
      });
    }
  }
  return rewards;
}

/** 宝箱房奖励（treasure 节点，以及「小箱子」把第 4 个问号房变成宝箱时共用） */
function rollTreasureReward(
  rng: RNG,
  player: PlayerState
): { gold: number; relic: RelicDef | null } {
  const gold = Math.floor(rng.int(20, 40) * 1.3);
  const pool = RELICS.filter(r =>
    ['common', 'uncommon'].includes(r.rarity) &&
    !player.relics.some(pr => pr.id === r.id)
  );
  return { gold, relic: pool.length > 0 ? rng.pick(pool) : null };
}

// 生成商店
// flags 来自遗物层：membership_card 让卡牌与药水便宜 20%，smiling_mask 把移除价固定为 50
// 导出以便验证器断言 A16 的价格倍率
export function generateShop(rng: RNG, charId: CharacterId, flags?: RelicFlags, ascension = 0): ShopState {
  // A16：商店价格 +10%（与遗物折扣相乘）
  const discount = (flags?.shopDiscount ?? 1) * getAscensionMods(ascension, charId).shopPriceMult;
  const applyDiscount = (n: number) => Math.max(1, Math.round(n * discount));
  const charCards = getCardsForCharacter(charId).filter(c =>
    c.rarity !== 'basic' && c.rarity !== 'special'
  );
  const colorless = getColorlessRewardPool();

  // 5 张卡：3 张角色 + 2 张无色
  const cards: CardDef[] = [];
  for (let i = 0; i < 3; i++) {
    const pool = rng.next() < 0.4
      ? charCards.filter(c => c.rarity === 'uncommon')
      : charCards.filter(c => c.rarity === 'common');
    if (pool.length > 0) cards.push(rng.pick(pool));
  }
  for (let i = 0; i < 2; i++) {
    if (colorless.length > 0) cards.push(rng.pick(colorless));
  }

  const cardPrices = cards.map(c => {
    switch (c.rarity) {
      case 'common': return applyDiscount(45 + rng.int(0, 15));
      case 'uncommon': return applyDiscount(68 + rng.int(0, 20));
      case 'rare': return applyDiscount(135 + rng.int(0, 35));
      default: return applyDiscount(50);
    }
  });

  // 3 件遗物
  const availableRelics = RELICS.filter(r =>
    r.rarity === 'shop' || r.rarity === 'common' || r.rarity === 'uncommon'
  );
  const relics: RelicDef[] = [];
  for (let i = 0; i < 3; i++) {
    const pool = availableRelics.filter(r => !relics.some(ar => ar.id === r.id));
    if (pool.length > 0) relics.push(rng.pick(pool));
  }
  // A16「商店价格 +10%」作用于全店商品（原版是对整个商店生效，不只卡牌）
  const relicPrices = relics.map(r => {
    switch (r.rarity) {
      case 'common': return applyDiscount(65 + rng.int(0, 15));
      case 'uncommon': return applyDiscount(95 + rng.int(0, 25));
      case 'rare': return applyDiscount(165 + rng.int(0, 35));
      case 'shop': return applyDiscount(100 + rng.int(0, 50));
      default: return applyDiscount(100);
    }
  });

  // 2 瓶药水
  const potions: PotionDef[] = [];
  for (let i = 0; i < 2; i++) {
    const pool = POTIONS.filter(p => !p.character);
    if (pool.length > 0) potions.push(rng.pick(pool));
  }
  const potionPrices = potions.map(p => {
    switch (p.rarity) {
      case 'common': return applyDiscount(50);
      case 'uncommon': return applyDiscount(75);
      case 'rare': return applyDiscount(100);
      default: return applyDiscount(50);
    }
  });

  return {
    cards,
    cardPrices,
    relics,
    relicPrices,
    potions,
    potionPrices,
    // 笑脸面具：移除卡牌服务固定 50 金币（不随 A16 变动）；否则基础价同样吃商店倍率
    removeCardPrice: flags?.removeCostFixed && flags.removeCostFixed > 0
      ? flags.removeCostFixed
      : applyDiscount(75),
    removeCardUsed: false,
  };
}

// ============================================================
// Store 定义
// ============================================================

interface GameStore extends GameState {
  rng: RNG;
  /** 是否存在可继续的跑局存档 */
  hasSavedRun: boolean;
  /** 存档摘要（角色选择页展示用） */
  savedRunSummary: SavedRunSummary | null;
  // 游戏流程
  startGame: (characterId: CharacterId, ascension?: number, seedLabel?: string) => void;
  /** 从 localStorage 恢复上一次未完成的跑局 */
  continueRun: () => void;
  /** 丢弃存档 */
  discardSavedRun: () => void;
  visitNode: (nodeId: string) => void;
  returnToMap: () => void;
  nextAct: () => void;
  restartGame: () => void;
  goToCharacterSelect: () => void;
  // 战斗
  playCardFromHand: (cardUid: string, targetUid: string | null) => void;
  endPlayerTurn: () => void;
  usePotion: (index: number, targetUid: string | null) => void;
  discardPotion: (index: number) => void;
  /** 「三选一」药水的选择结果 */
  pickPotionCard: (index: number) => void;
  // 选牌模式
  toggleCardSelect: (cardUid: string) => void;
  confirmCardSelect: () => void;
  cancelCardSelect: () => void;
  // 奖励
  chooseRewardCard: (card: CardInstance | null) => void;
  takeRelic: () => void;
  takeGold: () => void;
  takePotion: () => void;
  // 休息
  restHeal: () => void;
  restUpgrade: (cardUid: string) => void;
  // 篝火额外动作（遗物解锁）
  restDreamCatcher: () => void;
  restPickDreamCard: (index: number) => void;
  restGirya: () => void;
  restMeditate: (cardUid: string) => void;
  restDig: () => void;
  // 遗物拾取时的选牌
  toggleRelicPickupCard: (cardUid: string) => void;
  confirmRelicPickup: () => void;
  pickRelicAddCard: (index: number) => void;
  // 商店
  buyCard: (index: number) => void;
  buyRelic: (index: number) => void;
  buyPotion: (index: number) => void;
  removeCardAtShop: (cardUid: string) => void;
  leaveShop: () => void;
  // 事件
  chooseEventChoice: (choiceIndex: number) => void;
  skipEvent: () => void;
  closeEventResult: () => void;
  toggleEventCardSelect: (cardUid: string) => void;
  confirmEventCardSelect: () => void;
  cancelEventCardSelect: () => void;
}

export const useGame = create<GameStore>((set, get) => ({
  phase: 'character_select',
  seed: 0,
  seedLabel: '',
  act: 1,
  floor: 0,
  combatsThisAct: 0,
  encounterHistory: [],
  map: { nodes: [], act: 1, currentNodeId: null, bossId: null },
  player: {
    character: 'ironclad',
    hp: 80,
    maxHp: 80,
    gold: 99,
    deck: [],
    relics: [],
    potions: [],
    potionSlots: 3,
  },
  combat: null,
  meta: loadMeta(),
  score: 0,
  currentEvent: null,
  eventSelect: null,
  eventResult: null,
  rewardCards: [],
  rewardRelic: null,
  rewardGold: 0,
  rewardPotion: null,
  restCardChoices: [],
  pendingRelicPickup: null,
  pickedRewards: {
    cardTaken: false,
    relicTaken: false,
    potionTaken: false,
    goldTaken: false,
    removedCard: false,
  },
  ascension: 0,
  shopState: null,
  lastCombatResult: null,
  lastCombatStats: null,
  actingEnemyUid: null,
  playerHitFlash: false,
  screenShake: null,
  rng: new RNG(0),
  hasSavedRun: hasSavedRun(),
  savedRunSummary: getSavedRunSummary(),

  // ============================================================
  // 游戏流程
  // ============================================================

  startGame: (characterId, ascension = 0, seedInput) => {
    // 原版「Set Seed」：玩家填了种子就用它（同一字符串 → 同一局），否则随机
    const seedLabel = (seedInput ?? '').trim();
    const seed = seedLabel ? seedFromLabel(seedLabel) : generateSeed();
    const shownSeed = seedLabel || String(seed);
    const rng = new RNG(seed);
    const charDef = getCharacter(characterId);
    const asc = getAscensionMods(ascension, characterId);

    let deck: CardInstance[] = charDef.startDeck
      .map(id => getCard(id))
      .filter((def): def is CardDef => def !== undefined)
      .map(cardDefToInstance);

    // A10：开局带一张「飞升之祸」
    if (asc.startCurse) {
      const curse = getCard(asc.startCurse);
      if (curse) deck = [...deck, cardDefToInstance(curse)];
    }

    const startRelicDef = getRelic(charDef.startRelic)!;
    const startRelic = relicDefToInstance(startRelicDef);

    // A14：最大生命惩罚；A6：开局损失 10% 生命（先扣上限再按比例扣当前）
    const maxHp = Math.max(1, charDef.maxHp - asc.maxHpPenalty);
    const hp = Math.max(1, Math.floor(maxHp * (1 - asc.startHpLossPercent)));

    const player: PlayerState = {
      character: characterId,
      hp,
      maxHp,
      gold: charDef.startGold,
      deck,
      relics: [startRelic],
      potions: [],
      potionSlots: asc.potionSlots,   // A11：药水槽 -1
    };

    // A1：精英出现更频繁
    const map = generateMap(seed, 1, { eliteChanceMultiplier: asc.eliteChanceMultiplier });

    set({
      phase: 'map',
      seed,
      seedLabel: shownSeed,
      act: 1,
      floor: 0,
      map,
      player,
      combat: null,
      score: 0,
      ascension,
      rng,
      rewardCards: [],
      rewardRelic: null,
      rewardGold: 0,
      rewardPotion: null,
      currentEvent: null,
      eventSelect: null,
      eventResult: null,
      shopState: null,
      // 遭遇组进度：新局从第 1 场算起
  combatsThisAct: 0,
  encounterHistory: [],
      // 跨局不该残留的状态：否则上一局的遗物拾取面板 / 捕梦网选牌 / 战斗结算提示会带进新局
      pendingRelicPickup: null,
      restCardChoices: [],
      lastCombatResult: null,
      lastCombatStats: null,
      actingEnemyUid: null,
      pickedRewards: {
        cardTaken: false,
        relicTaken: false,
        potionTaken: false,
        goldTaken: false,
        removedCard: false,
      },
    });
  },

  continueRun: () => {
    const saved = loadRunSnapshot();
    if (!saved) {
      set({ hasSavedRun: false });
      return;
    }
    const rng = new RNG(saved.rngState);
    const restored = { ...saved.state } as Partial<GameState>;

    // 战斗中恢复：把「异步播放敌人回合」留下的瞬时态归零。
    // 否则动画标志为 true、且没有任何循环会去推进它 → 界面卡死无法操作。
    let combat = restored.combat ?? null;
    if (combat) {
      combat = {
        ...combat,
        animating: false,
        pendingAction: null,
        cardSelect: null,   // 存档时若停在选牌遮罩上，恢复后无法完成该交互
        isPlayerTurn: true, // 保证玩家一定能重新操作
      };
    }

    set({
      ...restored,
      combat,
      rng,
      // 旧存档没有这两个字段（遭遇组是本轮才加的）：补默认值，
      // 否则 combatsThisAct 为 undefined 会让 Easy Pool 规则重新从头算。
      combatsThisAct: restored.combatsThisAct ?? 0,
      encounterHistory: restored.encounterHistory ?? [],
      actingEnemyUid: null,
      playerHitFlash: false,
      screenShake: null,
      hasSavedRun: false,
      savedRunSummary: null,
    });
    SFX.confirm();
  },

  discardSavedRun: () => {
    clearRunSnapshot();
    set({ hasSavedRun: false, savedRunSummary: null });
  },

  visitNode: (nodeId) => {
    const state = get();
    // 飞翼之靴：无视连线（Boss 除外）
    const travelFlags = computeRelicFlags(state.player.relics);
    if (!canVisitNode(state.map, nodeId, { anyNode: travelFlags.freeMapTravel })) return;

    const node = getNode(state.map, nodeId)!;
    const newMap = visitMapNode(state.map, nodeId);

    // 每访问一个节点算一层。
    // （原先 floor 只在 startGame 时置 0、之后再没被改过，
    //   导致「楼层」永远显示 0、meta.highestFloor 也永远统计不到最高层）
    // zustand 的 set 是浅合并，这里先记一层，后续分支的 set 会保留它。
    set({ floor: state.floor + 1 });

    // 巨口存钱罐：每爬一层 +12 金币（在商店花过钱后失效由 enabled 标记控制）
    const floorFlags = computeRelicFlags(state.player.relics);
    if (floorFlags.goldPerFloor > 0 && !floorFlags.noGold) {
      set({ player: { ...state.player, gold: state.player.gold + floorFlags.goldPerFloor } });
    }

    switch (node.type) {
      case 'monster':
      case 'elite':
      case 'boss': {
        const enemyType = node.type;
        // 普通战才计入 Easy/Hard Pool 进度；精英与 Boss 不计
        const combatsIn = state.combatsThisAct ?? 0;
        const spawned = spawnEnemiesWithMeta(enemyType, state.act, state.rng, state.ascension, {
          combatsIn,
          encounterHistory: state.encounterHistory ?? [],
        });
        const combat = initCombat(state.player, spawned.enemies, state.rng, state.ascension);
        // 只记最近 3 场：够「第一幕互斥」与「2 场内不重复」两条规则用
        const history = enemyType === 'monster' && spawned.encId
          ? [...(state.encounterHistory ?? []), spawned.encId].slice(-3)
          : (state.encounterHistory ?? []);
        set({
          map: newMap, combat, phase: 'combat',
          combatsThisAct: enemyType === 'monster' ? combatsIn + 1 : combatsIn,
          encounterHistory: history,
        });
        if (enemyType === 'boss') SFX.bossAlert();
        else SFX.mapNode();
        break;
      }
      case 'rest': {
        // 进入篝火时的遗物（永恒之羽：回复 15% 最大生命；古茶具：下场战斗 +2 能量）
        const restOut = dispatchMetaRelics(get().player, 'on_enter_rest');
        set({ map: newMap, phase: 'rest', player: restOut.player, restCardChoices: [] });
        if (restOut.log.length > 0) SFX.heal();
        SFX.rest();
        break;
      }
      case 'shop': {
        const shop = generateShop(state.rng, state.player.character, computeRelicFlags(state.player.relics), state.ascension);
        // 进入商店时的遗物（餐券：回复 15 点生命）
        const shopOut = dispatchMetaRelics(get().player, 'on_enter_shop');
        set({ map: newMap, phase: 'shop', shopState: shop, player: shopOut.player });
        SFX.confirm();
        break;
      }
      case 'event': {
        const cur = get();
        // 小箱子：每第 4 个问号房间变为宝箱房
        if (hasRelic(cur.player.relics, 'tiny_chest')) {
          const seen = getRelicCounter(cur.player.relics, 'tiny_chest') + 1;
          if (seen >= 4) {
            const { gold, relic } = rollTreasureReward(state.rng, cur.player);
            set({
              map: newMap,
              player: { ...cur.player, relics: setRelicCounter(cur.player.relics, 'tiny_chest', 0) },
              phase: 'reward',
              rewardGold: gold,
              rewardRelic: relic,
              rewardCards: [],
              rewardPotion: null,
            });
            SFX.relic();
            break;
          }
          set({ player: { ...cur.player, relics: setRelicCounter(cur.player.relics, 'tiny_chest', seen) } });
        }

        // 按幕过滤事件池：事件可声明 act，未声明的视为通用事件
        const pool = EVENTS.filter(e => e.act === undefined || e.act === state.act);
        // 念珠手链：问号房不再出现「普通敌人战斗」（即带 enterCombat 的事件）。
        // 44 个事件里仅 8 个带战斗，过滤后池子不会空；真为空时退回原池以免卡流程。
        const noJunkFight = computeRelicFlags(get().player.relics).noCombatEvents
          ? pool.filter(e => !e.choices.some(ch => ch.outcome.enterCombat || ch.outcome.combatEnemy))
          : pool;
        const usable = noJunkFight.length > 0 ? noJunkFight : (pool.length > 0 ? pool : EVENTS);
        if (usable.length === 0) {
          // 事件池未填充，跳过到地图
          set({ map: newMap, phase: 'map' });
        } else {
          const event = state.rng.pick(usable);
          set({ map: newMap, phase: 'event', currentEvent: event, eventSelect: null, eventResult: null });
          SFX.event();
        }
        break;
      }
      case 'treasure': {
        // 宝箱：金币 + 遗物掉落
        const { gold: treasureGold, relic: treasureRelic } = rollTreasureReward(state.rng, state.player);
        set({
          map: newMap,
          phase: 'reward',
          rewardGold: treasureGold,
          rewardRelic: treasureRelic,
          rewardCards: [],
          rewardPotion: null,
        });
        SFX.relic();
        break;
      }
    }
  },

  returnToMap: () => {
    set({ phase: 'map', combat: null, shopState: null, currentEvent: null, eventSelect: null, eventResult: null });
  },

  nextAct: () => {
    const state = get();
    const nextAct = state.act + 1;
    if (nextAct > 3) {
      // 通关：解锁该角色的下一级飞升（原版规则：击败第三幕 Boss 即解锁下一级）
      const curAsc = state.meta.ascension?.[state.player.character] ?? 0;
      const meta = {
        ...state.meta,
        totalWins: state.meta.totalWins + 1,
        highestFloor: Math.max(state.meta.highestFloor, state.floor),
        bestScore: Math.max(state.meta.bestScore, state.score + 1000),
        ascension: {
          ...state.meta.ascension,
          [state.player.character]: Math.min(20, Math.max(curAsc, state.ascension) + 1),
        },
      };
      saveMeta(meta);
      set({ phase: 'victory', meta, score: state.score + 1000 });
      return;
    }

    const ascMods = getAscensionMods(state.ascension, state.player.character);
    const map = generateMap(state.seed, nextAct, {
      // A1 的精英倍率与遗物倍率相乘
      eliteChanceMultiplier:
        computeRelicFlags(state.player.relics).eliteChanceMultiplier * ascMods.eliteChanceMultiplier,
    });
    set({
      act: nextAct,
      map,
      phase: 'map',
      combat: null,
      // 新的一幕从第 1 场普通战算起（Easy Pool 重新开始）
  combatsThisAct: 0,
  encounterHistory: [],
      eventSelect: null,
      eventResult: null,
      pickedRewards: {
        cardTaken: false,
        relicTaken: false,
        potionTaken: false,
        goldTaken: false,
        removedCard: false,
      },
    });
  },

  restartGame: () => {
    const state = get();
    const meta = { ...state.meta, totalDeaths: state.meta.totalDeaths + 1 };
    saveMeta(meta);
    set({ phase: 'character_select', meta });
  },

  goToCharacterSelect: () => {
    set({ phase: 'character_select' });
  },

  // ============================================================
  // 战斗
  // ============================================================

  playCardFromHand: (cardUid, targetUid) => {
    const state = get();
    if (!state.combat || !state.combat.isPlayerTurn) return;
    const newCombat = playCard(
      state.combat,
      cardUid,
      targetUid,
      state.player,
      state.player.relics,
      state.rng
    );

    // 战斗中发放药水的卡牌（如「炼金」）：结算到玩家身上后清零
    let player = state.player;
    if (newCombat.potionGrants > 0) {
      const pool = POTIONS.filter(p => !p.character || p.character === player.character);
      const potions = [...player.potions];
      for (let i = 0; i < newCombat.potionGrants && pool.length > 0; i++) {
        if (potions.length >= player.potionSlots) break;
        potions.push(state.rng.pick(pool));
      }
      player = { ...player, potions };
      newCombat.potionGrants = 0;
    }

    set({ combat: newCombat, player });

    const result = isCombatOver(newCombat);
    if (result) {
      setTimeout(() => handleCombatEnd(result, get, set), ANIM.postCombatEndMs);
      return;
    }

    // 时空扭曲（时间吞噬者）：第 12 张牌打完 → 你的回合立即结束。
    // 引擎层跑不了敌人回合，只置位；这里收尾把标记清掉并真的结束回合
    // （延迟一点让最后一张牌的特效播完；期间重复触发由 animating 兜住）。
    if (newCombat.endTurnRequested) {
      set({ combat: { ...newCombat, endTurnRequested: false } });
      setTimeout(() => get().endPlayerTurn(), ANIM.timeWarpEndTurnMs);
    }
  },

  endPlayerTurn: () => {
    const state = get();
    if (!state.combat || !state.combat.isPlayerTurn) return;

    // 防止重复触发（异步循环运行时忽略后续调用）
    if (state.combat.animating) return;

    // 步骤A：玩家回合结束处理（同步）
    let combat = prepareEnemyTurn(state.combat);
    // 穹顶：本回合结束后直接进入下一个玩家回合（跳过敌人行动）
    const skipEnemyTurn = hasBuff(combat.playerBuffs, 'extra_turn');
    if (skipEnemyTurn) {
      combat = { ...combat, playerBuffs: removeBuff(combat.playerBuffs, 'extra_turn') };
    }
    set({ combat: { ...combat, animating: true } });
    SFX.turnStartEnemy();

    // 取出存活的敌人列表（用于依序行动）；穹顶生效时列表为空，敌人不会行动
    const aliveEnemies = skipEnemyTurn ? [] : combat.enemies.filter(e => !e.isDead);

    // 辅助：延迟函数
    const delay = (ms: number) => new Promise<void>(res => setTimeout(res, ms));

    // 步骤B：异步逐个敌人行动
    (async () => {
      for (const enemy of aliveEnemies) {
        // 若玩家已死，提前结束
        const curCombat = get().combat;
        if (!curCombat || curCombat.playerHp <= 0) break;

        // 高亮当前正在行动的敌人
        set({ actingEnemyUid: enemy.uid, playerHitFlash: false });

        // 短暂延迟，让玩家看到高亮
        await delay(ANIM.enemyActionLeadMs);

        // 执行该敌人行动
        const curState = get().combat;
        if (!curState) break;
        const enemyStillAlive = curState.enemies.find(e => e.uid === enemy.uid && !e.isDead);
        if (!enemyStillAlive) continue;

        const hpBeforeHit = curState.playerHp;
        combat = executeOneEnemyAction(curState, enemy.uid, state.rng);
        // 屏幕震动：受创即有反馈，单次掉血 ≥ SHAKE_HEAVY_DAMAGE 用重震。
        // token 自增是为了让 effect 每次都重播（见 App.tsx）。
        const takenNow = Math.max(0, hpBeforeHit - combat.playerHp);
        const prevShake = get().screenShake;
        set({
          combat,
          playerHitFlash: true,
          screenShake: takenNow > 0
            ? { token: (prevShake?.token ?? 0) + 1, heavy: takenNow >= SHAKE_HEAVY_DAMAGE }
            : prevShake,
        });
        // 敌人攻击 → 玩家受击音效
        if (enemy.intent?.type === 'attack' || enemy.intent?.type === 'attack_debuff') {
          SFX.playerHit();
        }

        // 行动后延迟，让玩家看到受击效果
        await delay(ANIM.enemyActionRecoverMs);
        set({ playerHitFlash: false });

        // 检查战斗是否结束
        const midResult = isCombatOver(combat);
        if (midResult) {
          set({ actingEnemyUid: null, combat: { ...combat, animating: false } });
          setTimeout(() => handleCombatEnd(midResult, get, set), ANIM.postCombatEndMs);
          return;
        }
      }

      // 步骤C：敌人回合结束处理
      const finalState = get().combat;
      if (!finalState) return;
      combat = finishEnemyTurn(finalState, state.rng);
      set({ combat: { ...combat, animating: false }, actingEnemyUid: null });
      SFX.turnStartPlayer();

      const result = isCombatOver(combat);
      if (result) {
        setTimeout(() => handleCombatEnd(result, get, set), ANIM.postCombatEndMs);
      }
    })();
  },

  usePotion: (index, targetUid) => {
    const state = get();
    if (!state.combat) return;
    const potion = state.player.potions[index];
    if (!potion) return;

    // 需要指定目标的药水必须有合法目标
    if (potion.effect.targetable === 'enemy') {
      const valid = !!targetUid && state.combat.enemies.some(e => e.uid === targetUid && !e.isDead);
      if (!valid) return;
    }

    // 全部交给引擎统一结算：
    // 格挡走 calcPlayerBlock（吃敏捷/沉重）、伤害走 dealDamageToEnemy（吃格挡/易伤/无形）、
    // debuff 走 tryArtifact（吃工件），42 种药水的 custom 机制也在那里实现
    const outcome = applyPotionToCombat(state.combat, potion, targetUid, state.rng);
    let combat = outcome.combat;

    // 自动触发的药水（瓶中仙子）：**不能手动饮用** —— 不消耗、无效果，
    // 只在战斗日志里说明原因（原版规则：濒死时才自动生效）。
    // 仍然走一遍引擎结算，这样它的 custom 分支保持可达、不会被当成死代码。
    if (potion.auto) {
      set({ combat: outcome.combat });
      return;
    }

    // 消耗药水
    let player = {
      ...state.player,
      potions: state.player.potions.filter((_, i) => i !== index),
    };
    // 同步引擎侧的药水快照（瓶中仙子的濒死判定要读它）
    combat = { ...combat, potions: player.potions };

    // 果汁：最大生命 +N（同时补上这 N 点生命）
    if (outcome.maxHpGain > 0) {
      player = {
        ...player,
        maxHp: player.maxHp + outcome.maxHpGain,
        hp: player.hp + outcome.maxHpGain,
      };
      combat = {
        ...combat,
        playerMaxHp: combat.playerMaxHp + outcome.maxHpGain,
        playerHp: combat.playerHp + outcome.maxHpGain,
      };
    }

    // 熵变之酿：把空的药水槽填满随机药水
    if (outcome.refillPotionSlots) {
      const pool = POTIONS.filter(p => !p.character || p.character === player.character);
      const filled = [...player.potions];
      while (filled.length < player.potionSlots && pool.length > 0) {
        filled.push(state.rng.pick(pool));
      }
      player = { ...player, potions: filled };
    }

    // 使用药水相关的遗物（玩具扑翼机：回复 5 点生命）。
    // 以「战斗内的当前血量」为基准跑结算，只把遗物带来的恢复量同步回 combat 与 player，
    // 避免覆盖药水本身已经算进 combat.playerHp 的治疗。
    const relicBase: PlayerState = { ...player, hp: combat.playerHp };
    const potionRelicOut = dispatchMetaRelics(relicBase, 'on_potion_used');
    const relicHeal = Math.max(0, potionRelicOut.player.hp - combat.playerHp);
    if (relicHeal > 0) {
      combat = { ...combat, playerHp: combat.playerHp + relicHeal };
      player = { ...player, hp: player.hp + relicHeal };
    }

    combat = { ...combat, potions: player.potions };
    set({ combat, player });
    SFX.potion();

    // 烟雾弹：非 Boss 战斗可以直接脱离（不结算奖励）
    if (outcome.escaped) {
      const node = state.map.nodes.find(n => n.current);
      if (node?.type !== 'boss') {
        set({ phase: 'map', combat: null, actingEnemyUid: null, playerHitFlash: false });
        return;
      }
    }

    // 药水也可能造成击杀（伤害/中毒），必须检查战斗是否结束
    const result = isCombatOver(combat);
    if (result) {
      setTimeout(() => handleCombatEnd(result, get, set), ANIM.postCombatEndMs);
    }
  },

  discardPotion: (index) => {
    const state = get();
    const player = {
      ...state.player,
      potions: state.player.potions.filter((_, i) => i !== index),
    };
    // 同步引擎侧的药水快照
    set({
      player,
      combat: state.combat ? { ...state.combat, potions: player.potions } : null,
    });
  },

  // ============================================================
  // 选牌模式
  // ============================================================

  // ---- 遗物拾取时的选牌 ----

  toggleRelicPickupCard: (cardUid) => {
    const state = get();
    const p = state.pendingRelicPickup;
    if (!p) return;
    const selected = p.selected.includes(cardUid)
      ? p.selected.filter(u => u !== cardUid)
      : (p.selected.length >= p.count ? p.selected : [...p.selected, cardUid]);
    set({ pendingRelicPickup: { ...p, selected } });
  },

  confirmRelicPickup: () => {
    const state = get();
    const p = state.pendingRelicPickup;
    if (!p || p.selected.length !== p.count) return;
    const chosen = state.player.deck.filter(c => p.selected.includes(c.uid));
    let deck = state.player.deck;

    switch (p.mode) {
      case 'remove':
        deck = deck.filter(c => !p.selected.includes(c.uid));
        break;
      case 'upgrade':
        deck = deck.map(c => p.selected.includes(c.uid)
          ? { ...c, upgraded: true, upgradeCount: c.upgradeCount + 1 }
          : c);
        break;
      case 'duplicate':
        deck = [...deck, ...chosen.map(c => ({ ...c, uid: nextCardUid() }))];
        break;
      case 'transform_upgrade': {
        const pool = getCardsForCharacter(state.player.character)
          .filter(c => c.rarity !== 'basic' && c.rarity !== 'special');
        deck = deck.map(c => {
          if (!p.selected.includes(c.uid) || pool.length === 0) return c;
          // 转化：换成同角色的随机牌，并直接升级
          return { ...cardDefToInstance(state.rng.pick(pool)), upgraded: true, upgradeCount: 1 };
        });
        break;
      }
      default:
        break;
    }

    set({ player: { ...state.player, deck }, pendingRelicPickup: null });
    SFX.upgrade();
  },

  pickRelicAddCard: (index) => {
    const state = get();
    const p = state.pendingRelicPickup;
    if (!p || p.mode !== 'addCardChoice') return;
    const def = p.choices[index];
    if (!def) return;
    set({
      player: {
        ...state.player,
        deck: [...state.player.deck, maybeUpgradeOnAdd(cardDefToInstance(def), state.player.relics)],
      },
      pendingRelicPickup: null,
    });
    SFX.confirm();
  },

  toggleCardSelect: (cardUid) => {
    const state = get();
    if (!state.combat?.cardSelect) return;
    const sel = state.combat.cardSelect;
    const isSource = (sel as any).source === 'discard';
    const pile = isSource ? state.combat.discardPile : state.combat.hand;
    const card = pile.find(c => c.uid === cardUid);
    if (!card) return;

    let newSelected: string[];
    if (sel.selected.includes(cardUid)) {
      // 取消选中
      newSelected = sel.selected.filter(uid => uid !== cardUid);
    } else {
      // 选中（count < 0 表示任意数量，不设上限）
      if (sel.count >= 0 && sel.selected.length >= sel.count) return;
      newSelected = [...sel.selected, cardUid];
    }

    set({
      combat: {
        ...state.combat,
        cardSelect: { ...sel, selected: newSelected },
      },
    });
  },

  confirmCardSelect: () => {
    const state = get();
    if (!state.combat?.cardSelect) return;
    const sel = state.combat.cardSelect;
    if (sel.count >= 0 && sel.selected.length < sel.count) return; // 未选满

    const newCombat = resolveCardSelect(state.combat, state.rng);
    set({ combat: newCombat });

    const result = isCombatOver(newCombat);
    if (result) {
      setTimeout(() => handleCombatEnd(result, get, set), ANIM.postCombatEndMs);
    }
  },

  cancelCardSelect: () => {
    const state = get();
    if (!state.combat?.cardSelect) return;
    // 取消选牌：将 limbo 中的牌返回手牌，清除选牌状态
    const limboCards = state.combat.limboPile;
    set({
      combat: {
        ...state.combat,
        hand: [...state.combat.hand, ...limboCards],
        limboPile: [],
        cardSelect: null,
      },
    });
  },

  // ============================================================
  // 奖励
  // ============================================================

  chooseRewardCard: (card) => {
    const state = get();
    if (card) {
      // 奖励卡本身已是 CardInstance：保留它的 upgraded 标记（A12 的升级卡）与 uid
      const inst: CardInstance = { ...card, uid: card.uid || nextCardUid() };
      const player = {
        ...state.player,
        deck: [...state.player.deck, maybeUpgradeOnAdd(inst, state.player.relics)],
      };
      set({ player, pickedRewards: { ...state.pickedRewards, cardTaken: true } });
      SFX.confirm();
    } else {
      // 鸣碗：选择不拿牌，改为提升 2 点最大生命
      const bowl = hasRelic(state.player.relics, 'singing_bowl');
      const player = bowl
        ? { ...state.player, maxHp: state.player.maxHp + 2, hp: state.player.hp + 2 }
        : state.player;
      set({ player, pickedRewards: { ...state.pickedRewards, cardTaken: true } });
      SFX.cancel();
    }

    // 检查是否所有奖励都已处理
    checkAllRewardsPicked(get, set);
  },

  takeRelic: () => {
    const state = get();
    if (state.rewardRelic) {
      const granted = grantRelic(state.player, state.rewardRelic);
      const settled = settleRelicPickups(granted.player, granted.requests, state.rng, state.rewardRelic.name);
      set({
        player: settled.player,
        rewardRelic: null,
        pendingRelicPickup: settled.pickup,
        pickedRewards: { ...state.pickedRewards, relicTaken: true },
      });
      SFX.relic();
    }
    checkAllRewardsPicked(get, set);
  },

  takeGold: () => {
    const state = get();
    const player = {
      ...state.player,
      gold: state.player.gold + state.rewardGold,
    };
    set({ player, rewardGold: 0, pickedRewards: { ...state.pickedRewards, goldTaken: true } });
    SFX.coin();
    checkAllRewardsPicked(get, set);
  },

  takePotion: () => {
    const state = get();
    if (state.rewardPotion && state.player.potions.length < state.player.potionSlots) {
      const player = {
        ...state.player,
        potions: [...state.player.potions, state.rewardPotion],
      };
      set({ player, rewardPotion: null, pickedRewards: { ...state.pickedRewards, potionTaken: true } });
      SFX.potion();
    }
    checkAllRewardsPicked(get, set);
  },

  pickPotionCard: (index) => {
    const state = get();
    if (!state.combat?.potionChoices) return;
    const combat = resolvePotionChoice(state.combat, index);
    set({ combat });
    SFX.confirm();
  },

  // ============================================================
  // 休息
  // ============================================================

  restHeal: () => {
    const state = get();
    // 华丽枕头：篝火休息时额外回复 15 点生命（hpPerRest 字段原先全项目无人消费）
    const flags = computeRelicFlags(state.player.relics);
    // 咖啡滴壶：无法休息（noRest 此前算出来但全项目无人消费）
    if (flags.noRest) return;
    const heal = Math.floor(state.player.maxHp * 0.3) + flags.restHealBonus;
    const player = {
      ...state.player,
      hp: Math.min(state.player.maxHp, state.player.hp + heal),
    };
    set({ player, phase: 'map' });
    SFX.heal();
  },

  restUpgrade: (cardUid) => {
    const state = get();
    // 聚变锤：无法锻造（noSmith 此前同样无人消费）
    if (computeRelicFlags(state.player.relics).noSmith) return;
    const player = {
      ...state.player,
      deck: state.player.deck.map(c =>
        c.uid === cardUid ? { ...c, upgraded: true, upgradeCount: c.upgradeCount + 1 } : c
      ),
    };
    set({ player, phase: 'map', restCardChoices: [] });
    SFX.upgrade();
  },

  // ---- 篝火额外动作（由遗物解锁，每次篝火只能选一个） ----

  restDreamCatcher: () => {
    const state = get();
    if (computeRelicFlags(state.player.relics).noRest) return;
    if (!hasRelic(state.player.relics, 'dream_catcher')) return;
    // 三选一，加入牌组
    const choices = generateCardRewards(state.player.character, state.rng, state.ascension, { act: state.act });
    set({ restCardChoices: choices });
  },

  restPickDreamCard: (index) => {
    const state = get();
    const card = state.restCardChoices[index];
    if (!card) return;
    set({
      player: {
        ...state.player,
        deck: [...state.player.deck, maybeUpgradeOnAdd(cardDefToInstance(card), state.player.relics)],
      },
      restCardChoices: [],
      phase: 'map',
    });
    SFX.confirm();
  },

  restGirya: () => {
    const state = get();
    if (computeRelicFlags(state.player.relics).noRest) return;
    if (!hasRelic(state.player.relics, 'girya')) return;
    const lifted = getRelicCounter(state.player.relics, 'girya');
    if (lifted >= 3) return;
    set({
      player: { ...state.player, relics: setRelicCounter(state.player.relics, 'girya', lifted + 1) },
      restCardChoices: [],
      phase: 'map',
    });
    SFX.upgrade();
  },

  restMeditate: (cardUid) => {
    const state = get();
    if (computeRelicFlags(state.player.relics).noRest) return;
    if (!hasRelic(state.player.relics, 'peace_pipe')) return;
    // 不能把牌组删空，否则战斗无法抽牌
    if (state.player.deck.length <= 1) return;
    set({
      player: { ...state.player, deck: state.player.deck.filter(c => c.uid !== cardUid) },
      restCardChoices: [],
      phase: 'map',
    });
    SFX.confirm();
  },

  restDig: () => {
    const state = get();
    if (computeRelicFlags(state.player.relics).noRest) return;
    if (!hasRelic(state.player.relics, 'shovel')) return;
    const pool = RELICS.filter(r => !state.player.relics.some(pr => pr.id === r.id));
    if (pool.length === 0) {
      set({ phase: 'map', restCardChoices: [] });
      return;
    }
    const digRelic = state.rng.pick(pool);
    const granted = grantRelic(state.player, digRelic);
    const settled = settleRelicPickups(granted.player, granted.requests, state.rng, digRelic.name);
    set({
      player: settled.player,
      restCardChoices: [],
      pendingRelicPickup: settled.pickup,
      phase: 'map',
    });
    SFX.relic();
  },

  // ============================================================
  // 商店
  // ============================================================

  buyCard: (index) => {
    const state = get();
    if (!state.shopState) return;
    const price = state.shopState.cardPrices[index];
    if (state.player.gold < price) return;

    const card = state.shopState.cards[index];
    const shopState = {
      ...state.shopState,
      cards: state.shopState.cards.map((c, i) => i === index ? null as any : c),
    };
    const player = {
      ...state.player,
      gold: state.player.gold - price,
      deck: [...state.player.deck, maybeUpgradeOnAdd(cardDefToInstance(card), state.player.relics)],
    };
    set({ player, shopState });
    SFX.purchase();
  },

  buyRelic: (index) => {
    const state = get();
    if (!state.shopState) return;
    const price = state.shopState.relicPrices[index];
    if (state.player.gold < price) return;

    const relic = state.shopState.relics[index];
    const shopState = {
      ...state.shopState,
      relics: state.shopState.relics.filter((_, i) => i !== index),
      relicPrices: state.shopState.relicPrices.filter((_, i) => i !== index),
    };
    const granted = grantRelic({ ...state.player, gold: state.player.gold - price }, relic);
    const settled = settleRelicPickups(granted.player, granted.requests, state.rng, relic.name);
    set({ player: settled.player, shopState, pendingRelicPickup: settled.pickup });
    SFX.purchase();
  },

  buyPotion: (index) => {
    const state = get();
    if (!state.shopState) return;
    if (state.player.potions.length >= state.player.potionSlots) return;
    const price = state.shopState.potionPrices[index];
    if (state.player.gold < price) return;

    const potion = state.shopState.potions[index];
    const shopState = {
      ...state.shopState,
      potions: state.shopState.potions.filter((_, i) => i !== index),
      potionPrices: state.shopState.potionPrices.filter((_, i) => i !== index),
    };
    const player = {
      ...state.player,
      gold: state.player.gold - price,
      potions: [...state.player.potions, potion],
    };
    set({ player, shopState });
    SFX.purchase();
  },

  removeCardAtShop: (cardUid) => {
    const state = get();
    if (!state.shopState || state.shopState.removeCardUsed) return;
    if (state.player.gold < state.shopState.removeCardPrice) return;
    // 防止删卡后牌组为空（至少保留 1 张，避免战斗无法抽牌）
    if (state.player.deck.length <= 1) return;

    const target = state.player.deck.find(c => c.uid === cardUid);
    if (!target || !isRemovable(target)) return;

    const shopState = {
      ...state.shopState,
      removeCardUsed: true,
    };
    let player: PlayerState = {
      ...state.player,
      gold: state.player.gold - state.shopState.removeCardPrice,
      deck: state.player.deck.filter(c => c.uid !== cardUid),
    };
    player = applyRemovePenalty(player, target);
    set({ player, shopState });
    SFX.purchase();
  },

  leaveShop: () => {
    set({ phase: 'map', shopState: null });
  },

  // ============================================================
  // 事件
  // ============================================================

  chooseEventChoice: (choiceIndex) => {
    const state = get();
    if (!state.currentEvent) return;
    const choice = state.currentEvent.choices[choiceIndex];
    if (!choice) return;
    if (!meetsEventRequirement(choice, state.player)) return;

    // A15：负面数值加重（A0 时是恒等函数）
    const outcome = scaleEventPenalty(choice.outcome, state.ascension);
    const log: string[] = [];
    const outcomeOut = applyEventOutcome(outcome, state.player, state.rng, log);
    const relicOut = settleRelicPickups(
      outcomeOut.player, outcomeOut.requests, state.rng,
      state.currentEvent.name
    );
    const player = relicOut.player;
    const pendingRelicPickup = relicOut.pickup;

    // 需要玩家指定卡牌的事件（移除 N 张 / 指定升级）→ 进入选牌流程
    const spec = eventCardSelectSpec(outcome);
    if (spec) {
      if (player.deck.length - spec.count < 1) {
        log.push('牌组数量不足，未执行该操作');
      } else {
        const select: EventSelectState = {
          mode: spec.mode,
          count: spec.count,
          selected: [],
          prompt: spec.prompt,
          resultText: outcome.description,
        };
        set({ player, eventSelect: select, pendingRelicPickup });
        SFX.confirm();
        return;
      }
    }

    // 事件可能直接进入战斗
    if (outcome.enterCombat) {
      const def = outcome.combatEnemy
        ? getEnemy(outcome.combatEnemy)
        : state.rng.pick(getEnemiesForAct(state.act, 'monster'));
      if (def) {
        const enemies = [createEnemy(def, state.ascension, state.rng)];
        const combat = initCombat(player, enemies, state.rng, state.ascension);
        set({
          player,
          combat,
          phase: 'combat',
          currentEvent: null,
          eventSelect: null,
          eventResult: null,
          pendingRelicPickup,
        });
        SFX.event();
        return;
      }
      log.push('事件本应触发战斗，但敌人数据缺失');
    }

    set({
      player,
      currentEvent: null,
      eventSelect: null,
      eventResult: { title: state.currentEvent.name, text: outcome.description, changes: log },
      pendingRelicPickup,
    });
    SFX.confirm();
  },

  // 关闭事件结果面板，回到地图
  closeEventResult: () => {
    set({ phase: 'map', currentEvent: null, eventSelect: null, eventResult: null });
  },

  // 事件选牌：点选 / 取消选中
  toggleEventCardSelect: (cardUid) => {
    const state = get();
    const sel = state.eventSelect;
    if (!sel) return;
    if (sel.selected.includes(cardUid)) {
      set({ eventSelect: { ...sel, selected: sel.selected.filter(uid => uid !== cardUid) } });
      return;
    }
    if (sel.selected.length >= sel.count) return;
    set({ eventSelect: { ...sel, selected: [...sel.selected, cardUid] } });
  },

  // 事件选牌：选满后确认
  confirmEventCardSelect: () => {
    const state = get();
    const sel = state.eventSelect;
    if (!sel || sel.selected.length < sel.count) return;
    if (sel.mode === 'remove' && state.player.deck.length - sel.count < 1) return;

    const log: string[] = [];
    let deck = state.player.deck;
    let playerAfter: PlayerState = { ...state.player, deck };

    if (sel.mode === 'remove') {
      const selectedCards = deck.filter(c => sel.selected.includes(c.uid));
      const blockedNames = selectedCards.filter(c => !isRemovable(c)).map(c => c.name);
      const removed = selectedCards.filter(c => isRemovable(c));
      deck = deck.filter(c => !removed.some(r => r.uid === c.uid));
      playerAfter = { ...state.player, deck };
      for (const r of removed) playerAfter = applyRemovePenalty(playerAfter, r);
      if (removed.length > 0) log.push(`移除了 ${removed.map(c => c.name).join('、')}`);
      if (blockedNames.length > 0) log.push(`${blockedNames.join('、')} 不可移除`);
    } else {
      const names = deck.filter(c => sel.selected.includes(c.uid)).map(c => c.name);
      deck = deck.map(c => sel.selected.includes(c.uid)
        ? { ...c, upgraded: true, upgradeCount: c.upgradeCount + 1 }
        : c);
      playerAfter = { ...state.player, deck };
      log.push(`升级了 ${names.join('、')}`);
    }

    set({
      player: playerAfter,
      currentEvent: null,
      eventSelect: null,
      eventResult: {
        title: state.currentEvent?.name ?? '事件',
        text: sel.resultText,
        changes: log,
      },
    });
    SFX.upgrade();
  },

  // 事件选牌：清空当前选择
  cancelEventCardSelect: () => {
    const state = get();
    if (!state.eventSelect) return;
    set({ eventSelect: { ...state.eventSelect, selected: [] } });
  },

  skipEvent: () => {
    set({ phase: 'map', currentEvent: null, eventSelect: null, eventResult: null });
  },
}));

// ============================================================
// 战斗结束处理
// ============================================================

function handleCombatEnd(
  result: 'victory' | 'defeat',
  get: () => GameStore,
  set: (partial: Partial<GameStore>) => void
) {
  const state = get();
  if (result === 'defeat') {
    const meta = { ...state.meta, totalDeaths: state.meta.totalDeaths + 1 };
    saveMeta(meta);
    set({ phase: 'defeat', meta });
    SFX.defeat();
    return;
  }

  // 胜利
  const currentNode = state.map.nodes.find(n => n.current);
  const isBoss = currentNode?.type === 'boss';
  const isElite = currentNode?.type === 'elite';

  // 同步玩家 HP
  let player = { ...state.player };
  if (state.combat) {
    player.hp = state.combat.playerHp;
    // 被小偷类敌人带走、且没能夺回的金币（敌人在战斗中死亡会自动从 goldStolen 里扣除）
    if (state.combat.goldStolen > 0) {
      player.gold = Math.max(0, player.gold - state.combat.goldStolen);
    }
  }

  // 应用战斗结束遗物（如 Burning Blood）与「自我修复」类 buff
  player = applyCombatEndRelics(player, 'victory', state.combat);

  // 每场战斗结束后回复 10% 最大生命（降低难度）
  const healAmount = Math.floor(player.maxHp * 0.1);
  player.hp = Math.min(player.maxHp, player.hp + healAmount);

  // A5：Boss 战后额外恢复缺失生命（A0–A4 为 100%，A5+ 降为 75%）
  if (isBoss) {
    player.hp = bossVictoryHeal(player.hp, player.maxHp, state.ascension);
  }

  // 金币奖励（A2/A3/A13 分别削减普通/精英/Boss 的金币掉落 25%）
  const goldReward = computeCombatGold(
    state.rng.int(10, 25),
    isBoss ? 'boss' : isElite ? 'elite' : 'monster',
    state.ascension,
  );
  player.gold += goldReward;

  // 卡牌奖励
  const rewardCards = generateCardRewards(state.player.character, state.rng, state.ascension, {
    prismatic: hasRelic(state.player.relics, 'prismatic_shard'),
    act: state.act,
  });

  // 遗物奖励（精英/Boss）
  let rewardRelic: RelicDef | null = null;
  if (isElite || isBoss) {
    const rarityPool: RelicRarity[] = isBoss
      ? ['boss']
      : ['common', 'uncommon', 'rare'];
    const available = RELICS.filter(r =>
      rarityPool.includes(r.rarity) &&
      !state.player.relics.some(pr => pr.id === r.id)
    );
    if (available.length > 0) {
      rewardRelic = state.rng.pick(available);
    }
  }

  // 药水奖励（40% 概率）
  let rewardPotion: PotionDef | null = null;
  if (state.rng.chance(0.4)) {
    const pool = POTIONS.filter(p => !p.character || p.character === state.player.character);
    if (pool.length > 0) {
      rewardPotion = state.rng.pick(pool);
    }
  }

  // 分数
  const scoreGain = isBoss ? 500 : isElite ? 200 : 50;

  set({
    player,
    combat: null,
    phase: 'reward',
    rewardCards,
    rewardRelic,
    rewardGold: goldReward,
    rewardPotion,
    actingEnemyUid: null,
    playerHitFlash: false,
    score: state.score + scoreGain,
    pickedRewards: {
      cardTaken: false,
      relicTaken: false,
      potionTaken: false,
      goldTaken: false,
      removedCard: false,
    },
    lastCombatResult: 'victory',
    lastCombatStats: state.combat ? {
      turns: state.combat.turn,
      damageDealt: state.combat.damageDealtThisCombat,
      damageTaken: state.combat.damageTakenThisCombat,
    } : null,
  });
  // 战斗胜利音效
  SFX.victory();
}

function checkAllRewardsPicked(
  get: () => GameStore,
  set: (partial: Partial<GameStore>) => void
) {
  const state = get();
  const { pickedRewards, rewardRelic, rewardGold, rewardPotion } = state;

  const allDone =
    pickedRewards.cardTaken &&
    (!rewardRelic || pickedRewards.relicTaken) &&
    (rewardGold === 0 || pickedRewards.goldTaken) &&
    (!rewardPotion || pickedRewards.potionTaken || state.player.potions.length >= state.player.potionSlots);

  if (allDone) {
    // 检查是否 Boss 战后进入下一幕
    const currentNode = state.map.nodes.find(n => n.current);
    if (currentNode?.type === 'boss') {
      set({ phase: 'boss_victory' });
    } else {
      set({ phase: 'map' });
    }
  }
}

// RelicRarity 已在上方从 './types' 导入

// ============================================================
// 事件结算辅助
// ============================================================

// 移除一张牌时的通用善后
// · 不可移除的牌（登顶者的灾厄 / 钟之诅咒）不允许被移除
// · 寄生虫被移除时失去最大生命
function isRemovable(card: CardInstance): boolean {
  return card.effects?.custom !== 'unremovable';
}

function applyRemovePenalty(player: PlayerState, card: CardInstance): PlayerState {
  if (card.effects?.custom === 'parasite') {
    const loss = card.effects.maxHpLoss ?? 3;
    const maxHp = Math.max(1, player.maxHp - loss);
    return { ...player, maxHp, hp: Math.min(player.hp, maxHp) };
  }
  return player;
}

/**
 * 蛋类遗物（熔岩之蛋/剧毒之蛋/冰冻之蛋）：往牌组加牌时按牌类型自动升级。
 * 所有「往牌组加牌」的入口都应走这里。
 */
function maybeUpgradeOnAdd(card: CardInstance, relics: RelicInstance[]): CardInstance {
  const f = computeRelicFlags(relics);
  const hit = (card.type === 'attack' && f.upgradeAttackOnAdd)
    || (card.type === 'skill' && f.upgradeSkillOnAdd)
    || (card.type === 'power' && f.upgradePowerOnAdd);
  if (!hit || card.upgraded) return card;
  return { ...card, upgraded: true, upgradeCount: card.upgradeCount + 1 };
}

// 选项前置条件（金币 / 生命 / 特定遗物）
function meetsEventRequirement(choice: EventChoice, player: PlayerState): boolean {
  const req = choice.requires;
  if (!req) return true;
  if (req.gold && player.gold < req.gold) return false;
  if (req.hp && player.hp < req.hp) return false;
  if (req.relic && !player.relics.some(r => r.id === req.relic)) return false;
  return true;
}

// 该 outcome 是否需要玩家指定卡牌（需要则进入选牌流程）
function eventCardSelectSpec(outcome: EventOutcome): { mode: 'remove' | 'upgrade'; count: number; prompt: string } | null {
  if (outcome.upgradeChosenCard) {
    return { mode: 'upgrade', count: 1, prompt: '选择一张牌升级' };
  }
  const removeCount = outcome.removeCard ? 1 : (outcome.removeCards ?? 0);
  if (removeCount > 0) {
    return { mode: 'remove', count: removeCount, prompt: `选择 ${removeCount} 张牌移除` };
  }
  return null;
}

// 应用事件的「不需要选牌」的部分
// 原先只有 9 个字段生效，addCard/transformCard/addRelic/addPotion/becomeStatus/
// damageEquipment/enterCombat 等全部被静默丢弃
function applyEventOutcome(
  outcome: EventOutcome,
  playerIn: PlayerState,
  rng: RNG,
  log: string[]
): { player: PlayerState; requests: MetaRelicRequest[] } {
  let player: PlayerState = {
    ...playerIn,
    deck: [...playerIn.deck],
    relics: [...playerIn.relics],
    potions: [...playerIn.potions],
  };
  // 事件给的遗物若带「拾取时」效果，收集起来交给调用方兑现
  const relicRequests: MetaRelicRequest[] = [];

  // ---- 生命 / 资源 ----
  if (outcome.hpChange) {
    player.hp = Math.max(1, Math.min(player.maxHp, player.hp + outcome.hpChange));
    log.push(`生命 ${outcome.hpChange > 0 ? '+' : ''}${outcome.hpChange}`);
  }
  if (outcome.hpChangePercent) {
    const amount = Math.floor(player.maxHp * outcome.hpChangePercent / 100);
    player.hp = Math.max(1, Math.min(player.maxHp, player.hp + amount));
    log.push(amount >= 0 ? `回复 ${amount} 生命` : `失去 ${-amount} 生命`);
  }
  if (outcome.maxHpChange) {
    player.maxHp = Math.max(1, player.maxHp + outcome.maxHpChange);
    player.hp = Math.min(player.hp, player.maxHp);
    log.push(`最大生命 ${outcome.maxHpChange > 0 ? '+' : ''}${outcome.maxHpChange}`);
  }
  if (outcome.goldChange) {
    player.gold = Math.max(0, player.gold + outcome.goldChange);
    log.push(`金币 ${outcome.goldChange > 0 ? '+' : ''}${outcome.goldChange}`);
  }

  // ---- 卡牌 ----
  if (outcome.addCard) {
    const def = getCard(outcome.addCard);
    if (def) {
      player.deck = [...player.deck, cardDefToInstance(def)];
      log.push(`获得 ${def.name}`);
    } else {
      log.push(`[数据缺失] 卡牌 ${outcome.addCard} 不存在`);
    }
  }
  if (outcome.addRandomCard) {
    const pool = getCardsForCharacter(player.character).filter(c => c.rarity !== 'basic' && c.rarity !== 'special');
    if (pool.length > 0) {
      const def = rng.pick(pool);
      player.deck = [...player.deck, cardDefToInstance(def)];
      log.push(`获得 ${def.name}`);
    }
  }
  if (outcome.becomeCurse) {
    const def = getCard(outcome.becomeCurse);
    if (def) {
      player.deck = [...player.deck, cardDefToInstance(def)];
      log.push(`获得诅咒：${def.name}`);
    } else {
      log.push(`[数据缺失] 诅咒牌 ${outcome.becomeCurse} 不存在`);
    }
  }
  if (outcome.becomeStatus) {
    const def = getCard(outcome.becomeStatus);
    if (def) {
      player.deck = [...player.deck, cardDefToInstance(def)];
      log.push(`获得状态牌：${def.name}`);
    } else {
      log.push(`[数据缺失] 状态牌 ${outcome.becomeStatus} 不存在`);
    }
  }
  if (outcome.upgradeRandomCard) {
    const upgradable = player.deck.filter(c => !c.upgraded);
    if (upgradable.length > 0) {
      const target = rng.pick(upgradable);
      player.deck = player.deck.map(c =>
        c.uid === target.uid ? { ...c, upgraded: true, upgradeCount: c.upgradeCount + 1 } : c
      );
      log.push(`升级了 ${target.name}`);
    } else {
      log.push('没有可升级的牌');
    }
  }
  if (outcome.transformCard) {
    // 转化：把一张随机牌换成同角色、同稀有度的另一张牌
    const candidates = player.deck.filter(c => c.rarity !== 'special');
    if (candidates.length > 0) {
      const target = rng.pick(candidates);
      const pool = getCardsForCharacter(player.character).filter(c => c.rarity === target.rarity && c.id !== target.id);
      if (pool.length > 0) {
        const replacement = rng.pick(pool);
        player.deck = player.deck.map(c => (c.uid === target.uid ? cardDefToInstance(replacement) : c));
        log.push(`${target.name} 转化为 ${replacement.name}`);
      } else {
        log.push('没有可转化的目标卡牌');
      }
    }
  }

  // ---- 遗物 ----
  if (outcome.addRelic) {
    const def = getRelic(outcome.addRelic);
    if (def) {
      const g = grantRelic(player, def);
      player = g.player;
      relicRequests.push(...g.requests);
      log.push(`获得遗物：${def.name}`);
    } else {
      log.push(`[数据缺失] 遗物 ${outcome.addRelic} 不存在`);
    }
  }
  if (outcome.addRandomRelic) {
    const available = RELICS.filter(r => !player.relics.some(pr => pr.id === r.id));
    if (available.length > 0) {
      const def = rng.pick(available);
      const g = grantRelic(player, def);
      player = g.player;
      relicRequests.push(...g.requests);
      log.push(`获得遗物：${def.name}`);
    }
  }
  if (outcome.damageEquipment) {
    // 原版部分事件会破坏装备：这里实现为随机失去一件非初始遗物
    const candidates = player.relics.filter(r => r.rarity !== 'starter');
    if (candidates.length > 0) {
      const lost = rng.pick(candidates);
      player.relics = player.relics.filter(r => r.id !== lost.id);
      log.push(`失去了遗物：${lost.name}`);
    } else {
      log.push('没有可失去的遗物');
    }
  }

  // ---- 药水 ----
  if (outcome.addPotion) {
    const def = getPotion(outcome.addPotion);
    if (def && player.potions.length < player.potionSlots) {
      player.potions = [...player.potions, def];
      log.push(`获得药水：${def.name}`);
    } else if (!def) {
      log.push(`[数据缺失] 药水 ${outcome.addPotion} 不存在`);
    }
  }
  if (outcome.addRandomPotion || outcome.obtainPotion) {
    if (player.potions.length < player.potionSlots) {
      const pool = POTIONS.filter(p => !p.character || p.character === player.character);
      if (pool.length > 0) {
        const def = rng.pick(pool);
        player.potions = [...player.potions, def];
        log.push(`获得药水：${def.name}`);
      }
    } else {
      log.push('药水槽已满');
    }
  }

  // ---- 自定义机制 ----
  if (outcome.custom) {
    log.push(`[未实现] 事件机制「${outcome.custom}」`);
  }

  return { player, requests: relicRequests };
}

// ============================================================
// 跑局存档的自动落盘
// ============================================================
// 挂订阅而不是在 20 个 action 里逐个插 saveRunSnapshot()：
//  · 阶段切换（进战斗/进商店/结算奖励…）立即落盘
//  · 同阶段内的连续变化（每打一张牌）做 400ms 节流，避免高频 JSON.stringify
let runSaveTimer: ReturnType<typeof setTimeout> | null = null;

useGame.subscribe((state, prev) => {
  // 瓶中仙子：引擎在「这一击会致死」时自动消耗（damage.ts），
  // 玩家身上那份在这里统一扣掉（挂在订阅上，避免在 10 处战斗回调里逐个同步）。
  if (state.combat?.autoPotionUsed
    && prev?.combat?.autoPotionUsed !== state.combat.autoPotionUsed) {
    const used = state.combat.autoPotionUsed;
    const idx = state.player.potions.findIndex(p => p?.id === used);
    const potions = idx >= 0
      ? state.player.potions.filter((_, i) => i !== idx)
      : state.player.potions;
    queueMicrotask(() => useGame.setState({
      player: { ...state.player, potions },
      combat: state.combat
        ? { ...state.combat, autoPotionUsed: null, potions }
        : null,
    }));
  }

  // 蠕动团「寄生」：引擎把「永久加入牌组」的卡记在 combat.pendingDeckAdds，
  // 在这里统一写进 player.deck 后清空（与瓶中仙子同一套交接模式，避免在战斗回调里逐个同步）。
  const pendingAdds = state.combat?.pendingDeckAdds;
  if (pendingAdds && pendingAdds.length > 0) {
    const deck = [...state.player.deck];
    for (const cardId of pendingAdds) {
      const def = getCard(cardId);
      if (!def) continue;
      deck.push({
        ...def,
        uid: nextCardUid(),
        upgraded: false,
        upgradeCount: 0,
      });
    }
    queueMicrotask(() => useGame.setState({
      player: { ...state.player, deck },
      combat: state.combat ? { ...state.combat, pendingDeckAdds: [] } : null,
    }));
  }

  if (isRunOver(state.phase)) {
    if (prev && !isRunOver(prev.phase)) {
      clearRunSnapshot();
      if (state.hasSavedRun || state.savedRunSummary) {
        queueMicrotask(() => useGame.setState({ hasSavedRun: false, savedRunSummary: null }));
      }
    }
    return;
  }

  if (prev && state.phase !== prev.phase) {
    if (runSaveTimer) { clearTimeout(runSaveTimer); runSaveTimer = null; }
    saveRunSnapshot(state);
    if (!state.hasSavedRun) {
      queueMicrotask(() => useGame.setState({
        hasSavedRun: true, savedRunSummary: getSavedRunSummary(),
      }));
    }
    return;
  }

  if (runSaveTimer) return;
  runSaveTimer = setTimeout(() => {
    runSaveTimer = null;
    const s = useGame.getState();
    if (!isRunOver(s.phase)) saveRunSnapshot(s);
  }, ANIM.runSaveThrottleMs);
});
