// ============================================================
// 无头试玩验证器 — 直接在 Node 里驱动 src/engine 与 src/store
// 运行：node tools/run-sim.mjs sim.ts
// 覆盖：数据完整性 / 伤害公式 / 全卡牌可打出 / 自动对战终止性 /
//       敌人 AI 行为 / 地图连通性 / store 层药水结算 / 事件结算字段覆盖
// ============================================================
// 必须最先导入：给 Node 补 localStorage，否则存档读写会静默降级、断言变空操作
import './sim-env';
import type {
  CardInstance, CombatState, PlayerState, RelicInstance, EnemyInstance, GameEvent, PotionDef,
} from '../src/types';
import { RNG } from '../src/rng';
import { ALL_CARDS, getCard } from '../src/data/cards/index';
import { RELICS, getRelic } from '../src/data/relics';
import { POTIONS } from '../src/data/potions';
import { EVENTS } from '../src/data/events';
import { ENEMIES, getEnemiesForAct } from '../src/data/enemies';
import { CHARACTERS, getCharacter } from '../src/data/characters';
import { generateMap, getAvailableNodes } from '../src/engine/mapgen';
import { initCombat, endTurn, isCombatOver, createEnemy, applyBuff, canPlayCard, playCard, nextCardUid, executeOneEnemyAction } from '../src/engine/combat/index';
import { calcPlayerAttackDamage, calcPlayerBlock, calcEnemyAttackDamage, dealDamageToPlayer } from '../src/engine/combat/damage';
import { pickNextMove, setIntentFromNextMove } from '../src/engine/combat/enemies';
import {
  applyRelicOnAcquire, computeRelicFlags, getUnimplementedRelics,
} from '../src/engine/relics';
import { useGame } from '../src/store';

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
  // slimed 的全部效果就是「消耗自身」，这一点已被基准态覆盖，属已知假阳性
  const knownNoop = new Set(['slimed']);
  const realNoop = noEffect.filter(x => !knownNoop.has(x.replace('+', '')));
  if (realNoop.length > 0) warn(area, `打出后状态零变化（未实现或纯条件牌）${realNoop.length} 例：${realNoop.slice(0, 12).join('、')}`);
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
  let bad = 0, noStart = 0, isolated = 0, unreachable = 0;
  const details: string[] = [];
  for (let act = 1; act <= 3; act++) {
    for (let seed = 1; seed <= 60; seed++) {
      const map = generateMap(seed, act);
      const start = map.nodes.filter(n => n.y === 14);
      const boss = map.nodes.find(n => n.type === 'boss');
      if (start.length === 0) { noStart++; continue; }
      if (!boss) { bad++; continue; }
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
          if (details.length < 3) details.push(`act${act}/seed${seed} 起点 ${s.id} 无法抵达 boss`);
        }
      }
      // 孤立节点
      for (const n of map.nodes) {
        if (n.type === 'boss') continue;
        const hasOut = n.edges.length > 0;
        const hasIn = map.nodes.some(m => m.edges.includes(n.id));
        if (!hasOut && !hasIn) {
          isolated++;
          if (details.length < 6) details.push(`act${act}/seed${seed} 孤立节点 ${n.id}(${n.type})`);
        }
      }
      // 列范围
      for (const n of map.nodes) {
        if (n.x < 0 || n.x > 6 || n.y < 0 || n.y > 14) bad++;
      }
      checks++;
    }
  }
  if (noStart > 0) fail(area, `${noStart} 张地图没有起始行节点`);
  if (unreachable > 0) fail(area, `${unreachable} 个起点无法抵达 boss：${details.join(' | ')}`);
  if (isolated > 0) fail(area, `${isolated} 个孤立节点：${details.join(' | ')}`);
  if (bad > 0) fail(area, `${bad} 处坐标越界或缺少 boss`);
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

  // ---- 定向断言：幽灵瓶必须在「这一击会致死」时自动复活并消耗掉 ----
  {
    const fairy = POTIONS.find(p => p.id === 'fairy_in_a_bottle');
    if (!fairy) {
      fail(area, '数据里找不到 fairy_in_a_bottle');
    } else {
      S.getState().startGame('ironclad', 0);
      const rng = S.getState().rng;
      const p = makePlayer('ironclad');
      const c0 = initCombat(p, [simpleEnemy(rng, 'monster', 0)], rng, 0);
      // 玩家 5 血、必须持有幽灵瓶（引擎读 combat.potions 快照）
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
        fail(area, '幽灵瓶：受到致死伤害后仍然死亡（应回复 30% 最大生命）');
      } else {
        const expected = Math.max(1, Math.floor(after.combat!.playerMaxHp * 0.3));
        if (after.combat!.playerHp !== expected) {
          fail(area, `幽灵瓶：回复量 ${after.combat!.playerHp} 与预期的 30% 最大生命 ${expected} 不符`);
        }
        if (after.combat!.autoPotionUsed !== 'fairy_in_a_bottle') {
          fail(area, '幽灵瓶：引擎没有标记 autoPotionUsed，store 无法扣除玩家身上的药水');
        }
        if (after.combat!.potions.some(x => x?.id === 'fairy_in_a_bottle')) {
          fail(area, '幽灵瓶：触发后仍留在战斗药水快照里，同一场战斗会反复复活');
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
function checkPotionKill(): Promise<void> {
  const area = '药水击杀';
  const S = useGame;
  return new Promise(resolve => {
    const fire = POTIONS.find(p => p.id === 'fire_potion')!;
    const targetUid = setupPotionCombat(fire);

    // 把敌人压到 1 血
    const st = S.getState();
    const oneHp = { ...st.combat!.enemies[0], currentHp: 1, maxHp: 1 };
    S.setState({ combat: { ...st.combat!, enemies: [oneHp] } });

    S.getState().usePotion(0, targetUid);

    setTimeout(() => {
      const after = S.getState();
      if (after.phase !== 'reward') {
        fail(area, `用药水击杀最后一个敌人后没有结算胜利（phase=${after.phase}，combat=${after.combat ? '仍然存在' : 'null'}）`);
      }
      checks++;
      resolve();
    }, 900);
  });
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
    warn(area, `${noop.length} 个招式执行后无任何状态变化（「蓄力/激活」类本回合无效果属设计预期）：${noop.join('、')}`);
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

  // 订阅里的落盘是 400ms 节流，等它触发
  await new Promise(r => setTimeout(r, 600));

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
  };

  // 模拟「刷新页面」：把内存里的状态改乱，再从存档恢复
  S.setState({
    floor: 999,
    player: { ...before.player, hp: 1, gold: 0, deck: [] },
  });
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
    && after.player.relics.map(r => r.id).join(',') === snap.relicIds;
  if (!restored) {
    fail(area, `恢复后与存档不一致：期望 floor=${snap.floor} hp=${snap.hp} gold=${snap.gold} deck=${snap.deckSize}，`
      + `实际 floor=${after.floor} hp=${after.player.hp} gold=${after.player.gold} deck=${after.player.deck.length}`);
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
  await new Promise(r => setTimeout(r, 600));
  S.getState().continueRun();

  const c2 = S.getState().combat;
  if (!c2) {
    fail(area, '战斗中途存档恢复后战斗丢失');
  } else if (c2.animating || !c2.isPlayerTurn || c2.cardSelect) {
    fail(area, '战斗中途存档恢复后卡在不可操作状态'
      + `（animating=${c2.animating} isPlayerTurn=${c2.isPlayerTurn} cardSelect=${!!c2.cardSelect}）`);
  } else {
    console.log(`  [${area}] 存档往返一致 + 战斗中恢复可操作（floor=${after.floor} 阶段=${after.phase}）`);
  }

  S.getState().discardSavedRun();
}

// ============================================================
// main
// ============================================================
export default async function main() {
  console.log('=== sl 无头试玩验证 ===\n');
  checkData();
  checkFormulas();
  checkAllCards();
  checkAutoBattle();
  checkEnemyAI();
  checkEnemyMoves();
  checkMap();
  checkPotions();
  checkPotionCoverage();
  await checkPotionKill();
  checkRelicCoverage();
  checkRelicEffects();
  checkEventOutcomes();
  checkRunProgression();
  await checkRunPersistence();

  const fails = findings.filter(f => f.level === 'FAIL');
  const warns = findings.filter(f => f.level === 'WARN');
  console.log(`\n=== 汇总：${checks} 项检查，FAIL ${fails.length} / WARN ${warns.length} ===`);
  for (const f of fails) console.log(`  [FAIL] ${f.area} — ${f.msg}`);
  for (const f of warns) console.log(`  [WARN] ${f.area} — ${f.msg}`);
  if (fails.length === 0) console.log('  未发现阻断级问题。');
}
