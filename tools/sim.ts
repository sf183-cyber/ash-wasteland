// ============================================================
// 无头试玩验证器 — 直接在 Node 里驱动 src/engine 与 src/store
// 运行：node tools/run-sim.mjs sim.ts
// 覆盖：数据完整性 / 伤害公式 / 全卡牌可打出 / 自动对战终止性 /
//       敌人 AI 行为 / 地图连通性 / store 层药水结算 / 事件结算字段覆盖
// ============================================================
// 必须最先导入：给 Node 补 localStorage，否则存档读写会静默降级、断言变空操作
import './sim-env';
import { ACT_ONE_REGIONS, CONTRACT_REWARD, ORIGINAL_ACT_ONE_ENEMIES } from '../src/data/actOne';
import { CARD_ART_FILES, CARD_PAINTINGS, getCardArtwork } from '../src/data/cardArt';
import { existsSync } from 'node:fs';
import type {
  CardInstance, CombatState, PlayerState, RelicInstance, EnemyInstance, GameEvent, PotionDef,
} from '../src/types';
import { RNG, seedFromLabel } from '../src/rng';
import { ALL_CARDS, getCard } from '../src/data/cards/index';
import { RELICS, getRelic } from '../src/data/relics';
import { POTIONS } from '../src/data/potions';
import { EVENTS } from '../src/data/events';
import { ENEMIES, getEnemiesForAct, getEnemy } from '../src/data/enemies';
import { ENCOUNTERS, encounterEnemyIds } from '../src/data/encounters';
import {
  SPRITE_BOX, SPRITE_IDS, SHEET_SIZE, getSprite, SHEET_FILE,
} from '../src/data/sprites';
import { CHARACTERS, getCharacter } from '../src/data/characters';
import {
  generateMap, getAvailableNodes, canVisitNode, MAP_DIMENSIONS, rowToFloor,
} from '../src/engine/mapgen';
import { initCombat, endTurn, isCombatOver, createEnemy, applyBuff, canPlayCard, getCardCost, playCard, nextCardUid, executeOneEnemyAction, resolveCardSelect, channelOrb, triggerOrbPassives } from '../src/engine/combat/index';
import { calcPlayerAttackDamage, calcPlayerBlock, calcEnemyAttackDamage, dealDamageToPlayer, dealDamageToEnemy, enemyHitText } from '../src/engine/combat/damage';
import { tickEnemyBuffsTurnStart, getBuff } from '../src/engine/combat/buffs';
import {
  pickNextMove, setIntentFromNextMove, executeEnemyTurn, resolveAttackReactions,
  GREMLIN_KINDS, GREMLIN_MAX_ON_FIELD, TIME_WARP_TRIGGER, TIME_WARP_STRENGTH,
  LIFE_LINK_REVIVE_TURNS, sweepDeadEnemies,
} from '../src/engine/combat/enemies';
import { finishEnemyTurn, prepareEnemyTurn } from '../src/engine/combat/state';
import { generateEncounter } from '../src/engine/combat/encounter';
import type { Encounter, EncounterSlot } from '../src/data/encounters';
import { getAscensionMods, scaleEventPenalty } from '../src/engine/ascension';
import { ANIM, SHAKE_HEAVY_DAMAGE } from '../src/constants/anim';
import {
  applyRelicOnAcquire, computeRelicFlags, getUnimplementedRelics,
  hasRelic, getRelicCounter,
} from '../src/engine/relics';
import { useGame, spawnEnemies, spawnEnemiesWithMeta, generateCardRewards, computeCombatGold, bossVictoryHeal, generateShop } from '../src/store';

// ------------------------------------------------------------
// 记账
// ------------------------------------------------------------
type Level = 'FAIL' | 'WARN' | 'INFO';
const findings: { level: Level; area: string; msg: string }[] = [];
const record = (level: Level, area: string, msg: string) => findings.push({ level, area, msg });
const fail = (a: string, m: string) => record('FAIL', a, m);
const warn = (a: string, m: string) => record('WARN', a, m);

let checks = 0;
function eq(area: string, label: string, actual: unknown, expected: unknown) {
  checks++;
  if (actual !== expected) fail(area, `${label}: 期望 ${expected}，实际 ${actual}`);
}

/**
 * 轮询等待某个条件成立。
 * 引擎里「战斗结束 → 切结算界面」与「状态变化 → 落盘」都走 setTimeout（见 constants/anim），
 * 用固定 sleep 等它，在机器繁忙时会偶发失败（实测 1/26 次）。这里改成轮询 + 超时。
 */
async function waitUntil(desc: string, pred: () => boolean, timeoutMs = 5000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (pred()) return true;
    await new Promise(r => setTimeout(r, 25));
  }
  fail('异步等待', `等待「${desc}」超时（${timeoutMs}ms）`);
  return false;
}

function makePlayer(charId: any, deckIds?: string[]): PlayerState {
  const ch = getCharacter(charId);
  const ids = deckIds ?? ch.startDeck;
  const deck: CardInstance[] = ids
    .map(id => getCard(id))
    .filter((d): d is NonNullable<typeof d> => !!d)
    .map(d => ({ ...d, uid: nextCardUid(), upgraded: false, upgradeCount: 0 }));
  const sr = getRelic(ch.startRelic);
  const relics: RelicInstance[] = sr ? [{ ...sr, counter: 0, enabled: true }] : [];
  return {
    character: charId, hp: ch.maxHp, maxHp: ch.maxHp, gold: ch.startGold,
    deck, relics, potions: [], potionSlots: 3,
  };
}

function simpleEnemy(rng: RNG, tier: 'monster' | 'elite' | 'boss' = 'monster', idx = 0): EnemyInstance {
  const pool = getEnemiesForAct(1, tier);
  const def = pool[idx % pool.length];
  return createEnemy(def, 0, rng);
}

function fingerprint(c: CombatState): string {
  return JSON.stringify({
    h: c.hand.length, d: c.drawPile.length, di: c.discardPile.length, ex: c.exhaustPile.length,
    hp: c.playerHp, bl: c.playerBlock, en: c.energy,
    pb: c.playerBuffs.map(b => `${b.id}:${b.amount}`).sort(),
    eh: c.enemies.map(e => `${e.def.id}/${e.currentHp}/${e.block}/${e.buffs.map(b => b.id + b.amount).join(',')}`),
    orbs: c.orbs.map(o => o.type), maxOrbs: c.maxOrbs, st: c.stance, sel: c.cardSelect ? c.cardSelect.reason : null,
    // 炼金等卡牌会写 potionGrants（由 store 兑现成药水），必须纳入指纹
    pg: c.potionGrants,
    // 「攻击/技能/能力/无色药水」的三选一候选（选完才加入手牌，中间态也要看得见）
    pc: c.potionChoices ? c.potionChoices.map(x => x.id).join(',') : null,
    autoPot: c.autoPotionUsed,
    // 蠕动团的「寄生」把卡加进待加入队列（由 store 落盘到牌组），必须纳入指纹
    pda: c.pendingDeckAdds,
    // 手牌要带上费用覆盖（疯狂/启蒙/预先考虑 都是改费用，不带就看不见）
    hand: c.hand.map(card => `${card.id}${card.upgraded ? '+' : ''}${card.costThisTurn ?? ''}|${card.costOverride ?? ''}`).join(','),
  });
}

// 玩家层 + 战斗层的联合快照（用于事件结算前后对比）
function globalSig(s: ReturnType<typeof useGame.getState>) {
  return JSON.stringify({
    deck: s.player.deck.map(c => c.id + (c.upgraded ? '+' : '')).join(','),
    hp: s.player.hp,
    maxHp: s.player.maxHp,
    gold: s.player.gold,
    relics: s.player.relics.map(r => r.id).join(','),
    potions: s.player.potions.map(p => p.id).join(','),
    phase: s.phase,
    result: s.eventResult ? `${s.eventResult.title}|${s.eventResult.changes.join('/')}` : '',
    select: s.eventSelect ? `${s.eventSelect.mode}:${s.eventSelect.count}` : '',
  });
}

// ============================================================
// 1. 数据完整性
// ============================================================
function checkData() {
  const area = '数据完整性';
  const dupCard = dupes(ALL_CARDS.map(c => c.id));
  if (dupCard.length) fail(area, `卡牌 id 重复: ${dupCard.join(', ')}`);
  const dupRelic = dupes(RELICS.map(r => r.id));
  if (dupRelic.length) fail(area, `遗物 id 重复: ${dupRelic.join(', ')}`);
  const dupEvt = dupes(EVENTS.map(e => e.id));
  if (dupEvt.length) fail(area, `事件 id 重复: ${dupEvt.join(', ')}`);
  const dupEnemy = dupes(ENEMIES.map(e => e.id));
  if (dupEnemy.length) fail(area, `敌人 id 重复: ${dupEnemy.join(', ')}`);

  for (const ch of CHARACTERS) {
    for (const id of ch.startDeck) {
      if (!getCard(id)) fail(area, `${ch.name} 起手牌引用了不存在的卡: ${id}`);
    }
    if (!getRelic(ch.startRelic)) fail(area, `${ch.name} 初始遗物不存在: ${ch.startRelic}`);
    checks++;
  }

  // 敌人招式引用完整性
  for (const e of ENEMIES) {
    const moveIds = e.moves.map(m => m.id);
    const dup = dupes(moveIds);
    if (dup.length) fail(area, `${e.name} 招式 id 重复: ${dup.join(', ')}`);
    for (const ref of [e.firstMove, e.phase2FirstMove].filter(Boolean) as string[]) {
      if (!moveIds.includes(ref)) fail(area, `${e.name} 引用了不存在的招式: ${ref}`);
    }
    for (const ref of [...(e.movePattern ?? []), ...(e.phase2MovePattern ?? [])]) {
      if (!moveIds.includes(ref)) fail(area, `${e.name} movePattern 引用了不存在的招式: ${ref}`);
    }
    if (e.phase2HpThreshold !== undefined && e.phase2HpThreshold >= e.maxHp[0]) {
      warn(area, `${e.name} phase2 阈值 ${e.phase2HpThreshold} >= 最低血量 ${e.maxHp[0]}，二阶段可能永远不会触发`);
    }
    checks++;
  }

  // 事件 outcome 引用完整性（按字段各自校验来源，避免张冠李戴）
  const enemyIds = new Set(ENEMIES.map(e => e.id));
  for (const ev of EVENTS) {
    for (const ch of ev.choices) {
      const o = ch.outcome;
      const checkRef = (id: string | undefined, kind: 'card' | 'relic' | 'potion' | 'enemy') => {
        if (!id) return;
        const ok = kind === 'card' ? !!getCard(id)
          : kind === 'relic' ? !!getRelic(id)
            : kind === 'potion' ? POTIONS.some(p => p.id === id)
              : enemyIds.has(id);
        if (!ok) fail(area, `事件「${ev.name}」选项「${ch.text}」的 ${kind} 引用不存在: ${id}`);
      };
      checkRef(o.becomeCurse, 'card');
      checkRef(o.becomeStatus, 'card');
      checkRef(o.addCard, 'card');
      checkRef(o.addRelic, 'relic');
      checkRef(o.addPotion, 'potion');
      checkRef(o.combatEnemy, 'enemy');
      checks++;
    }
  }

  // 每一幕都要有足够可用的事件（含通用事件）
  for (const act of [1, 2, 3]) {
    const pool = EVENTS.filter(e => e.act === undefined || e.act === act);
    if (pool.length < 6) fail(area, `第 ${act} 幕可用事件只有 ${pool.length} 个（建议 ≥6）`);
    checks++;
  }

  // 三幕敌人池是否真的分幕
  const a1 = getEnemiesForAct(1, 'monster').map(e => e.id).join(',');
  const a3 = getEnemiesForAct(3, 'monster').map(e => e.id).join(',');
  if (a1 === a3) {
    warn(area, `getEnemiesForAct(act) 忽略 act 参数：第一幕和第三幕的普通敌人池完全相同（${getEnemiesForAct(1, 'monster').length} 种）`);
  }

  // 事件是否分幕
  const noAct = EVENTS.filter(e => e.act === undefined).length;
  if (noAct === EVENTS.length && EVENTS.length > 0) {
    warn(area, `全部 ${EVENTS.length} 个事件都没有 act 字段，且 store 选事件时不区分幕`);
  }
}

function dupes(arr: string[]): string[] {
  const seen = new Set<string>(), dup = new Set<string>();
  for (const x of arr) { if (seen.has(x)) dup.add(x); else seen.add(x); }
  return [...dup];
}

// ============================================================
// 2. 伤害 / 格挡公式
// ============================================================
function checkFormulas() {
  const area = '伤害公式';
  const rng = new RNG(7);
  const mk = (buffs: [string, number][]) => buffs.map(([id, amount]) => ({ id: id as any, amount }));
  const enemy = createEnemy(ENEMIES[0], 0, rng);
  const enemyVuln = { ...enemy, buffs: mk([['vulnerable', 2]]) };
  const playerVuln = mk([['vulnerable', 2]]);

  eq(area, '基础伤害', calcPlayerAttackDamage(6, [], enemy), 6);
  eq(area, '力量 +2 → 8', calcPlayerAttackDamage(6, mk([['strength', 2]]), enemy), 8);
  eq(area, '力量+2 且目标易伤 → floor(8×1.5)=12', calcPlayerAttackDamage(6, mk([['strength', 2]]), enemyVuln), 12);
  eq(area, '虚弱 → floor(6×0.75)=4', calcPlayerAttackDamage(6, mk([['weak', 2]]), enemy), 4);
  eq(area, '虚弱+易伤 正确顺序 → floor(floor(6×0.75)×1.5)=6', calcPlayerAttackDamage(6, mk([['weak', 2]]), enemyVuln), 6);
  eq(area, 'heavy_blade 力量倍率3 → 6+2×3=12', calcPlayerAttackDamage(6, mk([['strength', 2]]), enemy, { strengthMultiplier: 3 }), 12);

  eq(area, '基础格挡', calcPlayerBlock(5, []), 5);
  eq(area, '敏捷+3 → 8', calcPlayerBlock(5, mk([['dexterity', 3]])), 8);
  eq(area, '沉重 → floor(8×0.75)=6', calcPlayerBlock(5, mk([['dexterity', 3], ['frail', 2]])), 6);
  eq(area, 'no_block → 0', calcPlayerBlock(5, mk([['no_block', 1]])), 0);

  eq(area, '敌人基础伤害', calcEnemyAttackDamage(10, enemy, []), 10);
  eq(area, '敌人力量+3 → 13', calcEnemyAttackDamage(10, { ...enemy, buffs: mk([['strength', 3]]) }, []), 13);
  eq(area, '玩家易伤 → floor(13×1.5)=19', calcEnemyAttackDamage(10, { ...enemy, buffs: mk([['strength', 3]]) }, playerVuln), 19);

  // 格挡是否真的抵挡敌人伤害（回合流程顺序）
  const p = makePlayer('ironclad');
  const r = new RNG(11);
  let c = initCombat(p, [simpleEnemy(r)], r, 0);
  c = { ...c, playerBlock: 10, enemies: c.enemies.map(e => ({ ...e, intent: { type: 'attack', damage: 6, description: '攻击 6' } })) };
  const before = c.playerHp;
  const after = dealDamageToPlayer(c, 6, 'enemy').state;
  eq(area, '格挡 10 抵挡 6 伤害 → HP 不变', after.playerHp, before);
  eq(area, '格挡正确扣减 → 10-6=4', after.playerBlock, 4);
}

// ============================================================
// 3. 全卡牌可打出（含升级版）
// ============================================================
function checkAllCards() {
  const area = '全卡牌可打出';
  const rng = new RNG(99);
  let played = 0, skipped = 0, noEffect: string[] = [], threw: string[] = [];

  for (const def of ALL_CARDS) {
    for (const upgraded of [false, true]) {
      const uid = 'test_card';
      // 非 X 费牌把费用临时置 0，规避"扣能量"这一必然变化；X 费牌（cost=-1）保持原费用，
      // 否则 xValue 会算成 0，质变/旋风斩这类卡会被误判成没效果
      const inst: CardInstance = {
        ...def, uid, upgraded, upgradeCount: upgraded ? 1 : 0,
        ...(def.cost === -1 ? {} : { costThisTurn: 0 }),
      };
      const p = makePlayer(def.character === 'ironclad' ? 'ironclad' : 'ironclad');
      let c = initCombat(p, [simpleEnemy(rng, 'monster', 0), simpleEnemy(rng, 'monster', 1)], rng, 0);
      const fillers = p.deck.map(d => ({ ...d }));
      // 预置素材：手牌多给两张、弃牌堆/消耗堆/能量球/姿态/诵经/力量 各给一点，
      // 让条件牌（肉体冲撞、双持、挖掘、极限突破…）也有东西可算，否则会被误判成未实现
      const extraHand = fillers.slice(6, 8).map((x, i) => ({ ...x, uid: `test_extra_${i}` }));
      c = {
        ...c,
        hand: [inst, ...extraHand],
        drawPile: fillers.slice(0, 3),
        discardPile: fillers.slice(3, 5),
        exhaustPile: [{ ...fillers[5], uid: 'test_exhausted' }],
        energy: 99, maxEnergy: 99,
        // 血量压到一半，治疗类卡牌才有可观测效果
        playerHp: Math.floor(c.playerMaxHp / 2),
        playerBlock: 10,
        playerBuffs: applyBuff(c.playerBuffs, 'strength', 3),
        orbs: [{ uid: 'test_orb', type: 'lightning', passiveAmount: 0, evokeAmount: 8 }],
        stance: 'calm',
        mantra: 5,
      };
      const check = canPlayCard(inst, c);
      if (!check.ok) { skipped++; continue; }
      const target = def.target === 'enemy' ? c.enemies[0].uid : null;
      // 基准态 = 只发生"打出这张牌本身的位移"（移出手牌 + 进弃牌堆/消耗堆，扣能量已用 0 费规避），
      // 若打出后状态与基准态完全一致，说明这张牌的效果没有任何实现
      const moved: CombatState = { ...c, hand: c.hand.filter(x => x.uid !== uid) };
      if (def.keywords?.exhaust) {
        moved.exhaustPile = [...moved.exhaustPile, inst];
      } else if (!def.keywords?.purgeOnUse) {
        moved.discardPile = [...moved.discardPile, inst];
      }
      const baseline = fingerprint(moved);
      try {
        const out = playCard(c, uid, target, p, c.relics, rng);
        played++;
        // 用 id 而不是 name 记录：中文名会撞车（如 anger 与 rage 都叫「愤怒」）
        if (fingerprint(out) === baseline) noEffect.push(`${def.id}${upgraded ? '+' : ''}`);
        if (!out || !Array.isArray(out.enemies)) threw.push(`${def.name}: 返回结构异常`);
      } catch (err: any) {
        threw.push(`${def.name}${upgraded ? '+' : ''}: ${err?.message ?? err}`);
      }
    }
  }
  checks++;
  if (threw.length) fail(area, `打出时抛异常 ${threw.length} 例：${threw.slice(0, 8).join(' | ')}`);
  // 两类「零效果」是正常的，分开报：
  //  · slimed 的全部效果就是「消耗自身」，已被基准态覆盖（假阳性）
  //  · 条件卡（需要中毒层数 / 引导冰霜 / 抽牌堆张数 / 敌人残血 / 抽牌堆有技能牌）
  //    —— 在 checkConditionalCards 里有定向断言，不是未实现
  const knownNoop = new Set(['slimed', 'catalyst', 'blizzard', 'aggregate', 'judgment', 'secret_technique']);
  const realNoop = noEffect.filter(x => !knownNoop.has(x.replace('+', '')));
  const suppressed = noEffect.length - realNoop.length;
  if (suppressed > 0) {
    console.log(`  [${area}] 另有 ${suppressed} 例零效果属已知（消耗自身 / 条件卡需特定场面，均有定向断言）`);
  }
  if (realNoop.length > 0) warn(area, `打出后状态零变化且不在已知名单里 ${realNoop.length} 例：${realNoop.slice(0, 12).join('、')}`);
  if (realNoop.length > 0) console.log(`  [${area}] 零效果全量名单：${realNoop.join('、')}`);
  console.log(`  [${area}] 成功打出 ${played} 次，跳过不可打出 ${skipped} 次（诅咒/状态牌）`);
}

// ============================================================
// 4. 自动对战：终止性 + 死亡标记
// ============================================================
function checkAutoBattle() {
  const area = '自动对战';
  let battles = 0, wins = 0, losses = 0, unresolved = 0, deadlock = 0;
  const deadlockDetail: string[] = [];
  const turnsUsed: number[] = [];

  for (const ch of CHARACTERS) {
    for (let seed = 1; seed <= 40; seed++) {
      for (const tier of ['monster', 'elite', 'boss'] as const) {
        const rng = new RNG(seed * 131 + tier.length);
        const p = makePlayer(ch.id);
        const enemies = [simpleEnemy(rng, tier, seed)];
        let c = initCombat(p, enemies, rng, 0);
        let result: 'victory' | 'defeat' | null = null;
        let turn = 0;
        let dead = false;

        while (turn < 50) {
          // 贪心出牌
          let guard = 0;
          while (guard++ < 100) {
            const alive = c.enemies.filter(e => e.currentHp > 0);
            if (alive.length === 0) break;
            const playable = c.hand
              .filter(card => card.type !== 'curse' && card.type !== 'status' && canPlayCard(card, c).ok)
              .sort((a, b) => (a.type === 'attack' ? 0 : 1) - (b.type === 'attack' ? 0 : 1) || a.cost - b.cost);
            if (playable.length === 0) break;
            const card = playable[0];
            c = playCard(c, card.uid, card.target === 'enemy' ? alive[0].uid : null, p, c.relics, rng);
          }
          result = isCombatOver(c);
          if (result) break;
          if (c.enemies.length > 0 && c.enemies.every(e => e.currentHp <= 0) && !isCombatOver(c)) {
            dead = true; break;
          }
          c = endTurn(c, rng);
          turn++;
          result = isCombatOver(c);
          if (result) break;
          if (c.enemies.length > 0 && c.enemies.every(e => e.currentHp <= 0) && !isCombatOver(c)) {
            dead = true; break;
          }
        }
        battles++;
        turnsUsed.push(turn);
        if (dead) {
          deadlock++;
          if (deadlockDetail.length < 5) deadlockDetail.push(`${ch.name}/seed${seed}/${tier}`);
        } else if (result === 'victory') wins++;
        else if (result === 'defeat') losses++;
        else { unresolved++; if (deadlockDetail.length < 5) deadlockDetail.push(`${ch.name}/seed${seed}/${tier} 50回合未结束`); }
      }
    }
  }
  checks++;
  console.log(`  [${area}] ${battles} 场：胜 ${wins} / 负 ${losses} / 未结束 ${unresolved} / 死亡未结算 ${deadlock}，平均 ${(turnsUsed.reduce((a, b) => a + b, 0) / battles).toFixed(1)} 回合`);
  if (unresolved > 0) fail(area, `${unresolved} 场战斗 50 回合内没有分出胜负`);
  if (deadlock > 0) fail(area, `敌人已 0 血但 isCombatOver 仍返回 null（isDead 未标记）→ ${deadlock} 场：${deadlockDetail.join(' | ')}`);
}

// ============================================================
// 5. 敌人 AI 行为
// ============================================================
function checkEnemyAI() {
  const area = '敌人 AI';
  const rng = new RNG(5);

  // pattern 型敌人是否真的按 movePattern 轮转
  for (const def of ENEMIES.filter(e => e.movePattern && e.movePattern.length > 1)) {
    let e = createEnemy(def, 0, rng);
    e = { ...e, nextMoveId: def.firstMove };
    const seq: string[] = [];
    for (let i = 0; i < 6; i++) {
      e = pickNextMove(e, rng);
      seq.push(String(e.nextMoveId));
      e = { ...e, moveHistory: [...e.moveHistory, String(e.nextMoveId)] };
    }
    const expected = Array.from({ length: 6 }, (_, i) => def.movePattern![i % def.movePattern!.length]);
    if (seq.slice(0, 4).join(',') !== expected.slice(0, 4).join(',')) {
      fail(area, `${def.name} 声明 aiType='${def.aiType}' + movePattern=[${def.movePattern.join('>')}]，实际出招序列为 [${seq.join('>')}] —— 未按 pattern 轮转`);
    }
    checks++;
  }

  // Boss 二阶段
  for (const def of ENEMIES.filter(e => e.phase2HpThreshold !== undefined)) {
    let e = createEnemy(def, 0, rng);
    e = { ...e, phase: 2, currentHp: def.phase2HpThreshold, moveHistory: [], nextMoveId: def.phase2FirstMove };
    e = pickNextMove(e, rng);
    if (typeof e.nextMoveId !== 'string' || !e.nextMoveId) {
      fail(area, `${def.name} 进入二阶段后 nextMoveId 变成了 ${JSON.stringify(e.nextMoveId)} —— 招式序列索引越界（moveHistory 为空时 (length-1) % n = -1）`);
    } else {
      const after = setIntentFromNextMove(e);
      if (after.intent === e.intent) warn(area, `${def.name} 二阶段意图未更新`);
    }
    checks++;
  }

  // moveHistory 是否随敌人行动累积（pattern 轮转 / Boss 二阶段 / 禁连三招都依赖它）
  {
    const def = ENEMIES.find(e => e.moves.length > 2 && !e.movePattern) ?? ENEMIES[0];
    const r2 = new RNG(21);
    const p = makePlayer('ironclad');
    let c = initCombat(p, [createEnemy(def, 0, r2)], r2, 0);
    const uid = c.enemies[0].uid;
    const lens: number[] = [];
    for (let i = 0; i < 4; i++) {
      c = executeOneEnemyAction(c, uid, r2);
      if (!c.enemies[0]) break;
      lens.push(c.enemies[0].moveHistory.length);
    }
    if (lens.length >= 2 && lens[lens.length - 1] !== lens.length) {
      fail(area, `${def.name} 的 moveHistory 未随行动累积：${lens.join(' → ')}（期望 1,2,3…）`);
    }
    checks++;
  }

  // 禁连三招约束
  {
    const def = ENEMIES.find(e => e.aiType === 'random' && e.moves.length > 2);
    if (def) {
      const r3 = new RNG(33);
      let e = createEnemy(def, 0, r3);
      let triple = 0;
      for (let i = 0; i < 500; i++) {
        e = pickNextMove(e, r3);
        e = { ...e, moveHistory: [...e.moveHistory, String(e.nextMoveId)] };
        const h = e.moveHistory;
        if (h.length >= 3 && h[h.length - 1] === h[h.length - 2] && h[h.length - 2] === h[h.length - 3]) triple++;
      }
      if (triple > 0) fail(area, `${def.name} 出现 ${triple} 次「连续 3 次同一招」`);
      checks++;
    }
  }
}

// ============================================================
// 6. 地图连通性
// ============================================================
function checkMap() {
  const area = '地图生成';
  const D = MAP_DIMENSIONS;
  let bad = 0, noStart = 0, isolated = 0, unreachable = 0;
  let wrongFixedRow = 0, tooManyRooms = 0, tooManyIncoming = 0, missingOut = 0;
  const details: string[] = [];
  for (let act = 1; act <= 3; act++) {
    for (let seed = 1; seed <= 60; seed++) {
      const map = generateMap(seed, act);
      const start = map.nodes.filter(n => n.y === D.startRow);
      const boss = map.nodes.find(n => n.type === 'boss');
      if (start.length === 0) { noStart++; continue; }
      if (!boss) { bad++; continue; }

      // 固定层（wiki：第 1 层全战斗 / 第 9 层全宝箱 / 第 15 层全篝火）
      for (const n of map.nodes) {
        if (n.type === 'boss') continue;
        const expected =
          n.y === D.startRow ? 'monster'
            : n.y === D.treasureRow ? 'treasure'
              : n.y === D.topRow ? 'rest'
                : null;
        if (expected && n.type !== expected) {
          wrongFixedRow++;
          if (details.length < 8) {
            details.push(`act${act}/seed${seed} 第 ${rowToFloor(n.y)} 层 ${n.id} 应为 ${expected} 实为 ${n.type}`);
          }
        }
      }

      // 每层房间数 ≤ 6
      const perRow = new Map<number, number>();
      for (const n of map.nodes) {
        if (n.type === 'boss') continue;
        perRow.set(n.y, (perRow.get(n.y) ?? 0) + 1);
      }
      for (const [row, cnt] of perRow) {
        if (cnt > D.maxRoomsPerRow) {
          tooManyRooms++;
          if (details.length < 10) details.push(`act${act}/seed${seed} 第 ${rowToFloor(row)} 层有 ${cnt} 个房间`);
        }
      }

      // 每个房间 1–3 条入边（起始层没有下层，Boss 行所有顶层房间都通向它）
      for (const n of map.nodes) {
        if (n.type === 'boss' || n.y === D.startRow) continue;
        const inc = map.nodes.filter(m => m.edges.includes(n.id)).length;
        if (inc === 0) {
          isolated++;
          if (details.length < 12) details.push(`act${act}/seed${seed} ${n.id}(${n.type}) 没有任何入边`);
        } else if (inc > D.maxIncoming) {
          tooManyIncoming++;
          if (details.length < 14) details.push(`act${act}/seed${seed} ${n.id} 有 ${inc} 条入边`);
        }
      }
      // 非顶层房间必须有出边；起始层也必须能往上走
      for (const n of map.nodes) {
        if (n.type === 'boss' || n.y === D.topRow) continue;
        if (n.edges.length === 0) {
          missingOut++;
          if (details.length < 16) details.push(`act${act}/seed${seed} ${n.id} 没有出边`);
        }
      }

      // 每个起点都要能走到 boss
      for (const s of start) {
        const seen = new Set<string>([s.id]);
        const queue = [s.id];
        let reachBoss = false;
        while (queue.length) {
          const id = queue.shift()!;
          if (id === boss.id) { reachBoss = true; break; }
          const node = map.nodes.find(n => n.id === id);
          if (!node) continue;
          for (const nx of node.edges) if (!seen.has(nx)) { seen.add(nx); queue.push(nx); }
        }
        if (!reachBoss) {
          unreachable++;
          if (details.length < 18) details.push(`act${act}/seed${seed} 起点 ${s.id} 无法抵达 boss`);
        }
      }

      // 坐标范围
      for (const n of map.nodes) {
        if (n.x < 0 || n.x >= D.cols || n.y < 0 || n.y >= D.rows) bad++;
      }
      checks++;
    }
  }
  if (noStart > 0) fail(area, `${noStart} 张地图没有起始行节点`);
  if (unreachable > 0) fail(area, `${unreachable} 个起点无法抵达 boss：${details.join(' | ')}`);
  if (isolated > 0) fail(area, `${isolated} 个孤立节点：${details.join(' | ')}`);
  if (wrongFixedRow > 0) fail(area, `${wrongFixedRow} 个固定层的房间类型不对：${details.join(' | ')}`);
  if (tooManyRooms > 0) fail(area, `${tooManyRooms} 层房间数超过 ${D.maxRoomsPerRow}：${details.join(' | ')}`);
  if (tooManyIncoming > 0) fail(area, `${tooManyIncoming} 个房间入边超过 ${D.maxIncoming}：${details.join(' | ')}`);
  if (missingOut > 0) fail(area, `${missingOut} 个房间没有出边：${details.join(' | ')}`);
  if (bad > 0) fail(area, `${bad} 处坐标越界或缺少 boss`);

  // 层号换算：第 1 层在底部、第 15 层紧邻 Boss
  eq(area, 'rowToFloor(1) = 第 15 层（篝火层）', rowToFloor(D.topRow), 15);
  eq(area, 'rowToFloor(15) = 第 1 层（起始层）', rowToFloor(D.startRow), 1);
  eq(area, '第 9 层是宝箱层', rowToFloor(D.treasureRow), 9);

  // 同一字符串种子必须得到同一张地图（原版 Set Seed 的核心保证）
  const a = JSON.stringify(generateMap(seedFromLabel('SPIRE2026'), 1).nodes);
  const b = JSON.stringify(generateMap(seedFromLabel('SPIRE2026'), 1).nodes);
  eq(area, '同种子上限：同字符串 → 同地图', a === b, true);
}

// ============================================================
// 7. store 集成：药水结算
// ============================================================
function checkPotions() {
  const area = '药水结算';
  const S = useGame;
  const results: string[] = [];
  let probed = 0;

  for (const potion of POTIONS) {
    const e = potion.effect;
    const needsDamage = !!e.damage;
    const needsBlock = !!e.block;
    const needsArtifact = !!(e.vulnerable || e.weak || e.frail || e.poison);
    if (!needsDamage && !needsBlock && !needsArtifact) continue;

    const targetUid = setupPotionCombat(potion);
    const st = S.getState();
    // 玩家挂沉重（考验格挡是否走公式）；敌人给 100 格挡 + 3 层工件
    S.setState({
      combat: {
        ...st.combat!,
        playerBuffs: applyBuff(st.combat!.playerBuffs, 'frail', 3),
        enemies: st.combat!.enemies.map(en => ({
          ...en,
          block: 100,
          buffs: applyBuff(en.buffs, 'artifact', 3),
        })),
      },
    });

    const before = S.getState().combat!;
    try {
      S.getState().usePotion(0, targetUid);
    } catch (err: unknown) {
      fail(area, `${potion.name} 使用时抛异常: ${(err as Error)?.message ?? err}`);
      continue;
    }
    probed++;
    const after = S.getState().combat!;
    const tag = potion.name;

    // 1. 直伤必须吃敌人格挡
    if (needsDamage && after.enemies.length > 0 && after.enemies[0].block >= 100) {
      results.push(`${tag}: 直伤 ${e.damage} 完全无视了敌人 100 点格挡`);
    }
    // 2. 格挡必须吃沉重（-25%）
    if (needsBlock) {
      const gained = after.playerBlock - before.playerBlock;
      const expected = Math.floor(e.block! * 0.75);
      if (gained !== expected) {
        results.push(`${tag}: 获得 ${gained} 格挡，期望 ${expected}（沉重 -25%）`);
      }
    }
    // 3. debuff 必须被敌人的工件抵消
    if (needsArtifact) {
      const leaked = after.enemies.some(en =>
        en.buffs.some(b => ['vulnerable', 'weak', 'frail', 'poison'].includes(String(b.id)))
      );
      if (leaked) results.push(`${tag}: debuff 穿透了敌人的工件`);
    }
  }

  checks++;
  console.log(`  [${area}] 断言 ${probed} 种药水的结算路径`);
  if (results.length > 0) {
    for (const r of results.slice(0, 12)) fail(area, r);
    if (results.length > 12) fail(area, `……另有 ${results.length - 12} 条同类问题`);
  }
}

// ============================================================
// 8. store 集成：事件结算字段覆盖
// ============================================================
function checkEventOutcomes() {
  const area = '事件结算';
  const S = useGame;

  type Expect = 'change' | 'select-remove' | 'select-upgrade' | 'combat';
  const probes: {
    key: keyof GameEvent['choices'][0]['outcome'];
    label: string;
    value: unknown;
    expect: Expect;
  }[] = [
    { key: 'hpChange', label: 'HP 变化', value: -10, expect: 'change' },
    { key: 'hpChangePercent', label: 'HP 百分比回复', value: 50, expect: 'change' },
    { key: 'maxHpChange', label: '最大生命变化', value: -5, expect: 'change' },
    { key: 'goldChange', label: '金币变化', value: 100, expect: 'change' },
    { key: 'addCard', label: '加入指定卡', value: 'strike_r', expect: 'change' },
    { key: 'addRandomCard', label: '加入随机卡', value: true, expect: 'change' },
    { key: 'becomeCurse', label: '获得诅咒', value: 'regret', expect: 'change' },
    { key: 'becomeStatus', label: '获得状态牌', value: 'wound', expect: 'change' },
    { key: 'upgradeRandomCard', label: '随机升级一张', value: true, expect: 'change' },
    { key: 'transformCard', label: '转化一张牌', value: true, expect: 'change' },
    { key: 'addRelic', label: '指定遗物', value: 'vajra', expect: 'change' },
    { key: 'addRandomRelic', label: '随机遗物', value: true, expect: 'change' },
    { key: 'addPotion', label: '指定药水', value: 'fire_potion', expect: 'change' },
    { key: 'addRandomPotion', label: '随机药水', value: true, expect: 'change' },
    { key: 'obtainPotion', label: '获得药水', value: true, expect: 'change' },
    { key: 'damageEquipment', label: '损坏装备', value: true, expect: 'change' },
    { key: 'removeCard', label: '移除 1 张（选牌）', value: true, expect: 'select-remove' },
    { key: 'removeCards', label: '移除 2 张（选牌）', value: 2, expect: 'select-remove' },
    { key: 'upgradeChosenCard', label: '指定升级（选牌）', value: true, expect: 'select-upgrade' },
    { key: 'enterCombat', label: '进入战斗', value: true, expect: 'combat' },
  ];

  const problems: string[] = [];
  let passed = 0;

  for (const p of probes) {
    const ev: GameEvent = {
      id: `probe_${String(p.key)}`,
      name: `探针 ${p.label}`,
      description: 'probe',
      choices: [{ text: p.label, outcome: { description: 'probe', [p.key]: p.value } as never }],
    };

    S.getState().startGame('ironclad', 0);
    const st0 = S.getState();
    const deckLenBefore = st0.player.deck.length;
    const starter = st0.player.relics.map(r => ({ ...r, rarity: 'starter' as const }));
    const extra = getRelic('vajra');
    S.setState({
      phase: 'event',
      currentEvent: ev,
      eventSelect: null,
      eventResult: null,
      combat: null,
      player: {
        ...st0.player,
        hp: Math.floor(st0.player.maxHp / 2),
        gold: 500,
        potions: [],
        relics: extra ? [...starter, { ...extra, counter: 0, enabled: true }] : starter,
      },
    });

    const before = globalSig(S.getState());
    try {
      S.getState().chooseEventChoice(0);
    } catch (err: unknown) {
      problems.push(`${p.label}: 结算抛异常 ${(err as Error)?.message ?? err}`);
      continue;
    }

    if (p.expect === 'combat') {
      if (S.getState().phase !== 'combat') {
        problems.push(`${p.label}: 未进入战斗（phase=${S.getState().phase}）`);
      } else { passed++; }
      continue;
    }

    if (p.expect === 'select-remove' || p.expect === 'select-upgrade') {
      const wantMode = p.expect === 'select-upgrade' ? 'upgrade' : 'remove';
      const wantCount = typeof p.value === 'number' ? p.value : 1;
      const sel = S.getState().eventSelect;
      if (!sel) { problems.push(`${p.label}: 没有进入选牌流程`); continue; }
      if (sel.mode !== wantMode || sel.count !== wantCount) {
        problems.push(`${p.label}: 选牌参数错误 mode=${sel.mode} count=${sel.count}，期望 ${wantMode}/${wantCount}`);
        continue;
      }
      const candidates = S.getState().player.deck
        .filter(c => wantMode !== 'upgrade' || !c.upgraded)
        .slice(0, wantCount);
      for (const c of candidates) S.getState().toggleEventCardSelect(c.uid);
      S.getState().confirmEventCardSelect();
      const after = S.getState();
      if (wantMode === 'remove') {
        if (after.player.deck.length !== deckLenBefore - wantCount) {
          problems.push(`${p.label}: 移除后牌组 ${deckLenBefore} → ${after.player.deck.length}，期望 -${wantCount}`);
          continue;
        }
      } else {
        const upgraded = after.player.deck.filter(c => c.upgraded).length;
        if (upgraded !== wantCount) {
          problems.push(`${p.label}: 选牌升级后已升级牌数 ${upgraded}，期望 ${wantCount}`);
          continue;
        }
      }
      if (!after.eventResult) { problems.push(`${p.label}: 选牌完成后没有结果面板`); continue; }
      passed++;
      continue;
    }

    if (globalSig(S.getState()) === before) {
      problems.push(`${p.label}: 字段已设置但玩家状态毫无变化（静默失效）`);
    } else { passed++; }
  }

  checks++;
  console.log(`  [${area}] ${probes.length} 个 outcome 字段经过实调，${passed} 个生效`);
  for (const m of problems) fail(area, m);
}

// ============================================================
// 7.5 药水覆盖：每种药水使用后都必须产生可观测效果
// ============================================================
// 使用时不产生即时效果的药水：效果挂在别的管线上，不能按「用完没变化」判失败。
//  · fairy_in_a_bottle：效果在伤害管线（这一击会致死时自动复活），有定向断言兜底
const NO_IMMEDIATE_EFFECT_POTIONS = new Set(['fairy_in_a_bottle']);

function potionSignature(st: ReturnType<typeof useGame.getState>): string {
  // 不含药水槽：使用药水本身必然消耗掉它，否则任何药水都会"看起来有变化"
  return JSON.stringify({
    combat: st.combat ? fingerprint(st.combat) : null,
    hp: st.player.hp,
    maxHp: st.player.maxHp,
  });
}

// 建一场干净的战斗并把药水塞进第 0 格，返回敌人 uid 作为目标
// 玩家血量压到 50%、弃牌堆预置 2 张牌，让治疗类 / 弃牌堆类药水的效果可观测
function setupPotionCombat(potion: PotionDef): string {
  const S = useGame;
  S.getState().startGame('ironclad', 0);
  const rng = S.getState().rng;
  const p = makePlayer('ironclad');
  const c0 = initCombat(p, [simpleEnemy(rng, 'monster', 0)], rng, 0);
  const seeded = c0.drawPile.slice(0, 2);
  S.setState({
    phase: 'combat',
    player: { ...p, hp: Math.floor(p.maxHp / 2), potions: [potion] },
    combat: {
      ...c0,
      playerHp: Math.floor(p.maxHp / 2),
      drawPile: c0.drawPile.slice(2),
      discardPile: seeded,
    },
  });
  return c0.enemies[0].uid;
}

function checkPotionCoverage() {
  const area = '药水覆盖';
  const S = useGame;
  const silent: string[] = [];
  const unknownCustom: string[] = [];
  let tested = 0;

  for (const potion of POTIONS) {
    const targetUid = setupPotionCombat(potion);
    const beforePotions = S.getState().player.potions.length;
    const before = potionSignature(S.getState());
    try {
      S.getState().usePotion(0, targetUid);
    } catch (err: unknown) {
      fail(area, `${potion.name} 使用抛异常: ${(err as Error)?.message ?? err}`);
      continue;
    }
    tested++;
    const st = S.getState();

    // 消费 PotionOutcome.unhandled：药水的 custom 必须被引擎接住，否则静默失效。
    // 判据用引擎写进战斗日志的 [未实现] —— 这个字段以前全项目没人读，
    // 于是「瓶中仙子的 custom 拼错、case 永不命中、手动喝会白喝」潜伏了很久。
    if ((st.combat?.combatLog ?? []).some(l => l.text.includes('[未实现] 药水机制'))) {
      unknownCustom.push(`${potion.name}(custom=${potion.effect.custom})`);
    }

    if (potion.effect.custom === 'escape') {
      if (st.combat !== null) fail(area, `${potion.name}: 使用后没有脱离战斗`);
      continue;
    }

    // 药水槽预期减少 1；若药水本身发放药水（熵变之酿）则另行计入
    const potionsGained = st.player.potions.length - (beforePotions - 1);
    // 需要玩家选牌的药水（圣水、赌徒之酿）此时处于等待交互状态，视为已生效
    const awaitingChoice = !!st.combat?.cardSelect;
    if (NO_IMMEDIATE_EFFECT_POTIONS.has(potion.id)) continue;
    if (!awaitingChoice && potionSignature(st) === before && potionsGained === 0) {
      silent.push(potion.name);
    }
  }

  checks++;
  console.log(`  [${area}] 实调 ${tested} 种药水`);
  if (silent.length) {
    fail(area, `${silent.length} 种药水使用后状态完全没有变化：${silent.join('、')}`);
  }

  checks++;
  if (unknownCustom.length > 0) {
    fail(area, `以下药水的 custom 引擎里没有分支，使用时会静默失效：${unknownCustom.join('、')}`);
  } else {
    console.log(`  [${area}] 全部药水的 custom 都被引擎接住（无 [未实现]）`);
  }

  // ---- 定向断言：自动触发的药水（瓶中仙子）手动饮用不消耗、也不产生效果 ----
  {
    const fairy = POTIONS.find(p => p.auto);
    if (!fairy) {
      fail(area, '数据里没有标 auto 的药水（瓶中仙子应当 auto: true）');
    } else {
      setupPotionCombat(fairy);
      const beforeLen = S.getState().player.potions.length;
      S.getState().usePotion(0, null);
      const after = S.getState();
      const stillThere = after.player.potions.length === beforeLen
        && after.player.potions[0]?.id === fairy.id;
      const saysWhy = (after.combat?.combatLog ?? []).some(l => l.text.includes(fairy.name));
      checks++;
      if (!stillThere) {
        fail(area, `${fairy.name} 是自动触发的药水，手动使用不应被消耗掉（现在被喝掉了）`);
      } else if (!saysWhy) {
        fail(area, `${fairy.name} 手动使用后没有任何提示，玩家不知道发生了什么`);
      } else {
        console.log(`  [${area}] 自动药水「${fairy.name}」手动使用不消耗且有说明`);
      }
    }
  }

  // ---- 定向断言：瓶中仙子必须在「这一击会致死」时自动复活并消耗掉 ----
  {
    const fairy = POTIONS.find(p => p.id === 'fairy_in_a_bottle');
    if (!fairy) {
      fail(area, '数据里找不到 fairy_in_a_bottle');
    } else {
      S.getState().startGame('ironclad', 0);
      const rng = S.getState().rng;
      const p = makePlayer('ironclad');
      const c0 = initCombat(p, [simpleEnemy(rng, 'monster', 0)], rng, 0);
      // 玩家 5 血、必须持有瓶中仙子（引擎读 combat.potions 快照）
      S.setState({
        phase: 'combat',
        player: { ...p, hp: 5, potions: [fairy] },
        combat: { ...c0, playerHp: 5, playerBlock: 0, potions: [fairy] },
      });
      const before = S.getState();
      const out = dealDamageToPlayer(before.combat!, 99, 'enemy');
      S.setState({ combat: out.state });

      const after = S.getState();
      const revived = after.combat!.playerHp > 0;
      if (!revived) {
        fail(area, '瓶中仙子：受到致死伤害后仍然死亡（应回复 30% 最大生命）');
      } else {
        const expected = Math.max(1, Math.floor(after.combat!.playerMaxHp * 0.3));
        if (after.combat!.playerHp !== expected) {
          fail(area, `瓶中仙子：回复量 ${after.combat!.playerHp} 与预期的 30% 最大生命 ${expected} 不符`);
        }
        if (after.combat!.autoPotionUsed !== 'fairy_in_a_bottle') {
          fail(area, '瓶中仙子：引擎没有标记 autoPotionUsed，store 无法扣除玩家身上的药水');
        }
        if (after.combat!.potions.some(x => x?.id === 'fairy_in_a_bottle')) {
          fail(area, '瓶中仙子：触发后仍留在战斗药水快照里，同一场战斗会反复复活');
        }
      }
      checks++;
    }
  }
}

// ============================================================
// 7.7 遗物覆盖率（静态）：哪些遗物真的会产生效果
// ============================================================
function checkRelicCoverage() {
  const area = '遗物覆盖';
  const unimplemented = getUnimplementedRelics(RELICS);
  const implemented = RELICS.length - unimplemented.length;

  checks++;
  console.log(`  [${area}] ${implemented}/${RELICS.length} 个遗物已接上效果`);

  // 按原因归类，便于分批补齐
  const byReason = new Map<string, string[]>();
  for (const u of unimplemented) {
    const key = u.reason.startsWith('触发时机') ? '触发时机从未派发' : 'custom 无 handler';
    if (!byReason.has(key)) byReason.set(key, []);
    byReason.get(key)!.push(u.name);
  }

  if (unimplemented.length > 0) {
    const detail = [...byReason.entries()]
      .map(([k, v]) => `${k} ${v.length} 个`)
      .join('，');
    warn(area, `仍有 ${unimplemented.length} 个遗物无效果（${detail}）`);
    // 明细放在控制台，方便逐批认领
    for (const [k, v] of byReason) {
      console.log(`      · ${k}：${v.join('、')}`);
    }
  }
}

// ============================================================
// 7.8 遗物效果（行为）：关键遗物必须真的改变战斗状态
// ============================================================
const ENERGY_RELICS = [
  'busted_crown', 'coffee_dripper', 'cursed_key', 'ectoplasm', 'fusion_hammer',
  'mark_of_pain', 'philosophers_stone', 'slavers_collar', 'sozu', 'velvet_choker',
  'runic_dome',
];

function checkRelicEffects() {
  const area = '遗物效果';

  // ---- 1. 11 个「每回合 +1 能量」的 Boss 遗物 ----
  const baseEnergy = getCharacter('ironclad').energyPerTurn;
  const brokenEnergy: string[] = [];
  for (const id of ENERGY_RELICS) {
    const def = getRelic(id);
    if (!def) { fail(area, `遗物 ${id} 不存在`); continue; }

    const p = makePlayer('ironclad');
    p.relics = [...p.relics, { ...def, counter: 0, enabled: true }];
    const rng = new RNG(20260915);
    let c = initCombat(p, [simpleEnemy(rng, 'monster', 0)], rng, 0);

    if (c.maxEnergy !== baseEnergy + 1) {
      brokenEnergy.push(`${def.name}(maxEnergy=${c.maxEnergy})`);
      continue;
    }
    // 第一回合就该拿到
    if (c.energy !== baseEnergy + 1) {
      brokenEnergy.push(`${def.name}(首回合 energy=${c.energy})`);
      continue;
    }
    // 关键回归点：过一回合后能量必须仍然是 maxEnergy，而不是被重置回基础值
    c = endTurn(c, rng);
    if (c.playerHp > 0 && c.isPlayerTurn && c.energy !== baseEnergy + 1) {
      brokenEnergy.push(`${def.name}(第 2 回合 energy=${c.energy})`);
    }
  }
  checks++;
  if (brokenEnergy.length) {
    fail(area, `${brokenEnergy.length} 个「每回合+1能量」遗物未生效：${brokenEnergy.join('、')}`);
  } else {
    console.log(`  [${area}] ${ENERGY_RELICS.length} 个每回合+1能量遗物全部生效（含第 2 回合）`);
  }

  // ---- 2. 仅第一回合生效的抽牌遗物不能污染后续回合 ----
  // 原版 Ring of the Snake / 准备袋是「战斗开始额外抽 2 张」，原先被写成每回合都多抽
  const p2 = makePlayer('ironclad');
  const bagDef = getRelic('bag_of_preparation');
  if (bagDef) {
    p2.relics = [...p2.relics, { ...bagDef, counter: 0, enabled: true }];
    const rng2 = new RNG(4242);
    let c2 = initCombat(p2, [simpleEnemy(rng2, 'monster', 0)], rng2, 0);
    const firstTurnHand = c2.hand.length;
    c2 = endTurn(c2, rng2);
    const secondTurnHand = c2.hand.length;
    checks++;
    if (c2.playerHp > 0 && firstTurnHand !== secondTurnHand + 2) {
      fail(area, `准备袋应只让首回合多抽 2 张（首回合 ${firstTurnHand} / 次回合 ${secondTurnHand}）`);
    } else {
      console.log(`  [${area}] 准备袋仅首回合 +2 抽（首回合 ${firstTurnHand} / 次回合 ${secondTurnHand}）`);
    }
  }

  // ---- 3. 玩家层字段：maxHpBonus / potionSlotsBonus 必须被消费 ----
  checks++;
  const p3 = makePlayer('ironclad');
  const beforeMaxHp = p3.maxHp;
  const beforeSlots = p3.potionSlots;
  let p3n = p3;
  for (const id of ['strawberry', 'pear', 'mango', 'potion_belt']) {
    const def = getRelic(id);
    if (!def) { fail(area, `遗物 ${id} 不存在`); continue; }
    p3n = applyRelicOnAcquire(p3n, { ...def, counter: 0, enabled: true }).player;
  }
  const hpGain = p3n.maxHp - beforeMaxHp;
  const slotGain = p3n.potionSlots - beforeSlots;
  if (hpGain !== 7 + 10 + 14) {
    fail(area, `maxHpBonus 未生效（草莓7+梨子10+芒果14 应 +31，实际 +${hpGain}）`);
  } else if (slotGain !== 2) {
    fail(area, `potionSlotsBonus 未生效（药水腰带应 +2，实际 +${slotGain}）`);
  } else {
    console.log(`  [${area}] maxHpBonus +${hpGain} / potionSlotsBonus +${slotGain} 均已消费`);
  }

  // ---- 4. 全量冒烟：逐个遗物装上去打一场，不能抛异常 ----
  checks++;
  const crashed: string[] = [];
  for (const def of RELICS) {
    try {
      const p = makePlayer('ironclad');
      p.relics = [...p.relics, { ...def, counter: def.effect.counter ?? 0, enabled: true }];
      const rng = new RNG(def.id.length * 977 + 13);
      let c = initCombat(p, [simpleEnemy(rng, 'monster', 0)], rng, 0);
      for (let t = 0; t < 3; t++) {
        const alive = c.enemies.filter(e => e.currentHp > 0);
        if (alive.length === 0) break;
        const card = c.hand.find(x => canPlayCard(x, c).ok);
        if (card) c = playCard(c, card.uid, card.target === 'enemy' ? alive[0].uid : null, p, c.relics, rng);
        c = endTurn(c, rng);
        if (isCombatOver(c)) break;
      }
      // 顺带验证 computeRelicFlags 不会崩
      computeRelicFlags(p.relics);
    } catch (err: unknown) {
      crashed.push(`${def.name}: ${(err as Error)?.message ?? err}`);
    }
  }
  if (crashed.length) {
    fail(area, `${crashed.length} 个遗物在实战中抛异常：${crashed.slice(0, 5).join(' / ')}`);
  } else {
    console.log(`  [${area}] ${RELICS.length} 个遗物逐个实战冒烟，零异常`);
  }
}

// ============================================================
// 7.6 药水击杀：用药水打死最后一个敌人必须结算胜利
// ============================================================
async function checkPotionKill(): Promise<void> {
  const area = '药水击杀';
  const S = useGame;
  const fire = POTIONS.find(p => p.id === 'fire_potion')!;
  const targetUid = setupPotionCombat(fire);

  // 把敌人压到 1 血，然后等待胜利动画结束。
  const before = S.getState();
  const oneHp = { ...before.combat!.enemies[0], currentHp: 1, maxHp: 1 };
  S.setState({ combat: { ...before.combat!, enemies: [oneHp] } });
  S.getState().usePotion(0, targetUid);
  const afterHit = S.getState().combat;
  eq(area, '火焰药水击杀唯一敌人', afterHit && isCombatOver(afterHit), 'victory');
  if (!await waitUntil(area, () => S.getState().phase === 'reward')) return;

  const reward = S.getState();
  eq(area, '领取前金币保持原值', reward.player.gold, before.player.gold);
  reward.takeGold();
  eq(area, '领取时金币只入账一次', S.getState().player.gold, before.player.gold + reward.rewardGold);
}

// ============================================================
// 7.7 敌人招式：逐招实调，找出「描述有效果但实际空转」的招式
// ============================================================
function checkEnemyMoves() {
  const area = '敌人招式';
  const noop: string[] = [];
  let total = 0;

  for (const def of ENEMIES) {
    for (const move of def.moves) {
      total++;
      const rng = new RNG(11);
      const p = makePlayer('ironclad');
      let c = initCombat(p, [createEnemy(def, 0, rng)], rng, 0);
      c = { ...c, enemies: c.enemies.map(e => setIntentFromNextMove({ ...e, nextMoveId: move.id })) };
      const before = fingerprint(c);
      let after: CombatState;
      try {
        after = executeOneEnemyAction(c, c.enemies[0].uid, rng);
      } catch (err: unknown) {
        fail(area, `${def.name}·${move.name} 执行抛异常: ${(err as Error)?.message ?? err}`);
        continue;
      }
      if (fingerprint(after) === before) noop.push(`${def.name}·${move.name}`);
    }
  }

  checks++;
  console.log(`  [${area}] 实调 ${total} 个招式`);
  if (noop.length) {
    // 「执行后状态零变化」有两种正常来源，分开报，避免把设计如此写成疑似缺陷：
    //  · 本回合本就无动作（蓄力 / 激活 / 眩晕 / 苏醒）
    //  · 需要特定场面（治疗要有受伤的同伴、重生要有掉血、支援光束要有自动机…）——这些在
    //    checkEnemyMoveEffects 里有定向断言，不是「没实现」。
    const byDesign = ['蓄力', '激活', '眩晕', '本回合无动作'];
    const needsScene = ['治疗', '重生', '加速', '支援光束', '蓄能', '沉睡'];
    const unexplained = noop.filter(n =>
      !byDesign.some(k => n.includes(k)) && !needsScene.some(k => n.includes(k)));
    const designed = noop.filter(n => !unexplained.includes(n));
    if (designed.length > 0) {
      console.log(`  [${area}] 另有 ${designed.length} 个招式在本场景里无变化（本回合无动作 / 需特定场面，已有定向断言）：${designed.join('、')}`);
    }
    if (unexplained.length) {
      warn(area, `${unexplained.length} 个招式执行后无任何状态变化且不在「设计如此 / 已有定向断言」名单里：${unexplained.join('、')}`);
    }
  }
}

// ============================================================
// 8.5 流程推进：走地图 / 楼层计数 / 各房间不抛异常
// ============================================================
function checkRunProgression() {
  const area = '流程推进';
  const S = useGame;
  S.getState().startGame('ironclad', 0);

  const start = getAvailableNodes(S.getState().map);
  if (start.length === 0) { fail(area, '地图没有可前往的起始节点'); return; }
  S.getState().visitNode(start[0].id);

  let visited = 1;
  const rooms = new Set<string>();
  for (let i = 0; i < 14; i++) {
    const st = S.getState();
    rooms.add(st.phase);
    // 模拟玩家把当前房间处理完，或战斗结束
    if (st.phase === 'combat') {
      S.setState({ phase: 'map', combat: null });
    } else if (st.phase === 'reward' || st.phase === 'rest' || st.phase === 'shop') {
      S.setState({ phase: 'map', shopState: null });
    } else if (st.phase === 'event') {
      S.setState({ phase: 'map', currentEvent: null, eventSelect: null, eventResult: null });
    }
    if (S.getState().phase === 'defeat' || S.getState().phase === 'victory' || S.getState().phase === 'boss_victory') break;

    const avail = getAvailableNodes(S.getState().map);
    if (avail.length === 0) break;
    try {
      S.getState().visitNode(avail[0].id);
    } catch (err: unknown) {
      fail(area, `访问节点抛异常: ${(err as Error)?.message ?? err}`);
      break;
    }
    visited++;
  }

  checks++;
  const floor = S.getState().floor;
  if (floor !== visited) {
    fail(area, `访问了 ${visited} 个节点，但 floor=${floor}（楼层计数应与访问节点数一致）`);
  }
  console.log(`  [${area}] 连续走过 ${visited} 个节点，经过阶段：${[...rooms].join('/')}`);
}

// ============================================================
// 8.6 跑局存档：刷新页面后必须能回到原进度
// ============================================================
async function checkRunPersistence(): Promise<void> {
  const area = '跑局存档';
  const S = useGame;

  S.getState().discardSavedRun();
  S.getState().startGame('ironclad', 0);
  const firstNode = getAvailableNodes(S.getState().map)[0];
  if (!firstNode) { fail(area, '地图没有可前往的起始节点'); return; }
  S.getState().visitNode(firstNode.id);

  // 进入房间后应已经提交存档。
  await waitUntil('跑局存档写入 localStorage', () =>
    !!(globalThis as any).localStorage?.getItem('sts_run'));

  checks++;
  const raw = (globalThis as any).localStorage?.getItem('sts_run');
  if (!S.getState().hasSavedRun || !raw) {
    fail(area, '推进流程后没有写入跑局存档（浏览器刷新 = 整局作废）');
    return;
  }

  // 存档必须能通过 JSON 往返（类实例 / 循环引用会在这里暴露）
  let parsed: any = null;
  try {
    parsed = JSON.parse(raw);
  } catch (err: unknown) {
    fail(area, `存档不是合法 JSON: ${(err as Error)?.message ?? err}`);
    return;
  }
  if (!parsed?.state?.player || typeof parsed.rngState !== 'number') {
    fail(area, '存档缺少 player 或 rng 状态，恢复后随机序列会错位');
    return;
  }

  const before = S.getState();
  const snap = {
    phase: before.phase,
    floor: before.floor,
    act: before.act,
    hp: before.player.hp,
    maxHp: before.player.maxHp,
    gold: before.player.gold,
    deckSize: before.player.deck.length,
    relicIds: before.player.relics.map(r => r.id).join(','),
    // 遭遇组进度（Easy/Hard Pool 用）：不随存档走的话，读档后新手场会重来
    combatsThisAct: before.combatsThisAct ?? 0,
  };

  // 模拟「刷新页面」：把内存里的状态改乱，再从存档恢复
  S.setState({
    floor: 999,
    player: { ...before.player, hp: 1, gold: 0, deck: [] },
    combatsThisAct: 999,
  });
  localStorage.setItem('sts_run', raw);
  S.getState().continueRun();

  const after = S.getState();
  checks++;
  const restored = after.phase === snap.phase
    && after.floor === snap.floor
    && after.act === snap.act
    && after.player.hp === snap.hp
    && after.player.maxHp === snap.maxHp
    && after.player.gold === snap.gold
    && after.player.deck.length === snap.deckSize
    && after.player.relics.map(r => r.id).join(',') === snap.relicIds
    && (after.combatsThisAct ?? 0) === snap.combatsThisAct;
  if (!restored) {
    fail(area, `恢复后与存档不一致：期望 floor=${snap.floor} hp=${snap.hp} gold=${snap.gold} `
      + `deck=${snap.deckSize} combatsThisAct=${snap.combatsThisAct}，`
      + `实际 floor=${after.floor} hp=${after.player.hp} gold=${after.player.gold} `
      + `deck=${after.player.deck.length} combatsThisAct=${after.combatsThisAct}`);
    return;
  }

  // 战斗中途存档：恢复后必须可操作（不能卡在「敌人正在行动」）
  let guard = 0;
  while (S.getState().phase !== 'combat' && guard++ < 12) {
    const st = S.getState();
    if (st.phase === 'reward' || st.phase === 'rest' || st.phase === 'shop') {
      S.setState({ phase: 'map', shopState: null });
    } else if (st.phase === 'event') {
      S.setState({ phase: 'map', currentEvent: null, eventSelect: null, eventResult: null });
    }
    const avail = getAvailableNodes(S.getState().map);
    if (avail.length === 0) break;
    S.getState().visitNode(avail[0].id);
  }

  checks++;
  if (S.getState().phase !== 'combat' || !S.getState().combat) {
    warn(area, `走了 ${guard} 步仍没进入战斗，战斗中途存档未覆盖到`);
    return;
  }

  // 模拟「敌人回合动画播到一半时刷新」
  const cb = S.getState().combat!;
  S.setState({
    combat: { ...cb, animating: true, isPlayerTurn: false, cardSelect: { reason: 'discard', count: 1, allowCancel: true, prompt: 'x', selected: [] } },
  });
  await waitUntil('战斗中途状态落盘', () => {
    const dump = (globalThis as any).localStorage?.getItem('sts_run');
    if (!dump) return false;
    try {
      const parsed = JSON.parse(dump) as { state?: { combat?: { animating?: boolean } } };
      return parsed.state?.combat?.animating === true;
    } catch {
      return false;
    }
  });
  S.getState().continueRun();

  const c2 = S.getState().combat;
  if (!c2) {
    fail(area, '战斗中途存档恢复后战斗丢失');
  } else if (c2.animating || !c2.isPlayerTurn || c2.cardSelect?.reason !== 'discard') {
    fail(area, '战斗中途存档恢复后卡在不可操作状态'
      + `（animating=${c2.animating} isPlayerTurn=${c2.isPlayerTurn} cardSelect=${!!c2.cardSelect}）`);
  } else {
    console.log(`  [${area}] 存档往返一致 + 战斗中恢复可操作（floor=${after.floor} 阶段=${after.phase}）`);
  }

  S.getState().discardSavedRun();
}

async function checkCommittedRunActions() {
  const area = '回合断点与奖励幂等';
  const store = useGame;
  store.getState().startGame('ironclad', 0, '178654');
  eq(area, '数字种子可直接重放', store.getState().seed, 178654);
  store.getState().visitNode(getAvailableNodes(store.getState().map)[0].id);
  const initial = store.getState();
  const first = initial.combat!.enemies[0];
  store.setState({ combat: { ...initial.combat!, enemies: [first, { ...first, uid: 'e_9000000' }] } });
  store.getState().endPlayerTurn();
  store.getState().endPlayerTurn();
  if (!await waitUntil('第一名敌人已经结算', () => store.getState().enemyTurn?.remaining.length === 1)) return;
  const checkpoint = localStorage.getItem('sts_run')!;
  const snapshot = () => {
    const state = store.getState();
    return JSON.stringify([state.combat?.playerHp, state.combat?.turn,
      state.combat?.hand.map(card => card.id), state.combat?.enemies.map(enemy => enemy.moveHistory), state.rng.getState()]);
  };
  if (!await waitUntil('原回合结束', () => store.getState().combat?.turn === 2)) return;
  const expected = snapshot();
  localStorage.setItem('sts_run', checkpoint);
  store.getState().continueRun();
  if (!await waitUntil('恢复回合结束', () => store.getState().combat?.turn === 2)) return;
  eq(area, '读档后只执行剩余敌人并保留随机序列', snapshot(), expected);

  const card = { ...getCard('strike_r')!, uid: nextCardUid(), upgraded: false, upgradeCount: 0 };
  const { player } = store.getState();
  store.setState({ phase: 'reward', combat: null, rewardCards: [card], rewardGold: 20, rewardRelic: null, rewardPotion: null });
  store.getState().chooseRewardCard(card);
  store.getState().chooseRewardCard(card);
  store.getState().continueRun();
  store.getState().takeGold();
  store.getState().takeGold();
  eq(area, '牌和金币只领取一次', `${store.getState().player.deck.length}/${store.getState().player.gold}`, `${player.deck.length + 1}/${player.gold + 20}`);
  store.setState({ phase: 'boss_victory' });
  store.getState().continueRun();
  eq(area, '首领结算可以续玩', store.getState().phase, 'boss_victory');
  store.getState().nextAct();
  store.getState().nextAct();
  eq(area, '跨幕只执行一次', store.getState().act, 2);

  for (const version of [1, 2]) {
    store.getState().startGame('watcher', 0, '5078');
    const legacy = JSON.parse(localStorage.getItem('sts_run')!);
    legacy.v = version;
    delete legacy.state.enemyTurn;
    delete legacy.state.pendingRelicPickup;
    delete legacy.state.firstActContract;
    delete legacy.state.visitedRegionalEvents;
    if (version === 1) delete legacy.state.player.runMode;
    localStorage.setItem('sts_run', JSON.stringify(legacy));
    store.getState().continueRun();
    eq(area, `旧存档 v${version} 能恢复`, [store.getState().phase, store.getState().seed, store.getState().player.runMode].join('/'),
      `map/5078/${version === 1 ? 'relaxed' : 'standard'}`);
  }
}

async function checkRegionalActOne() {
  const area = '第一幕地区、交易与路线';
  for (const region of ['foundry', 'saltworks'] as const) {
    const rules = ACT_ONE_REGIONS[region];
    let invalid = 0;
    for (let seed = 1; seed <= 32; seed++) {
      const map = generateMap(seed, 1, { region });
      const reach = new Set<string>(['boss']);
      for (const node of map.nodes) if (node.edges.some(id => reach.has(id))) reach.add(node.id);
      if (map.bossId !== rules.boss || !map.nodes.some(node => node.type === 'elite') || reach.size !== map.nodes.length) invalid++;
    }
    eq(area, `${region} 32 个种子均有可达首领与精英`, invalid, 0);
    const rng = new RNG(555);
    eq(area, `${region} 首领与地图一致`, spawnEnemiesWithMeta('boss', 1, rng, 0, { region }).enemies[0]?.def.id, rules.boss);
    const allEncounters = [...rules.early, ...rules.late].flat();
    eq(area, `${region} 遭遇数据完整`, allEncounters.every(id => !!getEnemy(id)), true);
  }

  const store = useGame;
  store.getState().startGame('defect', 0, 'SHAFT012', 'standard', true);
  store.getState().continueRun();
  eq(area, '出发界面可续玩', store.getState().phase, 'departure');
  store.getState().chooseDeparture('saltworks', 'temper');
  eq(area, '交易应用到招牌牌', !!store.getState().player.deck.find(card => card.id === 'zap')?.upgraded, true);
  const regionState = store.getState();
  store.getState().chooseDeparture('foundry', 'supplies');
  eq(area, '选择路线后重复操作不扣资源', store.getState().player.gold, regionState.player.gold);
  eq(area, '已选地区', store.getState().map.region, 'saltworks');
  store.getState().visitNode(getAvailableNodes(store.getState().map)[0].id);
  const upgradedZap = store.getState().player.deck.find(card => card.id === 'zap')!;
  eq(area, '淬火后的电击使用升级后的费用', getCardCost(upgradedZap, store.getState().combat!), 0);

  store.getState().startGame('ironclad', 0, 'SHAFT012', 'standard', true);
  store.getState().chooseDeparture('foundry', 'contract');
  const map = store.getState().map;
  const start = getAvailableNodes(map)[0];
  store.setState({ map: { ...map, nodes: map.nodes.map(node => node.id === start.id ? { ...node, type: 'elite' } : node) } });
  store.getState().visitNode(start.id);
  const { combat, player, rng } = store.getState();
  const fire = POTIONS.find(potion => potion.id === 'fire_potion')!;
  const foe = { ...combat!.enemies[0], currentHp: 1, block: 0, buffs: [] };
  const expected = CONTRACT_REWARD + computeCombatGold(new RNG(rng.getState()).int(10, 25), 'elite', 0);
  store.setState({ player: { ...player, potions: [fire] }, combat: { ...combat!, enemies: [foe] } });
  store.getState().usePotion(0, foe.uid);
  if (!await waitUntil('精英委托兑现', () => store.getState().phase === 'reward')) return;
  eq(area, '精英额外金币结算', store.getState().rewardGold, expected);
  eq(area, '完成后清除委托', store.getState().firstActContract, false);
  store.getState().continueRun();
  eq(area, '读档后奖励保留原数值', store.getState().rewardGold, expected);
  console.log(`  [${area}] 两条地区以 64 张地图验证，交易与精英委托已实调`);
}

function checkSeededDraftAndOrbs() {
  const area = '种子战斗与能量球';
  const rng = new RNG(58);
  const silent = makePlayer('silent');
  const combat = initCombat(silent, [simpleEnemy(rng)], rng);
  const dagger = { ...getCard('dagger_throw')!, uid: nextCardUid(), upgraded: false, upgradeCount: 0 };
  const one = silent.deck[0];
  const other = silent.deck[1];
  const played = playCard({ ...combat, hand: [dagger, one], drawPile: [other, silent.deck[2]] }, dagger.uid, combat.enemies[0].uid, silent, combat.relics, rng);
  const settled = resolveCardSelect({ ...played, cardSelect: { ...played.cardSelect!, selected: [one.uid] } }, rng);
  eq(area, '匕首投掷只抽一次', settled.drawPile.length, 1);

  const defect = makePlayer('defect');
  const duel = initCombat(defect, [simpleEnemy(rng), simpleEnemy(rng, 'monster', 1)], rng);
  const charged = channelOrb({ ...duel, orbs: [], playerBuffs: [{ id: 'focus', amount: 1 }] }, 'lightning', 1, rng);
  const result = (seed: number) => triggerOrbPassives(charged, new RNG(seed)).enemies.map(enemy => enemy.currentHp).join(',');
  eq(area, '闪电目标可按种子重算', result(710), result(710));
  const all = triggerOrbPassives({ ...charged, playerBuffs: [...charged.playerBuffs, { id: 'electrodynamics', amount: 1 }] }, new RNG(710));
  eq(area, '电动力学和当前集中共同生效', all.enemies.map((enemy, index) => charged.enemies[index].currentHp - enemy.currentHp).join(','), '3,3');
}


// ============================================================
// 9.1 卡牌数值核对：声明值必须等于实测值
// ============================================================
// 口径：只核对**没有 custom 字段**的卡（这类卡的效果完全由声明式字段表达，
// 期望值与实测值应当严格相等）。带 custom 的卡效果由代码计算（如肉体冲撞按格挡、
// 重刃按力量），不适用「声明值 == 实测值」，由「全卡牌可打出」那节保证它们有效果。
const NUMERIC_CARD_FIELDS = [
  'damage', 'block', 'heal', 'selfDamage', 'maxHpGain', 'energyGain',
  'vulnerable', 'weak', 'frail', 'poison', 'strength', 'dexterity', 'focus',
] as const;

function checkCardNumbers() {
  const area = '卡牌数值';
  const rng = new RNG(20260916);
  const mismatches: string[] = [];
  let verified = 0;

  for (const def of ALL_CARDS) {
    if (def.rarity === 'special') continue;   // 状态/诅咒不可打出
    if (def.keywords?.unplayable) continue;
    if (def.cost === -1) continue;            // X 费牌数值随 xValue 变

    for (const upgraded of [false, true]) {
      const eff: Record<string, unknown> = upgraded
        ? ((def as unknown as { upgradedEffects?: Record<string, unknown> }).upgradedEffects ?? def.effects as unknown as Record<string, unknown>)
        : (def.effects as unknown as Record<string, unknown>);
      if (!eff || eff.custom) continue;
      // 这些字段会把效果推迟到选牌流程，实测口径不成立
      if (eff.discard || eff.discardAndDraw || eff.exhaustFromHand
        || eff.returnToHand || eff.putOnTop || eff.randomHits) continue;

      const asserted = NUMERIC_CARD_FIELDS.filter(f => typeof eff[f] === 'number' && (eff[f] as number) > 0);
      if (asserted.length === 0) continue;

      // 干净的基线：无遗物、无 buff、敌人无格挡且血厚
      const base = makePlayer(def.character as never);
      const p: PlayerState = { ...base, relics: [], deck: [] };
      const enemy = { ...simpleEnemy(rng, 'monster', 0), currentHp: 9999, maxHp: 9999, block: 0, buffs: [], isDead: false };
      let c = initCombat(p, [enemy], rng, 0);
      const card: CardInstance = {
        ...def, uid: 'num_probe', upgraded, upgradeCount: upgraded ? 1 : 0, costThisTurn: 0,
      };
      c = {
        ...c,
        relics: [],
        hand: [card],
        drawPile: [],
        discardPile: [],
        energy: 99,
        maxEnergy: 99,
        playerBlock: 0,
        playerHp: Math.floor(c.playerMaxHp / 2),   // 留出治疗空间
        playerBuffs: [],
      };

      const target = c.enemies[0];
      const before = {
        hp: c.playerHp, maxHp: c.playerMaxHp, block: c.playerBlock, energy: c.energy,
        enemyHp: target.currentHp,
        enemyBuffs: new Map(target.buffs.map(b => [String(b.id), b.amount])),
        playerBuffs: new Map<string, number>(),
      };
      let out: CombatState;
      try {
        out = playCard(c, 'num_probe', def.target === 'enemy' || def.target === 'random_enemy' ? target.uid : null, p, [], rng);
      } catch (err: unknown) {
        fail(area, `${def.name}${upgraded ? '+' : ''} 打出抛异常：${(err as Error)?.message ?? err}`);
        continue;
      }
      checks++;
      verified++;

      const tag = `${def.name}${upgraded ? '+' : ''}`;
      const enemyAfter = out.enemies[0];
      const pBuff = (id: string) => out.playerBuffs.find(b => String(b.id) === id)?.amount ?? 0;

      for (const f of asserted) {
        const declared = eff[f] as number;
        let actual: number | null = null;
        let expected = declared;
        switch (f) {
          case 'damage':
            actual = before.enemyHp - (enemyAfter?.currentHp ?? 0);
            expected = declared * ((eff.hits as number) ?? 1);
            break;
          case 'block': actual = out.playerBlock - before.block; break;
          case 'heal':
            actual = out.playerHp - before.hp;
            expected = Math.min(declared, before.maxHp - before.hp);
            break;
          case 'maxHpGain': actual = out.playerMaxHp - before.maxHp; break;
          case 'selfDamage': actual = before.hp - out.playerHp; break;
          case 'energyGain': actual = out.energy - before.energy; break;
          case 'vulnerable': case 'weak': case 'frail': case 'poison':
            actual = (enemyAfter?.buffs.find(b => String(b.id) === f)?.amount ?? 0)
              - (before.enemyBuffs.get(f) ?? 0);
            break;
          case 'strength': case 'dexterity': case 'focus':
            actual = pBuff(f);
            break;
          default: actual = null;
        }
        if (actual === null) continue;
        if (actual !== expected) {
          mismatches.push(`${tag}.${f}: 数据声明 ${declared}，实测 ${actual}（期望 ${expected}）`);
        }
      }
    }
  }

  console.log(`  [${area}] 逐张核对 ${verified} 次（基础版 + 升级版，仅无 custom 的卡）`);
  if (mismatches.length > 0) {
    for (const m of mismatches.slice(0, 15)) fail(area, m);
    if (mismatches.length > 15) fail(area, `……另有 ${mismatches.length - 15} 处数值不一致`);
  }
}

// ============================================================
// 9.2 事件逐条选项实调
// ============================================================
// 口径：把每个事件的**每一条选项**都真跑一遍，断言确实产生了变化
// （玩家数值/牌组/遗物/药水/阶段/选牌面板/结果面板 任一变化）。
function checkEventChoices() {
  const area = '事件选项';
  const S = useGame;
  const noop: string[] = [];
  let tested = 0;

  for (const ev of EVENTS) {
    for (let ci = 0; ci < ev.choices.length; ci++) {
      const choice = ev.choices[ci];
      S.getState().startGame('ironclad', 0);
      const st0 = S.getState();
      // 富状态：金币充足、满血、牌组够厚、带两件非初始遗物（damageEquipment 用）
      const extraRelics = RELICS
        .filter(r => r.rarity !== 'starter' && !st0.player.relics.some(pr => pr.id === r.id))
        .slice(0, 2)
        .map(r => ({ ...r, counter: 0, enabled: true }));
      S.setState({
        phase: 'event',
        currentEvent: ev,
        eventSelect: null,
        eventResult: null,
        player: {
          ...st0.player,
          hp: st0.player.maxHp,
          gold: 9999,
          relics: [...st0.player.relics, ...extraRelics],
        },
      });

      const before = globalSig(S.getState());
      const beforePhase = S.getState().phase;
      try {
        S.getState().chooseEventChoice(ci);
      } catch (err: unknown) {
        fail(area, `事件「${ev.name}」选项 ${ci + 1}（${choice.text}）抛异常：${(err as Error)?.message ?? err}`);
        continue;
      }
      tested++;
      const after = S.getState();
      const changed = globalSig(after) !== before
        || after.phase !== beforePhase
        || !!after.eventSelect
        || !!after.eventResult;
      if (!changed) noop.push(`${ev.name} / ${choice.text}`);
      checks++;
    }
  }

  console.log(`  [${area}] 实调 ${tested} 条事件选项`);
  if (noop.length > 0) {
    for (const x of noop.slice(0, 12)) fail(area, `选项结算后毫无变化：${x}`);
    if (noop.length > 12) fail(area, `……另有 ${noop.length - 12} 条`);
  }
}


// ============================================================
// 9.3 新遗物定向断言
// ============================================================
// 覆盖率是静态判定（「数据里写了 custom、引擎里有 handler」），
// 之前出过假阳性（时机错配导致 handler 永不执行但被算作已实现）。
// 这里对每个新接上的遗物做一次**行为**断言：真的改变了状态才算数。
function relicInst(id: string, counter = 0): RelicInstance {
  const def = getRelic(id);
  if (!def) throw new Error(`遗物不存在: ${id}`);
  return { ...def, counter, enabled: true };
}

/** 造一条「纯问号房」的链式地图，用于验证问号房相关的遗物 */
function eventChainMap(count: number) {
  const nodes = [];
  for (let i = 0; i < count; i++) {
    nodes.push({
      id: `e${i}`, x: 3, y: MAP_DIMENSIONS.startRow - i, type: 'event' as const,
      edges: i < count - 1 ? [`e${i + 1}`] : [],
      visited: false, current: false,
    });
  }
  return { nodes, act: 1, currentNodeId: null, bossId: null };
}

/** 连续走进 count 个问号房，返回每次的结果 */
function walkEventRooms(relicIds: string[], count: number) {
  const S = useGame;
  S.getState().startGame('ironclad', 0);
  const base = S.getState().player.relics;
  S.setState({
    map: eventChainMap(count),
    player: { ...S.getState().player, relics: [...base, ...relicIds.map(id => relicInst(id))] },
  });
  const out: { treasure: boolean; event: GameEvent | null }[] = [];
  for (let i = 0; i < count; i++) {
    S.getState().visitNode(`e${i}`);
    const st = S.getState();
    out.push({ treasure: st.phase === 'reward', event: st.currentEvent });
    S.setState({ phase: 'map', currentEvent: null, eventSelect: null, eventResult: null, shopState: null });
  }
  return out;
}

/** 走完一场真实战斗（进入怪物节点 → 把敌人打到 1 血 → 全部打死 → 等奖励生成） */
async function winOneCombat(extraRelicId?: string) {
  const S = useGame;
  S.getState().startGame('ironclad', 0);
  // startGame 每次用新种子（遭遇可能是 2~3 只怪），这里统一成固定种子，
  // 让「带遗物 / 不带遗物」两次跑到同一张地图、同一场遭遇，对比才成立
  S.setState({ rng: new RNG(20260918) });
  if (extraRelicId) {
    S.setState({
      player: { ...S.getState().player, relics: [...S.getState().player.relics, relicInst(extraRelicId)] },
    });
  }
  const start = getAvailableNodes(S.getState().map);
  S.getState().visitNode(start[0].id);
  let st = S.getState();
  if (st.phase !== 'combat' || !st.combat) throw new Error('未能进入战斗');

  // 每个敌人都配一张 0 费打击（遭遇可能是多只怪，只打死一只战斗不会结束）
  const strike = getCard('strike_r')!;
  const uids = st.combat.enemies.map(() => nextCardUid());
  S.setState({
    combat: {
      ...st.combat,
      enemies: st.combat.enemies.map(e => ({ ...e, currentHp: 1, block: 0 })),
      hand: uids.map(uid => ({ ...strike, uid, upgraded: false, upgradeCount: 0, costThisTurn: 0 })),
      energy: 9,
    },
  });
  for (const uid of uids) {
    const cur = S.getState();
    if (!cur.combat) break;
    const alive = cur.combat.enemies.find(e => !e.isDead && e.currentHp > 0);
    if (!alive) break;
    if (!cur.combat.hand.some(h => h.uid === uid)) break;
    S.getState().playCardFromHand(uid, alive.uid);
  }
  // 「击杀 → 战斗结束」中间有 ANIM.postCombatEndMs 的延后，轮询等 phase 变化
  await waitUntil(`战斗结束（打死 ${uids.length} 个敌人）`, () => S.getState().phase !== 'combat');
  return S.getState();
}

function checkDirectedRelicEffects() {
  const area = '新遗物断言';
  const S = useGame;
  const rng = new RNG(424242);

  // ---- 悬浮风筝：每回合第一次弃牌 +1 能量 ----
  {
    const p = makePlayer('ironclad');
    const e = { ...simpleEnemy(rng, 'monster', 0), currentHp: 999, maxHp: 999, block: 0, buffs: [] };
    let c = initCombat(p, [e], rng, 0);
    c = { ...c, relics: [relicInst('hovering_kite')], energy: 3, maxEnergy: 3, hand: c.hand.slice(0, 2), playerBuffs: [] };
    const uid = c.hand[0].uid;
    const discarded = resolveCardSelect(
      { ...c, cardSelect: { reason: 'discard', count: 1, allowCancel: false, prompt: '', selected: [uid], source: 'hand' } as CombatState['cardSelect'] },
      rng
    );
    eq(area, '悬浮风筝：本回合首次弃牌 +1 能量', discarded.energy, 4);
    // 同回合第二次弃牌不应再加
    const uid2 = discarded.hand[0]?.uid;
    const again = uid2
      ? resolveCardSelect(
        { ...discarded, cardSelect: { reason: 'discard', count: 1, allowCancel: false, prompt: '', selected: [uid2], source: 'hand' } as CombatState['cardSelect'] },
        rng
      )
      : discarded;
    eq(area, '悬浮风筝：同回合第二次弃牌不再加能量', again.energy, 4);
  }

  // ---- 赌徒筹码：开局弃掉起手牌并重抽等量 ----
  {
    const p = makePlayer('ironclad');
    const e0 = simpleEnemy(rng, 'monster', 0);
    const plain = initCombat(p, [{ ...e0, currentHp: 999, maxHp: 999 }], new RNG(7), 0);
    const withChip = initCombat(
      { ...p, relics: [relicInst('gambling_chip')] },
      [{ ...e0, currentHp: 999, maxHp: 999 }], new RNG(7), 0
    );
    eq(area, '赌徒筹码：起手牌张数不变', withChip.hand.length, plain.hand.length);
    const before = plain.hand.map(x => x.id).join(',');
    const after = withChip.hand.map(x => x.id).join(',');
    if (before === after) fail(area, '赌徒筹码：起手牌没有被弃掉重抽（与不带遗物完全相同）');
    checks++;
  }

  // ---- 念珠手链：问号房不再出现带战斗的事件 ----
  {
    const rooms = walkEventRooms(['juzu_bracelet'], 14);
    const combatEvents = rooms.filter(r => r.event
      && r.event.choices.some(ch => ch.outcome.enterCombat || ch.outcome.combatEnemy));
    eq(area, '念珠手链：14 个问号房中不含战斗事件', combatEvents.length, 0);
    if (rooms.every(r => r.treasure)) fail(area, '念珠手链：14 个问号房全变成宝箱，显然不对');
  }

  // ---- 小箱子：每第 4 个问号房变宝箱 ----
  {
    const rooms = walkEventRooms(['tiny_chest'], 10);
    const treasureAt = rooms.map((r, i) => (r.treasure ? i + 1 : 0)).filter(Boolean);
    eq(area, '小箱子：第 4 / 8 个问号房变成宝箱', treasureAt.join(','), '4,8');
  }

  // ---- 勇气投石索：地图精英概率提高 ----
  {
    let plain = 0;
    let boosted = 0;
    for (let seed = 1; seed <= 40; seed++) {
      plain += generateMap(seed, 1).nodes.filter(n => n.type === 'elite').length;
      boosted += generateMap(seed, 1, { eliteChanceMultiplier: 2 }).nodes.filter(n => n.type === 'elite').length;
    }
    if (boosted <= plain) {
      fail(area, `勇气投石索：40 张地图的精英数没有提高（${plain} → ${boosted}）`);
    }
    checks++;
    // 同一 seed 下不带倍率时必须与旧行为一致（默认分布不能被改坏）
    const a = generateMap(5, 1).nodes.map(n => `${n.id}:${n.type}`).join(',');
    const b = generateMap(5, 1, { eliteChanceMultiplier: 1 }).nodes.map(n => `${n.id}:${n.type}`).join(',');
    if (a !== b) fail(area, '勇气投石索：倍率为 1 时地图生成结果与默认不一致');
    checks++;
  }

  // ---- 飞翼之靴：可前往任意未访问节点（Boss 除外）----
  {
    const map = generateMap(11, 1);
    const normal = getAvailableNodes(map);
    const free = getAvailableNodes(map, { anyNode: true });
    if (free.length <= normal.length) {
      fail(area, `飞翼之靴：可选节点没有变多（${normal.length} → ${free.length}）`);
    }
    checks++;
    if (free.some(n => n.type === 'boss')) fail(area, '飞翼之靴：Boss 节点不应被跳过');
    checks++;
    if (canVisitNode(map, 'boss', { anyNode: true })) fail(area, '飞翼之靴：canVisitNode 放行了 Boss');
    checks++;
  }

  // ---- 鸣碗：跳过卡牌奖励换 2 点最大生命 ----
  {
    S.getState().startGame('ironclad', 0);
    const base = S.getState();
    S.setState({
      phase: 'reward',
      rewardCards: [getCard('strike_r')!],
      rewardGold: 0,
      rewardRelic: null,
      rewardPotion: null,
      player: { ...base.player, relics: [...base.player.relics, relicInst('singing_bowl')] },
    });
    const hp0 = S.getState().player.hp;
    const max0 = S.getState().player.maxHp;
    S.getState().chooseRewardCard(null);
    eq(area, '鸣碗：跳过奖励最大生命 +2', S.getState().player.maxHp, max0 + 2);
    eq(area, '鸣碗：跳过奖励当前生命 +2', S.getState().player.hp, hp0 + 2);
  }

  // ---- 篝火四件套 ----
  {
    // 捕梦网
    S.getState().startGame('ironclad', 0);
    S.setState({
      phase: 'rest',
      player: { ...S.getState().player, relics: [...S.getState().player.relics, relicInst('dream_catcher')] },
    });
    const deck0 = S.getState().player.deck.length;
    S.getState().restDreamCatcher();
    eq(area, '捕梦网：给出 3 张候选', S.getState().restCardChoices.length, 3);
    S.getState().restPickDreamCard(0);
    eq(area, '捕梦网：选完后牌组 +1', S.getState().player.deck.length, deck0 + 1);
    eq(area, '捕梦网：选完回到地图', S.getState().phase, 'map');

    // 吉里亚
    S.getState().startGame('ironclad', 0);
    S.setState({
      phase: 'rest',
      player: { ...S.getState().player, relics: [...S.getState().player.relics, relicInst('girya')] },
    });
    for (let i = 0; i < 3; i++) {
      S.setState({ phase: 'rest' });
      S.getState().restGirya();
    }
    eq(area, '吉里亚：最多锻炼 3 次', getRelicCounter(S.getState().player.relics, 'girya'), 3);
    S.setState({ phase: 'rest' });
    S.getState().restGirya();
    eq(area, '吉里亚：第 4 次不再增加', getRelicCounter(S.getState().player.relics, 'girya'), 3);
    {
      const p = { ...makePlayer('ironclad'), relics: [relicInst('girya', 3)] };
      const c = initCombat(p, [simpleEnemy(rng, 'monster', 0)], rng, 0);
      const str = c.playerBuffs.find(b => b.id === 'strength')?.amount ?? 0;
      eq(area, '吉里亚：战斗开始按已锻炼次数给力量', str, 3);
    }

    // 和平烟斗
    S.getState().startGame('ironclad', 0);
    S.setState({
      phase: 'rest',
      player: { ...S.getState().player, relics: [...S.getState().player.relics, relicInst('peace_pipe')] },
    });
    const deckBefore = S.getState().player.deck.length;
    const target = S.getState().player.deck[0].uid;
    S.getState().restMeditate(target);
    eq(area, '和平烟斗：牌组 -1', S.getState().player.deck.length, deckBefore - 1);
    eq(area, '和平烟斗：移完回到地图', S.getState().phase, 'map');

    // 铲子
    // ⚠️ 必须给固定种子：不开局种子时 startGame 用随机种子，挖掘出的遗物每次不同，
    //    而「需要选牌的遗物」是挂到 pendingRelicPickup 上延后入袋的 —— 于是这条断言
    //    会偶发失败（实测：连跑 4 次里挂 1 次）。这里同时固定种子并把两种合法结果都认掉。
    S.getState().startGame('ironclad', 0, 'SHOVEL-DIG');
    S.setState({
      phase: 'rest',
      player: { ...S.getState().player, relics: [...S.getState().player.relics, relicInst('shovel')] },
    });
    const relicBefore = S.getState().player.relics.length;
    S.getState().restDig();
    const relicAfter = S.getState().player.relics.length;
    const pickup = S.getState().pendingRelicPickup;
    checks++;
    if (relicAfter === relicBefore + 1) {
      console.log(`  [${area}] 铲子：篝火挖掘获得一件遗物`);
    } else if (relicAfter === relicBefore && pickup) {
      // 挖到的是「需要选牌」的遗物 → 入袋被延后，属于正常流程
      console.log(`  [${area}] 铲子：挖到需要选牌的遗物（等玩家选完才入袋）`);
    } else {
      fail(area, `铲子：篝火挖掘没给出遗物（${relicBefore} → ${relicAfter}，`
        + `pendingPickup=${pickup ? '有' : '无'}，phase=${S.getState().phase}）`);
    }
  }

  // ---- 咖啡滴壶 / 聚变锤：负面效果真的生效（noRest / noSmith 此前无人消费）----
  {
    S.getState().startGame('ironclad', 0);
    S.setState({
      phase: 'rest',
      player: { ...S.getState().player, relics: [...S.getState().player.relics, relicInst('coffee_dripper')] },
    });
    const hp0 = S.getState().player.hp;
    S.getState().restHeal();
    eq(area, '咖啡滴壶：篝火无法休息（血量不变）', S.getState().player.hp, hp0);

    S.getState().startGame('ironclad', 0);
    S.setState({
      phase: 'rest',
      player: { ...S.getState().player, relics: [...S.getState().player.relics, relicInst('fusion_hammer')] },
    });
    const upBefore = S.getState().player.deck.filter(c => c.upgraded).length;
    S.getState().restUpgrade(S.getState().player.deck[0].uid);
    eq(area, '聚变锤：篝火无法锻造（无牌被升级）', S.getState().player.deck.filter(c => c.upgraded).length, upBefore);
  }
}

// ============================================================
// 9.4 拾取时（manual_use）遗物的定向断言
// ============================================================
/**
 * 开一局并把随机源固定下来。
 * startGame 的跑局种子来自 Math.random()，不固定的话「随机获得的遗物」会在不同次运行里
 * 变成不同东西（例如额外抽到「小房子」会再多给 1 件遗物 + 1 瓶药水），
 * 断言就会时好时坏。凡是要断言「拾取时随机收益」的测试都走这里开局。
 */
function startSeededRun(seed = 20260917) {
  const S = useGame;
  S.getState().startGame('ironclad', 0);
  S.setState({ rng: new RNG(seed) });
  return S.getState();
}

function acquireRelicForTest(id: string) {
  const S = useGame;
  startSeededRun();
  S.setState({
    phase: 'reward',
    rewardRelic: getRelic(id)!,
    rewardCards: [],
    rewardGold: 0,
    rewardPotion: null,
  });
  S.getState().takeRelic();
  return S.getState();
}

function checkPickupRelics() {
  const area = '拾取遗物';
  const S = useGame;
  const rng = new RNG(20260917);

  // ---- 星盘：选 3 张转化并升级 ----
  {
    const st = acquireRelicForTest('astrolabe');
    const pick = st.pendingRelicPickup;
    if (!pick || pick.mode !== 'transform_upgrade') {
      fail(area, `星盘：没有进入选牌流程（pending=${pick ? pick.mode : 'null'}）`);
    } else {
      const deck0 = st.player.deck;
      const ids0 = deck0.map(c => c.id);
      const picked = deck0.slice(0, 3).map(c => c.uid);
      picked.forEach(u => S.getState().toggleRelicPickupCard(u));
      S.getState().confirmRelicPickup();
      const deck1 = S.getState().player.deck;
      eq(area, '星盘：牌组张数不变', deck1.length, deck0.length);
      eq(area, '星盘：选中的 3 张已升级', deck1.filter((c, i) => picked.includes(deck0[i].uid) && c.upgraded).length, 3);
      const changed = deck1.slice(0, 3).filter((c, i) => c.id !== ids0[i]).length;
      if (changed === 0) fail(area, '星盘：3 张牌没有被转化（id 完全没变）');
      checks++;
      eq(area, '星盘：选完后关闭面板', S.getState().pendingRelicPickup, null);
    }
  }

  // ---- 空笼：移除 2 张 ----
  {
    const st = acquireRelicForTest('empty_cage');
    const pick = st.pendingRelicPickup;
    if (!pick || pick.mode !== 'remove') {
      fail(area, `空笼：没有进入选牌流程（pending=${pick ? pick.mode : 'null'}）`);
    } else {
      const before = st.player.deck.length;
      st.player.deck.slice(0, 2).forEach(c => S.getState().toggleRelicPickupCard(c.uid));
      S.getState().confirmRelicPickup();
      eq(area, '空笼：移除 2 张', S.getState().player.deck.length, before - 2);
    }
  }

  // ---- 多莉的镜子：复制 1 张 ----
  {
    const st = acquireRelicForTest('dollys_mirror');
    const pick = st.pendingRelicPickup;
    if (!pick || pick.mode !== 'duplicate') {
      fail(area, `多莉的镜子：没有进入选牌流程（pending=${pick ? pick.mode : 'null'}）`);
    } else {
      const before = st.player.deck.length;
      const src = st.player.deck[0];
      S.getState().toggleRelicPickupCard(src.uid);
      S.getState().confirmRelicPickup();
      const after = S.getState().player.deck;
      eq(area, '多莉的镜子：牌组 +1', after.length, before + 1);
      eq(area, '多莉的镜子：复制的是选中的那张', after.filter(c => c.id === src.id).length,
        st.player.deck.filter(c => c.id === src.id).length + 1);
    }
  }

  // ---- 星象仪：升级 5 张 ----
  {
    const st = acquireRelicForTest('orrery');
    const pick = st.pendingRelicPickup;
    if (!pick || pick.mode !== 'upgrade') {
      fail(area, `星象仪：没有进入选牌流程（pending=${pick ? pick.mode : 'null'}）`);
    } else {
      const up0 = st.player.deck.filter(c => c.upgraded).length;
      st.player.deck.slice(0, 5).forEach(c => S.getState().toggleRelicPickupCard(c.uid));
      S.getState().confirmRelicPickup();
      eq(area, '星象仪：升级 5 张', S.getState().player.deck.filter(c => c.upgraded).length, up0 + 5);
    }
  }

  // ---- 潘多拉之盒：所有打击/防御被转化 ----
  {
    const st = acquireRelicForTest('pandoras_box');
    const left = S.getState().player.deck.filter(c =>
      c.rarity === 'basic' && (c.id.startsWith('strike') || c.id.startsWith('defend')));
    eq(area, '潘多拉之盒：牌组里不再有打击/防御', left.length, 0);
    eq(area, '潘多拉之盒：牌组张数不变', S.getState().player.deck.length, st.player.deck.length);
  }

  // ---- 李的华夫饼：回复 30 生命 + 5 最大生命 ----
  {
    startSeededRun();
    const base = S.getState().player;
    S.setState({
      phase: 'reward',
      rewardRelic: getRelic('lees_waffle')!,
      rewardCards: [], rewardGold: 0, rewardPotion: null,
      player: { ...base, hp: 10, maxHp: base.maxHp },
    });
    S.getState().takeRelic();
    eq(area, '李的华夫饼：最大生命 +5', S.getState().player.maxHp, base.maxHp + 5);
    // 提升最大生命时当前生命同步 +5（10 + 30 + 5）
    eq(area, '李的华夫饼：回复 30 点生命（含最大生命 +5 的同步）', S.getState().player.hp, 45);
  }

  // ---- 召唤之铃：+1 遗物 / +1 药水 / +1 诅咒 ----
  {
    startSeededRun();
    const base = S.getState().player;
    S.setState({
      phase: 'reward',
      rewardRelic: getRelic('calling_bell')!,
      rewardCards: [], rewardGold: 0, rewardPotion: null,
    });
    S.getState().takeRelic();
    const after = S.getState().player;
    // 自身 + 额外 1 件是保证量；额外那件是随机遗物，若它本身也是拾取类（如小房子）
    // 会再追加遗物/药水，所以这里断言「至少」，并单独确认自身确实加入了。
    if (after.relics.length < base.relics.length + 2) {
      fail(area, `召唤之铃：遗物应至少 +2，实测 ${base.relics.length} → ${after.relics.length}`);
    }
    if (!after.relics.some(r => r.id === 'calling_bell')) fail(area, '召唤之铃：自身没有加入遗物列表');
    if (after.potions.length < 1) fail(area, `召唤之铃：应至少 +1 瓶药水，实测 ${after.potions.length}`);
    const cursesBefore = base.deck.filter(c => c.type === 'curse').length;
    const cursesAfter = after.deck.filter(c => c.type === 'curse').length;
    if (cursesAfter < cursesBefore + 1) {
      fail(area, `召唤之铃：应至少 +1 张诅咒，实测 ${cursesBefore} → ${cursesAfter}`);
    }
    checks += 4;
    eq(area, '召唤之铃：加进来的确实是诅咒',
      after.deck[after.deck.length - 1].type, 'curse');
  }

  // ---- 小房子：最大生命 +1 / +50 金币 / 药水 / 遗物 / 三选一 ----
  {
    startSeededRun();
    const base = S.getState().player;
    S.setState({
      phase: 'reward',
      rewardRelic: getRelic('tiny_house')!,
      rewardCards: [], rewardGold: 0, rewardPotion: null,
    });
    S.getState().takeRelic();
    const st = S.getState();
    console.log('[DBG 小房子] char =', st.player.character,
      ' pickup =', JSON.stringify(st.pendingRelicPickup && {
        m: st.pendingRelicPickup.mode, c: st.pendingRelicPickup.choices.length,
      }),
      ' maxHp =', st.player.maxHp, ' gold =', st.player.gold);
    eq(area, '小房子：最大生命 +1', st.player.maxHp, base.maxHp + 1);
    eq(area, '小房子：金币 +50', st.player.gold, base.gold + 50);
    eq(area, '小房子：药水 +1', st.player.potions.length, 1);
    eq(area, '小房子：遗物 +2（自身 + 额外 1 件）', st.player.relics.length, base.relics.length + 2);
    eq(area, '小房子：进入三选一加牌', st.pendingRelicPickup?.mode, 'addCardChoice');
    if (st.pendingRelicPickup?.mode === 'addCardChoice') {
      const before = st.player.deck.length;
      S.getState().pickRelicAddCard(0);
      eq(area, '小房子：选完牌组 +1', S.getState().player.deck.length, before + 1);
    }
  }

  // ---- 蓝蜡烛：诅咒可以打出 ----
  {
    const p = makePlayer('ironclad');
    const curse = getCard('regret')!;
    const e = { ...simpleEnemy(rng, 'monster', 0), currentHp: 999, maxHp: 999, block: 0, buffs: [] };
    let c = initCombat(p, [e], rng, 0);
    const inst: CardInstance = { ...curse, uid: 'curse_probe', upgraded: false, upgradeCount: 0, costThisTurn: 0 };
    c = { ...c, hand: [inst], energy: 3, playerBuffs: [] };
    eq(area, '蓝蜡烛：没遗物时诅咒不可打出', canPlayCard(inst, { ...c, relics: [] }).ok, false);
    eq(area, '蓝蜡烛：持有时诅咒可打出',
      canPlayCard(inst, { ...c, relics: [relicInst('blue_candle')] }).ok, true);
    // 注意：playCard 的 relics 参数是权威来源（传 [] 会清空遗物），必须传同一份
    const candleRelics = [relicInst('blue_candle')];
    const out = playCard({ ...c, relics: candleRelics }, 'curse_probe', null, p, candleRelics, rng);
    eq(area, '蓝蜡烛：代价是失去 1 点生命', out.playerHp, c.playerHp - 1);
    if (out.discardPile.some(x => x.uid === 'curse_probe')) {
      fail(area, '蓝蜡烛：打出的诅咒应被消耗，却进了弃牌堆');
    }
    checks++;
  }

  // ---- 冰冻之眼：抽牌堆顺序可见（UI 层由 ui:scenes 断言，这里只验标记）----
  {
    eq(area, '冰冻之眼：遗物存在且启用', hasRelic([relicInst('frozen_eye')], 'frozen_eye'), true);
  }

  // ---- 棱柱碎片：奖励里出现其他角色的卡 ----
  {
    // 该断言需要真的打完一场战斗（奖励在战斗结束时生成），放在 async 版本里
  }
}

async function checkPrismaticShard() {
  const area = '棱柱碎片';
  const plain = await winOneCombat();
  const prismatic = await winOneCombat('prismatic_shard');

  if (prismatic.rewardCards.length === 0) {
    fail(area, `带棱柱碎片打完一场战斗后没有生成卡牌奖励，断言无效`
      + `（phase=${prismatic.phase}, 战斗=${prismatic.combat ? '有' : '无'},`
      + ` 遗物=${prismatic.player.relics.map(r => r.id).join('/')},`
      + ` 血量=${prismatic.player.hp}）`);
    return;
  }
  checks++;
  const foreign = prismatic.rewardCards.filter(c => c.character !== 'ironclad');
  if (foreign.length === 0) {
    fail(area, `棱柱碎片：3 张奖励全是本角色卡（${prismatic.rewardCards.map(c => c.name).join('、')}）`);
  }
  const plainForeign = plain.rewardCards.filter(c => c.character !== 'ironclad');
  if (plainForeign.length > 0) {
    fail(area, `不带棱柱碎片也出现了其他角色的卡：${plainForeign.map(c => c.name).join('、')}`);
  }
  checks++;
  console.log(`  [${area}] 奖励池对比：无遗物 ${plain.rewardCards.length} 张全为本角色 / 有遗物 ${prismatic.rewardCards.length} 张中 ${foreign.length} 张来自其他角色`);
}

// ============================================================
// 飞升模式（A0–A20）
// 效果表经 slaythespire.wiki.gg 核实；既断言配置层，也断言真实路径确实生效
// ============================================================
function checkAscension() {
  const area = '飞升模式';
  const S = useGame;

  // ---------- 1. 配置层：各级开关 ----------
  eq(area, 'A0 精英倍率不修正', getAscensionMods(0).eliteChanceMultiplier, 1);
  eq(area, 'A0 药水槽 3', getAscensionMods(0).potionSlots, 3);
  eq(area, 'A0 无起始诅咒', getAscensionMods(0).startCurse, null);
  eq(area, 'A1 精英倍率', getAscensionMods(1).eliteChanceMultiplier, 1.6);
  eq(area, 'A2 普通怪伤害 +1', getAscensionMods(2).damageBonus.monster, 1);
  eq(area, 'A2 不加精英伤害', getAscensionMods(2).damageBonus.elite, 0);
  eq(area, 'A3 精英伤害 +2', getAscensionMods(3).damageBonus.elite, 2);
  eq(area, 'A4 Boss 伤害 +1', getAscensionMods(4).damageBonus.boss, 1);
  eq(area, 'A5 Boss 回血 75%', getAscensionMods(5).bossHealMissing, 0.75);
  eq(area, 'A7 普通怪启用 hpRange', getAscensionMods(7).useHpRange.monster, true);
  eq(area, 'A7 不启用 Boss hpRange', getAscensionMods(7).useHpRange.boss, false);
  eq(area, 'A10 起始诅咒', getAscensionMods(10).startCurse, 'ascenders_bane');
  eq(area, 'A11 药水槽 2', getAscensionMods(11).potionSlots, 2);
  eq(area, 'A12 升级卡率减半', getAscensionMods(12).upgradedCardRateMult, 0.5);
  eq(area, 'A13 Boss 金币 -25%', getAscensionMods(13).bossGoldMult, 0.75);
  eq(area, 'A14 铁甲生命 -5', getAscensionMods(14, 'ironclad').maxHpPenalty, 5);
  eq(area, 'A14 观者生命 -4', getAscensionMods(14, 'watcher').maxHpPenalty, 4);
  eq(area, 'A16 商店 +10%', getAscensionMods(16).shopPriceMult, 1.1);
  eq(area, 'A20 双 Boss', getAscensionMods(20).doubleBoss, true);

  // 单调性：等级升高不能让任何一项变宽松
  for (let a = 1; a <= 20; a++) {
    const pv = getAscensionMods(a - 1, 'ironclad');
    const cv = getAscensionMods(a, 'ironclad');
    const looser =
      cv.eliteChanceMultiplier < pv.eliteChanceMultiplier ||
      cv.damageBonus.monster < pv.damageBonus.monster ||
      cv.damageBonus.elite < pv.damageBonus.elite ||
      cv.damageBonus.boss < pv.damageBonus.boss ||
      cv.potionSlots > pv.potionSlots ||
      cv.bossGoldMult > pv.bossGoldMult ||
      cv.shopPriceMult < pv.shopPriceMult ||
      cv.maxHpPenalty < pv.maxHpPenalty ||
      cv.bossHealMissing > pv.bossHealMissing;
    if (looser) fail(area, `A${a} 比 A${a - 1} 更宽松（飞升必须逐级更难）`);
    checks++;
  }

  // ---------- 2. 开局状态（A6/A10/A11/A14）----------
  S.getState().startGame('ironclad', 0);
  const base = S.getState().player;
  S.getState().startGame('ironclad', 14);
  const hi = S.getState().player;

  eq(area, 'A14 开局最大生命', hi.maxHp, base.maxHp - 5);
  eq(area, 'A11 开局药水槽', hi.potionSlots, 2);
  if (base.deck.some(c => c.id === 'ascenders_bane')) fail(area, 'A0 不应带「飞升之祸」');
  if (!hi.deck.some(c => c.id === 'ascenders_bane')) fail(area, 'A10 未带「飞升之祸」');
  if (hi.hp >= hi.maxHp) fail(area, `A6 开局生命应低于上限，实测 ${hi.hp}/${hi.maxHp}`);
  checks += 3;

  // ---------- 3. 血量升档（A7/A8/A9）----------
  const sampleHp = (def: typeof ENEMIES[number], asc: number) => {
    let min = Infinity; let max = -Infinity;
    for (let i = 0; i < 40; i++) {
      const e = createEnemy(def, asc, new RNG(1000 + i));
      min = Math.min(min, e.maxHp); max = Math.max(max, e.maxHp);
    }
    return { min, max };
  };
  const tiers = [
    { tag: '普通怪', asc: 7, ok: (e: typeof ENEMIES[number]) => !e.isBoss && !e.isElite && !e.ascTier && !!e.hpRange },
    { tag: '精英', asc: 8, ok: (e: typeof ENEMIES[number]) => !!e.isElite && !!e.hpRange },
    { tag: 'Boss', asc: 9, ok: (e: typeof ENEMIES[number]) => !!e.isBoss && !!e.hpRange },
  ];
  for (const t of tiers) {
    const def = ENEMIES.find(t.ok);
    if (!def || !def.hpRange) { warn(area, `${t.tag}里没有带 hpRange 的样本`); continue; }
    const lo = sampleHp(def, 0);
    const high = sampleHp(def, t.asc);
    if (lo.min < def.maxHp[0] || lo.max > def.maxHp[1]) {
      fail(area, `${t.tag}「${def.name}」A0 血量越界 ${lo.min}-${lo.max}（应为 ${def.maxHp.join('-')}）`);
    }
    if (high.min < def.hpRange[0] || high.max > def.hpRange[1]) {
      fail(area, `${t.tag}「${def.name}」A${t.asc} 未启用 hpRange：实测 ${high.min}-${high.max}（应为 ${def.hpRange.join('-')}）`);
    }
    checks += 2;
  }

  // ---------- 4. 伤害升档（A2/A3/A4）----------
  const measureDamage = (asc: number, def: typeof ENEMIES[number], baseDmg: number) => {
    const rng = new RNG(4242);
    const p = makePlayer('ironclad');
    const e = createEnemy(def, asc, rng);
    // 注意：initCombat 会按 nextMoveId 重设意图，probe 意图必须在初始化之后再注入
    const c0 = initCombat(p, [e], rng, asc);
    const c: CombatState = {
      ...c0,
      enemies: c0.enemies.map((x, i) => (i === 0
        ? { ...x, intent: { type: 'attack' as const, damage: baseDmg, description: 'probe' } }
        : x)),
    };
    const out = executeEnemyTurn(c, c.enemies[0], rng);
    return c.playerHp - out.playerHp;
  };
  // 「按类型 +1/+2」的近似**只作为未逐招登记招式的兜底**（见 EnemyMove.asc / moveAscOverride）。
  //   ⚠️ 原先这里注入一个不带 asc 的假意图去测 +1/+2，但在逐招数据补齐后，真实招式都有
  //   asc，走的是「有逐招数据 → 不吃近似」的新口径，探针测的已是**死路径**。
  //   所以这里只断言配置层的加成值存在；招式级取值由 checkMoveAscCoverage 端到端验证。
  eq(area, 'A2 普通怪伤害加成', getAscensionMods(2).damageBonus.monster, 1);
  eq(area, 'A3 精英伤害加成', getAscensionMods(3).damageBonus.elite, 2);
  eq(area, 'A4 Boss 伤害加成', getAscensionMods(4).damageBonus.boss, 1);
  eq(area, 'A1 不启用普通怪加成', getAscensionMods(1).damageBonus.monster, 0);
  void measureDamage;

  // ---------- 5. A20 双 Boss ----------
  const bossCount = (party: EnemyInstance[]) => party.filter(e => !!e.def.isBoss).length;
  const p0 = spawnEnemies('boss', 3, new RNG(99), 0);
  const p20 = spawnEnemies('boss', 3, new RNG(99), 20);
  if (bossCount(p0) !== 1) fail(area, `A0 第三幕 Boss 数应为 1，实测 ${bossCount(p0)}`);
  if (bossCount(p20) < 2) fail(area, `A20 第三幕应为双 Boss，实测 ${bossCount(p20)}`);
  checks += 2;

  // ---------- 6. A12 升级卡出现率 ----------
  const upgradeRate = (asc: number, act: number) => {
    const rng = new RNG(2024);
    let up = 0; let total = 0;
    for (let i = 0; i < 400; i++) {
      for (const c of generateCardRewards('ironclad', rng, asc, { act })) {
        total++; if (c.upgraded) up++;
      }
    }
    return total === 0 ? 0 : up / total;
  };
  const r0 = upgradeRate(0, 2);
  const r12 = upgradeRate(12, 2);
  if (r0 <= 0) fail(area, '第二幕的卡牌奖励从不出现升级卡，A12 无从体现');
  else if (Math.abs(r12 - r0 / 2) > 0.03) {
    fail(area, `A12 应把升级卡率减半：A0 ${(r0 * 100).toFixed(1)}% → A12 ${(r12 * 100).toFixed(1)}%`);
  }
  const rAct1 = upgradeRate(0, 1);
  if (rAct1 > 0) fail(area, `第一幕不应出现升级卡，实测 ${(rAct1 * 100).toFixed(1)}%`);
  checks += 3;

  // ---------- 7. A1 精英出现率（地图侧） ----------
  {
    let plain = 0;
    let a1 = 0;
    for (let seed = 1; seed <= 40; seed++) {
      plain += generateMap(seed, 1).nodes.filter(n => n.type === 'elite').length;
      a1 += generateMap(seed, 1, { eliteChanceMultiplier: getAscensionMods(1).eliteChanceMultiplier })
        .nodes.filter(n => n.type === 'elite').length;
    }
    if (a1 <= plain) fail(area, `A1 精英数没有提高（${plain} → ${a1}）`);
    checks++;
  }

  // ---------- 8. A5 Boss 战后回血 ----------
  {
    const full = bossVictoryHeal(30, 80, 0);
    const a5 = bossVictoryHeal(30, 80, 5);
    if (full !== 80) fail(area, `A0 Boss 战后应回满（30 → ${full}，期望 80）`);
    if (a5 !== 30 + Math.floor(50 * 0.75)) fail(area, `A5 Boss 战后应恢复到 ${30 + Math.floor(50 * 0.75)}，实测 ${a5}`);
    checks += 2;
  }

  // ---------- 9. 金币（A2/A3/A13 各削 25%） ----------
  {
    const roll = 20; // 固定骰点，隔离随机
    const m0 = computeCombatGold(roll, 'monster', 0);
    const m2 = computeCombatGold(roll, 'monster', 2);
    const e0 = computeCombatGold(roll, 'elite', 0);
    const e3 = computeCombatGold(roll, 'elite', 3);
    const b0 = computeCombatGold(roll, 'boss', 0);
    const b13 = computeCombatGold(roll, 'boss', 13);
    if (m2 >= m0) fail(area, `A2 普通怪金币没有削减（${m0} → ${m2}）`);
    if (e3 >= e0) fail(area, `A3 精英金币没有削减（${e0} → ${e3}）`);
    if (b13 >= b0) fail(area, `A13 Boss 金币没有削减（${b0} → ${b13}）`);
    if (m2 !== Math.floor(m0 * 0.75)) fail(area, `A2 金币削减比例应为 25%，实测 ${m0} → ${m2}`);
    checks += 4;
  }

  // ---------- 10. A15 事件更不利（只放大负面数值） ----------
  {
    const at0 = scaleEventPenalty({ hpChange: -10, goldChange: -20, maxHpChange: -8 }, 0);
    const at15 = scaleEventPenalty({ hpChange: -10, goldChange: -20, maxHpChange: -8 }, 15);
    if (at0.hpChange !== -10 || at0.goldChange !== -20) fail(area, 'A0 事件数值不应被改动');
    if (at15.hpChange !== -15 || at15.goldChange !== -30 || at15.maxHpChange !== -12) {
      fail(area, `A15 事件惩罚应 ×1.5，实测 ${at15.hpChange}/${at15.goldChange}/${at15.maxHpChange}`);
    }
    // 正向收益不能被放大（否则飞升反而更宽松）
    const gain = scaleEventPenalty({ hpChange: 20, goldChange: 50 }, 20);
    if (gain.hpChange !== 20 || gain.goldChange !== 50) {
      fail(area, `A15 不应放大正面收益（实测 ${gain.hpChange}/${gain.goldChange}）`);
    }
    checks += 3;
  }

  // ---------- 11. A16 商店价格（同种子下价格 ×1.1） ----------
  {
    const shop0 = generateShop(new RNG(31337), 'ironclad', undefined, 0);
    const shop16 = generateShop(new RNG(31337), 'ironclad', undefined, 16);
    if (shop0.cards.length === 0) fail(area, '商店没有生成卡牌，A16 断言无效');
    else {
      const pairs = shop0.cardPrices.map((p, i) => [p, shop16.cardPrices[i] ?? p]);
      const notRaised = pairs.filter(([a, b]) => b < a || Math.abs(b - Math.round(a * 1.1)) > 1);
      if (notRaised.length > 0) {
        fail(area, `A16 商店卡价应为 ×1.1，实测 ${pairs.slice(0, 4).map(p => p.join('→')).join('、')}`);
      }
      if (shop16.removeCardPrice <= shop0.removeCardPrice) {
        fail(area, `A16 移除服务价格没有提高（${shop0.removeCardPrice} → ${shop16.removeCardPrice}）`);
      }
    }
    // 笑脸面具的固定 50 金币不随 A16 变动
    const fixed = generateShop(new RNG(31337), 'ironclad', { removeCostFixed: 50 } as never, 16);
    if (fixed.removeCardPrice !== 50) {
      fail(area, `笑脸面具的移除价应固定 50，实测 ${fixed.removeCardPrice}`);
    }
    checks += 3;
  }

  console.log(`  [${area}] 20 级效果 / 开局状态 / 血量与伤害升档 / 双 Boss / 升级卡率 / 精英率 / Boss回血 / 金币 / 事件惩罚 / 商店价格 均已断言`);
}


// ============================================================
// 敌人招式机制的定向断言
// 覆盖度数字 / 「执行后状态有变化」都不足以证明机制正确 ——
// 这里为每个机制构造能触发它的场面，断言具体效果。
// ============================================================
function checkEnemyMoveEffects() {
  const area = '敌人招式机制';
  const buffAmt = (e: EnemyInstance | undefined, id: string) =>
    e?.buffs.find(b => b.id === id)?.amount ?? 0;
  const logHas = (c: CombatState, text: string) => c.combatLog.some(l => l.text.includes(text));

  /** 让指定敌人使用某个招式（可先布置战场/加入同伴），返回执行后的状态 */
  const runMove = (
    defId: string,
    moveId: string,
    prep?: (c: CombatState) => CombatState,
    extraDefs: string[] = [],
  ) => {
    const rng = new RNG(777);
    const def = getEnemy(defId);
    if (!def) throw new Error(`找不到敌人 ${defId}`);
    const p = makePlayer('ironclad');
    const enemies = [createEnemy(def, 0, rng), ...extraDefs.map(id => {
      const d = getEnemy(id);
      if (!d) throw new Error(`找不到敌人 ${id}`);
      return createEnemy(d, 0, rng);
    })];
    let c = initCombat(p, enemies, rng, 0);
    if (prep) c = prep(c);
    c = { ...c, enemies: c.enemies.map(e => setIntentFromNextMove({ ...e, nextMoveId: moveId })) };
    const out = executeOneEnemyAction(c, c.enemies[0].uid, rng);
    return { before: c, out, first: out.enemies.find(e => e.def.id === defId) };
  };

  // ---- 守护者：模式切换（防御模式给尖锐外皮 / 双重猛击切回攻击并清外皮） ----
  {
    const def = runMove('the_guardian', 'defensive_mode');
    if (buffAmt(def.first, 'thorns') < 3) {
      fail(area, `守护者·防御模式 没有获得尖锐外皮（thorns=${buffAmt(def.first, 'thorns')}）`);
    }
    const off = runMove('the_guardian', 'twin_slam',
      c => ({ ...c, enemies: c.enemies.map(e => ({ ...e, buffs: applyBuff(e.buffs, 'thorns', 3) })) }));
    if (buffAmt(off.first, 'thorns') !== 0) {
      fail(area, `守护者·双重猛击 没有清除尖锐外皮（thorns=${buffAmt(off.first, 'thorns')}）`);
    }
    if (off.first?.aiState?.mode !== 'offensive') {
      fail(area, `守护者·双重猛击 没有切回攻击模式（mode=${String(off.first?.aiState?.mode)}）`);
    }
    checks += 2;
  }

  // ---- 六火灵：分割（按玩家当前生命分多段）/ 灼烧 / 地狱火（升格燃烧） ----
  {
    const div = runMove('hexaghost', 'divider', c => ({ ...c, playerHp: 72, playerBlock: 0 }));
    const dealt = div.before.playerHp - div.out.playerHp;
    // 72 点生命 → ceil(72/12)=6 段 × 6 点 = 36
    if (dealt < 30) fail(area, `六火灵·分割 只造成 ${dealt} 点伤害（72 生命应分 6 段 ≈36）`);
    checks++;

    const sear = runMove('hexaghost', 'sear');
    const burnAfter = sear.out.discardPile.filter(c => c.id === 'burn').length;
    if (burnAfter === 0) fail(area, '六火灵·灼烧 没有把「燃烧」洗入弃牌堆');
    checks++;

    const inferno = runMove('hexaghost', 'inferno');
    const burns = inferno.out.discardPile.filter(c => c.id === 'burn');
    if (burns.length < 3) fail(area, `六火灵·地狱火 只加入 ${burns.length} 张「燃烧」`);
    if (burns.some(c => !c.upgraded)) fail(area, '六火灵·地狱火 没有升级「燃烧」');
    checks += 2;
  }

  // ---- 神秘者：治疗（回 16，且能救回受伤的同伴） ----
  {
    const heal = runMove('mystic', 'heal', c => ({
      ...c,
      enemies: c.enemies.map((e, i) => (i === 0 ? { ...e, currentHp: 20 } : { ...e, currentHp: 10 })),
    }), ['centurion']);
    const ally = heal.out.enemies.find(e => e.def.id === 'centurion');
    if (!ally || ally.currentHp !== 26) {
      fail(area, `神秘者·治疗 应把同伴从 10 提到 26，实测 ${ally?.currentHp}`);
    }
    checks++;
  }

  // ---- 青铜球：支援光束（给青铜自动机加格挡）/ 停滞（夺走抽牌堆里最高稀有度的牌） ----
  {
    const beam = runMove('bronze_orb', 'support_beam', undefined, ['bronze_automaton']);
    const auto = beam.out.enemies.find(e => e.def.id === 'bronze_automaton');
    if (!auto || auto.block < 12) {
      fail(area, `青铜球·支援光束 没有给青铜自动机 12 点格挡（实测 ${auto?.block}）`);
    }
    checks++;

    const rare = { ...getCard('demon_form')!, uid: 'stasis_probe', upgraded: false, upgradeCount: 0 };
    const basic = { ...getCard('strike_r')!, uid: 'basic_probe', upgraded: false, upgradeCount: 0 };
    const stasis = runMove('bronze_orb', 'stasis', c => ({ ...c, drawPile: [basic, rare] }));
    const taken = stasis.first?.stasisCard;
    if (!taken || taken.id !== 'demon_form') {
      fail(area, `青铜球·停滞 应夺走抽牌堆里最高稀有度的牌，实测夺走 ${taken?.id}`);
    }
    if (stasis.out.drawPile.some(c => c.uid === 'stasis_probe')) {
      fail(area, '青铜球·停滞 夺走的牌仍留在抽牌堆里');
    }
    checks += 2;
  }

  // ---- 劫匪：抢夺（偷 15 金币）/ 逃跑（带着金币离场） ----
  {
    const mug = runMove('mugger', 'mug');
    // 原版：劫匪（Mugger）偷 20，潜行者（Looter）偷 15
    if ((mug.out.goldStolen ?? 0) !== 20) {
      fail(area, `劫匪·抢夺 应偷 20 金币，实测 ${mug.out.goldStolen ?? 0}`);
    }
    checks++;

    const esc = runMove('mugger', 'escape', c => ({ ...c, goldStolen: 15 }));
    if (!logHas(esc.out, '逃跑')) fail(area, '劫匪·逃跑 没有产生逃跑日志');
    checks++;
  }

  // ---- 小鬼头目：集结（wiki: Rally! — Summon 2 random Gremlins，
  //      且「场上最多同时 3 只小鬼」）----
  {
    const isGremlin = (e: { def: { id: string } }) => GREMLIN_KINDS.includes(e.def.id);
    const rally = runMove('gremlin_leader', 'rally');
    const gremlins = rally.out.enemies.filter(isGremlin);
    if (gremlins.length !== 2) fail(area, `小鬼头目·集结 空场时应召唤 2 只小鬼，实测 ${gremlins.length}`);

    // 场上已有 2 只 → 受「最多 3 只」限制，这次只能再补 1 只
    const again = runMove('gremlin_leader', 'rally', undefined, ['mad_gremlin', 'fat_gremlin']);
    const gremlins2 = again.out.enemies.filter(isGremlin);
    if (gremlins2.length !== GREMLIN_MAX_ON_FIELD) {
      fail(area, `小鬼头目·集结 场上小鬼应为上限 ${GREMLIN_MAX_ON_FIELD} 只（原有 2 只 + 补 1 只），实测 ${gremlins2.length}`);
    }

    // 场上已满 → 一只都不该再召唤
    const full = runMove('gremlin_leader', 'rally', undefined, ['mad_gremlin', 'fat_gremlin', 'shield_gremlin']);
    const gremlins3 = full.out.enemies.filter(isGremlin);
    if (gremlins3.length !== GREMLIN_MAX_ON_FIELD) {
      fail(area, `小鬼头目·集结 场上已满时仍召唤到了 ${gremlins3.length} 只`);
    }
    checks += 3;
  }

  // ---- 蛇蜥：困惑（手牌费用随机化） ----
  {
    const glare = runMove('snecko', 'perplexing_glare');
    const confused = buffAmt({ ...glare.out, buffs: glare.out.playerBuffs } as unknown as EnemyInstance, 'confused') > 0
      || glare.out.hand.some(c => c.costThisTurn !== undefined)
      || logHas(glare.out, '困惑');
    if (!confused) fail(area, '蛇蜥·困惑凝视 没有体现「费用随机化」');
    checks++;
  }

  // ---- 觉醒者：重生（回满 + 进入第二阶段 + 清负面） ----
  {
    const reb = runMove('awakened_one', 'rebirth', c => ({
      ...c,
      enemies: c.enemies.map(e => ({
        ...e, currentHp: 50, buffs: applyBuff(e.buffs, 'weak', 3),
      })),
    }));
    if (!reb.first) fail(area, '觉醒者·重生 后敌人从列表里消失');
    else {
      if (reb.first.phase !== 2) fail(area, `觉醒者·重生 没有进入第二阶段（phase=${reb.first.phase}）`);
      if (reb.first.currentHp !== reb.first.maxHp) {
        fail(area, `觉醒者·重生 没有回满生命（${reb.first.currentHp}/${reb.first.maxHp}）`);
      }
      if (buffAmt(reb.first, 'weak') !== 0) fail(area, '觉醒者·重生 没有清除负面状态');
    }
    checks += 3;
  }

  // ---- 时间吞噬者：加速（清负面 + 回到 50% 生命） ----
  {
    const h = runMove('time_eater', 'haste', c => ({
      ...c,
      enemies: c.enemies.map(e => ({
        ...e, currentHp: 30, buffs: applyBuff(e.buffs, 'vulnerable', 2),
      })),
    }));
    const half = Math.floor((h.first?.maxHp ?? 0) / 2);
    if (!h.first || h.first.currentHp < half) {
      fail(area, `时间吞噬者·加速 没有回到 50% 生命（${h.first?.currentHp}/${half}）`);
    }
    if (buffAmt(h.first, 'vulnerable') !== 0) fail(area, '时间吞噬者·加速 没有清除负面状态');
    checks += 2;
  }

  // ---- 拉加瓦林：沉睡（第 3 回合苏醒） ----
  {
    const asleep = runMove('lagavulin', 'sleep', c => ({
      ...c, enemies: c.enemies.map(e => ({ ...e, aiState: { ...e.aiState, sleepTurns: 2 } })),
    }));
    if (asleep.first?.aiState?.awake !== true) {
      fail(area, `拉加瓦林 睡满 3 回合后没有苏醒（awake=${String(asleep.first?.aiState?.awake)}）`);
    }
    checks++;
  }

  console.log(`  [${area}] 守护者模式 / 六火灵分割+火焰 / 神秘者治疗 / 青铜球支援+停滞 / 劫匪偷窃+逃跑 / 小鬼集结 / 蛇蜥困惑 / 觉醒者重生 / 时间吞噬加速 / 拉加瓦林沉睡 均已断言`);
}


// ============================================================
// 敌人格挡生命周期 + 柔韧（Malleable）
//
// 这块此前是验证盲区：877 项检查全绿，但「敌人格挡跨回合清零」从未被断言过，
// 于是「敌人格挡永不衰减」这个 bug 一直存在。wiki Block 条明确：
//   "By default, Block is removed at the end of each turn."
// 只有带壁垒（Barricade）的敌人例外（球形守卫）。
//
// 三条断言各自对应一个真实缺口：
//   1. 普通敌人格挡跨回合清零
//   2. 持有壁垒的敌人格挡跨回合保留
//   3. 柔韧受击时先加等量格挡、随后递减，下回合回满
// ============================================================
function checkEnemyBlockLifecycle() {
  const area = '敌人格挡生命周期';
  const rng0 = () => new RNG(31337);
  const basePlayer = () => makePlayer('ironclad');

  const freshCombat = (defId: string) => {
    const rng = rng0();
    const def = getEnemy(defId);
    if (!def) throw new Error(`找不到敌人 ${defId}`);
    return { c: initCombat(basePlayer(), [createEnemy(def, 0, rng)], rng, 0), rng };
  };

  // ---- 1. 普通敌人：格挡在回合结束后清零 ----
  {
    let { c, rng } = freshCombat('jaw_worm');
    // 手工注入 50 格挡，模拟「敌人打出格挡招」后的残留
    c = { ...c, enemies: c.enemies.map(e => ({ ...e, block: 50 })) };
    const out = endTurn(c, rng);
    const left = out.enemies[0]?.block ?? -1;
    if (left !== 0) {
      fail(area, `普通敌人格挡跨回合未清零：注入 50，回合结束后剩 ${left}（预期 0）`);
    }
    checks++;
  }

  // ---- 2. 壁垒（球形守卫）：格挡跨回合保留 ----
  {
    const { c } = freshCombat('spheric_guardian');
    const e0 = c.enemies[0];
    if (e0.block !== 40) {
      fail(area, `球形守卫开局格挡应为 40，实测 ${e0.block}`);
    }
    if (!e0.buffs.some(b => b.id === 'barricade')) {
      fail(area, '球形守卫缺少壁垒（Barricade），格挡会在回合结束时被清空');
    }
    checks += 2;

    const out = endTurn(c, new RNG(4242));
    const e1 = out.enemies[0];
    // 第 1 回合走「激活」（+25 格挡），壁垒使其保留 → 40 + 25 = 65
    if (e1 && e1.block < 40) {
      fail(area, `球形守卫持壁垒，格挡不应被清零：第 2 回合 block=${e1.block}（应 ≥40）`);
    }
    checks++;
  }

  // ---- 3. 柔韧：受击时先加等量格挡，随后递减，下回合回满 ----
  {
    const { c } = freshCombat('snake_plant');
    const e0 = c.enemies[0];
    const mal0 = e0.buffs.find(b => b.id === 'malleable')?.amount ?? 0;
    if (mal0 !== 3) {
      fail(area, `蛇草开局柔韧应为 3 层，实测 ${mal0}`);
    }
    checks++;

    const hpBefore = e0.currentHp;
    // 直接走伤害入口：7 伤先被 3 层柔韧提供的 3 点格挡吃掉 3，穿血 4
    const r1 = dealDamageToEnemy(e0, 7, { attack: true });
    const lost1 = hpBefore - r1.enemy.currentHp;
    const mal1 = r1.enemy.buffs.find(b => b.id === 'malleable')?.amount ?? 0;
    if (lost1 !== 4) {
      fail(area, `柔韧应把 7 伤削到 4（3 层格挡），实测掉 ${lost1} 血`);
    }
    if (mal1 !== 2) {
      fail(area, `柔韧触发后应从 3 层降到 2 层，实测 ${mal1}`);
    }
    checks += 2;

    // 第二次受击：只剩 2 层 → 7 伤穿 5
    const r2 = dealDamageToEnemy(r1.enemy, 7, { attack: true });
    const lost2 = r1.enemy.currentHp - r2.enemy.currentHp;
    if (lost2 !== 5) {
      fail(area, `柔韧第 2 次应把 7 伤削到 5（2 层格挡），实测掉 ${lost2} 血`);
    }
    checks++;

    // 回合开始应回满到 3 层
    const refilled = tickEnemyBuffsTurnStart(r2.enemy);
    const malBack = refilled.buffs.find(b => b.id === 'malleable')?.amount ?? 0;
    if (malBack !== 3) {
      fail(area, `柔韧应在回合开始时回满 3 层，实测 ${malBack}`);
    }
    checks++;
  }

  console.log(`  [${area}] 普通敌人格挡跨回合清零 / 球形守卫壁垒保留 / 柔韧受击加盾+递减+回满 均已断言`);
}


// ============================================================
// 「需要特定场面」的卡牌定向断言
// 这 5 张的效果完全依赖 custom，且必须有素材（中毒层数 / 引导过冰霜 / 抽牌堆张数 /
// 敌人残血 / 抽牌堆里有技能牌）才会产生变化。通用遍历测不到它们，这里单独构造场面。
// ============================================================
function checkConditionalCards() {
  const area = '条件卡牌';
  const rng = new RNG(4242);

  /** 构造战场：手牌只放目标牌，并允许覆写战场字段 */
  const scene = (cardId: string, patched: Partial<CombatState>, enemyPatch?: (e: EnemyInstance) => EnemyInstance) => {
    const def = getCard(cardId);
    if (!def) throw new Error(`找不到卡牌 ${cardId}`);
    const p = makePlayer('ironclad');
    let c = initCombat(p, [simpleEnemy(rng, 'monster', 0)], rng, 0);
    if (enemyPatch) c = { ...c, enemies: c.enemies.map(enemyPatch) };
    const inst = { ...def, uid: 'cond_card', upgraded: false, upgradeCount: 0, costThisTurn: 0 };
    return { c: { ...c, ...patched, hand: [inst], energy: 99, maxEnergy: 99 }, inst };
  };
  const playIt = (c: CombatState, uid: string, target: string | null) =>
    playCard(c, uid, target, makePlayer('ironclad'), c.relics, rng);

  // ---- 催化：中毒翻倍（升级 3 倍） ----
  {
    const { c } = scene('catalyst', {}, e => ({ ...e, buffs: applyBuff(e.buffs, 'poison', 5) }));
    const out = playIt(c, 'cond_card', c.enemies[0].uid);
    const poison = out.enemies[0]?.buffs.find(b => b.id === 'poison')?.amount ?? 0;
    if (poison !== 10) fail(area, `催化：5 层中毒应变 10，实测 ${poison}`);
    checks++;
  }

  // ---- 暴风雪：2 × 本场引导冰霜数（升级 3 ×） ----
  {
    const { c } = scene('blizzard', {
      orbsChanneled: { lightning: 0, frost: 3, dark: 0, plasma: 0 },
    }, e => ({ ...e, currentHp: 200, maxHp: 200 }));
    const before = c.enemies[0].currentHp;
    const out = playIt(c, 'cond_card', null);
    const dealt = before - (out.enemies[0]?.currentHp ?? 0);
    if (dealt !== 6) fail(area, `暴风雪：引导 3 次冰霜应造成 6，实测 ${dealt}`);
    checks++;
  }

  // ---- 聚合：抽牌堆每 4 张 +1 能量（升级每 3 张） ----
  {
    const filler = Array.from({ length: 8 }, (_, i) => ({
      ...getCard('strike_r')!, uid: `f${i}`, upgraded: false, upgradeCount: 0,
    }));
    const { c } = scene('aggregate', { drawPile: filler });
    const before = c.energy;
    const out = playIt(c, 'cond_card', null);
    // 场景里把 costThisTurn 置 0，所以能量变化只来自卡牌效果本身
    const gained = out.energy - before;
    if (gained !== 2) fail(area, `聚合：8 张抽牌堆应 +2 能量，实测 +${gained}`);
    checks++;
  }

  // ---- 审判：敌人 ≤30 生命时直接致死 ----
  {
    const { c } = scene('judgment', {}, e => ({ ...e, currentHp: 25, maxHp: 100, block: 0 }));
    const out = playIt(c, 'cond_card', c.enemies[0].uid);
    const killed = out.enemies.length === 0 || out.enemies.every(e => e.currentHp <= 0 || e.isDead);
    if (!killed) fail(area, `审判：25 生命的敌人应被直接消灭，实测剩余 ${out.enemies[0]?.currentHp}`);
    checks++;
  }

  // ---- 秘术：从抽牌堆取 1 张技能牌加入手牌 ----
  {
    const skill = { ...getCard('defend_r')!, uid: 'skill_probe', upgraded: false, upgradeCount: 0 };
    const { c } = scene('secret_technique', { drawPile: [skill] });
    const out = playIt(c, 'cond_card', null);
    if (!out.hand.some(x => x.uid === 'skill_probe')) {
      fail(area, '秘术：没有把抽牌堆里的技能牌加入手牌');
    }
    if (out.drawPile.some(x => x.uid === 'skill_probe')) fail(area, '秘术：取走的牌仍留在抽牌堆');
    checks += 2;
  }

  console.log(`  [${area}] 催化 / 暴风雪 / 聚合 / 审判 / 秘术 均已按场面断言`);
}

// ============================================================
// 遭遇组（Encounter）
//
// 这一组断言针对「普通战按遭遇组生成」这个新机制。
// 关键点：光看「能出敌人」没用 —— 旧实现也能出。必须断言：
//   · 抽到的组合是遭遇表里定义过的（不会出现原版没有的搭配）
//   · Easy/Hard Pool 的切换时刻正确（前 N 场走 Easy）
//   · 组内规则生效（虱子随机色、pickOne 只从候选里出、count 数量正确）
//   · 遭遇表引用的敌人 id 全部有定义（否则生成时会静默少一只）
// ============================================================
function checkEncounters() {
  const area = '遭遇组';

  // ---- 1. 遭遇表引用的 id 全部有定义（否则 instantiate 会静默跳过，表现为少一只怪）----
  {
    const ids = encounterEnemyIds();
    const missing = ids.filter(id => !getEnemy(id));
    if (missing.length > 0) {
      fail(area, `遭遇表引用了不存在的敌人：${missing.join(', ')}`);
    }
    checks++;
    console.log(`  [${area}] 遭遇表引用 ${ids.length} 个敌人 id，全部有定义`);
  }

  // ---- 2. 每幕的 Easy/Hard Pool 都非空，且 easyCount 与原版一致 ----
  {
    const expectedEasy = { 1: 3, 2: 2, 3: 2 };
    for (const act of [1, 2, 3]) {
      const t = ENCOUNTERS[act];
      if (!t) { fail(area, `第 ${act} 幕缺少遭遇表`); checks++; continue; }
      if (t.easy.length === 0) fail(area, `第 ${act} 幕 Easy Pool 为空`);
      if (t.hard.length === 0) fail(area, `第 ${act} 幕 Hard Pool 为空`);
      if (t.easyCount !== expectedEasy[act as 1 | 2 | 3]) {
        fail(area, `第 ${act} 幕 easyCount 应为 ${expectedEasy[act as 1 | 2 | 3]}，实际 ${t.easyCount}`);
      }
      checks += 3;
    }
  }

  // ---- 3. 每个遭遇组都能被真的抽到（防呆：权重写 0 / id 重复导致某组永不出现）----
  {
    const neverSeen: string[] = [];
    for (const act of [1, 2, 3]) {
      const t = ENCOUNTERS[act];
      for (const which of ['easy', 'hard'] as const) {
        const combatsIn = which === 'easy' ? 0 : 99;
        const seen = new Set<string>();
        for (let i = 0; i < 400; i++) {
          const r = spawnEnemiesWithMeta('monster', act, new RNG(9100 + act * 1000 + i), 0, { combatsIn });
          if (r.encId) seen.add(r.encId);
        }
        for (const enc of t[which]) {
          if (!seen.has(enc.id)) neverSeen.push(`Act${act}/${which}/${enc.id}`);
        }
      }
    }
    checks++;
    if (neverSeen.length > 0) {
      fail(area, `以下遭遇组 400 次采样中一次都没抽到（权重/id 可疑）：${neverSeen.join(', ')}`);
    } else {
      const total = [1, 2, 3].reduce((n, a) => n + ENCOUNTERS[a].easy.length + ENCOUNTERS[a].hard.length, 0);
      console.log(`  [${area}] 三幕共 ${total} 个遭遇组，400 次采样内全部可被抽到`);
    }
  }

  // ---- 4. Easy Pool：前 N 场只出 Easy 组的组合；第 N+1 场起只出 Hard 组 ----
  {
    // 第 1 幕第 1 场（combatsIn=0）必须落在 Easy；第 4 场（combatsIn=3）必须落在 Hard
    let easyHit = 0, hardHit = 0;
    for (let i = 0; i < 60; i++) {
      const a = spawnEnemiesWithMeta('monster', 1, new RNG(1000 + i), 0, { combatsIn: 0 });
      if (belongsToPool(1, 'easy', a.enemies.map(e => e.def.id))) easyHit++;

      const b = spawnEnemiesWithMeta('monster', 1, new RNG(2000 + i), 0, { combatsIn: 3 });
      if (belongsToPool(1, 'hard', b.enemies.map(e => e.def.id))) hardHit++;
    }
    if (easyHit < 60) fail(area, `Act1 第 1 场应全部来自 Easy Pool，60 次里只有 ${easyHit} 次匹配`);
    if (hardHit < 60) fail(area, `Act1 第 4 场应全部来自 Hard Pool，60 次里只有 ${hardHit} 次匹配`);
    checks += 2;
    console.log(`  [${area}] Easy/Hard 切换：第 1 场 ${easyHit}/60 命中 Easy，第 4 场 ${hardHit}/60 命中 Hard`);
  }

  // ---- 5. 组内规则：产出必须与「某个遭遇组能产出的集合」完全一致 ----
  // 做法：对每次采样，遍历该 Pool 所有组，看有没有哪一组「恰好能产出这个多重集」。
  // 若一组都匹配不上，说明实例化偏离了定义（如 count 写错、pickOne/bag 抽到候选外）。
  {
    const unmatched: string[] = [];
    let tagOk = 0, tagBad = 0;
    for (const act of [1, 2, 3]) {
      for (let i = 0; i < 120; i++) {
        for (const which of ['easy', 'hard'] as const) {
          const combatsIn = which === 'easy' ? 0 : 99;
          const r = spawnEnemiesWithMeta('monster', act, new RNG(3000 + act * 100 + i), 0, { combatsIn });
          const ids = r.enemies.map(e => e.def.id);
          const matched = (ENCOUNTERS[act][which] as Encounter[]).filter(enc => encounterCanProduce(enc, ids));
          if (matched.length === 0) {
            unmatched.push(`Act${act}/${which}: ${ids.join('+')}`);
          } else if (matched.some(enc => enc.tag === r.tag)) {
            tagOk++;
          } else {
            tagBad++;
          }
        }
      }
    }
    checks++;
    if (unmatched.length > 0) {
      fail(area, `${unmatched.length} 次采样产出的组合不属于任何遭遇组，例如 ${unmatched.slice(0, 3).join(' | ')}`);
    } else {
      console.log(`  [${area}] 720 次采样全部命中某个遭遇组的定义（tag 一致 ${tagOk} 次）`);
    }
    checks++;
    if (tagBad > 0) fail(area, `遭遇组 tag 与实际产出的组不符 ${tagBad} 次`);
  }

  // ---- 6. 虱子：只能产出绿/红虱 ----
  {
    let badLouse = 0;
    for (let i = 0; i < 60; i++) {
      const r = spawnEnemiesWithMeta('monster', 1, new RNG(3500 + i), 0, { combatsIn: 3 });
      const ids = r.enemies.map(e => e.def.id);
      const louseLike = ids.filter(id => id.includes('louse'));
      if (louseLike.length > 0 && !louseLike.every(id => id === 'green_louse' || id === 'red_louse')) {
        badLouse++;
      }
    }
    checks++;
    if (badLouse > 0) fail(area, `虱子遭遇组出现了非绿/红虱成员 ${badLouse} 次`);
    else console.log(`  [${area}] 虱子遭遇组只产出绿虱/红虱`);
  }

  // ---- 7. 不再出现「原版没有的复数同种组合」----
  // 允许出现 ≥3 只的敌人，必须来自原版就有多只同种的遭遇组：
  //   3 只虱子 / 3 只鸟 / 3 只邪教徒 / 3 只暗影 / 颚虫群 / 史莱姆群的 3 只尖刺（小）
  // 小鬼帮与共生体走的是「带多重度的袋子」，同种上限 2 —— 出现 3 只即回归。
  {
    const allowedTriples = new Set([
      'green_louse', 'red_louse',
      'cultist', 'byrd', 'darkling', 'jaw_worm',
      'spike_slime_s',
    ]);
    let bad = 0;
    for (const act of [1, 2, 3]) {
      for (let i = 0; i < 120; i++) {
        const r = spawnEnemiesWithMeta('monster', act, new RNG(6000 + act * 200 + i), 0, { combatsIn: 9 });
        const ids = r.enemies.map(e => e.def.id);
        const counts: Record<string, number> = {};
        for (const id of ids) counts[id] = (counts[id] ?? 0) + 1;
        for (const [id, n] of Object.entries(counts)) {
          if (n >= 3 && !allowedTriples.has(id)) {
            fail(area, `Act${act} 出现了原版没有的「${n} 只 ${id}」组合`);
            bad++;
          }
        }
      }
    }
    checks++;
    if (bad === 0) console.log(`  [${area}] 360 次采样未出现原版没有的复数同种组合（袋子上限生效）`);
  }

  // ---- 8. 第一幕互斥规则（notAfter）----
  // 上一场是 X 时，本组不应出现（原版 wiki「Rules of Monster Encounters」）
  {
    const cases: [string, string[]][] = [
      ['three_louses', ['two_louses']],
      ['large_slime', ['small_slimes']],
      ['swarm_of_slimes', ['small_slimes']],
      ['exordium_thugs', ['looter']],
      ['exordium_thugs', ['blue_slaver']],
      ['red_slaver', ['blue_slaver']],
    ];
    let violated = 0;
    const detail: string[] = [];
    for (const [badId, hist] of cases) {
      for (let i = 0; i < 200; i++) {
        const r = generateEncounter(1, 3, new RNG(9200 + i * 7 + badId.length), hist, 0);
        if (r.id === badId) { violated++; detail.push(`${hist.join(',')}→${badId}`); }
      }
    }
    checks++;
    if (violated > 0) {
      fail(area, `第一幕互斥规则被违反 ${violated} 次：${[...new Set(detail)].slice(0, 4).join(' | ')}`);
    } else {
      console.log(`  [${area}] 第一幕 ${cases.length} 条互斥规则（notAfter）全部生效`);
    }
  }

  // ---- 9. 通用规则：同一场遭遇不能在紧接着的 2 场里重复 ----
  {
    let violated = 0;
    for (let i = 0; i < 240; i++) {
      const last = ['snake_plant', 'snecko'][i % 2];
      const r = generateEncounter(2, 9, new RNG(9400 + i), [last], 0);
      if (r.id === last) violated++;
    }
    // 连打三场，任意相邻两场不应相同（用真实产出的 id 串起来）
    let chainViolated = 0;
    for (let i = 0; i < 120; i++) {
      const rng = new RNG(9500 + i);
      let hist: string[] = [];
      for (let k = 0; k < 6; k++) {
        const r = generateEncounter(1, 9, rng, hist, 0);
        // 规则是「最近 2 场不重复」，所以只比对 hist 的最后 2 项
        if (hist.slice(-2).includes(r.id)) chainViolated++;
        hist = [...hist, r.id].slice(-3);
      }
    }
    checks += 2;
    if (violated > 0) fail(area, `上一场是 ${'snake_plant/snecko'} 时仍抽到同一场 ${violated} 次`);
    if (chainViolated > 0) fail(area, `连打 6 场中出现相邻重复 ${chainViolated} 次`);
    if (violated === 0 && chainViolated === 0) {
      console.log(`  [${area}] 「同一场遭遇 2 场之内不重复」生效（含 120×6 场连续抽样）`);
    }
  }

  // ---- 10. 颚虫群的「低吼」开局增益按飞升三档取值 ----
  {
    const findHorde = (asc: number) => {
      for (let i = 0; i < 1200; i++) {
        const r = spawnEnemiesWithMeta('monster', 3, new RNG(9600 + i), asc, { combatsIn: 9 });
        if (r.encId === 'jaw_worm_horde') return r;
      }
      return null;
    };
    const tiers: [number, number, number][] = [[0, 3, 6], [2, 4, 6], [17, 5, 9]];
    for (const [asc, str, blk] of tiers) {
      const r = findHorde(asc);
      if (!r) {
        fail(area, `A${asc}：1200 次采样都没抽到「颚虫群」，无法验证低吼`);
      } else {
        if (r.enemies.length !== 3) {
          fail(area, `A${asc} 颚虫群应为 3 只颚虫，实测 ${r.enemies.length}`);
        }
        const bad = r.enemies.filter(e => getBuff(e.buffs, 'strength') !== str || e.block !== blk);
        if (bad.length > 0) {
          fail(area, `A${asc} 颚虫群低吼应为 +${str} 力量 / ${blk} 格挡，实测 `
            + `${getBuff(bad[0].buffs, 'strength')} 力量 / ${bad[0].block} 格挡`);
        }
      }
      checks++;
    }
    console.log(`  [${area}] 颚虫群低吼三档（A0 3/6、A2 4/6、A17 5/9）已断言`);
  }

  // ---- 11. store 层：combatsThisAct 只统计普通战；遭遇历史随开局清零 ----
  {
    const g = useGame.getState();
    g.startGame('ironclad', 0, 'ENCTEST');
    eq(area, '开局 combatsThisAct', useGame.getState().combatsThisAct, 0);
    eq(area, '开局 encounterHistory 长度', (useGame.getState().encounterHistory ?? []).length, 0);
  }
}

/** 该遭遇组「是否可能产出这个敌人 id 多重集」（宽松判定：逐槽位存在性匹配） */
function encounterCanProduce(enc: Encounter, ids: string[]): boolean {
  for (const slots of enc.variants ?? [enc.slots ?? []]) {
    if (slotsCanProduce(slots, ids)) return true;
  }
  return false;
}

function slotsCanProduce(slots: EncounterSlot[], ids: string[]): boolean {
  const pool = [...ids];
  for (const s of slots) {
    const n = s.count ?? 1;
    if (s.bag) {
      // 袋子：不放回，按每种的多重度设上限（同种个体不能超过 n 只）
      const cap = new Map<string, number>();
      for (const b of s.bag) cap.set(b.id, (cap.get(b.id) ?? 0) + b.n);
      for (let i = 0; i < n; i++) {
        const idx = pool.findIndex(id => (cap.get(id) ?? 0) > 0);
        if (idx < 0) return false;
        const id = pool[idx];
        cap.set(id, (cap.get(id) ?? 0) - 1);
        pool.splice(idx, 1);
      }
    } else if (s.pickOne) {
      for (let i = 0; i < n; i++) {
        const idx = pool.findIndex(id => s.pickOne!.includes(id));
        if (idx < 0) return false;
        pool.splice(idx, 1);
      }
    } else if (s.pick === 'louse') {
      for (let i = 0; i < n; i++) {
        const idx = pool.findIndex(id => id === 'green_louse' || id === 'red_louse');
        if (idx < 0) return false;
        pool.splice(idx, 1);
      }
    } else if (s.id) {
      for (let i = 0; i < n; i++) {
        const idx = pool.indexOf(s.id);
        if (idx < 0) return false;
        pool.splice(idx, 1);
      }
    }
  }
  return pool.length === 0;
}

/** 该 id 多重集是否属于某一幕的 Easy / Hard Pool 的某个遭遇组 */
function belongsToPool(
  act: number,
  which: 'easy' | 'hard',
  ids: string[]
): boolean {
  const t = ENCOUNTERS[act];
  if (!t) return false;
  return (t[which] as Encounter[]).some(enc => encounterCanProduce(enc, ids));
}

// ============================================================
// 补全敌人的定向断言（小型史莱姆 / 劫掠者 / 巨口 / 尖塔增生 / 瞬逝 / 蠕动团）
// 数值全部对照 slaythespire.wiki.gg 的对应页面（?action=raw）
// ============================================================
function checkNewMonsters() {
  const area = '补全敌人';

  /** 造一个血厚到不会被打死的玩家，便于连续跑多个回合 */
  const tankPlayer = () => ({ ...makePlayer('ironclad'), hp: 9999, maxHp: 9999 });

  const fresh = (defId: string, ascension = 0) => {
    const rng = new RNG(31337);
    const def = getEnemy(defId);
    if (!def) throw new Error(`找不到敌人 ${defId}`);
    const c = initCombat(tankPlayer(), [createEnemy(def, ascension, rng)], rng, ascension);
    return { c, rng };
  };

  // ---- 1. 数据与 wiki 一致（HP / 关键字段）----
  {
    const expectHp: [string, [number, number], [number, number] | null][] = [
      ['spike_slime_s', [10, 14], [11, 15]],
      ['acid_slime_s', [8, 12], [9, 13]],
      ['spike_slime_m', [28, 32], [29, 34]],
      ['acid_slime_m', [28, 32], [29, 34]],
      ['spike_slime_l', [64, 70], [67, 73]],
      ['acid_slime_l', [65, 69], [68, 72]],
      ['looter', [44, 48], [46, 50]],
      ['the_maw', [300, 300], null],
      ['spire_growth', [170, 170], [190, 190]],
      ['transient', [999, 999], null],
      ['writhing_mass', [160, 160], [175, 175]],
    ];
    let bad = 0;
    for (const [id, hp, asc] of expectHp) {
      const def = getEnemy(id);
      if (!def) { fail(area, `缺少敌人定义 ${id}`); bad++; continue; }
      if (def.maxHp[0] !== hp[0] || def.maxHp[1] !== hp[1]) {
        fail(area, `${id} 生命应为 [${hp.join(', ')}]，实测 [${def.maxHp.join(', ')}]`);
        bad++;
      }
      if (asc && (!def.hpRange || def.hpRange[0] !== asc[0] || def.hpRange[1] !== asc[1])) {
        fail(area, `${id} 升档生命应为 [${asc.join(', ')}]，实测 ${def.hpRange ? '[' + def.hpRange.join(', ') + ']' : '无'}`);
        bad++;
      }
    }
    checks++;
    if (bad === 0) console.log(`  [${area}] ${expectHp.length} 个补全敌人的生命值与 wiki 一致`);
  }

  // ---- 2. 大史莱姆半血分裂为 2 只中史莱姆（携带当前生命）----
  {
    for (const [big, mid] of [['acid_slime_l', 'acid_slime_m'], ['spike_slime_l', 'spike_slime_m']] as const) {
      const { c, rng } = fresh(big);
      const e0 = c.enemies[0];
      const at = Math.floor(e0.maxHp * 0.5);          // 恰好 50%
      let c2 = { ...c, enemies: [{ ...e0, currentHp: at }] };
      c2 = executeEnemyTurn(c2, c2.enemies[0], rng);
      const ids = c2.enemies.map(e => e.def.id);
      if (ids.length !== 2 || !ids.every(id => id === mid)) {
        fail(area, `${big} 半血应分裂为 2 只 ${mid}，实测 ${ids.join('+') || '无'}`);
      }
      const hpOk = c2.enemies.every(e => e.currentHp === at && e.maxHp === at);
      if (!hpOk) {
        fail(area, `${big} 分裂产物应携带当前生命 ${at}，实测 ${c2.enemies.map(e => e.currentHp).join(',')}`);
      }
      checks += 2;
    }
    // 中/小史莱姆永不分裂
    for (const id of ['spike_slime_m', 'acid_slime_m', 'spike_slime_s', 'acid_slime_s']) {
      const def = getEnemy(id);
      if (def?.split) fail(area, `${id} 不应有分裂配置（原版中/小史莱姆不分裂）`);
      checks++;
    }
    console.log(`  [${area}] 大史莱姆半血分裂 / 中·小史莱姆不分裂 已断言`);
  }

  // ---- 3. 史莱姆首领半血分裂为「酸液大 + 尖刺大」----
  {
    const { c, rng } = fresh('slime_boss');
    const e0 = c.enemies[0];
    const at = Math.floor(e0.maxHp * 0.5);
    let c2 = { ...c, enemies: [{ ...e0, currentHp: at }] };
    c2 = executeEnemyTurn(c2, c2.enemies[0], rng);
    const ids = c2.enemies.map(e => e.def.id).sort();
    if (ids.join(',') !== 'acid_slime_l,spike_slime_l') {
      fail(area, `史莱姆首领半血应分裂为酸液大+尖刺大，实测 ${ids.join('+') || '无'}`);
    }
    checks++;
  }

  // ---- 4. 瞬逝：伤害逐回合 +10；活满 5 回合后消亡 ----
  {
    const { c, rng } = fresh('transient');
    // 生命 999 且玩家血厚，可以安全连跑 6 个回合
    let st = c;
    const dmgSeen: number[] = [];
    for (let turn = 0; turn < 5; turn++) {
      st = endTurn(st, rng);
      const e = st.enemies[0];
      if (!e) { fail(area, `瞬逝在第 ${turn + 1} 回合前就消失了`); break; }
      dmgSeen.push(e.intent.damage ?? -1);            // 「下一回合」将打出的伤害
    }
    // 第 1 回合实际打出 30，其后 intent 依次为 40/50/60/70
    const expect = [40, 50, 60, 70];
    if (dmgSeen.slice(0, 4).join(',') !== expect.join(',')) {
      fail(area, `瞬逝伤害递增应为 ${expect.join('/')}（首回合 30），实测 ${dmgSeen.join('/')}`);
    }
    checks++;
    const after = endTurn(st, rng);
    if (after.enemies.length !== 0) {
      fail(area, `瞬逝应在活满 5 回合后消亡，第 6 回合仍存活 ${after.enemies.length} 只`);
    }
    checks++;
    console.log(`  [${area}] 瞬逝伤害递增（30→40→50→60→70）与 5 回合后消亡 已断言`);
  }

  // ---- 5. 巨口「狼吞虎咽」段数 = ceil(回合数/2)；首招固定咆哮 ----
  {
    const def = getEnemy('the_maw');
    if (!def) { fail(area, '缺少巨口定义'); }
    else {
      const rng = new RNG(7);
      const expectHits = [1, 1, 2, 2, 3, 3];
      let bad = 0;
      for (let turns = 0; turns < expectHits.length; turns++) {
        let e = createEnemy(def, 0, rng);
        e = { ...e, moveHistory: Array(turns).fill('roar'), nextMoveId: 'nom_nom' };
        e = setIntentFromNextMove(e);
        const hits = e.intent.hits ?? 0;
        if (hits !== expectHits[turns]) {
          fail(area, `巨口第 ${turns + 1} 回合狼吞虎咽应为 ${expectHits[turns]} 段，实测 ${hits}`);
          bad++;
        }
      }
      checks++;
      if (bad === 0) console.log(`  [${area}] 巨口狼吞虎咽段数（1/1/2/2/3/3）与回合数对应`);
    }
    const { c } = fresh('the_maw');
    if (c.enemies[0].intent.description?.includes('虚弱') !== true) {
      fail(area, `巨口首招应为「咆哮」（给虚弱/沉重），实测说明：${c.enemies[0].intent.description}`);
    }
    checks++;
  }

  // ---- 6. 尖塔增生「收束」：施加 10 层，回合结束扣 10 血且不衰减、不过格挡 ----
  {
    const { c, rng } = fresh('spire_growth');
    let st = { ...c, enemies: [{ ...c.enemies[0], nextMoveId: 'constrict' }] };
    st = { ...st, enemies: st.enemies.map(e => setIntentFromNextMove(e)) };
    st = executeEnemyTurn(st, st.enemies[0], rng);
    const cur = getBuff(st.playerBuffs, 'constricted');
    if (cur !== 10) {
      fail(area, `收束应施加 10 层 Constricted，实测 ${cur}`);
    }
    checks++;
    const hpBefore = st.playerHp;
    let st2 = { ...st, playerBlock: 40 };
    st2 = endTurn(st2, rng);
    if (hpBefore - st2.playerHp !== 10) {
      fail(area, `收束每回合结束应失去 10 点生命（且不走格挡），实测失去 ${hpBefore - st2.playerHp}`);
    }
    checks++;
    if (getBuff(st2.playerBuffs, 'constricted') !== 10) {
      fail(area, `收束不应随回合衰减（Intensity 类且整场保留），实测 ${getBuff(st2.playerBuffs, 'constricted')}`);
    }
    checks++;
    console.log(`  [${area}] 尖塔增生收束（10 层 / 每回合掉 10 血 / 不衰减 / 不过格挡）已断言`);
  }

  // ---- 7. 蠕动团：寄生进待加入队列；反应在受击后打标记并被兑现 ----
  {
    const { c, rng } = fresh('writhing_mass');
    const e0 = c.enemies[0];
    if (getBuff(e0.buffs, 'malleable') !== 4) {
      fail(area, `蠕动团开局柔韧应为 4 层，实测 ${getBuff(e0.buffs, 'malleable')}`);
    }
    if (getBuff(e0.buffs, 'reactive') <= 0) {
      fail(area, '蠕动团缺少「反应」buff');
    }
    checks += 2;

    let st = { ...c, enemies: [{ ...e0, nextMoveId: 'parasite' }] };
    st = { ...st, enemies: st.enemies.map(e => setIntentFromNextMove(e)) };
    st = executeEnemyTurn(st, st.enemies[0], rng);
    if (!st.pendingDeckAdds.includes('parasite')) {
      fail(area, `蠕动团「寄生」应把 parasite 加入 pendingDeckAdds，实测 [${st.pendingDeckAdds.join(',')}]`);
    }
    checks++;

    const hit = dealDamageToEnemy(st.enemies[0], 10, { attack: true });
    if (hit.enemy.aiState?.reactiveHit !== true) {
      fail(area, '蠕动团受攻击伤害后应留下 reactiveHit 标记');
    }
    checks++;
    const resolved = resolveAttackReactions({ ...st, enemies: [hit.enemy] }, rng);
    const eAfter = resolved.enemies[0];
    if (eAfter.aiState?.reactiveHit === true) {
      fail(area, 'resolveAttackReactions 应清除 reactiveHit 标记（否则会反复重掷）');
    }
    if (!eAfter.nextMoveId || !eAfter.intent) {
      fail(area, '反应重掷后该敌人应有合法的 nextMoveId 与 intent');
    }
    checks += 2;
    console.log(`  [${area}] 蠕动团柔韧 4 / 寄生入队 / 反应标记与兑现 已断言`);
  }

  // ---- 8. 劫掠者：前两回合抢夺，烟雾弹之后逃跑 ----
  {
    const def = getEnemy('looter');
    if (!def) { fail(area, '缺少劫掠者定义'); }
    else if (!(def.acts ?? []).includes(1) || !(def.acts ?? []).includes(2)) {
      fail(area, `劫掠者应出现在第一/第二幕，实测 acts=[${(def.acts ?? []).join(',')}]`);
    }
    checks++;
    const { c, rng } = fresh('looter');
    let st = c;
    const seq: string[] = [];
    for (let i = 0; i < 8; i++) {
      const e = st.enemies[0];
      if (!e) break;
      seq.push(e.nextMoveId ?? '?');
      if (e.isEscaped) break;
      st = endTurn(st, rng);
    }
    const firstTwo = seq.slice(0, 2);
    if (firstTwo.join(',') !== 'mug,mug') {
      fail(area, `劫掠者前两回合应都是「抢夺」，实测 ${firstTwo.join(',') || '无'}`);
    }
    if (!seq.includes('escape')) {
      fail(area, `劫掠者应最终逃跑（烟雾弹后一回合），序列 ${seq.join('→')}`);
    }
    checks += 2;
    console.log(`  [${area}] 劫掠者出招序列 ${seq.join('→')}（前两回合抢夺、最终逃跑）`);
  }

  // ---- 9. 7 个补全敌人的每个招式都实调一遍，不应出现「未实现 / 数据缺失」----
  // （数据里写了 custom、引擎里没有 case 时会落到 default 分支打 [未实现]）
  {
    const ids = ['spike_slime_s', 'acid_slime_s', 'looter', 'the_maw', 'spire_growth', 'transient', 'writhing_mass'];
    let bad = 0;
    for (const id of ids) {
      const def = getEnemy(id);
      if (!def) { fail(area, `缺少敌人定义 ${id}`); bad++; continue; }
      for (const m of def.moves) {
        const { c, rng } = fresh(id);
        let st = { ...c, enemies: [{ ...c.enemies[0], nextMoveId: m.id }] };
        st = { ...st, enemies: st.enemies.map(e => setIntentFromNextMove(e)) };
        st = executeEnemyTurn(st, st.enemies[0], rng);
        const badLog = st.combatLog.filter(l => l.text.includes('[未实现]') || l.text.includes('[数据缺失]'));
        if (badLog.length > 0) {
          fail(area, `${id}·${m.name} 打出后日志出现：${badLog[0].text}`);
          bad++;
        }
      }
    }
    checks++;
    if (bad === 0) console.log(`  [${area}] 7 个补全敌人的全部招式实调无「未实现 / 数据缺失」`);
  }
}

// ============================================================
// 怪物立绘覆盖
//  · 第二/三幕的精英与首领必须有专属立绘（否则显示成小怪非常显眼）
//  · 兜底立绘（邪教徒）必须显式记账（ART_DEBT），不能静默回退
//  · 第一幕遭遇组里不许出现兜底立绘
// ============================================================

/** 收集某一幕遭遇组引用到的全部敌人 id（与 encounters.ts::encounterEnemyIds 同一套展开规则） */
function checkSprites() {
  const area = '全量美术';
  const roster = new Set(ENEMIES.map(enemy => enemy.id));
  const missing = [...roster].filter(id => !Object.hasOwn(SPRITE_BOX, id));
  eq(area, '怪物都接上新立绘', missing.join(','), '');
  const orphaned = SPRITE_IDS.filter(id => !roster.has(id));
  eq(area, '没有过期立绘条目', orphaned.join(','), '');
  const cellKeys = new Set();
  let outOfBounds = 0;
  for (const id of roster) {
    const sprite = getSprite(id);
    const [x, y, width, height] = sprite.box;
    cellKeys.add([sprite.sheet, ...sprite.box].join('/'));
    if (x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > SHEET_SIZE || y + height > SHEET_SIZE) outOfBounds++;
  }
  eq(area, '裁切坐标不越界', outOfBounds, 0);
  eq(area, '没有已知怪物共用裁切框', cellKeys.size, roster.size);
  const overlap = Object.values(SPRITE_BOX).flatMap((a, index, sprites) => sprites.slice(index+1).filter(b => {
    if (a.sheet !== b.sheet) return false;
    const [x,y,w,h] = a.box, [bx,by,bw,bh] = b.box;
    return x < bx+bw && x+w > bx && y < by+bh && y+h > by;
  }));
  eq(area, '立绘之间不互相切入', overlap.length, 0);
  for (const file of Object.values(SHEET_FILE)) eq(area, '立绘文件 ' + file, existsSync('public/img/' + file), true);

  const paintings = ALL_CARDS.map(getCardArtwork);
  eq(area, '每张卡均拥有完整插画位', paintings.filter(art => art.tile < 0 || art.tile > 15).length, 0);
  eq(area, '每张卡具有独立的画面构图参数', new Set(paintings.map(art => art.signature)).size, ALL_CARDS.length);
  for (const file of Object.values(CARD_ART_FILES)) eq(area, '插画文件 ' + file, existsSync('public/img/ash-visual/' + file), true);
  const newPaintings = paintings.filter(art => art.dedicated);
  eq(area, '新插画与实际卡牌一一对应', newPaintings.length, Object.values(CARD_PAINTINGS).flat().length);
  eq(area, '新插画没有共用单元格', new Set(newPaintings.map(art => art.signature)).size, newPaintings.length);
  for (const [atlas, cards] of Object.entries(CARD_PAINTINGS)) {
    eq(area, atlas + ' 画板有 16 个位置', cards.length, 16);
    eq(area, atlas + ' 画板可载入', existsSync('src/assets/cards-' + atlas + '.webp'), true);
  }
  console.log(`  [${area}] ${roster.size} 个独立怪物立绘，${paintings.length} 张卡牌全覆盖`);
}

function checkBossMechanics() {
  const area = 'Boss/精英机制';

  // ---- 0. 机制参数锚定 wiki 原值 ----
  // 下面几条断言都用这些常量推期望值；如果常量本身被改错，测试会跟着一起错
  // （「测试与实现同源」的经典陷阱），所以这里把 wiki 的原值单独钉一遍。
  {
    const wiki: [string, number, number][] = [
      ['时空扭曲触发张数', TIME_WARP_TRIGGER, 12],
      ['时空扭曲力量收益', TIME_WARP_STRENGTH, 2],
      ['生命链接复活回合数', LIFE_LINK_REVIVE_TURNS, 2],
      ['集结时场上小鬼上限', GREMLIN_MAX_ON_FIELD, 3],
    ];
    const bad = wiki.filter(([, got, want]) => got !== want);
    checks++;
    if (bad.length > 0) {
      fail(area, `机制参数与 wiki 不符：${bad.map(([n, got, want]) => `${n}=${got}（wiki ${want}）`).join('、')}`);
    } else {
      console.log(`  [${area}] 机制参数与 wiki 一致（${wiki.map(([n, v]) => `${n}=${v}`).join('、')}）`);
    }
  }

  // ---- 1. 时空扭曲：每打出 12 张牌 → 强制结束你的回合 + 它获得 2 力量 ----
  {
    const rng = new RNG(31337);
    const p = makePlayer('ironclad');
    let c = initCombat(p, [createEnemy(getEnemy('time_eater')!, 0, rng)], rng, 0);

    const start = c.enemies[0].buffs.find(b => b.id === 'time_warp');
    checks++;
    if (!start || start.amount !== 0) {
      fail(area, `时间吞噬者开局应带「0 层时空扭曲」计数器，实测 ${JSON.stringify(start)}`);
    } else {
      console.log(`  [${area}] 时间吞噬者开局带时空扭曲计数器（0 层）`);
    }

    const freeStrike = () => ({
      ...getCard('strike_r')!, uid: nextCardUid(), upgraded: false, upgradeCount: 0, costThisTurn: 0,
    });
    let counterBefore = -1;
    let triggeredAt = -1;
    let strengthGain = 0;
    let counterAfter = -1;
    for (let i = 1; i <= TIME_WARP_TRIGGER; i++) {
      const card = freeStrike();
      c = { ...c, isPlayerTurn: true, energy: 3, hand: [card] };
      const before = getBuff(c.enemies[0].buffs, 'strength');
      const out = playCard(c, card.uid, c.enemies[0].uid, p, p.relics, rng);
      const counter = out.enemies.length > 0 ? getBuff(out.enemies[0].buffs, 'time_warp') : -1;
      if (i === TIME_WARP_TRIGGER - 1) counterBefore = counter;
      c = out;
      if (out.endTurnRequested) {
        triggeredAt = i;
        strengthGain = getBuff(out.enemies[0].buffs, 'strength') - before;
        counterAfter = counter;
        break;
      }
    }

    checks++;
    if (triggeredAt !== TIME_WARP_TRIGGER) {
      fail(area, `时空扭曲应在第 ${TIME_WARP_TRIGGER} 张牌触发，实测 ${triggeredAt < 0 ? '从未触发' : `第 ${triggeredAt} 张`}`);
    } else {
      let ok = true;
      if (counterBefore !== TIME_WARP_TRIGGER - 1) {
        fail(area, `触发前计数应为 ${TIME_WARP_TRIGGER - 1}，实测 ${counterBefore}`); ok = false;
      }
      if (strengthGain !== TIME_WARP_STRENGTH) {
        fail(area, `触发时应 +${TIME_WARP_STRENGTH} 力量，实测 +${strengthGain}`); ok = false;
      }
      if (counterAfter !== 0) { fail(area, `触发后计数应归零，实测 ${counterAfter}`); ok = false; }
      if (ok) {
        console.log(`  [${area}] 时空扭曲：第 ${TIME_WARP_TRIGGER} 张牌强制结束回合`
          + `（计数 ${counterBefore} → 0，力量 +${TIME_WARP_STRENGTH}）`);
      }
    }
  }

  // ---- 2. 复仇女神：隔回合无形（wiki: "Intangible every other turn"，
  //      细则「every other turn starting from the 2nd」）----
  // 时序：它在第 1/3/5…个自己的回合**结束时**获得 1 层，因此第 2/4/6…个回合无形。
  // 无形期间「所有伤害降为 1」。
  {
    const rng = new RNG(8642);
    const p = makePlayer('ironclad');
    let c = initCombat(p, [createEnemy(getEnemy('nemesis')!, 0, rng)], rng, 0);
    // 用「三重燃烧」（无伤害）当它的招式，避免玩家在测试里被打死
    const actTurn = (state: CombatState) => {
      const s = {
        ...state,
        enemies: state.enemies.map(e => setIntentFromNextMove({ ...e, nextMoveId: 'tri_burn' })),
      };
      return executeOneEnemyAction(s, s.enemies[0].uid, rng);
    };

    c = actTurn(c);
    c = finishEnemyTurn(c, rng);                       // 它第 1 回合结束 → 获得 1 层
    const atTurn2 = getBuff(c.enemies[0].buffs, 'intangible');
    // 用「实际掉血」判定。dealt 现在已经是实伤（见 damage.ts 的记录），
    // 但这里刻意用血量差 —— 它是更强的口径（不依赖 dealt 的字段定义）。
    const hpBeforeProbe = c.enemies[0].currentHp;
    const dmgAtTurn2 = hpBeforeProbe
      - dealDamageToEnemy({ ...c.enemies[0] }, 50, { attack: true }).enemy.currentHp;

    c = actTurn(c);
    c = finishEnemyTurn(c, rng);                       // 第 2 回合结束 → 衰减掉
    const atTurn3 = getBuff(c.enemies[0].buffs, 'intangible');

    c = actTurn(c);
    c = finishEnemyTurn(c, rng);                       // 第 3 回合结束 → 再获得
    const atTurn4 = getBuff(c.enemies[0].buffs, 'intangible');

    checks++;
    let ok = true;
    if (atTurn2 !== 1) { fail(area, `复仇女神第 2 回合应有 1 层无形，实测 ${atTurn2}`); ok = false; }
    if (dmgAtTurn2 !== 1) { fail(area, `无形期间 50 点伤害应降为 1，实测 ${dmgAtTurn2}`); ok = false; }
    if (atTurn3 !== 0) { fail(area, `复仇女神第 3 回合不应有无形，实测 ${atTurn3}`); ok = false; }
    if (atTurn4 !== 1) { fail(area, `复仇女神第 4 回合应再次有无形，实测 ${atTurn4}`); ok = false; }
    if (ok) console.log(`  [${area}] 复仇女神隔回合无形：第 2/4 回合 1 层（伤害降为 1），第 3 回合无`);
  }

  // ---- 3. 小鬼头目：精英战开局带 2 只小鬼（爪牙）；头目一死它们退出战斗 ----
  // wiki: "As an Elite encounter alongside: 2 random Gremlins"
  //       Minion: "Minions abandon combat without their leader."
  {
    let party: EnemyInstance[] | null = null;
    for (let seed = 1; seed <= 300 && !party; seed++) {
      const out = spawnEnemiesWithMeta('elite', 2, new RNG(seed), 0, {});
      if (out.enemies.some(e => e.def.id === 'gremlin_leader')) party = out.enemies;
    }

    checks++;
    if (!party) {
      fail(area, '300 个种子里都没抽到小鬼头目精英战，无法验证它的随从');
    } else {
      const minions = party.filter(e => e.def.id !== 'gremlin_leader');
      let ok = true;
      if (minions.length !== 2) {
        fail(area, `小鬼头目精英战应带 2 只小鬼，实测 ${minions.length}`); ok = false;
      }
      for (const m of minions) {
        if (!GREMLIN_KINDS.includes(m.def.id)) { fail(area, `随从不是小鬼：${m.def.id}`); ok = false; }
        if (getBuff(m.buffs, 'minion') <= 0) { fail(area, `${m.def.name} 没被打上「爪牙」标记`); ok = false; }
        if (m.aiState?.leaderId !== 'gremlin_leader') { fail(area, `${m.def.name} 没记录主人 id`); ok = false; }
      }
      if (ok) console.log(`  [${area}] 小鬼头目精英战开局带 2 只爪牙小鬼（${minions.map(m => m.def.name).join('、')}）`);
    }

    checks++;
    if (party) {
      const rng = new RNG(999);
      const combat = initCombat(makePlayer('ironclad'), party, rng, 0);
      const killed = {
        ...combat,
        enemies: combat.enemies.map(e =>
          e.def.id === 'gremlin_leader' ? { ...e, currentHp: 0 } : e),
      };
      const after = sweepDeadEnemies(killed);
      const left = after.enemies.filter(e => GREMLIN_KINDS.includes(e.def.id));
      if (left.length !== 0) {
        fail(area, `小鬼头目倒下后仍有 ${left.length} 只小鬼留在场上（爪牙应当退出战斗）`);
      } else {
        console.log(`  [${area}] 小鬼头目倒下 → 爪牙小鬼退出战斗（Minion）`);
      }
    }
  }

  // ---- 4. 暗灵：生命链接（wiki Life Link: "If other Darklings are still alive,
  //      revives in 2 turns."；复活血量为 50%）----
  // 三只同时倒下时没人可依 → 真死（原版 Fatal 只看最后一只）。
  {
    const def = getEnemy('darkling')!;
    const rng = new RNG(555);
    const p = makePlayer('ironclad');
    let c = initCombat(p, [
      createEnemy(def, 0, rng), createEnemy(def, 0, rng), createEnemy(def, 0, rng),
    ], rng, 0);
    const deadUid = c.enemies[0].uid;
    const maxHp = c.enemies[0].maxHp;
    c = sweepDeadEnemies({
      ...c,
      enemies: c.enemies.map(e => (e.uid === deadUid ? { ...e, currentHp: 0 } : e)),
    });

    checks++;
    let ok = true;
    const dying = c.enemies.find(e => e.uid === deadUid);
    if (!dying) { fail(area, '暗灵倒下后直接从场上消失了（生命链接没生效）'); ok = false; }
    else if (!dying.isDead) { fail(area, '倒下的暗灵没进入 isDead（应不可被选为目标）'); ok = false; }
    else if ((dying.reviveIn ?? 0) !== LIFE_LINK_REVIVE_TURNS) {
      fail(area, `复活倒计时应为 ${LIFE_LINK_REVIVE_TURNS} 个己方回合，实测 ${dying.reviveIn}`); ok = false;
    }

    if (ok) {
      for (let i = 0; i < LIFE_LINK_REVIVE_TURNS; i++) c = finishEnemyTurn(c, rng);
      const revived = c.enemies.find(e => e.uid === deadUid);
      const expectHalf = Math.max(1, Math.floor(maxHp / 2));
      if (!revived || revived.isDead) { fail(area, '暗灵没有在 2 个回合后复活'); ok = false; }
      else if (revived.currentHp !== expectHalf) {
        fail(area, `复活血量应为 50%（${expectHalf}/${maxHp}），实测 ${revived.currentHp}`); ok = false;
      }
      if (ok) console.log(`  [${area}] 生命链接：暗灵倒下后 ${LIFE_LINK_REVIVE_TURNS} 个回合以 50% 生命复活`);
    }

    checks++;
    const rng2 = new RNG(556);
    let c2 = initCombat(p, [
      createEnemy(def, 0, rng2), createEnemy(def, 0, rng2), createEnemy(def, 0, rng2),
    ], rng2, 0);
    c2 = sweepDeadEnemies({ ...c2, enemies: c2.enemies.map(e => ({ ...e, currentHp: 0 })) });
    if (c2.enemies.length !== 0) {
      fail(area, `三只暗灵同时倒下时不应有人复活，实测还剩 ${c2.enemies.length} 只`);
    } else if (isCombatOver(c2) !== 'victory') {
      fail(area, '三只暗灵全灭后应判定胜利');
    } else {
      console.log(`  [${area}] 三只暗灵同时倒下 → 无人复活，直接判胜`);
    }
  }

  // ---- 5. 好奇（觉醒者）：玩家每打出一张能力牌 → 它获得力量 ----
  // wiki Curiosity: "Whenever you play a Power card, gains X Strength."
  {
    const rng = new RNG(741);
    const p = makePlayer('ironclad');
    let c = initCombat(p, [createEnemy(getEnemy('awakened_one')!, 0, rng)], rng, 0);
    const powerDef = ALL_CARDS.find(cd =>
      cd.type === 'power' && (!cd.character || cd.character === 'ironclad'))!;

    const powerUid = nextCardUid();
    c = {
      ...c, isPlayerTurn: true, energy: 3,
      hand: [{ ...powerDef, uid: powerUid, upgraded: false, upgradeCount: 0, costThisTurn: 0 }],
    };
    const strBefore = getBuff(c.enemies[0].buffs, 'strength');
    const afterPower = playCard(c, powerUid, null, p, p.relics, rng);
    const strAfterPower = getBuff(afterPower.enemies[0].buffs, 'strength');

    const atkUid = nextCardUid();
    const afterAtk = playCard(
      {
        ...afterPower, isPlayerTurn: true, energy: 3,
        hand: [{ ...getCard('strike_r')!, uid: atkUid, upgraded: false, upgradeCount: 0, costThisTurn: 0 }],
      },
      atkUid, afterPower.enemies[0].uid, p, p.relics, rng,
    );
    const strAfterAtk = getBuff(afterAtk.enemies[0].buffs, 'strength');

    checks++;
    let ok = true;
    if (strAfterPower !== strBefore + 1) {
      fail(area, `好奇：打出「${powerDef.name}」后觉醒者应 +1 力量（${strBefore} → ${strAfterPower}）`); ok = false;
    }
    if (strAfterAtk !== strAfterPower) {
      fail(area, `好奇只对能力牌生效，打出攻击牌后力量不应变化（${strAfterPower} → ${strAfterAtk}）`); ok = false;
    }
    if (ok) {
      console.log(`  [${area}] 好奇：打出能力牌「${powerDef.name}」→ 觉醒者 +1 力量；攻击牌不触发`);
    }
  }
}

// ============================================================
// 逐招飞升数值（EnemyMove.asc）—— 原版 A2/A3/A4 与 A17/A18/A19 是逐招定义的，
// 同一个 A2 下有的招 +1、有的 +2、有的完全不变。这里断言「逐招覆盖真的生效」，
// 并给出「已逐招精确 / 仍按类型近似」的账本（口径同 ART_DEBT：债务要显式可见）。
// 数值来自 slaythespire.wiki.gg 对应敌人页的 {{Asc|N}} 标注。
// ============================================================
function checkAscensionPrecise() {
  const area = '逐招飞升';

  /** 在指定飞升等级下强制某敌人使用某招，返回对玩家造成的伤害与参战单位 */
  const runAt = (
    asc: number,
    defId: string,
    moveId: string,
    extra: string[] = [],
    prep?: (c: CombatState) => CombatState,
  ) => {
    const rng = new RNG(20260918);
    const p = makePlayer('ironclad');
    const enemies = [
      createEnemy(getEnemy(defId)!, asc, rng),
      ...extra.map(id => createEnemy(getEnemy(id)!, asc, rng)),
    ];
    let c = initCombat(p, enemies, rng, asc);
    // 攻击类断言要排除玩家开局格挡的干扰
    c = { ...c, playerBlock: 0, playerHp: c.playerMaxHp };
    if (prep) c = prep(c);
    c = { ...c, enemies: c.enemies.map(e => setIntentFromNextMove({ ...e, nextMoveId: moveId })) };
    const hpBefore = c.playerHp;
    const out = executeOneEnemyAction(c, c.enemies[0].uid, rng);
    return { out, dealt: hpBefore - out.playerHp, self: out.enemies.find(e => e.def.id === defId) };
  };

  // ---- 1. 时间吞噬者·头槌：26 → A4 32（逐招覆盖，而不是「Boss 类型 +1」的 27）----
  {
    const a0 = runAt(0, 'time_eater', 'head_slam');
    const a4 = runAt(4, 'time_eater', 'head_slam');
    checks++;
    let ok = true;
    if (a0.dealt !== 26) { fail(area, `时间吞噬者·头槌 A0 应打 26，实测 ${a0.dealt}`); ok = false; }
    if (a4.dealt !== 32) {
      fail(area, `时间吞噬者·头槌 A4 应打 32（wiki 逐招值），实测 ${a4.dealt}`
        + `（若为 27 说明还在吃「按类型 +1」的近似）`);
      ok = false;
    }
    if (ok) console.log(`  [${area}] 时间吞噬者·头槌 26（A0）→ 32（A4，逐招值，非类型近似的 27）`);
  }

  // ---- 2. 复仇女神·镰刀：45 → A3 仍 45（**升档不变**，类型近似会给 47）----
  //      三重攻击：6×3 → A3 7×3
  {
    const scy0 = runAt(0, 'nemesis', 'scythe');
    const scy3 = runAt(3, 'nemesis', 'scythe');
    const tri0 = runAt(0, 'nemesis', 'tri_attack');
    const tri3 = runAt(3, 'nemesis', 'tri_attack');
    checks++;
    let ok = true;
    if (scy3.dealt !== 45) {
      fail(area, `复仇女神·镰刀 A3 应为 45（wiki 升档不变），实测 ${scy3.dealt}`
        + `（若为 47 说明还在吃「精英 +2」的近似）`);
      ok = false;
    }
    if (scy0.dealt !== 45) { fail(area, `复仇女神·镰刀 A0 应为 45，实测 ${scy0.dealt}`); ok = false; }
    if (tri0.dealt !== 18) { fail(area, `复仇女神·三重攻击 A0 应为 6×3=18，实测 ${tri0.dealt}`); ok = false; }
    if (tri3.dealt !== 21) { fail(area, `复仇女神·三重攻击 A3 应为 7×3=21，实测 ${tri3.dealt}`); ok = false; }
    if (ok) console.log(`  [${area}] 复仇女神：镰刀 45→45（升档不变）、三重攻击 18→21（A3）`);
  }

  // ---- 3. 小鬼头目·鼓舞：A3 力量 4；A18 力量 5 且同伴格挡 10 ----
  {
    const a3 = runAt(3, 'gremlin_leader', 'encourage', ['fat_gremlin']);
    const a18 = runAt(18, 'gremlin_leader', 'encourage', ['fat_gremlin']);
    const ally3 = a3.out.enemies.find(e => e.def.id === 'fat_gremlin');
    const ally18 = a18.out.enemies.find(e => e.def.id === 'fat_gremlin');
    checks++;
    let ok = true;
    if (getBuff(a3.self?.buffs ?? [], 'strength') !== 4) {
      fail(area, `鼓舞 A3 全体力量应为 4（含头目自己），实测 ${getBuff(a3.self?.buffs ?? [], 'strength')}`); ok = false;
    }
    if ((ally3?.block ?? 0) !== 6) { fail(area, `鼓舞 A3 同伴格挡应为 6，实测 ${ally3?.block}`); ok = false; }
    if (getBuff(a18.self?.buffs ?? [], 'strength') !== 5) {
      fail(area, `鼓舞 A18 力量应为 5，实测 ${getBuff(a18.self?.buffs ?? [], 'strength')}`); ok = false;
    }
    if ((ally18?.block ?? 0) !== 10) { fail(area, `鼓舞 A18 同伴格挡应为 10，实测 ${ally18?.block}`); ok = false; }
    if (ok) console.log(`  [${area}] 小鬼头目·鼓舞：A3 力量4/格挡6；A18 力量5/格挡10（含头目自己获得力量）`);
  }

  // ---- 4. 暗灵·硬化：A17+ 额外 +2 力量（A0 无）----
  {
    const a0 = runAt(0, 'darkling', 'harden');
    const a17 = runAt(17, 'darkling', 'harden');
    checks++;
    let ok = true;
    if (getBuff(a0.self?.buffs ?? [], 'strength') !== 0) {
      fail(area, `暗灵·硬化 A0 不该给力量，实测 ${getBuff(a0.self?.buffs ?? [], 'strength')}`); ok = false;
    }
    if (getBuff(a17.self?.buffs ?? [], 'strength') !== 2) {
      fail(area, `暗灵·硬化 A17 应额外 +2 力量，实测 ${getBuff(a17.self?.buffs ?? [], 'strength')}`); ok = false;
    }
    if ((a17.self?.block ?? 0) !== 12) {
      fail(area, `暗灵·硬化 A17 格挡仍应为 12，实测 ${a17.self?.block}`); ok = false;
    }
    if (ok) console.log(`  [${area}] 暗灵·硬化：格挡 12，A17+ 额外 +2 力量`);
  }

  // ---- 5. 盾牌小鬼·保护：7 → A2 8 → A17 11（数值从内联公式搬进数据）----
  {
    const pick = (asc: number) => {
      const r = runAt(asc, 'shield_gremlin', 'protect', ['fat_gremlin']);
      return r.out.enemies.find(e => e.def.id === 'fat_gremlin')?.block ?? -1;
    };
    const [b0, b2, b17] = [pick(0), pick(2), pick(17)];
    checks++;
    if (b0 !== 7 || b2 !== 8 || b17 !== 11) {
      fail(area, `盾牌小鬼·保护 格挡应为 7 / A2 8 / A17 11，实测 ${b0} / ${b2} / ${b17}`);
    } else {
      console.log(`  [${area}] 盾牌小鬼·保护：格挡 7 → A2 8 → A17 11（走数据，不再内联写死）`);
    }
  }

  // ---- 6. 账本：逐招数据覆盖情况 ----
  //  ⚠️ 原先这里按「敌人有没有 asc」计数，会把「根本没有伤害招式」的敌人也记成债务。
  //     现在改按**招式**计数（伤害招式是否逐招登记），权威口径在 checkMoveAscCoverage，
  //     这里只留一条总览。
  {
    const precise = ENEMIES.filter(d => (d.moves ?? []).some(m => m.asc || m.randomDamage));
    checks++;
    console.log(`  [${area}] 逐招登记覆盖 ${precise.length}/${ENEMIES.length} 个敌人`
      + `（其余敌人没有任何会造成伤害的招式，不需要登记）；招式级账本见「逐招飞升覆盖」`);
  }
}

// ============================================================
// 受创反馈（Item 7 的代码侧）：敌人攻击玩家 → 屏幕震动按「轻重」触发。
// 动画本身能不能播由 tools/ui-fx.mjs 在真实页面里验证；这里只验证触发条件与阈值。
// ============================================================
async function checkCombatFeedback() {
  const area = '受创反馈';

  /** 造一场「指定敌人必定用某招打玩家」的战斗，跑完敌人回合，取震动状态 */
  const runAttack = async (defId: string, moveId: string, playerHp = 70) => {
    const S = useGame;
    S.getState().startGame('ironclad', 0, 'SHAKE-PROBE');
    const rng = new RNG(3131);
    const p = makePlayer('ironclad');
    const foe = createEnemy(getEnemy(defId)!, 0, rng);
    const combat = initCombat(
      p,
      [setIntentFromNextMove({ ...foe, nextMoveId: moveId })],
      rng,
      0,
    );
    S.setState({
      phase: 'combat',
      combat: { ...combat, playerHp, playerMaxHp: p.maxHp },
      screenShake: null,
      playerHitFlash: false,
    });
    S.getState().endPlayerTurn();
    // 敌人回合是异步的（有 lead/recover 两段停顿），等它跑完
    await new Promise(r => setTimeout(r, ANIM.enemyActionLeadMs + ANIM.enemyActionRecoverMs + 400));
    const st = S.getState();
    const taken = playerHp - (st.combat?.playerHp ?? playerHp);
    return { taken, shake: st.screenShake };
  };

  // 重击：复仇女神镰刀 45 点（A0）→ 应触发重震
  {
    const heavy = await runAttack('nemesis', 'scythe', 70);
    checks++;
    // ⚠️ 前提用**字面量 15**（wiki 口径），不要用 SHAKE_HEAVY_DAMAGE：
    //    否则改阈值时先失败的是「前提」，会掩盖真正该失败的「重震标志」断言（测试自指陷阱）
    if (heavy.taken < 15) {
      fail(area, `测试前提不成立：镰刀应造成 ≥15 伤害（wiki 值），实测 ${heavy.taken}`);
    } else if (!heavy.shake) {
      fail(area, `受到 ${heavy.taken} 点伤害后没有触发屏幕震动`);
    } else if (!heavy.shake.heavy) {
      fail(area, `受到 ${heavy.taken} 点伤害（≥${SHAKE_HEAVY_DAMAGE}）应触发**重**震，实测轻震`);
    } else {
      console.log(`  [${area}] 受 ${heavy.taken} 点伤害 → 重震（token=${heavy.shake.token}）`);
    }
  }

  // 轻击：尖刺史莱姆（中）烈焰冲撞 8 点 → 应触发轻震
  {
    const light = await runAttack('spike_slime_m', 'flame_tackle', 70);
    checks++;
    // 前提同样用字面量：轻击必须 < 15（wiki 值：烈焰冲撞 8）
    if (light.taken <= 0 || light.taken >= 15) {
      fail(area, `测试前提不成立：烈焰冲撞应造成 1~14 点伤害（wiki 值 8），实测 ${light.taken}`);
    } else if (!light.shake) {
      fail(area, `受到 ${light.taken} 点伤害后没有触发屏幕震动`);
    } else if (light.shake.heavy) {
      fail(area, `受到 ${light.taken} 点伤害（<${SHAKE_HEAVY_DAMAGE}）应为轻震，实测重震`);
    } else {
      console.log(`  [${area}] 受 ${light.taken} 点伤害 → 轻震（token=${light.shake.token}）`);
    }
  }

  // 完全被格挡（0 掉血）不该震
  {
    const S = useGame;
    S.getState().startGame('ironclad', 0, 'SHAKE-PROBE');
    const rng = new RNG(3132);
    const p = makePlayer('ironclad');
    const foe = createEnemy(getEnemy('nemesis')!, 0, rng);
    const combat = initCombat(p, [setIntentFromNextMove({ ...foe, nextMoveId: 'scythe' })], rng, 0);
    S.setState({
      phase: 'combat',
      combat: { ...combat, playerHp: 70, playerMaxHp: p.maxHp, playerBlock: 200 },
      screenShake: null,
    });
    S.getState().endPlayerTurn();
    await new Promise(r => setTimeout(r, ANIM.enemyActionLeadMs + ANIM.enemyActionRecoverMs + 400));
    const st = S.getState();
    const taken = 70 - (st.combat?.playerHp ?? 70);
    checks++;
    if (taken > 0) {
      fail(area, `测试前提不成立：200 格挡应吸满 45 点伤害，实测仍掉 ${taken}`);
    } else if (st.screenShake) {
      fail(area, '掉血为 0（全被格挡）时不该触发屏幕震动');
    } else {
      console.log(`  [${area}] 全被格挡（0 掉血）→ 不震动`);
    }
  }
}

// ============================================================
// 精英 / 首领战的「开局同场」构成 —— 逐场对齐 wiki
// （这是「怪物够不够」之外的另一半：怪名册齐了，但一场仗里出现几只、谁陪着谁
//   同样要跟原版一致，否则难度和观感都会偏。）
// ============================================================
function checkFightComposition() {
  const area = '战斗构成';

  // ---- 1. 每幕精英池与 wiki 一致 ----
  // wiki Elites：Act1 = Gremlin Nob / Lagavulin / Sentries（三只一组）
  //              Act2 = Book of Stabbing / Gremlin Leader / Taskmaster
  //              Act3 = Giant Head / Nemesis / Reptomancer
  // ⚠️ 哨兵是陷阱：acts 是 [1, 2]（第二幕困难池里当普通怪），但**不是**第二幕精英。
  {
    const wiki: [number, string[]][] = [
      [1, ['gremlin_nob', 'lagavulin', 'sentry']],
      [2, ['book_of_stabbing', 'gremlin_leader', 'taskmaster']],
      [3, ['giant_head', 'nemesis', 'reptomancer']],
    ];
    const diffs: string[] = [];
    for (const [act, wantIds] of wiki) {
      const got = getEnemiesForAct(act, 'elite').map(e => e.id).sort();
      const want = [...wantIds].sort();
      if (got.join(',') !== want.join(',')) {
        diffs.push(`第 ${act} 幕精英池 = ${got.join('/')}，wiki = ${want.join('/')}`);
      }
    }
    checks++;
    if (diffs.length > 0) fail(area, diffs.join('；'));
    else console.log(`  [${area}] 三幕精英池与 wiki 一致（哨兵只在第一幕算精英）`);
  }

  // ---- 2. 第一幕哨兵精英战：三只同场，中间那只起手相反 ----
  {
    const rng = new RNG(4242);
    let scene: EnemyInstance[] | null = null;
    for (let i = 0; i < 400 && !scene; i++) {
      const spawn = spawnEnemiesWithMeta('elite', 1, rng, 0, {});
      if (spawn.enemies[0]?.def.id === 'sentry') scene = spawn.enemies;
    }
    checks++;
    if (!scene) {
      fail(area, '400 次抽样都没抽到第一幕哨兵精英（精英池或抽样有问题）');
    } else if (scene.length !== 3 || scene.some(e => e.def.id !== 'sentry')) {
      fail(area, `第一幕哨兵精英应为 3 只哨兵同场，实测 ${scene.length} 只：${scene.map(e => e.def.id).join('+')}`);
    } else {
      // 走真实开局路径（initCombat），确认起手顺序：中间那只 Beam，两侧 Bolt
      const c = initCombat(makePlayer('ironclad'), scene, rng, 0);
      const firsts = c.enemies.map(e => e.nextMoveId);
      const middleFlags = c.enemies.map(e => e.aiState?.patternOffset === 1);
      if (middleFlags.filter(Boolean).length !== 1) {
        fail(area, `哨兵精英战应恰有 1 只是「中间那只」（实际标记：${middleFlags.join(',')}）`);
      } else if (firsts[0] !== 'bolt' || firsts[1] !== 'beam' || firsts[2] !== 'bolt') {
        fail(area, `哨兵起手顺序应为 电击/光束/电击，实测 ${firsts.join('/')}`);
      } else {
        console.log(`  [${area}] 哨兵精英战：3 只同场，中间那只起手相反（${firsts.join('/')}）`);
      }
    }
  }

  // ---- 3. 第二幕精英里不许出现哨兵 ----
  {
    const rng = new RNG(9091);
    let bad = 0;
    for (let i = 0; i < 400; i++) {
      const spawn = spawnEnemiesWithMeta('elite', 2, rng, 0, {});
      if (spawn.enemies.some(e => e.def.id === 'sentry')) bad++;
    }
    checks++;
    if (bad > 0) {
      fail(area, `第二幕精英战出现哨兵 ${bad}/400 次（原版第二幕精英只有刺书 / 小鬼头目 / 工头）`);
    } else {
      console.log(`  [${area}] 第二幕 400 次精英抽样未出现哨兵`);
    }
  }

  // ---- 4. 爬虫法师：开局就有 2 把匕首同场（且带 Minion 标记） ----
  {
    const rng = new RNG(5150);
    let scene: EnemyInstance[] | null = null;
    for (let i = 0; i < 400 && !scene; i++) {
      const spawn = spawnEnemiesWithMeta('elite', 3, rng, 0, {});
      if (spawn.enemies[0]?.def.id === 'reptomancer') scene = spawn.enemies;
    }
    checks++;
    if (!scene) {
      fail(area, '400 次抽样都没抽到爬虫法师');
    } else {
      const daggers = scene.filter(e => e.def.id === 'dagger');
      if (scene.length !== 3 || daggers.length !== 2) {
        fail(area, `爬虫法师开局应带 2 把匕首同场（共 3 只），实测 ${scene.length} 只：${scene.map(e => e.def.id).join('+')}`);
      } else if (daggers.some(d => getBuff(d.buffs, 'minion') <= 0)) {
        fail(area, '爬虫法师的匕首应带 Minion 标记（召唤者死后退出战斗）');
      } else {
        console.log(`  [${area}] 爬虫法师开局 2 把匕首同场（Minion 标记正常）`);
      }
    }
  }

  // ---- 5. 觉醒者：开局 2 只邪教徒同场（且**不是** Minion） ----
  {
    const rng = new RNG(6161);
    let scene: EnemyInstance[] | null = null;
    for (let i = 0; i < 400 && !scene; i++) {
      const spawn = spawnEnemiesWithMeta('boss', 3, rng, 0, {});
      if (spawn.enemies[0]?.def.id === 'awakened_one') scene = spawn.enemies;
    }
    checks++;
    if (!scene) {
      fail(area, '400 次抽样都没抽到觉醒者');
    } else {
      const cultists = scene.filter(e => e.def.id === 'cultist');
      if (scene.length !== 3 || cultists.length !== 2) {
        fail(area, `觉醒者开局应有 2 只邪教徒同场（共 3 只），实测 ${scene.length} 只：${scene.map(e => e.def.id).join('+')}`);
      } else if (cultists.some(c => getBuff(c.buffs, 'minion') > 0)) {
        fail(area, '觉醒者身边的邪教徒不该带 Minion 标记（wiki：Fatal 效果照常触发）');
      } else {
        console.log(`  [${area}] 觉醒者开局 2 只邪教徒同场（未标记 Minion）`);
      }
    }
  }

  // ---- 6. 多努与德卡始终同场（防止 bossParty 被误删） ----
  {
    const rng = new RNG(7171);
    let scene: EnemyInstance[] | null = null;
    for (let i = 0; i < 400 && !scene; i++) {
      const spawn = spawnEnemiesWithMeta('boss', 3, rng, 0, {});
      if (spawn.enemies[0]?.def.id === 'donu') scene = spawn.enemies;
    }
    checks++;
    if (!scene) {
      fail(area, '400 次抽样都没抽到多努');
    } else if (scene.length !== 2 || scene[1].def.id !== 'deca') {
      fail(area, `多努应与德卡同场（共 2 只），实测 ${scene.length} 只：${scene.map(e => e.def.id).join('+')}`);
    } else {
      console.log(`  [${area}] 多努与德卡同场`);
    }
  }
}

// ============================================================
// 开局 buff 的飞升升档（EnemyDef.startBuffs / ascStartBuffs）
// ============================================================
// 原版里「开局能力」与「招式」是**分开定义**的两组升档值。此前本项目只做了招式
// （EnemyMove.asc），开局 buff 全是固定值 —— 于是尖刺体在 A17 少 4 层尖锐外皮、
// 疯狂小鬼在 A17 少 1 层愤怒、觉醒者在 A19 少 5 点再生与 1 层好奇、多努/德卡
// 在 A19 少 1 层工件。这里逐条钉住。
function checkStartBuffAscension() {
  const area = '开局 buff 飞升';

  /** 按飞升等级创建该敌人，取某种 buff 的层数（0 = 没有该 buff） */
  const startBuff = (defId: string, buffId: string, asc: number): number => {
    const def = getEnemy(defId);
    if (!def) return -1;
    const e = createEnemy(def, asc, new RNG(20260921));
    return e.buffs.find(b => b.id === buffId)?.amount ?? 0;
  };

  // ---- 1. 升档数值锚定 wiki 原文（用字面量，不用实现里的常量推期望）----
  //  wiki infobox 写法：{{Asc|N|M}} = A N 及以上为 M；`3 ({{Asc|2|4}} | {{Asc|17|7}})` = 两档
  //   · 尖刺体      Thorns 3 ({{Asc|2|4}} | {{Asc|17|7}})   → A0~1=3、A2~16=4、A17+=7
  //   · 疯狂小鬼    Angry 1 ({{Asc|17|2}})                  → A0~16=1、A17+=2
  //   · 觉醒者      Regenerate 10 ({{Asc|19|15}}) / Curiosity 1 ({{Asc|19|2}}) → A19+ 才变
  //   · 多努 / 德卡 Artifact 2 ({{Asc|19|3}})               → A19+ 才变
  {
    const cases: [string, string, number, number][] = [
      ['spiker', 'thorns', 0, 3],
      ['spiker', 'thorns', 1, 3],
      ['spiker', 'thorns', 2, 4],
      ['spiker', 'thorns', 16, 4],
      ['spiker', 'thorns', 17, 7],
      ['spiker', 'thorns', 20, 7],
      ['mad_gremlin', 'angry', 0, 1],
      ['mad_gremlin', 'angry', 16, 1],
      ['mad_gremlin', 'angry', 17, 2],
      ['mad_gremlin', 'angry', 20, 2],
      ['awakened_one', 'monster_regen', 0, 10],
      ['awakened_one', 'monster_regen', 18, 10],
      ['awakened_one', 'monster_regen', 19, 15],
      ['awakened_one', 'monster_regen', 20, 15],
      ['awakened_one', 'curiosity', 18, 1],
      ['awakened_one', 'curiosity', 19, 2],
      ['donu', 'artifact', 0, 2],
      ['donu', 'artifact', 18, 2],
      ['donu', 'artifact', 19, 3],
      ['deca', 'artifact', 18, 2],
      ['deca', 'artifact', 19, 3],
    ];
    const bad = cases.filter(([id, b, a, want]) => startBuff(id, b, a) !== want);
    checks++;
    if (bad.length > 0) {
      fail(area, `开局 buff 升档与 wiki 不符：` + bad
        .map(([id, b, a, want]) => `${id}.${b} A${a} 应为 ${want}，实测 ${startBuff(id, b, a)}`)
        .join('；'));
    } else {
      console.log(`  [${area}] ${cases.length} 组升档值与 wiki 一致（尖刺体外皮 / 疯狂小鬼愤怒 / 觉醒者再生·好奇 / 多努·德卡工件）`);
    }
  }

  // ---- 2. 记账：有 startBuffs 的敌人，要么写了 ascStartBuffs、要么在「wiki 上恒定」名单里 ----
  //  名单逐条来自 wiki infobox，这些敌人的开局能力在任何飞升等级下都不变：
  //   · shelled_parasite  Plated Armor 14（无 Asc）
  //   · spheric_guardian  Artifact 3 / Block 40 / Barricade（无 Asc）
  //   · snake_plant       Malleable 3（无 Asc）
  //   · bronze_automaton  Artifact 3（无 Asc）
  //   · writhing_mass     Malleable 4 / Reactive（无 Asc）
  //   · darkling          Life Link（能力标记，没有层数可升）
  //   · time_eater        Time Warp（计数型，开局 0 层，阈值另有 wiki 值）
  //   · sentry            Artifact 1（wiki infobox 无 Asc）
  const FLAT_ON_ASC = new Set([
    'shelled_parasite', 'spheric_guardian', 'snake_plant', 'bronze_automaton', 'sentry',
    'writhing_mass', 'darkling', 'time_eater',
  ]);

  {
    const withBuffs = ENEMIES.filter(e => e.startBuffs);
    // ① 「有开局 buff 却没在两边任一登记」是最危险的形态（新增敌人忘配 → 静默不升档）
    const unaccounted = withBuffs
      .filter(e => !e.ascStartBuffs && !FLAT_ON_ASC.has(e.id))
      .map(e => e.id);
    checks++;
    if (unaccounted.length > 0) {
      fail(area, `这些敌人有 startBuffs，但既没写 ascStartBuffs 也不在「wiki 恒定」名单里：`
        + unaccounted.join('、'));
    } else {
      console.log(`  [${area}] ${withBuffs.length} 个有开局 buff 的敌人全部登记：`
        + `${withBuffs.filter(e => e.ascStartBuffs).length} 个升档 / ${FLAT_ON_ASC.size} 个恒定`);
    }

    // ② 名单里的幽灵条目（id 不是敌人）与过期条目（其实已写 ascStartBuffs）
    const ghost = [...FLAT_ON_ASC].filter(id => !ENEMIES.some(e => e.id === id));
    const stale = [...FLAT_ON_ASC].filter(id =>
      ENEMIES.some(e => e.id === id && e.ascStartBuffs));
    checks++;
    if (ghost.length > 0) fail(area, `「wiki 恒定」名单里有不存在的敌人 id：${ghost.join('、')}`);
    if (stale.length > 0) fail(area, `「wiki 恒定」名单里这些敌人其实已经写了 ascStartBuffs，应删掉名单条目：${stale.join('、')}`);
    if (ghost.length === 0 && stale.length === 0) {
      console.log(`  [${area}] 「wiki 恒定」名单无幽灵/过期条目`);
    }
  }

  // ---- 3. 结构：ascStartBuffs 是**覆盖**，不能独立存在；且覆盖值必须让能力更强 ----
  {
    const orphan = ENEMIES.filter(e => e.ascStartBuffs && !e.startBuffs).map(e => e.id);
    checks++;
    if (orphan.length > 0) {
      fail(area, `这些敌人只写了 ascStartBuffs 却没有 startBuffs（覆盖没有基数）：${orphan.join('、')}`);
    } else {
      console.log(`  [${area}] ascStartBuffs 全部挂在有基值的敌人上`);
    }

    // 原版的开局能力升档一律是「更强」；写成更弱/相同基本是笔误
    const notStronger: string[] = [];
    for (const e of ENEMIES) {
      if (!e.ascStartBuffs || !e.startBuffs) continue;
      for (const tier of ['normal', 'hard'] as const) {
        const patch = e.ascStartBuffs[tier];
        if (!patch) continue;
        for (const [k, v] of Object.entries(patch)) {
          const base = (e.startBuffs as Record<string, number | undefined>)[k];
          if (typeof v !== 'number' || typeof base !== 'number') continue;
          if (v <= base) notStronger.push(`${e.id}.${k} ${tier}=${v} ≤ 基值 ${base}`);
        }
      }
    }
    checks++;
    if (notStronger.length > 0) {
      fail(area, `开局 buff 的升档值必须严格强于基值，以下不满足：${notStronger.join('、')}`);
    } else {
      console.log(`  [${area}] 所有 ascStartBuffs 覆盖值都严格强于基值`);
    }
  }
}

// ============================================================
// 伤害上报：dealDamageToEnemy 的 dealt 必须是「实际未格挡伤害」
// ============================================================
// 旧实现 `return { enemy, dealt: rawDamage, killed }` —— dealt 是**原始伤害**，
// 于是「20 点攻击打在 20 格挡的敌人上」会在战斗日志里记成「造成 20 点伤害」，
// 无形期间也照报原值。这里三个层次都钉住：纯函数、日志文案、真实打牌端到端。
function checkDamageReporting() {
  const area = '伤害上报';

  const fresh = (defId: string) => createEnemy(getEnemy(defId)!, 0, new RNG(20260921));

  // ---- 1. 纯函数：dealt / blocked / raw 三个字段各自的语义 ----
  {
    checks++;
    let ok = true;
    const base = { ...fresh('cultist'), currentHp: 100, maxHp: 100, block: 0 };

    // 20 点打在 5 格挡上 → 掉血 15、被挡 5
    const r1 = dealDamageToEnemy({ ...base, block: 5 }, 20, { attack: true });
    if (r1.dealt !== 15) { fail(area, `20 打 5 格挡：dealt 应 15，实测 ${r1.dealt}`); ok = false; }
    if (r1.blocked !== 5) { fail(area, `20 打 5 格挡：blocked 应 5，实测 ${r1.blocked}`); ok = false; }
    if (r1.raw !== 20) { fail(area, `20 打 5 格挡：raw 应 20，实测 ${r1.raw}`); ok = false; }
    if (100 - r1.enemy.currentHp !== 15) { fail(area, `20 打 5 格挡：实际掉血应 15，实测 ${100 - r1.enemy.currentHp}`); ok = false; }

    // 20 点打在 30 格挡上 → 完全挡下，dealt 必须是 0（旧实现虚报 20）
    const r2 = dealDamageToEnemy({ ...base, block: 30 }, 20, { attack: true });
    if (r2.dealt !== 0) { fail(area, `20 打 30 格挡：dealt 应 0，实测 ${r2.dealt}（旧实现虚报 20）`); ok = false; }
    if (r2.blocked !== 20) { fail(area, `20 打 30 格挡：blocked 应 20，实测 ${r2.blocked}`); ok = false; }
    if (r2.enemy.currentHp !== 100) { fail(area, `完全格挡后不该掉血，实测 ${r2.enemy.currentHp}`); ok = false; }

    // 无形：50 点降为 1（旧实现照报 50）
    const r3 = dealDamageToEnemy({ ...base, buffs: applyBuff([], 'intangible', 1) }, 50, { attack: true });
    if (r3.dealt !== 1) { fail(area, `无形下 50 应只得 1，实测 ${r3.dealt}（旧实现虚报 50）`); ok = false; }
    if (r3.blocked !== 0) { fail(area, `无形下不应有格挡吸收，实测 ${r3.blocked}`); ok = false; }
    if (100 - r3.enemy.currentHp !== 1) { fail(area, `无形下实际掉血应 1，实测 ${100 - r3.enemy.currentHp}`); ok = false; }

    // 穿透格挡（bypassBlock）：不受格挡影响
    const r4 = dealDamageToEnemy({ ...base, block: 30 }, 12, { attack: true, bypassBlock: true });
    if (r4.dealt !== 12 || r4.blocked !== 0) {
      fail(area, `bypassBlock 下应原样打 12，实测 dealt=${r4.dealt} blocked=${r4.blocked}`); ok = false;
    }

    // 已死亡的敌人：三个字段都归零/原值，不产生副作用
    const r5 = dealDamageToEnemy({ ...base, isDead: true }, 7, { attack: true });
    if (r5.dealt !== 0 || r5.blocked !== 0 || r5.raw !== 7 || r5.killed) {
      fail(area, `已死亡敌人应返回 dealt=0/blocked=0/raw=7/killed=false，实测 ${JSON.stringify({ d: r5.dealt, b: r5.blocked, r: r5.raw, k: r5.killed })}`);
      ok = false;
    }

    if (ok) console.log(`  [${area}] dealt/blocked/raw 语义正确：15+5 / 0+20 / 无形 1 / 穿透 12 / 已死亡归零`);
  }

  // ---- 2. 日志文案：完全被格挡时不再谎报「造成 0 点伤害」----
  {
    checks++;
    let ok = true;
    const hit = enemyHitText('打击', '球形守卫', { dealt: 15, blocked: 5 });
    const wall = enemyHitText('打击', '球形守卫', { dealt: 0, blocked: 20 });
    const zero = enemyHitText('打击', '球形守卫', { dealt: 0, blocked: 0 });

    if (!hit.includes('15')) { fail(area, `有伤害时日志应报 15，实测「${hit}」`); ok = false; }
    if (/0 点伤害/.test(hit)) { fail(area, `有伤害时不该出现「0 点伤害」，实测「${hit}」`); ok = false; }
    if (!wall.includes('格挡')) { fail(area, `完全被格挡时日志应写明格挡，实测「${wall}」`); ok = false; }
    if (wall.includes('0 点伤害')) { fail(area, `完全被格挡时不该出现「0 点伤害」，实测「${wall}」`); ok = false; }
    if (!zero.includes('未能')) { fail(area, `零伤害零格挡时应有兜底文案，实测「${zero}」`); ok = false; }

    if (ok) console.log(`  [${area}] 日志文案：「${hit}」/「${wall}」/「${zero}」`);
  }

  // ---- 3. 端到端：真实打一张攻击牌，日志里的数字必须等于敌人实际掉血 ----
  //  这一层才是真正防回归的：它同时覆盖「引擎算得对」与「日志读对字段」。
  {
    const rng = new RNG(20260921);
    const play = (cardId: string, enemyBlock: number, buffs = [] as ReturnType<typeof applyBuff>) => {
      const p = makePlayer('ironclad');
      const def = getCard(cardId)!;
      const card = { ...def, uid: nextCardUid(), upgraded: false, upgradeCount: 0 };
      let c = initCombat(p, [fresh('cultist')], rng, 0);
      c = {
        ...c, energy: 99, maxEnergy: 99, hand: [card],
        enemies: c.enemies.map(e => ({ ...e, block: enemyBlock, buffs, currentHp: 100, maxHp: 100 })),
      };
      const hpBefore = c.enemies[0].currentHp;
      const out = playCard(c, card.uid, c.enemies[0].uid, p, c.relics, rng);
      const hpAfter = out.enemies[0]?.currentHp ?? 0;
      // 只取这张牌自己那一行（「牌名 + 空格」开头；「牌名：」开头的挡/抽牌日志不算）
      const line = [...out.combatLog].reverse().find(l => l.text.startsWith(def.name + ' '))?.text ?? '';
      return { line, actual: hpBefore - hpAfter, out };
    };

    checks++;
    let ok = true;

    // 打击 6 点打在 4 格挡上 → 实际掉 2，日志必须写 2
    const partial = play('strike_r', 4);
    if (partial.actual !== 2) { fail(area, `打击 6 打 4 格挡：实际掉血应 2，实测 ${partial.actual}`); ok = false; }
    if (!partial.line.includes('2 点伤害')) {
      fail(area, `打击 6 打 4 格挡：日志应报 2 点伤害，实测「${partial.line}」`); ok = false;
    }
    if (partial.line.includes('6 点伤害')) {
      fail(area, `日志报的是原始伤害 6（旧 bug 形态），实测「${partial.line}」`); ok = false;
    }

    // 打击 6 点打在 20 格挡上 → 完全挡下，日志不得报伤害数字
    const walled = play('strike_r', 20);
    if (walled.actual !== 0) { fail(area, `打击 6 打 20 格挡：不应掉血，实测 ${walled.actual}`); ok = false; }
    if (/\d+ 点伤害/.test(walled.line)) {
      fail(area, `完全被格挡时日志仍报了伤害数字，实测「${walled.line}」`); ok = false;
    }

    // 无形下的敌人：打击 6 → 只掉 1
    const intangible = play('strike_r', 0, applyBuff([], 'intangible', 1));
    if (intangible.actual !== 1) { fail(area, `无形下打击应只掉 1，实测 ${intangible.actual}`); ok = false; }
    if (!intangible.line.includes('1 点伤害')) {
      fail(area, `无形下日志应报 1 点伤害，实测「${intangible.line}」`); ok = false;
    }

    // ⚠️ 单体与全体走的是**两条不同的日志代码路径**（单体用 cur、全体用 t），
    //    只测单体等于漏掉全体那三处。横扫（全体 8 点）打在 3 格挡上单独覆盖一次。
    const splash = play('cleave', 3);
    if (splash.actual !== 5) { fail(area, `横扫 8 打 3 格挡：实际掉血应 5，实测 ${splash.actual}`); ok = false; }
    if (!splash.line.includes('5 点伤害')) {
      fail(area, `横扫 8 打 3 格挡：日志应报 5 点伤害，实测「${splash.line}」`); ok = false;
    }
    if (splash.line.includes('8 点伤害')) {
      fail(area, `横扫日志报的是原始伤害 8（旧 bug 形态），实测「${splash.line}」`); ok = false;
    }

    if (ok) {
      console.log(`  [${area}] 真实打牌端到端：「${partial.line}」/「${walled.line}」/「${intangible.line}」/「${splash.line}」`);
    }
  }
}

// ============================================================
// 敌人小数值修正：暗灵·啃咬的开局随机伤害 / 哨兵的工件与电击张数
// ============================================================
//   · 暗灵 Nip   wiki: "Deals N damage. N = Number between (7-11;{{Asc|2|9-13}}),
//                      chosen at the start of combat."  → 开局抽一次、整场不变
//   · 暗灵 Chomp wiki: "Deals (8×2;{{Asc|2|9×2}}) damage."
//   · 哨兵       wiki: Powers = Artifact 1；Bolt "Adds (2;{{Asc|18|3}}) Dazed"
function checkMinorEnemyValues() {
  const area = '敌人小数值';

  const mkEnemy = (defId: string, asc: number, seed = 7) =>
    createEnemy(getEnemy(defId)!, asc, new RNG(seed));

  /** 在指定飞升下强制某敌人使用某招，返回对玩家造成的伤害 */
  const runMove = (defId: string, asc: number, moveId: string, seed = 7) => {
    const rng = new RNG(seed);
    let c: CombatState = initCombat(makePlayer('ironclad'), [createEnemy(getEnemy(defId)!, asc, rng)], rng, asc);
    c = {
      ...c, playerBlock: 0, playerHp: c.playerMaxHp,
      enemies: c.enemies.map(e => setIntentFromNextMove({ ...e, nextMoveId: moveId })),
    };
    const before = c.playerHp;
    const out = executeOneEnemyAction(c, c.enemies[0].uid, rng);
    return { dmg: before - out.playerHp, intent: c.enemies[0].intent, out, enemy: c.enemies[0] };
  };

  // ---- 1. 暗灵的啃咬：开局在 [7,11] / A2+ [9,13] 内抽一次 ----
  //  既断言**范围**（wiki 字面量），也断言**真的随机**（不能所有种子都是同一个值）
  {
    const cases: [number, string, number, number][] = [
      [0, 'A0', 7, 11],
      [1, 'A1', 7, 11],
      [2, 'A2', 9, 13],
      [16, 'A16', 9, 13],
      [17, 'A17', 9, 13],
      [20, 'A20', 9, 13],
    ];
    checks++;
    let ok = true;
    const lines: string[] = [];
    for (const [asc, label, lo, hi] of cases) {
      const vals: number[] = [];
      for (let s = 0; s < 40; s++) {
        const v = createEnemy(getEnemy('darkling')!, asc, new RNG(1000 + s)).rolledDamage?.nip;
        if (typeof v !== 'number') { fail(area, `暗灵 A${asc} 没有开局随机伤害（rolledDamage.nip 缺失）`); ok = false; break; }
        vals.push(v);
      }
      if (vals.length < 40) continue;
      const gotLo = Math.min(...vals), gotHi = Math.max(...vals);
      const distinct = new Set(vals).size;
      if (gotLo < lo || gotHi > hi) {
        fail(area, `暗灵·啃咬 ${label} 实测范围 ${gotLo}-${gotHi}，超出 wiki 的 ${lo}-${hi}`); ok = false;
      }
      if (distinct < 4) {
        fail(area, `暗灵·啃咬 ${label} 40 场只出现 ${distinct} 个不同取值 —— 看着不像「开局随机」`); ok = false;
      }
      lines.push(`${label} ${gotLo}-${gotHi}`);
    }
    if (ok) console.log(`  [${area}] 暗灵·啃咬开局随机：${lines.join('、')}（40 场采样）`);

    // 意图数值必须等于实际伤害（否则玩家看到的数字是错的）
    checks++;
    const r = runMove('darkling', 2, 'nip');
    const rolled = r.enemy.rolledDamage?.nip;
    if (rolled !== r.intent.damage || r.intent.damage !== r.dmg) {
      fail(area, `暗灵·啃咬的「开局值 / 意图数值 / 实际伤害」不一致：${rolled} / ${r.intent.damage} / ${r.dmg}`);
    } else {
      console.log(`  [${area}] 暗灵·啃咬三者一致（开局抽 ${rolled} → 意图显示 ${r.intent.damage} → 实际打 ${r.dmg}）`);
    }
    void mkEnemy;
  }

  // ---- 2. 暗灵的撕咬：A0 8×2 → A2+ 9×2 ----
  {
    const cases: [number, number][] = [[0, 16], [1, 16], [2, 18], [20, 18]];
    checks++;
    const bad: string[] = [];
    for (const [asc, want] of cases) {
      const r = runMove('darkling', asc, 'chomp');
      if (r.dmg !== want) bad.push(`A${asc} 应为 ${want}，实测 ${r.dmg}`);
    }
    if (bad.length > 0) fail(area, `暗灵·撕咬升档不符：${bad.join('；')}`);
    else console.log(`  [${area}] 暗灵·撕咬 16（A0/A1）→ 18（A2+，wiki 8×2 → 9×2）`);
  }

  // ---- 3. 哨兵：开局 Artifact 1 ----
  {
    const cases: [number, string][] = [[0, 'A0'], [17, 'A17'], [20, 'A20']];
    checks++;
    const bad: string[] = [];
    for (const [asc, label] of cases) {
      const amt = getBuff(mkEnemy('sentry', asc).buffs, 'artifact');
      if (amt !== 1) bad.push(`${label} 实测 ${amt}`);
    }
    if (bad.length > 0) fail(area, `哨兵应开局自带 Artifact 1（wiki infobox），${bad.join('、')}`);
    else console.log(`  [${area}] 哨兵开局自带 Artifact 1（A0 与高飞升都是 1，wiki 无升档）`);
  }

  // ---- 4. 哨兵的电击：2 张茫然 → A18+ 3 张 ----
  {
    const cases: [number, number][] = [[0, 2], [3, 2], [17, 2], [18, 3], [20, 3]];
    checks++;
    const bad: string[] = [];
    for (const [asc, want] of cases) {
      const n = runMove('sentry', asc, 'bolt').out.discardPile.filter(c => c.id === 'dazed').length;
      if (n !== want) bad.push(`A${asc} 应为 ${want}，实测 ${n}`);
    }
    if (bad.length > 0) fail(area, `哨兵·电击洗入的茫然张数不符：${bad.join('；')}`);
    else console.log(`  [${area}] 哨兵·电击 2 张茫然（A0–A17）→ 3 张（A18+，wiki {{Asc|18|3}}）`);
  }
}

// ============================================================
// 鸟的 Flying：攻击伤害减半 + 一回合内被打够次数就落地
// ============================================================
//  wiki Byrd：Powers = Flying 3（{{Asc|17|4}}）
//   Flying = "Takes 50% less attack damage. Cancelled if dealt attack damage X times in one
//             turn. Resets charges at the start of next turn if not fully removed."
//   间接伤害不减半也不计数（"Indirect damage bypasses Flying… Orbs, Poison…"）
//   落地序列 = Stunned（替换当时意图）→ Headbutt → Go Airborne
function checkByrdFlying() {
  const area = '鸟的飞行';

  const mkByrd = (asc: number, seed = 5) => {
    const rng = new RNG(seed);
    const c = initCombat(makePlayer('ironclad'), [createEnemy(getEnemy('byrd')!, asc, rng)], rng, asc);
    return { c, rng, uid: c.enemies[0].uid };
  };
  const flyingOf = (c: CombatState) => getBuff(c.enemies[0].buffs, 'flying');
  /** 打一次，把结果写回 state */
  const hit = (c: CombatState, dmg: number, attack = true) => {
    const r = dealDamageToEnemy({ ...c.enemies[0] }, dmg, { attack });
    return { c: { ...c, enemies: c.enemies.map(e => (e.uid === c.enemies[0].uid ? r.enemy : e)) }, lost: c.enemies[0].currentHp - r.enemy.currentHp };
  };

  // ---- 1. 开局飞行层数：3（A17+ 为 4）----
  {
    const cases: [number, number][] = [[0, 3], [2, 3], [16, 3], [17, 4], [20, 4]];
    checks++;
    const bad: string[] = [];
    for (const [asc, want] of cases) {
      const got = flyingOf(mkByrd(asc).c);
      if (got !== want) bad.push(`A${asc} 应为 ${want}，实测 ${got}`);
    }
    if (bad.length > 0) fail(area, `鸟的开局飞行层数不符（wiki Flying 3 / A17+ 4）：${bad.join('；')}`);
    else console.log(`  [${area}] 开局飞行 3 层（A0–A16）→ 4 层（A17+）`);
  }

  // ---- 2. 攻击伤害减半、扣层；间接伤害不减半、不扣层 ----
  {
    checks++;
    let ok = true;
    const base = mkByrd(0);
    let c = { ...base.c, enemies: base.c.enemies.map(e => ({ ...e, currentHp: 200, maxHp: 200 })) };

    const a = hit(c, 10, true);
    if (a.lost !== 5) { fail(area, `攻击 10 点打在飞行上应只掉 5，实测 ${a.lost}`); ok = false; }
    if (flyingOf(a.c) !== 2) { fail(area, `攻击后飞行应变 2 层，实测 ${flyingOf(a.c)}`); ok = false; }

    const i2 = hit(c, 10, false);
    if (i2.lost !== 10) { fail(area, `间接伤害 10 点不应被减半，实测掉 ${i2.lost}`); ok = false; }
    if (flyingOf(i2.c) !== 3) { fail(area, `间接伤害不应扣飞行层数，实测 ${flyingOf(i2.c)}`); ok = false; }

    // 3 点攻击 → floor(3×0.5)=1（与原版一致：减半向下取整）
    const small = hit(c, 3, true);
    if (small.lost !== 1) { fail(area, `攻击 3 点应减半为 1，实测 ${small.lost}`); ok = false; }

    if (ok) console.log(`  [${area}] 攻击 10→5 且扣 1 层；间接 10→10 且不扣层；攻击 3→1（减半向下取整）`);
  }

  // ---- 3. 打够次数就落地：意图立刻变「眩晕」 ----
  {
    checks++;
    let ok = true;
    const base = mkByrd(0);
    let c = { ...base.c, enemies: base.c.enemies.map(e => ({ ...e, currentHp: 200, maxHp: 200 })) };

    for (let i = 0; i < 3; i++) c = hit(c, 4, true).c;
    if (flyingOf(c) !== 0) { fail(area, `被打 3 次后飞行应被移除（不是留 0 层），实测 ${flyingOf(c)}`); ok = false; }
    if (c.enemies[0].buffs.some(b => b.id === 'flying')) { fail(area, '飞行层数扣光后 buff 条目本身也应消失'); ok = false; }
    if (c.enemies[0].aiState?.flyingLost !== true) { fail(area, '落地时应留下 flyingLost 标记供结算收尾'); ok = false; }

    c = resolveAttackReactions(c, base.rng);
    if (c.enemies[0].nextMoveId !== 'stunned' || c.enemies[0].intent.type !== 'stun') {
      fail(area, `落地后意图应立刻变成「眩晕」，实测 ${c.enemies[0].nextMoveId}/${c.enemies[0].intent.type}`); ok = false;
    }
    if (c.enemies[0].aiState?.flyingLost !== false) { fail(area, 'flyingLost 标记已被消费，应清掉'); ok = false; }

    // A17+ 是 4 层，打 3 次不该落地
    const b17 = mkByrd(17);
    let c17 = { ...b17.c, enemies: b17.c.enemies.map(e => ({ ...e, currentHp: 200, maxHp: 200 })) };
    for (let i = 0; i < 3; i++) c17 = hit(c17, 4, true).c;
    if (flyingOf(c17) !== 1) { fail(area, `A17 的鸟有 4 层飞行，被打 3 次应剩 1 层，实测 ${flyingOf(c17)}`); ok = false; }

    if (ok) console.log(`  [${area}] 3 次攻击后落地（buff 被移除 + 标记），意图立刻变「眩晕」；A17 需 4 次`);
  }

  // ---- 4. 地面三步：眩晕 → 头槌 → 起飞 ----
  {
    checks++;
    let ok = true;
    const base = mkByrd(0);
    let c = { ...base.c, enemies: base.c.enemies.map(e => ({ ...e, currentHp: 200, maxHp: 200 })), playerHp: 999, playerMaxHp: 999 };
    for (let i = 0; i < 3; i++) c = hit(c, 4, true).c;
    c = resolveAttackReactions(c, base.rng);

    const step = () => {
      const before = c.playerHp;
      c = executeOneEnemyAction(c, c.enemies[0].uid, base.rng);
      c = finishEnemyTurn(c, base.rng);
      return before - c.playerHp;
    };

    const d1 = step();
    if (d1 !== 0) { fail(area, `地面第一步「眩晕」不该造成伤害，实测 ${d1}`); ok = false; }
    if (c.enemies[0].nextMoveId !== 'headbutt') { fail(area, `眩晕之后应接「头槌」，实测 ${c.enemies[0].nextMoveId}`); ok = false; }

    const d2 = step();
    if (d2 !== 3) { fail(area, `「头槌」应造成 3 点伤害（wiki: Deals 3 damage），实测 ${d2}`); ok = false; }
    if (c.enemies[0].nextMoveId !== 'go_airborne') { fail(area, `头槌之后应接「起飞」，实测 ${c.enemies[0].nextMoveId}`); ok = false; }

    const d3 = step();
    if (d3 !== 0) { fail(area, `「起飞」不该造成伤害，实测 ${d3}`); ok = false; }
    if (flyingOf(c) !== 3) { fail(area, `起飞后应恢复 3 层飞行，实测 ${flyingOf(c)}`); ok = false; }
    if (['stunned', 'headbutt', 'go_airborne'].includes(c.enemies[0].nextMoveId ?? '')) {
      fail(area, `起飞后应回到飞行招式池，实测 ${c.enemies[0].nextMoveId}`); ok = false;
    }

    if (ok) console.log(`  [${area}] 地面序列：眩晕(0 伤) → 头槌(3 伤) → 起飞(恢复 3 层飞行) → 回到飞行池`);
  }

  // ---- 5. 充能没被扣光时，自己回合开始回满 ----
  {
    checks++;
    let ok = true;
    const base = mkByrd(0);
    let c = { ...base.c, enemies: base.c.enemies.map(e => ({ ...e, currentHp: 200, maxHp: 200 })) };
    c = hit(c, 4, true).c;
    if (flyingOf(c) !== 2) { fail(area, `攻击 1 次后应为 2 层，实测 ${flyingOf(c)}`); ok = false; }
    // ⚠️ 必须走**真实的敌人回合开始流程**（prepareEnemyTurn），不能直接调
    //    resetPerTurnEnemyCounters —— 否则把 state.ts 里的接线删掉，断言照样全绿。
    c = prepareEnemyTurn({ ...c, isPlayerTurn: true });
    if (flyingOf(c) !== 3) { fail(area, `自己回合开始应把充能回满到 3，实测 ${flyingOf(c)}`); ok = false; }
    // 落地期间**不能**被回满，否则地面序列会被跳过
    let c2 = { ...base.c, enemies: base.c.enemies.map(e => ({ ...e, currentHp: 200, maxHp: 200 })) };
    for (let i = 0; i < 3; i++) c2 = hit(c2, 4, true).c;
    c2 = prepareEnemyTurn({ ...c2, isPlayerTurn: true });
    if (flyingOf(c2) !== 0) { fail(area, `已落地的鸟不该被回满飞行（否则会跳过地面序列），实测 ${flyingOf(c2)}`); ok = false; }
    if (ok) console.log(`  [${area}] 充能未清空时回合开始回满（2→3）；已落地时不回满`);
  }

  // ---- 6. 啄击 / 俯冲的逐招升档 ----
  {
    checks++;
    let ok = true;
    const dmgOf = (asc: number, moveId: string) => {
      const base = mkByrd(asc);
      let c = { ...base.c, playerBlock: 0, playerHp: 999, playerMaxHp: 999, enemies: base.c.enemies.map(e => setIntentFromNextMove({ ...e, nextMoveId: moveId })) };
      const intentHits = c.enemies[0].intent.hits;
      const before = c.playerHp;
      c = executeOneEnemyAction(c, c.enemies[0].uid, base.rng);
      return { dmg: before - c.playerHp, intentHits };
    };
    // 啄击 1×5 → A2+ 1×6（意图里的段数也要跟着变，否则玩家看到的与实际不符）
    const p0 = dmgOf(0, 'peck'), p2 = dmgOf(2, 'peck'), p20 = dmgOf(20, 'peck');
    if (p0.dmg !== 5 || p0.intentHits !== 5) { fail(area, `啄击 A0 应 1×5（实伤 5 / 意图 5 段），实测 ${p0.dmg}/${p0.intentHits}`); ok = false; }
    if (p2.dmg !== 6 || p2.intentHits !== 6) { fail(area, `啄击 A2 应 1×6（实伤 6 / 意图 6 段），实测 ${p2.dmg}/${p2.intentHits}`); ok = false; }
    if (p20.dmg !== 6) { fail(area, `啄击 A20 应 1×6，实测 ${p20.dmg}`); ok = false; }
    // 俯冲 12 → A2+ 14
    const s0 = dmgOf(0, 'swoop'), s2 = dmgOf(2, 'swoop');
    if (s0.dmg !== 12) { fail(area, `俯冲 A0 应 12，实测 ${s0.dmg}`); ok = false; }
    if (s2.dmg !== 14) { fail(area, `俯冲 A2 应 14，实测 ${s2.dmg}`); ok = false; }
    if (ok) console.log(`  [${area}] 啄击 1×5（A0）→ 1×6（A2+）；俯冲 12 → 14（意图段数与实际一致）`);
  }

  // ---- 7. AI：首回合不出俯冲、约束成立、权重排序 啄击>啼叫>俯冲 ----
  {
    checks++;
    let ok = true;
    const counts: Record<string, number> = { peck: 0, caw: 0, swoop: 0 };
    let swoopFirst = 0;
    let badRepeat = 0;
    for (let seed = 0; seed < 200; seed++) {
      const rng = new RNG(9000 + seed);
      let e = createEnemy(getEnemy('byrd')!, 0, rng);
      e = pickNextMove(e, rng, 0);
      if (e.nextMoveId === 'swoop') swoopFirst++;
      let hist: string[] = [];
      for (let k = 0; k < 24; k++) {
        e = pickNextMove({ ...e, moveHistory: [...hist, e.nextMoveId!] }, rng, 0);
        const id = e.nextMoveId!;
        counts[id] = (counts[id] ?? 0) + 1;
        const h2 = [...hist, id];
        // 约束：啼叫/俯冲不连出；啄击不连出三次
        if (h2.length >= 2 && h2[h2.length - 1] === h2[h2.length - 2] && h2[h2.length - 1] !== 'peck') badRepeat++;
        if (h2.length >= 3 && h2.slice(-3).every(x => x === 'peck')) badRepeat++;
        hist = h2;
      }
    }
    const total = counts.peck + counts.caw + counts.swoop;
    if (swoopFirst !== 0) { fail(area, `鸟的首回合不该出「俯冲」（wiki: never starts with Swoop），实测 ${swoopFirst}/200`); ok = false; }
    if (badRepeat !== 0) { fail(area, `鸟的 AI 违反了「啼叫/俯冲不连出、啄击不连出三次」的约束，实测 ${badRepeat} 次`); ok = false; }
    if (!(counts.peck > counts.caw && counts.caw > counts.swoop)) {
      fail(area, `鸟的招式权重排序应为 啄击>啼叫>俯冲，实测 ${counts.peck}/${counts.caw}/${counts.swoop}`); ok = false;
    }
    if (ok) {
      const pct = (n: number) => ((n / total) * 100).toFixed(1);
      console.log(`  [${area}] AI：首回合从不出俯冲；啄击 ${pct(counts.peck)}% > 啼叫 ${pct(counts.caw)}% > 俯冲 ${pct(counts.swoop)}%（wiki 50/30/20）；约束零违例`);
    }
  }
}

// ============================================================
// 逐招飞升：覆盖率账本 + 端到端取值
// ============================================================
// 口径（见 EnemyMove.asc 与 moveAscOverride 的注释）：
//   · `asc` 里的值是**该档位的绝对值**（wiki `{{Asc|N|M}}` 的 M），不是增量
//   · 招式只要有 `asc`（哪怕空对象）就**完全不吃**「按类型 +1/+2」的近似
//   · 所以「会造成伤害却没有 asc」的招式 = 仍在吃近似，需要**逐条记账**
function checkMoveAscCoverage() {
  const area = '逐招飞升覆盖';

  // ---- 1. 账本：会造成伤害却没有 asc 的招式，二/三幕必须为 0 ----
  {
    const unmapped: string[] = [];
    for (const def of ENEMIES) {
      for (const m of def.moves) {
        const dealing = m.intent.type.includes('attack') && (m.intent.damage ?? 0) > 0;
        if (!dealing) continue;
        // 「逐招登记过」有两种写法：asc（绝对值）或 randomDamage（开局随机范围）
        if (m.asc !== undefined || m.randomDamage !== undefined) continue;
        unmapped.push(`${def.id}.${m.id}`);
      }
    }
    const act1 = unmapped.filter(k => {
      const def = ENEMIES.find(e => e.id === k.split('.')[0])!;
      return (def.acts ?? []).every(a => a === 1) && !def.isBoss && !def.isElite;
    });
    const higher = unmapped.filter(k => !act1.includes(k));
    checks++;
    if (higher.length > 0) {
      fail(area, `以下二/三幕（或精英/首领）的伤害招式没有逐招 asc，仍在吃「按类型 +N」的近似：`
        + higher.join('、'));
    } else {
      console.log(`  [${area}] 二/三幕与精英/首领的伤害招式全部逐招登记（${unmapped.length} 条仍靠近似，见下）`);
    }
    console.log(`  [${area}] 仍按类型近似的伤害招式 ${unmapped.length} 条（第一幕为主）：${unmapped.join('、') || '（无）'}`);
  }

  // ---- 2. 端到端：实际打出的伤害必须等于 wiki 的档位值 ----
  //  [敌人, 招式, [[飞升, 期望总伤害], ...]] —— 期望值全部来自 wiki 的 {{Asc|N|M}}
  const CASES: [string, string, [number, number][]][] = [
    // 第二幕 普通怪（普通怪档 = A2）
    ['chosen', 'poke', [[0, 10], [2, 12]]],
    ['chosen', 'zap', [[0, 18], [2, 21]]],
    ['chosen', 'debilitate', [[0, 10], [2, 12]]],
    ['snecko', 'bite', [[0, 15], [2, 18]]],
    ['snecko', 'tail_whip', [[0, 8], [2, 10]]],
    ['shelled_parasite', 'double_strike', [[0, 12], [2, 14]]],
    ['shelled_parasite', 'fell', [[0, 18], [2, 21]]],
    ['spheric_guardian', 'slam', [[0, 20], [2, 22]]],
    ['spheric_guardian', 'harden', [[0, 10], [2, 11]]],
    ['snake_plant', 'chomp_chomp', [[0, 21], [2, 24]]],
    ['centurion', 'slash', [[0, 12], [2, 14]]],
    ['centurion', 'fury', [[0, 18], [2, 21]]],
    ['mystic', 'attack', [[0, 8], [2, 9]]],
    ['mugger', 'mug', [[0, 10], [2, 11]]],
    ['mugger', 'lunge', [[0, 16], [2, 18]]],
    // 第二幕 精英/首领（档 = A3 / A4）
    ['book_of_stabbing', 'big_stab', [[0, 21], [3, 24]]],
    ['taskmaster', 'scouring_whip', [[0, 7], [3, 7], [18, 7]]],
    ['bronze_automaton', 'flail', [[0, 14], [4, 16]]],
    ['bronze_automaton', 'hyper_beam', [[0, 45], [4, 50]]],
    ['the_champ', 'heavy_slash', [[0, 16], [4, 18]]],
    ['the_champ', 'face_slap', [[0, 12], [4, 14]]],
    ['the_collector', 'fireball', [[0, 18], [4, 21]]],
    // 第三幕 普通怪
    ['orb_walker', 'laser', [[0, 10], [2, 11]]],
    ['orb_walker', 'claw', [[0, 15], [2, 16]]],
    ['repulsor', 'attack', [[0, 11], [2, 13]]],
    ['exploder', 'attack', [[0, 9], [2, 11]]],
    ['spiker', 'attack', [[0, 7], [2, 9]]],
    ['the_maw', 'slam', [[0, 25], [2, 30]]],
    ['spire_growth', 'quick_tackle', [[0, 16], [2, 18]]],
    ['spire_growth', 'smash', [[0, 22], [2, 25]]],
    ['writhing_mass', 'multi_hit', [[0, 21], [2, 27]]],
    ['writhing_mass', 'big_hit', [[0, 32], [2, 38]]],
    ['writhing_mass', 'block_attack', [[0, 15], [2, 16]]],
    // 第三幕 精英/首领
    ['giant_head', 'it_is_time', [[0, 30], [3, 40]]],
    ['reptomancer', 'big_bite', [[0, 30], [3, 34]]],
    ['reptomancer', 'snake_strike', [[0, 26], [3, 32]]],
    ['donu', 'beam', [[0, 20], [4, 24]]],
    ['time_eater', 'reverberate', [[0, 21], [4, 24]]],
    // 小鬼帮与随从
    ['fat_gremlin', 'smash', [[0, 4], [2, 5]]],
    ['mad_gremlin', 'scratch', [[0, 4], [2, 5]]],
    ['sneaky_gremlin', 'puncture', [[0, 9], [2, 10]]],
    ['gremlin_wizard', 'ultimate_blast', [[0, 25], [2, 30]]],
  ];

  const dmgAt = (defId: string, moveId: string, asc: number) => {
    const rng = new RNG(5566);
    const def = getEnemy(defId)!;
    let c = initCombat(makePlayer('ironclad'), [createEnemy(def, asc, rng)], rng, asc);
    c = {
      ...c, playerBlock: 0, playerHp: 9999, playerMaxHp: 9999,
      enemies: c.enemies.map(e => setIntentFromNextMove({ ...e, nextMoveId: moveId })),
    };
    const before = c.playerHp;
    const out = executeOneEnemyAction(c, c.enemies[0].uid, rng);
    return { dmg: before - out.playerHp, intent: c.enemies[0].intent };
  };

  {
    const bad: string[] = [];
    let n = 0;
    for (const [defId, moveId, tiers] of CASES) {
      for (const [asc, want] of tiers) {
        n++;
        const r = dmgAt(defId, moveId, asc);
        if (r.dmg !== want) bad.push(`${defId}.${moveId} A${asc} 应为 ${want}，实测 ${r.dmg}`);
        // 意图里显示的数值也要是当前档位的（否则玩家看到 A0 的数字、挨到 A2 的伤害）
        if ((r.intent.damage ?? 0) * (r.intent.hits ?? 1) !== want) {
          bad.push(`${defId}.${moveId} A${asc} 意图显示 ${r.intent.damage}×${r.intent.hits ?? 1}，与实伤 ${want} 不符`);
        }
      }
    }
    checks++;
    if (bad.length > 0) fail(area, `逐招升档取值与 wiki 不符：${bad.slice(0, 8).join('；')}${bad.length > 8 ? ` …共 ${bad.length} 条` : ''}`);
    else console.log(`  [${area}] ${n} 组「飞升档 → 实际伤害」全部与 wiki 一致（意图显示也一致）`);
  }

  // ---- 3. wiki 上**不升档**的招式不能被近似加伤 ----
  //  这条专门防「登记了空 asc 却被回退到类型近似」回归
  {
    const flat: [string, string, number, number][] = [
      ['dagger', 'wound', 0, 9],
      ['dagger', 'wound', 2, 9],
      ['dagger', 'explode', 2, 25],
      ['awakened_one', 'slash', 19, 20],
      ['awakened_one', 'dark_echo', 19, 40],
      ['exploder', 'explode', 2, 30],
      ['giant_head', 'count', 3, 13],
      ['giant_head', 'count', 18, 13],
      ['donu', 'beam', 3, 20],   // A4 才升档，A3 还没到
      ['spiker', 'buff_thorns', 20, 0],
    ];
    const bad: string[] = [];
    for (const [defId, moveId, asc, want] of flat) {
      const r = dmgAt(defId, moveId, asc);
      if (r.dmg !== want) bad.push(`${defId}.${moveId} A${asc} 应为 ${want}（wiki 无升档），实测 ${r.dmg}`);
    }
    checks++;
    if (bad.length > 0) fail(area, `wiki 上不升档的招式被打出了升档伤害：${bad.join('；')}`);
    else console.log(`  [${area}] ${flat.length} 组「wiki 无升档」的招式在各档都保持原值`);
  }
}

function mechanicsCard(id: string, upgraded = false): CardInstance {
  return { ...getCard(id)!, uid: nextCardUid(), upgraded, upgradeCount: Number(upgraded) };
}

function checkMechanicsInteractions() {
  const area = '卡牌机制与敌人节奏';
  const rng = new RNG(59382);
  const player = { ...makePlayer('defect'), deck: [], relics: [] };
  const enemy = { ...simpleEnemy(rng), currentHp: 300, maxHp: 300, block: 0, buffs: [] };
  const base = { ...initCombat(player, [enemy], rng), orbs: [], energy: 12 };
  const play = (state: CombatState, card: CardInstance) =>
    playCard(state, card.uid, card.target === 'enemy' ? enemy.uid : null, player, [], rng);
  const pick = (state: CombatState, card: CardInstance) =>
    resolveCardSelect({ ...state, cardSelect: { ...state.cardSelect!, selected: [card.uid] } }, rng);

  const pain = mechanicsCard('feel_no_pain', true);
  const embrace = mechanicsCard('dark_embrace');
  const red = mechanicsCard('seeing_red');
  const strike = mechanicsCard('strike_r');
  const powers = play(play({ ...base, hand: [pain, embrace, red], drawPile: [strike] }, pain), embrace);
  eq(area, '消耗能力仅在消耗时触发', [powers.playerBlock, powers.drawPile.length].join(','), '0,1');
  eq(area, '已打出的能力退出牌堆循环', [powers.discardPile.length, powers.exhaustPile.length].join(','), '0,0');
  const exhausted = play(powers, red);
  eq(area, '实际消耗触发格挡和抽牌', [exhausted.playerBlock, exhausted.hand[0]?.uid, exhausted.exhaustPile[0]?.uid].join(','), `4,${strike.uid},${red.uid}`);
  const wind = mechanicsCard('second_wind');
  const dazed = mechanicsCard('dazed');
  const grit = mechanicsCard('true_grit', true);
  const gust = play({ ...powers, hand: [wind, dazed, grit, strike], drawPile: [] }, wind);
  eq(area, '喘息仅消耗非攻击牌并逐张获得格挡', [gust.playerBlock, gust.hand[0]?.uid, gust.exhaustPile.length].join(','), `18,${strike.uid},2`);
  const gritChoice = play({ ...base, hand: [grit, dazed, strike] }, grit);
  eq(area, '升级坚毅可指定消耗对象', pick(gritChoice, dazed).exhaustPile[0]?.uid, dazed.uid);
  const randomGrit = mechanicsCard('true_grit');
  eq(area, '坚毅随机消耗的牌入消耗堆', play({ ...base, hand: [randomGrit, dazed] }, randomGrit).exhaustPile[0]?.uid, dazed.uid);

  const survivor = mechanicsCard('survivor');
  const tactician = mechanicsCard('tactician');
  const sneak = mechanicsCard('sneaky_strike');
  const eviscerate = mechanicsCard('eviscerate');
  const discardFixture = { ...base, hand: [survivor, tactician, sneak, eviscerate] };
  eq(area, '弃牌前偷袭照常支付', play(discardFixture, sneak).energy, 10);
  const discarded = pick(play(discardFixture, survivor), tactician);
  eq(area, '主动弃战术家回能、挖心降费', [discarded.energy, getCardCost(eviscerate, discarded)].join(','), '12,2');
  eq(area, '弃牌后偷袭返还 2 能量', play(discarded, sneak).energy, 12);

  const dualcast = mechanicsCard('dualcast');
  const withOrbs = channelOrb(channelOrb({ ...base, hand: [dualcast] }, 'frost', 1, rng), 'lightning', 1, rng);
  const evoked = play(withOrbs, dualcast);
  eq(area, '双重施放仅移除一球并引发两次', [enemy.currentHp - evoked.enemies[0].currentHp, evoked.orbs.map(orb => orb.type)].join(','), '16,frost');
  const bias = mechanicsCard('biased_cognition');
  const defrag = mechanicsCard('defragment');
  const storm = mechanicsCard('storm');
  const charged = play({ ...base, hand: [storm, bias, defrag] }, storm);
  eq(area, '第一张风暴只设置状态', charged.orbs.length, 0);
  const focused = play(charged, bias);
  const locked = play(focused, defrag);
  eq(area, '偏见认知只加 4 集中并阻止其他集中来源', [getBuff(focused.playerBuffs, 'focus'), getBuff(locked.playerBuffs, 'focus')].join(','), '4,4');
  eq(area, '风暴对每张后续能力引导一球', locked.orbs.map(orb => orb.type).join(','), 'lightning,lightning');

  const battery = mechanicsCard('charge_battery');
  const echofied = { ...base, playerBuffs: [{ id: 'echo_form' as const, amount: 1 }] };
  const echoed = play({ ...echofied, hand: [battery] }, battery);
  eq(area, '回声重放充电电池两次且只付一次费', [echoed.energy, echoed.playerBlock, getBuff(echoed.playerBuffs, 'outmaneuver'), echoed.discardPile.length].join(','), '11,14,2,1');
  const next = finishEnemyTurn(prepareEnemyTurn(channelOrb(echoed, 'plasma', 1, rng), rng), rng);
  eq(area, '充电电池与等离子均在重置后增加能量', next.energy, next.maxEnergy + 3);
  const echoChoice = play({ ...echofied, hand: [survivor, tactician, strike] }, survivor);
  eq(area, '回声等待首个选牌', echoChoice.pendingEcho?.card.uid, survivor.uid);
  const secondChoice = pick(echoChoice, tactician);
  eq(area, '回声打开第二次独立弃牌', [secondChoice.cardSelect?.reason, secondChoice.playerBlock].join(','), 'discard,16');
  const echoDone = pick(secondChoice, strike);
  eq(area, '两次选择只产生一张幸存者实体', [echoDone.cardSelect, echoDone.pendingEcho, echoDone.discardPile.length, new Set(echoDone.discardPile.map(card => card.uid)).size].join(','), ',,3,3');
  const havoc = mechanicsCard('havoc');
  const anotherStrike = mechanicsCard('strike_r');
  const havocEcho = play({ ...echofied, hand: [havoc], drawPile: [anotherStrike, strike] }, havoc);
  eq(area, '回声重放浩劫而且两次各取抽牌堆顶', [havocEcho.drawPile.length, havocEcho.exhaustPile.map(card => card.uid).join(','), havocEcho.discardPile[0]?.uid].join('|'), `0|${strike.uid},${anotherStrike.uid}|${havoc.uid}`);

  const empty = mechanicsCard('empty_body');
  eq(area, '空体退出愤怒', play({ ...base, stance: 'wrath', hand: [empty] }, empty).stance, 'none');
  const retain = prepareEnemyTurn({ ...base, hand: [strike, grit, dazed], playerBuffs: [{ id: 'equilibrium', amount: 1 }] }, rng);
  eq(area, '保留、弃置、虚无消耗各自独立', [retain.retainedHand[0]?.uid, retain.discardPile[0]?.uid, retain.exhaustPile[0]?.uid].join(','), `${strike.uid},${grit.uid},${dazed.uid}`);

  const staticCard = mechanicsCard('static_discharge');
  const attacker = { ...enemy, nextMoveId: 'combo', intent: { type: 'attack' as const, damage: 3, hits: 2, description: '' } };
  const staticOn = play({ ...base, enemies: [attacker], hand: [staticCard] }, staticCard);
  const defend = executeOneEnemyAction({ ...staticOn, playerBlock: 100 }, attacker.uid, rng);
  eq(area, '完整格挡不会触发静电放电', defend.orbs.length, 0);
  const hit = executeOneEnemyAction(staticOn, attacker.uid, rng);
  eq(area, '静电放电按实际受伤段数触发', hit.orbs.length, 2);

  for (const def of ORIGINAL_ACT_ONE_ENEMIES) {
    let active = createEnemy(def, 0, rng);
    const cycle = def.moves.map(move => move.id).join(',');
    for (let turn = 0; turn < def.moves.length * 2; turn++) {
      active = { ...active, moveHistory: [...active.moveHistory, active.nextMoveId!] };
      active = pickNextMove(active, rng);
    }
    eq(area, `${def.name}循环两轮`, active.moveHistory.join(','), `${cycle},${cycle}`);
  }
  const cultist = setIntentFromNextMove(createEnemy(getEnemy('cultist')!, 17, rng));
  let ritual = executeOneEnemyAction({ ...base, enemies: [cultist], ascension: 17 }, cultist.uid, rng);
  eq(area, '邪教徒高进阶获得 5 层仪式', getBuff(ritual.enemies[0].buffs, 'ritual'), 5);
  for (let turn = 0; turn < 7; turn++) {
    const intent = pickNextMove(ritual.enemies[0], rng);
    ritual = executeOneEnemyAction({ ...ritual, playerBlock: 999, enemies: [setIntentFromNextMove(intent)] }, cultist.uid, rng);
  }
  eq(area, '邪教徒只吟唱一次并持续成长', [getBuff(ritual.enemies[0].buffs, 'strength'), ritual.enemies[0].moveHistory.filter(move => move === 'incantation').length].join(','), '40,1');
}

async function checkForcedTurnAndRewardChoices() {
  const area = '强制回合与战利品选择';
  const store = useGame;
  store.getState().startGame('silent', 0, 'MECHANICS');
  store.getState().visitNode(getAvailableNodes(store.getState().map)[0].id);
  const combat = store.getState().combat!;
  const rng = store.getState().rng;
  const timed = setIntentFromNextMove(pickNextMove(createEnemy(getEnemy('time_eater')!, 0, rng), rng));
  const survivor = mechanicsCard('survivor');
  const spare = mechanicsCard('strike_g');
  store.setState({ combat: { ...combat, hand: [survivor, spare], enemies: [{ ...timed, buffs: applyBuff(timed.buffs, 'time_warp', TIME_WARP_TRIGGER - 1) }] } });
  store.getState().playCardFromHand(survivor.uid, null);
  eq(area, '第 12 张牌入账后保留强制回合与必选项', [store.getState().combat?.endTurnRequested, store.getState().combat?.cardSelect?.reason].join(','), 'true,discard');
  store.getState().cancelCardSelect();
  store.getState().playCardFromHand(spare.uid, timed.uid);
  eq(area, '等待结算时无法跳过必选项或继续打牌', [store.getState().combat?.cardSelect?.reason, store.getState().combat?.hand[0]?.uid].join(','), `discard,${spare.uid}`);
  store.getState().continueRun();
  eq(area, '读档恢复必选弃牌和强制结束标志', [store.getState().combat?.endTurnRequested, store.getState().combat?.cardSelect?.reason].join(','), 'true,discard');
  store.getState().toggleCardSelect(spare.uid);
  store.getState().confirmCardSelect();
  eq(area, '选牌完毕后到回合结算前继续锁定', store.getState().combat?.endTurnRequested, true);
  store.getState().continueRun();
  if (!await waitUntil('读档后强制结束回合', () => store.getState().combat?.turn === 2)) return;
  eq(area, '只执行一次敌人回合', store.getState().combat?.enemies[0].moveHistory.length, 1);
  eq(area, '下个回合清除强制结束标志', Boolean(store.getState().combat?.endTurnRequested), false);

  store.getState().startGame('ironclad', 0, 'RELICMECHANICS');
  const start = store.getState();
  const node = getAvailableNodes(start.map)[0];
  store.setState({ map: { ...start.map, nodes: start.map.nodes.map(entry => entry.id === node.id ? { ...entry, type: 'boss' } : entry) } });
  store.getState().visitNode(node.id);
  const boss = store.getState().combat!;
  const fire = POTIONS.find(potion => potion.id === 'fire_potion')!;
  const block = POTIONS.find(potion => potion.id === 'block_potion')!;
  const energy = POTIONS.find(potion => potion.id === 'energy_potion')!;
  store.setState({
    player: { ...store.getState().player, potions: [fire] },
    combat: { ...boss, enemies: [{ ...boss.enemies[0], currentHp: 1, block: 0, buffs: [] }], potions: [fire] },
  });
  store.getState().usePotion(0, boss.enemies[0].uid);
  if (!await waitUntil('首领奖励出现', () => store.getState().phase === 'reward')) return;
  const offers = store.getState().rewardRelicChoices;
  eq(area, '首领生成三个不同遗物', new Set(offers.map(relic => relic.id)).size, 3);
  store.getState().continueRun();
  eq(area, '读档原样保存遗物选项', store.getState().rewardRelicChoices.map(relic => relic.id).join(','), offers.map(relic => relic.id).join(','));
  const relicCount = store.getState().player.relics.length;
  store.getState().takeRelic('invalid_offer');
  eq(area, '非法遗物不能领取', store.getState().player.relics.length, relicCount);
  if (!offers[0]) return;
  store.getState().takeRelic(offers[0].id);
  store.getState().takeRelic(offers[1]?.id);
  eq(area, '只能领取选中的遗物一次', [store.getState().player.relics.length, store.getState().player.relics.at(-1)?.id].join(','), `${relicCount + 1},${offers[0].id}`);

  const full = { ...store.getState().player, potions: [block, energy], potionSlots: 2 };
  store.setState({ player: full, rewardPotion: fire, pickedRewards: { ...store.getState().pickedRewards, potionTaken: false } });
  store.getState().takePotion();
  store.getState().takePotion(2);
  eq(area, '药水满槽时等待有效替换选择', store.getState().rewardPotion?.id, fire.id);
  store.getState().takePotion(1);
  store.getState().takePotion(0);
  const potionIds = () => store.getState().player.potions.map(potion => potion?.id).join(',');
  eq(area, '替换指定槽位且无法重复领取', potionIds(), `${block.id},${fire.id}`);
  store.setState({ player: full, rewardPotion: fire, pickedRewards: { ...store.getState().pickedRewards, potionTaken: false } });
  store.getState().skipRewardPotion();
  eq(area, '跳过药水后保留原有药水', [potionIds(), store.getState().rewardPotion].join('|'), `${block.id},${energy.id}|`);
  store.getState().discardSavedRun();
}

export default async function main() {
  console.log('=== sl 无头试玩验证 ===\n');
  checkData();
  checkFormulas();
  checkAllCards();
  checkAutoBattle();
  checkEnemyAI();
  checkEnemyMoves();
  checkEnemyMoveEffects();
  checkEnemyBlockLifecycle();
  checkEncounters();
  checkNewMonsters();
  checkBossMechanics();
  checkFightComposition();
  checkAscensionPrecise();
  checkStartBuffAscension();
  checkDamageReporting();
  checkMinorEnemyValues();
  checkByrdFlying();
  checkMoveAscCoverage();
  await checkCombatFeedback();
  checkSprites();
  checkConditionalCards();
  checkMap();
  checkPotions();
  checkPotionCoverage();
  await checkPotionKill();
  checkRelicCoverage();
  checkRelicEffects();
  checkEventOutcomes();
  checkCardNumbers();
  checkEventChoices();
  checkDirectedRelicEffects();
  checkPickupRelics();
  await checkPrismaticShard();
  checkRunProgression();
  await checkRunPersistence();
  await checkCommittedRunActions();
  await checkRegionalActOne();
  checkSeededDraftAndOrbs();
  checkMechanicsInteractions();
  await checkForcedTurnAndRewardChoices();
  checkAscension();

  const fails = findings.filter(f => f.level === 'FAIL');
  const warns = findings.filter(f => f.level === 'WARN');
  console.log(`\n=== 汇总：${checks} 项检查，FAIL ${fails.length} / WARN ${warns.length} ===`);
  for (const f of fails) console.log(`  [FAIL] ${f.area} — ${f.msg}`);
  for (const f of warns) console.log(`  [WARN] ${f.area} — ${f.msg}`);
  if (fails.length === 0) console.log('  未发现阻断级问题。');
  if (fails.length > 0) process.exitCode = 1;
}
