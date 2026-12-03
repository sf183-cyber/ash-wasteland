// 战斗场景 - 杀戮尖塔原版布局
// 布局：顶部 HUD / 中央战场（左角色右敌人）/ 左下能量球 / 右下结束按钮 / 底部弧形手牌
import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { ANIM, SHAKE_HEAVY_DAMAGE, type BattleCue, type HeroMotion } from '../constants/anim';
import { useGame } from '../store';
import { useIsMobile } from '../hooks/useIsMobile';
import { Card } from './Card';
import { CharacterSprite } from './CharacterSprite';
import { EnemySprite } from './EnemySprite';
import { BattleTravel, type AttackImpact, type BattleTrajectory } from './BattleEffects';
import { HudBar } from './HudBar';
import { TurnCounter } from './TurnCounter';
import { PotionIcon, ScrollIcon } from './Icons';
import { CardSelectOverlay } from './CardSelectOverlay';
import { PileViewer } from './PileViewer';
import { PotionChoiceOverlay } from './PotionChoiceOverlay';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { canPlayCard, getBuff, getCardCost, getEnemyAttackIntent, getOrbAmounts, isCombatOver, previewTargetedAttack } from '../engine/combat';
import { hasRelic } from '../engine/relics';
import { SFX } from '../utils/sfx';
import { battlePath, cardBattleStyle, enemyBattleStyle, prefersReducedBattleMotion } from '../utils/combatMotion';
import type { CardInstance, CombatState, EnemyInstance } from '../types';

export function CombatScene() {
  const combat = useGame(s => s.combat);
  const player = useGame(s => s.player);
  const act = useGame(s => s.act);
  const region = useGame(s => s.map.region);
  const playCardFromHand = useGame(s => s.playCardFromHand);
  const endPlayerTurn = useGame(s => s.endPlayerTurn);
  // 注意：局部变量不能叫 usePotion —— react-hooks 规则会把任意 use* 开头
  // 的调用当成 Hook，报「Hook 在回调里被调用」的假阳性。
  const drinkPotion = useGame(s => s.usePotion);
  const discardPotion = useGame(s => s.discardPotion);
  const cancelCardSelect = useGame(s => s.cancelCardSelect);
  const actingEnemyUid = useGame(s => s.actingEnemyUid);
  const playerHitFlash = useGame(s => s.playerHitFlash);
  const isMobile = useIsMobile();

  const [selectedCard, setSelectedCard] = useState<string | null>(null);
  const [hoveredCard, setHoveredCard] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const motionSerial = useRef(0);
  const [heroCue, setHeroCue] = useState<BattleCue>();
  const [heroImpact, setHeroImpact] = useState<AttackImpact>();
  const [enemyAction, setEnemyAction] = useState<{ uid: string; motion: BattleCue; flight?: BattleTrajectory }>();
  // The committed cards and energy update immediately. The stage shows the previous stats until contact.
  const [presentation, setPresentation] = useState<{ before?: CombatState; flights?: BattleTrajectory[] }>();
  const motionLocked = useRef(false);
  const transientTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const scheduleFx = (callback: () => void, delay: number) => {
    const timer = setTimeout(() => {
      transientTimers.current.delete(timer);
      callback();
    }, delay);
    transientTimers.current.add(timer);
  };
  useLayoutEffect(() => () => {
    for (const timer of transientTimers.current) clearTimeout(timer);
    transientTimers.current.clear();
  }, []);
  const visibleCombat = presentation?.before ?? combat;
  useEffect(() => {
    if (!heroCue) return;
    const timer = setTimeout(() => setHeroCue(undefined), ANIM.actionCueMs);
    return () => clearTimeout(timer);
  }, [heroCue]);
  // 药水目标选择：记录需要选目标的药水索引
  const [potionTargetingIndex, setPotionTargetingIndex] = useState<number | null>(null);
  // 卡牌使用特效：timestamp 触发动画
  const [slashEffects, setSlashEffects] = useState<Record<string, AttackImpact>>({});
  // 伤害/状态飘字：按敌人 uid 分组
  const [enemyPopups, setEnemyPopups] = useState<Record<string, { id: number; text: string; color: string; crit: boolean }[]>>({});
  // 玩家身上的飘字（治疗/力量/集中等）
  const [playerPopups, setPlayerPopups] = useState<{ id: number; text: string; color: string }[]>([]);
  // 战斗日志面板显示状态
  const [showLog, setShowLog] = useState(false);
  // 牌堆查看器：抽牌堆的牌序只有「冰冻之眼」可见
  const [pileView, setPileView] = useState<'draw' | 'discard' | 'exhaust' | null>(null);
  // 药水长按计时器
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ------------------------------------------------------------------
  // 敌人击败淡出
  //
  // 引擎在 sweepDeadEnemies 里把死亡敌人**立即**从 combat.enemies 中 filter 掉，
  // React 会同步卸载对应 DOM 节点 —— 没有任何机会播放消失动画。
  //
  // 这里不改引擎（避免 dying 状态污染 isCombatOver / 死亡结算 / 日志时序），
  // 改为在渲染层留「残影」：对比前后两帧的敌人 uid 集合，找出本帧消失的那些，
  // 把它们连同最后一帧的数据存进 dyingGhosts，淡出播完再自行清除。
  // ------------------------------------------------------------------
  const [dyingGhosts, setDyingGhosts] = useState<{ enemy: EnemyInstance; token: number; slot: number }[]>([]);
  const prevEnemiesRef = useRef<EnemyInstance[]>([]);
  const ghostTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => () => {
    for (const timer of ghostTimers.current) clearTimeout(timer);
    ghostTimers.current.clear();
  }, []);
  const liveEnemies = visibleCombat?.enemies;

  useLayoutEffect(() => {
    if (!liveEnemies) { prevEnemiesRef.current = []; return; }
    const prev = prevEnemiesRef.current;
    const aliveNow = new Set(liveEnemies.map(e => e.uid));

    // 上一帧还在、这一帧没了 → 留残影
    const vanished = prev.map((enemy, slot) => ({ enemy, slot })).filter(({ enemy }) => !aliveNow.has(enemy.uid));
    prevEnemiesRef.current = liveEnemies;
    if (vanished.length === 0) return;

    const token = ++motionSerial.current;
    const older = new Set(dyingGhosts.map(ghost => ghost.slot));
    setDyingGhosts(g => [...g, ...vanished.map(({ enemy, slot }) => {
      let visualSlot = slot;
      for (let index = 0; index <= visualSlot; index++) if (older.has(index)) visualSlot++;
      return { enemy, token, slot: visualSlot };
    })]);
    const timer = setTimeout(() => {
      ghostTimers.current.delete(timer);
      setDyingGhosts(ghosts => ghosts.filter(ghost => ghost.token !== token));
    }, ANIM.enemyDeathFadeMs);
    ghostTimers.current.add(timer);
  }, [liveEnemies, dyingGhosts]);

  // 战斗彻底结束（切界面）时清空残影，避免带进下一场战斗
  useEffect(() => {
    if (!combat) setDyingGhosts([]);
  }, [combat]);

  // 添加敌人飘字（自动在 1 秒后移除）
  const pushEnemyPopup = (enemyUid: string, text: string, color: string, crit = false) => {
    const id = Date.now() + Math.random();
    setEnemyPopups(prev => ({
      ...prev,
      [enemyUid]: [...(prev[enemyUid] ?? []), { id, text, color, crit }],
    }));
    scheduleFx(() => {
      setEnemyPopups(prev => ({
        ...prev,
        [enemyUid]: (prev[enemyUid] ?? []).filter(p => p.id !== id),
      }));
    }, ANIM.popupLifetime);
  };

  // 添加玩家飘字
  const pushPlayerPopup = (text: string, color: string) => {
    const id = Date.now() + Math.random();
    setPlayerPopups(prev => [...prev, { id, text, color }]);
    scheduleFx(() => {
      setPlayerPopups(prev => prev.filter(p => p.id !== id));
    }, ANIM.popupLifetime);
  };

  // 追踪敌人对玩家造成的伤害/格挡消耗/Debuff，显示对应飘字
  // 只依赖这三个具体值（而非整个 combat 对象），effect 才不会被每次操作重跑
  const curHp = combat?.playerHp ?? 0;
  const curBlock = combat?.playerBlock ?? 0;
  const curBuffs = combat?.playerBuffs;
  const prevHpRef = useRef(curHp);
  const prevBlockRef = useRef(curBlock);
  const prevBuffsRef = useRef<string>(JSON.stringify(curBuffs ?? []));

  useLayoutEffect(() => {
    const enemy = useGame.getState().combat?.enemies.find(entry => entry.uid === actingEnemyUid && !entry.isDead);
    if (!enemy) { setEnemyAction(undefined); return; }
    const appearance = enemyBattleStyle(enemy);
    const path = prefersReducedBattleMotion() ? undefined : battlePath(stageRef.current, enemy.uid, true);
    const motion: BattleCue = {
      token: ++motionSerial.current, kind: enemy.intent.type.includes('attack') ? 'attack' : appearance.style === 'guard' ? 'guard' : 'cast',
      ...appearance, approach: appearance.style === 'melee' ? path?.approach : undefined,
    };
    const flight = path && appearance.style === 'projectile' && appearance.form ? {
      ...path, style: 'projectile' as const, tone: appearance.tone, form: appearance.form,
      duration: ANIM.enemyActionLeadMs, target: 'hero',
    } : undefined;
    setEnemyAction({ uid: enemy.uid, motion, flight });
  }, [actingEnemyUid]);

  useEffect(() => {
    if (!curBuffs) return;
    // 只在敌人回合（actingEnemyUid 存在）时追踪 HP/格挡/Buff 变化
    if (!actingEnemyUid) {
      // 玩家回合：同步引用但不显示飘字
      prevHpRef.current = curHp;
      prevBlockRef.current = curBlock;
      prevBuffsRef.current = JSON.stringify(curBuffs);
      return;
    }

    // 伤害飘字：HP 下降时显示
    const hpDelta = prevHpRef.current - curHp;
    const blockDelta = prevBlockRef.current - curBlock;
    if (hpDelta > 0 || blockDelta > 0) {
      const token = ++motionSerial.current;
      const impact: AttackImpact = {
        token, blocked: hpDelta <= 0, hits: 1, style: enemyAction?.motion.style ?? 'melee',
        tone: enemyAction?.motion.tone ?? 'ember', form: enemyAction?.motion.form, heavy: hpDelta >= SHAKE_HEAVY_DAMAGE,
      };
      setHeroCue({ token, kind: impact.blocked ? 'parry' : 'hit' });
      setHeroImpact(impact);
      scheduleFx(() => setHeroImpact(current => current?.token === token ? undefined : current), ANIM.enemySlashMs);
    }
    if (hpDelta > 0) {
      pushPlayerPopup(`-${hpDelta}`, '#ff9177');
    } else if (hpDelta < 0) {
      pushPlayerPopup(`+${-hpDelta} HP`, '#5acc5a');
    }

    if (blockDelta > 0) {
      pushPlayerPopup(`格挡 ${blockDelta}`, '#b1e2ff');
    }

    // Debuff 飘字：检测新增或叠加的 debuff
    const prevBuffs = JSON.parse(prevBuffsRef.current) as { id: string; amount: number }[];
    const debuffInfo: Record<string, { name: string; color: string }> = {
      vulnerable: { name: '易伤', color: '#a32633' },
      weak: { name: '虚弱', color: '#7a5a8a' },
      frail: { name: '脆弱', color: '#8a6a4a' },
      poison: { name: '中毒', color: '#5a8a3a' },
      no_draw: { name: '禁抽', color: '#6a6560' },
      entangled: { name: '缠绕', color: '#6a6560' },
    };
    for (const cur of curBuffs) {
      const prev = prevBuffs.find(b => b.id === cur.id);
      const info = debuffInfo[cur.id];
      if (!info) continue;
      if (!prev) {
        pushPlayerPopup(`${info.name} ${cur.amount}`, info.color);
      } else if (cur.amount > prev.amount) {
        pushPlayerPopup(`${info.name} +${cur.amount - prev.amount}`, info.color);
      }
    }

    prevHpRef.current = curHp;
    prevBlockRef.current = curBlock;
    prevBuffsRef.current = JSON.stringify(curBuffs);
  }, [curHp, curBlock, curBuffs, actingEnemyUid, enemyAction?.motion.style, enemyAction?.motion.tone, enemyAction?.motion.form]);

  // ---- 键盘操作 ----
  // 必须声明在 `if (!combat) return null` 之前（React hooks 规则）；
  // 真正是否响应由 enabled 控制。
  const kbEnabled = !!combat && !presentation && combat.isPlayerTurn && !combat.animating && !combat.endTurnRequested && !combat.cardSelect && !combat.potionChoices && !isCombatOver(combat);
  const overlayOpen = showLog || !!combat?.cardSelect || pileView !== null
    || selectedCard !== null || potionTargetingIndex !== null;

  useKeyboardShortcuts(kbEnabled, {
    onNumber: (n) => {
      if (!combat) return;
      const card = combat.hand[n - 1];
      if (!card) return;
      if (!canPlayCard(card, combat).ok) return;
      const alive = combat.enemies.filter(e => !e.isDead && e.currentHp > 0);
      if (card.target === 'enemy' && alive.length === 0) return;
      playAndShow(card, card.target === 'enemy' ? alive[0].uid : null);
      setSelectedCard(null);
      setPotionTargetingIndex(null);
    },
    onEndTurn: () => {
      if (combat && combat.isPlayerTurn && !combat.animating) handleEndTurn();
    },
    onPotion: (n) => {
      if (!combat) return;
      const potion = player.potions[n - 1];
      if (!potion) return;
      if (potion.effect.targetable === 'enemy') {
        const alive = combat.enemies.filter(e => !e.isDead && e.currentHp > 0);
        if (alive.length === 0) return;
        drinkPotion(n - 1, alive[0].uid);
      } else {
        drinkPotion(n - 1, null);
      }
    },
    onEscape: () => {
      if (showLog) { setShowLog(false); return; }
      if (pileView) { setPileView(null); return; }
      if (combat?.cardSelect) { cancelCardSelect(); return; }
      setSelectedCard(null);
      setPotionTargetingIndex(null);
    },
    onKey: (key) => {
      if (key === 'v') setPileView(v => (v === 'draw' ? null : 'draw'));
      else if (key === 'b') setPileView(v => (v === 'discard' ? null : 'discard'));
    },
    captureEscape: overlayOpen,
  });

  if (!combat || !visibleCombat) return null;

  const actorSlots = visibleCombat.enemies.map(enemy => ({ enemy, dying: false }));
  for (const ghost of [...dyingGhosts].sort((a, b) => a.slot - b.slot)) {
    if (!actorSlots.some(slot => slot.enemy.uid === ghost.enemy.uid)) actorSlots.splice(ghost.slot, 0, { enemy: ghost.enemy, dying: true });
  }
  const actors = actorSlots.length;
  const actingEnemy = combat.enemies.find(enemy => enemy.uid === actingEnemyUid);
  const enemyMove = actingEnemy?.def.moves.find(move => move.id === actingEnemy.nextMoveId);
  const charSize = isMobile ? 92 : 214;
  const enemySize = isMobile ? (actors > 2 ? 60 : 86) : (actors > 3 ? 106 : 168);
  const inputActive = kbEnabled;
  const selected = inputActive ? combat.hand.find(card => card.uid === selectedCard) : undefined;
  const hovered = inputActive ? combat.hand.find(card => card.uid === hoveredCard) : undefined;
  const targetedPotion = inputActive && potionTargetingIndex !== null ? player.potions[potionTargetingIndex] : undefined;
  const inspectCard = !targetedPotion ? selected ?? hovered : undefined;

  const handleCardClick = (card: CardInstance) => {
    if (!inputActive || !canPlayCard(card, combat).ok) return;
    setPotionTargetingIndex(null);
    if (card.uid === selectedCard) {
      setSelectedCard(null);
    } else if (card.target === 'enemy') {
      setSelectedCard(card.uid);
    } else {
      setSelectedCard(null);
      playAndShow(card, null);
    }
  };

  const handleEnemyClick = (enemyUid: string) => {
    if (!inputActive || !combat.enemies.some(enemy => enemy.uid === enemyUid && !enemy.isDead && enemy.currentHp > 0)) return;
    if (potionTargetingIndex !== null && targetedPotion) {
      drinkPotion(potionTargetingIndex, enemyUid);
      SFX.potion();
      setPotionTargetingIndex(null);
    } else if (selected) {
      playAndShow(selected, enemyUid);
      setSelectedCard(null);
    }
  };

  const playAndShow = (card: CardInstance, targetEnemyUid: string | null) => {
    const before = useGame.getState().combat;
    if (motionLocked.current || !before || !before.isPlayerTurn || before.animating || !canPlayCard(card, before).ok) return;
    playCardFromHand(card.uid, targetEnemyUid);
    const after = useGame.getState().combat;
    if (!after || after === before) return;
    setHoveredCard(null);

    const e = card.upgraded && card.upgradedEffects ? card.upgradedEffects : card.effects;
    const blockGained = after.playerBlock - before.playerBlock;
    const targets = before.enemies.filter(enemy => !enemy.isDead && enemy.currentHp > 0);
    const affected = targets.filter(enemy => {
      const next = after.enemies.find(entry => entry.uid === enemy.uid);
      return next && (next.currentHp < enemy.currentHp || next.block < enemy.block);
    });
    const caster = before.characterId === 'watcher' || before.characterId === 'defect';
    const attacking = card.type === 'attack' || (e.damage ?? 0) > 0 || (caster && affected.length > 0);
    const appearance = cardBattleStyle(card, before.characterId, attacking, blockGained > 0, before.orbs[0]);
    const kind: HeroMotion = attacking ? 'attack' : appearance.style === 'guard' ? 'guard' : 'cast';
    const token = ++motionSerial.current;
    const reduced = prefersReducedBattleMotion();
    const aim = affected.length ? affected : targets;
    const destination = targetEnemyUid ?? aim[Math.floor(aim.length / 2)]?.uid;
    const approach = !reduced && destination && appearance.style === 'melee'
      ? battlePath(stageRef.current, destination)?.approach : undefined;
    const range = appearance.style === 'projectile' || appearance.style === 'wave' ? appearance.style : undefined;
    const traced = caster && (appearance.form === 'lightning' || appearance.form === 'fireball');
    const contact = approach ? ANIM.meleeContactMs : traced ? ANIM.casterContactMs : range ? ANIM.projectileContactMs : ANIM.spellContactMs;
    const flights: BattleTrajectory[] = [];
    if (!reduced && range && appearance.form && destination) {
      const spread = range === 'wave' || (!targetEnemyUid && affected.length > 1);
      for (const uid of spread ? aim.map(enemy => enemy.uid) : [destination]) {
        const trajectory = battlePath(stageRef.current, uid, false, caster);
        if (trajectory) flights.push({ ...trajectory, style: range, tone: appearance.tone, form: appearance.form, duration: contact, target: uid, traced });
      }
    }
    setHeroCue({ kind, token, title: card.name, ...appearance, approach });
    SFX.playCard();

    const feedback = () => showCardContact(card, before, after, targetEnemyUid, { token, blocked: false, hits: 1, ...appearance });
    if (reduced) {
      feedback();
      return;
    }
    motionLocked.current = true;
    setPresentation({ before, flights });
    scheduleFx(() => {
      setPresentation({});
      feedback();
    }, contact);
    scheduleFx(() => {
      motionLocked.current = false;
      setPresentation(undefined);
    }, approach ? ANIM.meleeActionMs : contact + 55);
  };

  const showCardContact = (card: CardInstance, before: CombatState, after: CombatState, targetEnemyUid: string | null, impact: AttackImpact) => {
    const e = card.upgraded && card.upgradedEffects ? card.upgradedEffects : card.effects;
    const blockGained = after.playerBlock - before.playerBlock;
    const hits = Math.max(1, e.custom === 'whirlwind' ? before.energy : e.custom === 'barrage' ? before.orbs.length : e.hits ?? 1);
    const nextEnemies = new Map(after.enemies.map(enemy => [enemy.uid, enemy]));
    const slashes: Record<string, AttackImpact> = {};
    for (const enemy of before.enemies) {
      if (enemy.isDead) continue;
      const next = nextEnemies.get(enemy.uid);
      // A summon can vanish with its owner without being struck.
      if (!next && enemy.uid !== targetEnemyUid && card.target !== 'all_enemies') continue;
      const damage = enemy.currentHp - Math.max(0, next?.currentHp ?? 0);
      const blockLost = enemy.block - (next?.block ?? 0);
      if (damage <= 0 && blockLost <= 0) continue;
      const heavy = damage >= 15 || hits >= 3;
      slashes[enemy.uid] = { ...impact, blocked: damage <= 0, hits, heavy };
      if (damage > 0) pushEnemyPopup(enemy.uid, '-' + damage, '#ff896e', heavy);
      if (blockLost > 0) pushEnemyPopup(enemy.uid, '格挡 ' + blockLost, '#9ed1ed');
    }
    const strikes = Object.values(slashes);
    if (strikes.length) {
      if (strikes.every(strike => strike.blocked)) SFX.block();
      else if (impact.form === 'fireball' || impact.form === 'beam' || impact.form === 'orb' || impact.form === 'shard' || impact.form === 'lightning') SFX.spellImpact(impact.form);
      else if (strikes.some(strike => strike.heavy)) SFX.heavyAttack();
      else SFX.attack();
      setSlashEffects(prev => ({ ...prev, ...slashes }));
      scheduleFx(() => setSlashEffects(prev => Object.fromEntries(
        Object.entries(prev).filter(([, strike]) => strike.token !== impact.token),
      )), ANIM.enemySlashMs);
    }

    if (blockGained > 0) {
      pushPlayerPopup('+' + blockGained + ' 格挡', '#9ed1ed');
      SFX.block();
    }

    for (const enemy of after.enemies) {
      const previous = before.enemies.find(entry => entry.uid === enemy.uid);
      if (!previous) continue;
      for (const [id, label, color] of [['poison', '中毒', '#a4d56e'], ['weak', '虚弱', '#c2a1e4'],
        ['vulnerable', '易伤', '#f59687'], ['frail', '脆弱', '#d1ab88']] as const) {
        const delta = getBuff(enemy.buffs, id) - getBuff(previous.buffs, id);
        if (delta > 0) pushEnemyPopup(enemy.uid, label + ' ' + delta, color);
      }
    }

    const strength = getBuff(after.playerBuffs, 'strength') - getBuff(before.playerBuffs, 'strength');
    const dexterity = getBuff(after.playerBuffs, 'dexterity') - getBuff(before.playerBuffs, 'dexterity');
    const focusChange = getBuff(after.playerBuffs, 'focus') - getBuff(before.playerBuffs, 'focus');
    for (const [delta, label, color] of [[strength, '力量', '#f39477'], [dexterity, '敏捷', '#a4d991'], [focusChange, '集中', '#9ed1ed']] as const) {
      if (delta) pushPlayerPopup((delta > 0 ? '+' : '') + delta + ' ' + label, color);
    }

    // 抽牌/能量 → 飘字
    if ((e.draw ?? 0) > 0) pushPlayerPopup(`抽 ${e.draw}`, '#e8e0d4');
    if ((e.energyGain ?? 0) > 0) pushPlayerPopup(`+${e.energyGain} 能量`, '#ffd700');

    // 治疗 → 绿色飘字
    if (after.playerHp > before.playerHp) pushPlayerPopup(`+${after.playerHp - before.playerHp} 生命`, '#a4d991');

    // 能量球引导 → 飘字提示 + 音效
    if ((e.channelLightning ?? 0) > 0) { pushPlayerPopup(`⚡ × ${e.channelLightning}`, '#fce46a'); SFX.orbLightning(); }
    if ((e.channelFrost ?? 0) > 0) { pushPlayerPopup(`❄ × ${e.channelFrost}`, '#a8d8ff'); SFX.orbFrost(); }
    if ((e.channelDark ?? 0) > 0) { pushPlayerPopup(`◉ × ${e.channelDark}`, '#c980ff'); SFX.orbDark(); }
    if ((e.channelPlasma ?? 0) > 0) { pushPlayerPopup(`✦ × ${e.channelPlasma}`, '#ffc8e8'); SFX.orbPlasma(); }

    // 进入姿态 → 飘字 + 音效
    if (e.enterStance) {
      const stanceName = e.enterStance === 'calm' ? '平静' : e.enterStance === 'wrath' ? '怒火' : e.enterStance === 'divinity' ? '神格' : e.enterStance;
      const stanceColor = e.enterStance === 'calm' ? '#5a9ecf' : e.enterStance === 'wrath' ? '#e84a3a' : '#ffd700';
      pushPlayerPopup(stanceName, stanceColor);
      if (e.enterStance === 'calm') SFX.stanceCalm();
      else if (e.enterStance === 'wrath') SFX.stanceWrath();
      else if (e.enterStance === 'divinity') SFX.stanceDivinity();
    }

    // 诵经（通过 custom='pray' 触发）
    if (e.custom === 'pray' && e.customValue) {
      pushPlayerPopup(`诵经 +${e.customValue}`, '#ffd700');
    }
  };

  const handleEndTurn = () => {
    if (!inputActive || motionLocked.current) return;
    setSelectedCard(null);
    setPotionTargetingIndex(null);
    setHoveredCard(null);
    SFX.cancel();
    endPlayerTurn();
  };

  // 药水丢弃处理
  const handlePotionContextMenu = (e: React.MouseEvent, index: number) => {
    e.preventDefault();
    if (!inputActive) return;
    discardPotion(index);
    SFX.cancel();
  };

  // 移动端长按丢弃
  const handlePotionTouchStart = (index: number) => {
    if (!inputActive) return;
    longPressTimer.current = setTimeout(() => {
      discardPotion(index);
      SFX.cancel();
    }, ANIM.longPressMs);
  };

  const handlePotionTouchEnd = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  // 计算弧形手牌的旋转角度
  const handSize = combat.hand.length;
  const midIndex = (handSize - 1) / 2;

  return (
    <div className="ash-combat fixed inset-0 flex flex-col sts-battlefield overflow-hidden" data-act={act} data-region={region}>
      <div className="ash-combat-backdrop" aria-hidden="true" />

      {/* 顶栏 HUD */}
      <HudBar
        player={player}
        hp={visibleCombat.playerHp}
        maxHp={visibleCombat.playerMaxHp}
        gold={player.gold}
      />

      {/* 牌堆计数器（点击查看；抽牌堆牌序需「冰冻之眼」） */}
      <div className="ash-combat-piles">
        {([
          ['draw', '抽牌堆'],
          ['discard', '弃牌堆'],
          ['exhaust', '消耗堆'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            className="ash-ui-button"
            onClick={() => setPileView(v => (v === key ? null : key))}
          >
            {label} {key === 'draw' ? combat.drawPile.length
              : key === 'discard' ? combat.discardPile.length
              : combat.exhaustPile.length}
          </button>
        ))}
      </div>

      {/* 战场主体 - 角色左侧 / 敌人右侧 */}
      <div ref={stageRef} className="ash-combat-stage" data-enemies={actors}
        data-beat={presentation ? (presentation.before ? 'approach' : 'recovery') : undefined}>
        {/* 左侧：角色区域 */}
        <div className="ash-combat-player relative flex flex-col items-center" data-rushing={!!heroCue?.approach || undefined}>
          <CharacterSprite
            name={player.character}
            hp={visibleCombat.playerHp}
            maxHp={visibleCombat.playerMaxHp}
            block={visibleCombat.playerBlock}
            buffs={visibleCombat.playerBuffs}
            character={player.character}
            size={charSize}
            motion={heroCue}
            impact={heroImpact}
            orbs={visibleCombat.orbs.map(orb => ({ ...orb, ...getOrbAmounts(visibleCombat, orb) }))}
            maxOrbs={visibleCombat.maxOrbs}
            stance={visibleCombat.stance}
            mantra={visibleCombat.mantra}
          />

          {/* 玩家飘字层 - 角色立绘上方 */}
          <div className="absolute inset-0 pointer-events-none flex items-start justify-center" style={{ top: -10 }}>
            {playerPopups.map(p => (
              <div
                key={p.id}
                className="sts-player-popup"
                style={{
                  color: p.color,
                  textShadow: `0 0 6px ${p.color}, 0 2px 4px rgba(0,0,0,0.9)`,
                }}
              >
                {p.text}
              </div>
            ))}
          </div>
        </div>

        {/* 右侧：敌人区域 */}
        <div className="ash-combat-enemies">
          {actorSlots.map(({ enemy, dying }) => (
            <EnemySprite
              key={enemy.uid}
              enemy={enemy}
              attackIntent={getEnemyAttackIntent(enemy, visibleCombat)}
              onClick={dying ? undefined : () => handleEnemyClick(enemy.uid)}
              // 生命链接倒下但会复活的暗灵仍留在数组里（isDead=true）——
              // 它已经是「不可选目标」状态，这里别给可攻击高亮
              isTargetable={!dying && !!(selected || targetedPotion) && !enemy.isDead && enemy.currentHp > 0}
              projection={!dying && selected && !enemy.isDead && enemy.currentHp > 0 ? previewTargetedAttack(selected, combat, enemy) : undefined}
              motion={enemyAction?.uid === enemy.uid ? enemyAction.motion : undefined}
              size={enemySize}
              impact={slashEffects[enemy.uid]}
              damagePopups={enemyPopups[enemy.uid] ?? []}
              isDying={dying}
            />
          ))}
        </div>
        {presentation?.flights?.map(flight => <BattleTravel key={heroCue?.token + '/' + flight.target} flight={flight} />)}
        {enemyAction?.flight && <BattleTravel key={enemyAction.motion.token} flight={enemyAction.flight} />}
      </div>

      {heroCue?.title ? <div key={heroCue.token} className="ash-action-caption" aria-hidden="true" data-motion={heroCue.kind}>{heroCue.title}</div>
        : enemyMove && <div key={actingEnemyUid} className="ash-action-caption ash-enemy-caption" aria-hidden="true">{enemyMove.name}</div>}

      {/* 玩家受击闪屏 */}
      {playerHitFlash && (
        <div
          className="ash-player-hit-flash absolute inset-0 z-30 pointer-events-none"
          style={{
            background: 'radial-gradient(ellipse at center, rgba(163, 38, 51, 0.20) 0%, rgba(163, 38, 51, 0.1) 60%, transparent 100%)',
            animation: 'player-hit-flash 0.4s ease-out',
          }}
        />
      )}

      <div className="ash-combat-dock">
        <div className="ash-combat-controls">
          <div className="ash-combat-energy" aria-label={'当前能量 ' + combat.energy}>
            <span>{combat.energy}</span><b>能量</b>
          </div>
          <TurnCounter current={combat.turn} />
          <button
            onClick={handleEndTurn}
            disabled={!inputActive}
            aria-label="结束回合"
            className="sts-end-turn-btn"
            title={!isMobile ? '空格键结束回合' : undefined}
          >
            {combat.isPlayerTurn ? '结束回合' : '敌人回合'}
          </button>
        </div>

        {(inspectCard || targetedPotion) && (
          <div className="ash-combat-inspect">
            {inspectCard && (
              <>
                <strong>{inspectCard.name}{inspectCard.upgraded ? '+' : ''}</strong>
                <span>{inspectCard.upgraded ? (inspectCard.upgradedDescription ?? inspectCard.description) : inspectCard.description}</span>
              </>
            )}
            {(selected || targetedPotion) && (
              <button className="ash-ui-button" onClick={() => { setSelectedCard(null); setPotionTargetingIndex(null); }}>
                取消选目标
              </button>
            )}
            {targetedPotion && <strong>{targetedPotion.name} · 选择目标</strong>}
          </div>
        )}

        {/* 药水栏（移动端隐藏文字只留图标，避免占高度） */}
        {player.potions.length > 0 && (
          <div className={`ash-combat-potions flex gap-2 ${isMobile ? 'mb-1' : 'mb-3'} justify-center`}>
            {player.potions.map((potion, i) => {
              // 判断药水是否需要选择目标
              const needsTarget = potion?.effect.targetable === 'enemy';
              const isTargeting = potionTargetingIndex === i;
              return (
              <button
                key={i}
                disabled={!inputActive}
                onClick={() => {
                  if (needsTarget && combat.enemies.length > 0) {
                    // 需要选目标：进入药水目标选择模式
                    setSelectedCard(null);
                    setPotionTargetingIndex(potionTargetingIndex === i ? null : i);
                  } else {
                    drinkPotion(i, null);
                    SFX.potion();
                  }
                }}
                onContextMenu={(e) => handlePotionContextMenu(e, i)}
                onTouchStart={() => handlePotionTouchStart(i)}
                onTouchEnd={handlePotionTouchEnd}
                onTouchMove={handlePotionTouchEnd}
                className={`flex items-center gap-1 rounded-lg border transition-all ${
                  isTargeting ? 'border-ember bg-ember/30' : 'border-gold/50 bg-ash-lighter/80'
                } text-parchment hover:bg-ash-lighter ${isMobile ? 'sts-mobile-btn px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'}`}
                title={`${potion?.name ?? '空瓶'}${potion?.auto ? '（自动触发，无法手动饮用）' : needsTarget ? '（点击选择目标）' : ''}（右键/长按丢弃）`}
              >
                <PotionIcon size={isMobile ? 18 : 14} color={isTargeting ? '#e8622c' : '#c9a45c'} /> {isMobile ? '' : (potion?.name ?? '空瓶')}
                {isMobile ? <span className="ml-1 text-[8px] text-gray-500">×</span> : <span className="ml-1 text-[9px] text-gray-500">{isTargeting ? '选目标' : '右键丢弃'}</span>}
              </button>
              );
            })}
          </div>
        )}

        <div className="sts-hand-container ash-combat-hand" data-dense={handSize > 6 || undefined} role="group" aria-label={'手牌，共 ' + handSize + ' 张'}>
          {combat.hand.map((card, index) => {
            const offset = index - midIndex;
            const disabled = !inputActive || !canPlayCard(card, combat).ok;
            return (
              <button
                type="button"
                key={card.uid}
                className="sts-hand-card"
                style={{
                  transform: 'rotate(' + offset * (isMobile ? 2 : 3) + 'deg) translateY(' + Math.abs(offset) * 1.65 + 'px)',
                  zIndex: handSize - Math.floor(Math.abs(offset)),
                }}
                onMouseEnter={() => setHoveredCard(card.uid)}
                onMouseLeave={() => setHoveredCard(null)}
                onFocus={() => setHoveredCard(card.uid)}
                onBlur={() => setHoveredCard(null)}
                onClick={() => handleCardClick(card)}
                aria-pressed={selected?.uid === card.uid}
                aria-disabled={disabled}
              >
                <Card card={card} cost={getCardCost(card, combat)} disabled={disabled} selected={selected?.uid === card.uid} small={isMobile} />
              </button>
            );
          })}
        </div>
      </div>

      {/* 战斗日志切换按钮 */}
      <button
        onClick={() => setShowLog(!showLog)}
        className="ash-ui-button ash-combat-log-toggle"
        aria-label="切换战斗日志"
      >
        <ScrollIcon size={14} />日志
      </button>

      {/* 战斗日志面板 */}
      {showLog && (
        <div
          className={`absolute z-30 rounded-lg border border-gold/40 bg-black/85 backdrop-blur overflow-y-auto ${isMobile ? 'top-24 right-2 w-64 max-h-60' : 'top-28 right-4 w-80 max-h-96'}`}
        >
          <div className="sticky top-0 flex items-center justify-between px-3 py-1.5 bg-black/90 border-b border-gold/30">
            <span className="text-xs font-bold text-gold tracking-wider" style={{ fontFamily: 'var(--font-serif)' }}>战斗日志</span>
            <button
              onClick={() => setShowLog(false)}
              className="text-xs text-gray-400 hover:text-white"
              aria-label="关闭日志"
            >
              ✕
            </button>
          </div>
          <div className="px-3 py-2 space-y-0.5">
            {combat.combatLog.length === 0 ? (
              <div className="text-xs text-gray-500 text-center py-2">暂无日志</div>
            ) : (
              combat.combatLog.map((entry, i) => (
                <div
                  key={i}
                  className="text-[11px] leading-relaxed"
                  style={{
                    color: logTypeColor(entry.type),
                    fontFamily: 'var(--font-serif)',
                  }}
                >
                  {entry.text}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 牌堆查看器（抽牌堆牌序需「冰冻之眼」） */}
      {pileView && (
        <PileViewer
          title={pileView === 'draw' ? '抽牌堆' : pileView === 'discard' ? '弃牌堆' : '消耗堆'}
          cards={[...(pileView === 'draw' ? combat.drawPile
            : pileView === 'discard' ? combat.discardPile
            : combat.exhaustPile)].reverse()}
          ordered={pileView !== 'draw' || hasRelic(player.relics, 'frozen_eye')}
          hint={pileView === 'draw' && hasRelic(player.relics, 'frozen_eye')
            ? '冰冻之眼：按真实抽牌顺序显示（#1 为下一张）'
            : undefined}
          onClose={() => setPileView(null)}
        />
      )}

      {/* 选牌模态层 */}
      {!presentation?.before && <CardSelectOverlay />}

      {/* 药水三选一 */}
      {!presentation?.before && <PotionChoiceOverlay />}
    </div>
  );
}
// 战斗日志条目颜色
function logTypeColor(type?: string): string {
  switch (type) {
    case 'damage': return '#ff6b4a';
    case 'block': return '#5a9ecf';
    case 'buff': return '#5acc5a';
    case 'debuff': return '#c980ff';
    case 'crit': return '#ff3a3a';
    case 'system': return '#b8ad9e';
    default: return '#e8e0d4';
  }
}
