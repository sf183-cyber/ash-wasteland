// 战斗场景 - 杀戮尖塔原版布局
// 布局：顶部 HUD / 中央战场（左角色右敌人）/ 左下能量球 / 右下结束按钮 / 底部弧形手牌
import { useState, useRef, useEffect } from 'react';
import { ANIM } from '../constants/anim';
import { useGame } from '../store';
import { useIsMobile } from '../hooks/useIsMobile';
import { Card } from './Card';
import { CardPreview } from './CardPreview';
import { CharacterSprite } from './CharacterSprite';
import { EnemySprite } from './EnemySprite';
import { HudBar } from './HudBar';
import { TurnCounter } from './TurnCounter';
import { PotionIcon } from './Icons';
import { CardSelectOverlay } from './CardSelectOverlay';
import { PileViewer } from './PileViewer';
import { PotionChoiceOverlay } from './PotionChoiceOverlay';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { canPlayCard } from '../engine/combat';
import { hasRelic } from '../engine/relics';
import { SFX } from '../utils/sfx';
import type { EnemyInstance } from '../types';

export function CombatScene() {
  const combat = useGame(s => s.combat);
  const player = useGame(s => s.player);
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
  const [targetingMode, setTargetingMode] = useState<'none' | 'enemy' | 'self'>('none');
  const [attackingEnemyId, setAttackingEnemyId] = useState<string | null>(null);
  // 药水目标选择：记录需要选目标的药水索引
  const [potionTargetingIndex, setPotionTargetingIndex] = useState<number | null>(null);
  // 卡牌使用特效：timestamp 触发动画
  const [slashEffects, setSlashEffects] = useState<Record<string, number>>({});
  const [shieldEffect, setShieldEffect] = useState<number>(0);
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
  const [dyingGhosts, setDyingGhosts] = useState<{ enemy: EnemyInstance; token: number }[]>([]);
  const prevEnemiesRef = useRef<EnemyInstance[]>([]);
  const liveEnemies = combat?.enemies;

  useEffect(() => {
    if (!liveEnemies) { prevEnemiesRef.current = []; return; }
    const prev = prevEnemiesRef.current;
    const aliveNow = new Set(liveEnemies.map(e => e.uid));

    // 上一帧还在、这一帧没了 → 留残影
    const vanished = prev.filter(e => !aliveNow.has(e.uid));
    prevEnemiesRef.current = liveEnemies;
    if (vanished.length === 0) return;

    const token = Date.now();
    setDyingGhosts(g => [...g, ...vanished.map(enemy => ({ enemy, token }))]);
    const t = setTimeout(() => {
      setDyingGhosts(g => g.filter(x => x.token !== token));
    }, ANIM.enemyDeathFadeMs);
    return () => clearTimeout(t);
  }, [liveEnemies]);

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
    setTimeout(() => {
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
    setTimeout(() => {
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
    if (hpDelta > 0) {
      pushPlayerPopup(`-${hpDelta}`, '#ff4a3a');
    } else if (hpDelta < 0) {
      pushPlayerPopup(`+${-hpDelta} HP`, '#5acc5a');
    }

    // 格挡消耗飘字：仅当 HP 未下降（说明格挡吸收了伤害）时不重复显示
    // 当 block 下降但 HP 不变时，可能是纯格挡消耗效果
    const blockDelta = prevBlockRef.current - curBlock;
    if (blockDelta > 0 && hpDelta <= 0) {
      pushPlayerPopup(`-${blockDelta} 格挡`, '#8a8580');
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
  }, [curHp, curBlock, curBuffs, actingEnemyUid]);

  // ---- 键盘操作 ----
  // 必须声明在 `if (!combat) return null` 之前（React hooks 规则）；
  // 真正是否响应由 enabled 控制。
  const kbEnabled = !!combat && combat.isPlayerTurn && !combat.animating && !combat.cardSelect;
  const overlayOpen = showLog || !!combat?.cardSelect || pileView !== null
    || targetingMode !== 'none' || potionTargetingIndex !== null;

  useKeyboardShortcuts(kbEnabled, {
    onNumber: (n) => {
      if (!combat) return;
      const card = combat.hand[n - 1];
      if (!card) return;
      if (!canPlayCard(card, combat).ok) return;
      const alive = combat.enemies.filter(e => !e.isDead && e.currentHp > 0);
      if (card.target === 'enemy' || card.target === 'random_enemy') {
        if (alive.length === 0) return;
        playCardFromHand(card.uid, alive[0].uid);
        triggerCardEffect(card, alive[0].uid);
      } else {
        playCardFromHand(card.uid, null);
        triggerCardEffect(card, null);
      }
      setSelectedCard(null);
      setTargetingMode('none');
    },
    onEndTurn: () => {
      if (combat && combat.isPlayerTurn && !combat.animating) endPlayerTurn();
    },
    onPotion: (n) => {
      if (!combat) return;
      const potion = player.potions[n - 1];
      if (!potion) return;
        if (potion.effect.targetable === 'enemy' || potion.effect.targetable === 'all_enemies') {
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
      setTargetingMode('none');
      setPotionTargetingIndex(null);
    },
    onKey: (key) => {
      if (key === 'v') setPileView(v => (v === 'draw' ? null : 'draw'));
      else if (key === 'b') setPileView(v => (v === 'discard' ? null : 'discard'));
    },
    captureEscape: overlayOpen,
  });

  if (!combat) return null;

  // 移动端尺寸适配
  // 注意：角色和怪物精灵容器均为正方形 size×size
  const charSize = isMobile ? 90 : 180;
  const enemySize = isMobile ? 75 : 140;
  const cardSmall = isMobile;
  const handHeight = isMobile ? 100 : 200;
  const fanAngle = isMobile ? 3 : 6;
  const fanLift = isMobile ? 0.6 : 1.2;
  const battlefieldPadding = isMobile ? 'px-2 pb-20' : 'px-20 pb-32';

  const hoveredCardData = combat.hand.find(c => c.uid === hoveredCard);

  const handleCardClick = (cardUid: string) => {
    const card = combat.hand.find(c => c.uid === cardUid);
    if (!card) return;
    if (card.cost > combat.energy) return;

    if (selectedCard === cardUid) {
      setSelectedCard(null);
      setTargetingMode('none');
      return;
    }

    if (card.target === 'self' || card.target === 'all_enemies') {
      playCardFromHand(cardUid, null);
      setSelectedCard(null);
      // 触发卡牌使用特效
      triggerCardEffect(card, null);
    } else {
      setSelectedCard(cardUid);
      setTargetingMode('enemy');
    }
  };

  const handleEnemyClick = (enemyUid: string) => {
    // 药水目标选择模式
    if (potionTargetingIndex !== null) {
      const potion = player.potions[potionTargetingIndex];
      if (potion) {
        drinkPotion(potionTargetingIndex, enemyUid);
        SFX.potion();
      }
      setPotionTargetingIndex(null);
      return;
    }
    if (targetingMode === 'enemy' && selectedCard) {
      setAttackingEnemyId(enemyUid);
      const card = combat.hand.find(c => c.uid === selectedCard);
      playCardFromHand(selectedCard, enemyUid);
      setSelectedCard(null);
      setTargetingMode('none');
      setTimeout(() => setAttackingEnemyId(null), ANIM.attackerLunge);
      // 触发卡牌使用特效
      if (card) triggerCardEffect(card, enemyUid);
    }
  };


  // 根据卡牌类型触发对应视觉效果
  const triggerCardEffect = (
    card: {
      type: string;
      effects: {
        damage?: number;
        block?: number;
        hits?: number;
        poison?: number;
        weak?: number;
        vulnerable?: number;
        frail?: number;
        strength?: number;
        dexterity?: number;
        focus?: number;
        draw?: number;
        energyGain?: number;
        heal?: number;
        channelLightning?: number;
        channelFrost?: number;
        channelDark?: number;
        channelPlasma?: number;
        enterStance?: string;
        custom?: string;
        customValue?: number;
      };
    },
    targetEnemyUid: string | null
  ) => {
    const now = Date.now();
    const e = card.effects;

    // 通用出牌音效
    SFX.playCard();

    // 攻击牌或造成伤害 → 刀光斩击 + 伤害飘字 + 音效
    if (card.type === 'attack' || (e.damage ?? 0) > 0) {
      const hits = e.hits ?? 1;
      const dmg = e.damage ?? 0;
      // 攻击音效：多段暴击用重击音
      if (hits >= 3 || dmg >= 15) SFX.heavyAttack();
      else SFX.attack();
      if (targetEnemyUid) {
        setSlashEffects(prev => ({ ...prev, [targetEnemyUid]: now }));
        for (let i = 0; i < hits; i++) {
          setTimeout(() => pushEnemyPopup(targetEnemyUid, `-${dmg}`, '#ff6b4a', hits >= 3), i * ANIM.multiHitPopupGap);
        }
      } else {
        // 全体攻击
        const all: Record<string, number> = {};
        combat.enemies.forEach(en => { all[en.uid] = now; });
        setSlashEffects(all);
        combat.enemies.forEach(en => {
          for (let i = 0; i < hits; i++) {
            setTimeout(() => pushEnemyPopup(en.uid, `-${dmg}`, '#ff6b4a', false), i * ANIM.multiHitPopupGap);
          }
        });
      }
    }

    // 防御/格挡 → 盾牌光环 + 音效
    if ((e.block ?? 0) > 0) {
      setShieldEffect(now);
      pushPlayerPopup(`+${e.block} 格挡`, '#5a9ecf');
      SFX.block();
    }

    // 中毒 → 绿色毒液飘字
    if ((e.poison ?? 0) > 0 && targetEnemyUid) {
      pushEnemyPopup(targetEnemyUid, `中毒 ${e.poison}`, '#5a8a3a');
    }

    // 虚弱/易伤/脆弱 → 状态飘字
    if ((e.weak ?? 0) > 0 && targetEnemyUid) pushEnemyPopup(targetEnemyUid, `虚弱 ${e.weak}`, '#7a5a8a');
    if ((e.vulnerable ?? 0) > 0 && targetEnemyUid) pushEnemyPopup(targetEnemyUid, `易伤 ${e.vulnerable}`, '#a32633');
    if ((e.frail ?? 0) > 0 && targetEnemyUid) pushEnemyPopup(targetEnemyUid, `脆弱 ${e.frail}`, '#8a6a4a');

    // 力量/敏捷/集中 → 玩家身上飘字
    if ((e.strength ?? 0) !== 0) pushPlayerPopup(`${e.strength! > 0 ? '+' : ''}${e.strength} 力量`, '#e84a3a');
    if ((e.dexterity ?? 0) !== 0) pushPlayerPopup(`${e.dexterity! > 0 ? '+' : ''}${e.dexterity} 敏捷`, '#3a8a4a');
    if ((e.focus ?? 0) !== 0) pushPlayerPopup(`${e.focus! > 0 ? '+' : ''}${e.focus} 集中`, '#5a9ecf');

    // 抽牌/能量 → 飘字
    if ((e.draw ?? 0) > 0) pushPlayerPopup(`抽 ${e.draw}`, '#e8e0d4');
    if ((e.energyGain ?? 0) > 0) pushPlayerPopup(`+${e.energyGain} 能量`, '#ffd700');

    // 治疗 → 绿色飘字
    if ((e.heal ?? 0) > 0) pushPlayerPopup(`+${e.heal} HP`, '#5acc5a');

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
    if (!combat.isPlayerTurn) return;
    setSelectedCard(null);
    setTargetingMode('none');
    SFX.cancel();
    endPlayerTurn();
  };

  // 药水丢弃处理
  const handlePotionContextMenu = (e: React.MouseEvent, index: number) => {
    e.preventDefault();
    discardPotion(index);
    SFX.cancel();
  };

  // 移动端长按丢弃
  const handlePotionTouchStart = (index: number) => {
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
    <div className="fixed inset-0 flex flex-col sts-battlefield overflow-hidden">
      {/* 战场背景层 */}
      <BattlefieldBackground />

      {/* 顶栏 HUD */}
      <HudBar
        player={player}
        hp={combat.playerHp}
        maxHp={combat.playerMaxHp}
        gold={player.gold}
      />

      {/* 牌堆计数器（点击查看；抽牌堆牌序需「冰冻之眼」） */}
      <div className="absolute left-2 top-16 z-30 flex flex-col gap-1">
        {([
          ['draw', '抽牌堆'],
          ['discard', '弃牌堆'],
          ['exhaust', '消耗堆'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            className="px-2 py-1 rounded border border-iron bg-ash-lighter text-[11px] text-parchment hover:text-gold transition-colors"
            onClick={() => setPileView(v => (v === key ? null : key))}
          >
            {label} {key === 'draw' ? combat.drawPile.length
              : key === 'discard' ? combat.discardPile.length
              : combat.exhaustPile.length}
          </button>
        ))}
      </div>

      {/* 战场主体 - 角色左侧 / 敌人右侧 */}
      <div className={`flex-1 relative flex items-center justify-between ${battlefieldPadding}`}>
        {/* 左侧：角色区域 */}
        <div className="relative z-10 flex flex-col items-center">
          <CharacterSprite
            name={player.character}
            hp={combat.playerHp}
            maxHp={combat.playerMaxHp}
            block={combat.playerBlock}
            buffs={combat.playerBuffs}
            character={player.character}
            size={charSize}
            shieldEffect={shieldEffect}
            orbs={combat.orbs}
            maxOrbs={combat.maxOrbs}
            focus={combat.focus}
            stance={combat.stance}
            mantra={combat.mantra}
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
        <div className={`relative z-10 flex ${isMobile ? 'gap-4' : 'gap-10'} items-end`}>
          {combat.enemies.map(enemy => (
            <EnemySprite
              key={enemy.uid}
              enemy={enemy}
              onClick={() => handleEnemyClick(enemy.uid)}
              // 生命链接倒下但会复活的暗灵仍留在数组里（isDead=true）——
              // 它已经是「不可选目标」状态，这里别给可攻击高亮
              isTargetable={targetingMode === 'enemy' && !enemy.isDead && enemy.currentHp > 0}
              isHit={attackingEnemyId === enemy.uid}
              isActing={actingEnemyUid === enemy.uid}
              size={enemySize}
              slashEffect={slashEffects[enemy.uid]}
              damagePopups={enemyPopups[enemy.uid] ?? []}
            />
          ))}
          {/* 击败残影：已从 combat.enemies 移除，只为播完淡出动画而短暂保留 */}
          {dyingGhosts.map(({ enemy, token }) => (
            <EnemySprite
              key={`dying-${enemy.uid}-${token}`}
              enemy={enemy}
              size={enemySize}
              isDying
            />
          ))}
        </div>
      </div>

      {/* 敌人回合横幅 */}
      {!combat.isPlayerTurn && (
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 z-40 pointer-events-none">
          <div
            className="enemy-turn-banner px-8 py-3 rounded-lg text-2xl font-bold tracking-widest text-center"
            style={{
              fontFamily: 'var(--font-serif)',
              color: '#ff6b4a',
              background: 'linear-gradient(180deg, rgba(40,10,10,0.85), rgba(20,5,5,0.85))',
              border: '2px solid #a32633',
              boxShadow: '0 0 24px rgba(163, 38, 51, 0.7), inset 0 0 12px rgba(163, 38, 51, 0.3)',
              textShadow: '0 2px 8px rgba(0,0,0,0.8), 0 0 12px rgba(255, 107, 74, 0.6)',
            }}
          >
            ⚔ 敌人回合 ⚔
          </div>
        </div>
      )}

      {/* 玩家受击闪屏 */}
      {playerHitFlash && (
        <div
          className="absolute inset-0 z-30 pointer-events-none"
          style={{
            background: 'radial-gradient(ellipse at center, rgba(163, 38, 51, 0.35) 0%, rgba(163, 38, 51, 0.1) 60%, transparent 100%)',
            animation: 'player-hit-flash 0.4s ease-out',
          }}
        />
      )}

      {/* 卡牌预览（悬停时显示大卡） */}
      {hoveredCardData && (
        <CardPreview card={hoveredCardData} />
      )}

      {/* 左下角：能量球（移动端贴近左下角，避开手牌区），hover 显示说明 */}
      <div className={`absolute ${isMobile ? 'left-2 bottom-2' : 'left-8 bottom-32'} z-20 flex flex-col items-center group`} role="status" aria-label={`当前能量 ${combat.energy}`}>
        <div className="sts-energy-orb">
          <span className="sts-energy-orb-text">{combat.energy}</span>
          <span className="sts-energy-orb-label">能量</span>
        </div>
        {/* 能量球悬浮提示 */}
        <div className="stance-tooltip" style={{ width: 180 }}>
          <div className="stance-tooltip-title" style={{ color: '#5a9ecf' }}>能量</div>
          <div className="stance-tooltip-desc">每回合开始时重置。打出卡牌需要消耗能量。</div>
        </div>
      </div>

      {/* 左下角：回合计数器（能量球上方） */}
      <div className={`absolute ${isMobile ? 'left-2 bottom-20' : 'left-10 bottom-56'} z-20`}>
        <TurnCounter current={combat.turn} />
      </div>

      {/* 右下角：结束回合按钮（移动端贴近右下角，避开手牌区） */}
      <div className={`absolute ${isMobile ? 'right-2 bottom-2' : 'right-12 bottom-40'} z-20`}>
        <button
          onClick={handleEndTurn}
          disabled={!combat.isPlayerTurn}
          aria-label="结束回合"
          className="sts-end-turn-btn disabled:opacity-40 disabled:cursor-not-allowed"
        >
          结束回合
        </button>
        {/* 键盘操作提示（仅桌面端显示，移动端没有实体键盘） */}
        {!isMobile && (
          <div className="sts-key-hints mt-2 text-[10px] leading-relaxed text-parchment-dark/70 text-right select-none">
            <div>数字键 1-9 / 0 出牌</div>
            <div>空格 结束回合 · Q/W/E 药水</div>
            <div>Esc 取消选择</div>
          </div>
        )}
      </div>

      {/* 底部：药水栏 + 手牌 */}
      <div className={`absolute bottom-0 left-0 right-0 z-10 ${isMobile ? 'pb-1' : 'pb-4'}`}>
        {/* 药水栏（移动端隐藏文字只留图标，避免占高度） */}
        {player.potions.length > 0 && (
          <div className={`flex gap-2 ${isMobile ? 'mb-1' : 'mb-3'} justify-center`}>
            {player.potions.map((potion, i) => {
              // 判断药水是否需要选择目标
              const needsTarget = potion?.effect.targetable === 'enemy' || potion?.effect.targetable === 'all_enemies';
              const isTargeting = potionTargetingIndex === i;
              return (
              <button
                key={i}
                onClick={() => {
                  if (needsTarget && combat.enemies.length > 0) {
                    // 需要选目标：进入药水目标选择模式
                    setPotionTargetingIndex(i);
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
                style={isMobile ? { minHeight: 44 } : undefined}
                title={`${potion?.name ?? '空瓶'}${potion?.auto ? '（自动触发，无法手动饮用）' : needsTarget ? '（点击选择目标）' : ''}（右键/长按丢弃）`}
              >
                <PotionIcon size={isMobile ? 18 : 14} color={isTargeting ? '#e8622c' : '#c9a45c'} /> {isMobile ? '' : (potion?.name ?? '空瓶')}
                {isMobile ? <span className="ml-1 text-[8px] text-gray-500">×</span> : <span className="ml-1 text-[9px] text-gray-500">{isTargeting ? '选目标' : '右键丢弃'}</span>}
              </button>
              );
            })}
          </div>
        )}

        {/* 手牌弧形排列（移动端左右留出 56px 给能量球/结束按钮） */}
        <div className="sts-hand-container" role="group" aria-label={`手牌，共 ${combat.hand.length} 张`} style={{ height: handHeight, paddingLeft: isMobile ? 56 : 0, paddingRight: isMobile ? 56 : 0 }}>
          {combat.hand.map((card, index) => {
            const offset = index - midIndex;
            const angle = offset * fanAngle;
            const lift = Math.abs(offset) * fanLift;
            return (
              <div
                key={card.uid}
                className="sts-hand-card"
                style={{
                  transform: `rotate(${angle}deg) translateY(${lift}px)`,
                  zIndex: handSize - Math.abs(offset),
                }}
                onMouseEnter={() => setHoveredCard(card.uid)}
                onMouseLeave={() => setHoveredCard(null)}
              >
                <Card
                  card={card}
                  onClick={() => handleCardClick(card.uid)}
                  disabled={card.cost > combat.energy || !combat.isPlayerTurn}
                  selected={selectedCard === card.uid}
                  small={cardSmall}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* 目标选择提示 */}
      {targetingMode === 'enemy' && (
        <div className="absolute top-24 left-1/2 -translate-x-1/2 z-30 px-6 py-2 rounded-lg border-2 border-ember bg-ash-lighter/95 text-ember font-bold tracking-widest text-sm" style={{ fontFamily: 'var(--font-serif)', boxShadow: '0 0 20px rgba(232, 98, 44, 0.6)' }}>
          选择目标
        </div>
      )}

      {/* 药水目标选择提示 */}
      {potionTargetingIndex !== null && (
        <div className="absolute top-24 left-1/2 -translate-x-1/2 z-30 px-6 py-2 rounded-lg border-2 border-green-500 bg-ash-lighter/95 text-green-400 font-bold tracking-widest text-sm" style={{ fontFamily: 'var(--font-serif)', boxShadow: '0 0 20px rgba(58, 138, 74, 0.6)' }}>
          {player.potions[potionTargetingIndex]?.name} — 选择目标（点击敌人）
        </div>
      )}

      {/* 战斗日志切换按钮 */}
      <button
        onClick={() => setShowLog(!showLog)}
        className={`absolute z-30 rounded-lg border border-gold/50 bg-ash-lighter/90 text-parchment hover:bg-ash-lighter transition-all ${isMobile ? 'top-14 right-2 px-2 py-1 text-[10px]' : 'top-20 right-4 px-3 py-1.5 text-xs'}`}
        style={isMobile ? { minHeight: 36 } : undefined}
        aria-label="切换战斗日志"
      >
        📋 日志
      </button>

      {/* 战斗日志面板 */}
      {showLog && (
        <div
          className={`absolute z-30 rounded-lg border border-gold/40 bg-black/85 backdrop-blur overflow-y-auto ${isMobile ? 'top-24 right-2 w-64 max-h-60' : 'top-32 right-4 w-80 max-h-96'}`}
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
      <CardSelectOverlay />

      {/* 药水三选一 */}
      <PotionChoiceOverlay />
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

function BattlefieldBackground() {
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {/* 远景墙壁 - 石窟氛围 */}
      <div className="absolute inset-0" style={{
        background: 'linear-gradient(180deg, #0a0805 0%, #1a1410 30%, #2a1f18 60%, #1a1410 100%)',
      }} />

      {/* 地面 - 暖色石板 */}
      <div className="absolute bottom-0 left-0 right-0 h-2/5" style={{
        background: 'linear-gradient(180deg, transparent 0%, #1a1208 30%, #2a1f10 100%)',
      }} />

      {/* 远景石柱 - 左 */}
      <div className="absolute left-[8%] top-0 bottom-0 w-24 opacity-30" style={{
        background: 'linear-gradient(180deg, #0a0805 0%, #2a2018 40%, #1a1408 100%)',
        boxShadow: 'inset -8px 0 16px rgba(0,0,0,0.6), inset 8px 0 16px rgba(0,0,0,0.4)',
      }} />
      {/* 远景石柱 - 右 */}
      <div className="absolute right-[8%] top-0 bottom-0 w-24 opacity-30" style={{
        background: 'linear-gradient(180deg, #0a0805 0%, #2a2018 40%, #1a1408 100%)',
        boxShadow: 'inset -8px 0 16px rgba(0,0,0,0.4), inset 8px 0 16px rgba(0,0,0,0.6)',
      }} />

      {/* 火把光效 - 左 */}
      <div className="absolute left-[12%] top-[20%] w-24 h-24 opacity-70">
        <div className="absolute inset-0 rounded-full bg-ember/20 blur-2xl" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-ember/40 blur-lg" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-8 rounded-full" style={{
          background: 'linear-gradient(180deg, #ffd890 0%, #e8622c 60%, transparent 100%)',
          filter: 'blur(2px)',
          animation: 'ember-float 2s infinite alternate',
        }} />
      </div>
      {/* 火把光效 - 右 */}
      <div className="absolute right-[12%] top-[20%] w-24 h-24 opacity-70">
        <div className="absolute inset-0 rounded-full bg-ember/20 blur-2xl" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-ember/40 blur-lg" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-8 rounded-full" style={{
          background: 'linear-gradient(180deg, #ffd890 0%, #e8622c 60%, transparent 100%)',
          filter: 'blur(2px)',
          animation: 'ember-float 2.3s infinite alternate',
        }} />
      </div>

      {/* 环境光晕 */}
      <div className="absolute inset-0" style={{
        background: 'radial-gradient(ellipse at 30% 40%, rgba(200, 150, 80, 0.08) 0%, transparent 50%), radial-gradient(ellipse at 70% 60%, rgba(150, 80, 200, 0.05) 0%, transparent 50%)',
      }} />

      {/* 暗角 - 强烈 */}
      <div className="absolute inset-0" style={{
        background: 'radial-gradient(ellipse at center, transparent 30%, rgba(0, 0, 0, 0.7) 100%)',
      }} />

      {/* 飘落火星粒子 */}
      <div className="absolute inset-0">
        {[...Array(12)].map((_, i) => (
          <div
            key={i}
            className="absolute w-1 h-1 bg-ember/70 rounded-full"
            style={{
              left: `${5 + i * 8}%`,
              top: `${15 + (i % 4) * 20}%`,
              animation: `ember-float ${3 + (i % 3)}s infinite`,
              animationDelay: `${i * 0.4}s`,
              boxShadow: '0 0 4px rgba(232, 98, 44, 0.8)',
            }}
          />
        ))}
      </div>

      {/* 地面雾气 */}
      <div className="absolute bottom-0 left-0 right-0 h-32 opacity-40" style={{
        background: 'linear-gradient(180deg, transparent 0%, rgba(100, 80, 60, 0.2) 50%, rgba(80, 60, 40, 0.3) 100%)',
      }} />
    </div>
  );
}
