// 敌人站位组件 - 杀戮尖塔原版风格
// 布局：顶部意图图标 + 立绘（大尺寸） + 下方血条 + buff 图标条
import { useLayoutEffect, useRef } from 'react';
import { ANIM, ENEMY_ATTACK_POSE, ENEMY_IMPACT_POSE, HERO_POSES, lungeFrames, type BattleCue } from '../constants/anim';
import type { EnemyInstance, IntentType } from '../types';
import { PixelEnemy } from './PixelEnemy';
import { CombatBlockBadge, CombatStatusBadge, CombatStatusRail } from './CombatStatus';
import type { CombatGlyphName } from './CombatGlyph';
import type { StatusTone } from '../data/combatStatus';
import { useIsMobile } from '../hooks/useIsMobile';
import { BattleImpact, type AttackImpact } from './BattleEffects';
import { prefersReducedBattleMotion } from '../utils/combatMotion';

const intentLabels: Record<IntentType, string> = {
  attack: '攻击', attack_defend: '攻击与防御', attack_buff: '攻击与增益', attack_debuff: '攻击与减益',
  buff_attack: '增益与攻击', debuff_attack: '减益与攻击',
  defend: '防御', defend_buff: '防御与增益', defend_debuff: '防御与减益',
  buff: '增益', debuff: '减益', unknown: '未知', sleep: '沉睡', stun: '眩晕', escape: '逃跑', summon: '召唤',
};

interface EnemySpriteProps {
  enemy: EnemyInstance;
  onClick?: () => void;
  isTargetable?: boolean;
  motion?: BattleCue;
  size?: number;
  impact?: AttackImpact;
  damagePopups?: { id: number; text: string; color: string; crit: boolean }[]; // 伤害/状态飘字
  projection?: { damage: number; blocked: number; lethal: boolean };
  attackIntent?: { damage: number; hits: number };
  /** 击败残影：只渲染立绘并播放淡出消散，不显示意图/血条/名称/buff */
  isDying?: boolean;
}

export function EnemySprite({ enemy, onClick, isTargetable, motion, size = 140, impact, damagePopups = [], projection, attackIntent, isDying }: EnemySpriteProps) {
  const isMobile = useIsMobile();
  const hpPercent = Math.max(0, (enemy.currentHp / enemy.maxHp) * 100);
  const isLowHp = hpPercent < 30;

  // 从意图中提取伤害值
  const intentValue = attackIntent ? String(attackIntent.damage) + (attackIntent.hits > 1 ? '×' + attackIntent.hits : '') : null;
  const intentLabel = intentLabels[enemy.intent.type];
  const visual = getIntentBadge(enemy.intent.type);
  const actorRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!motion || isDying || prefersReducedBattleMotion()) return;
    const duration = ANIM.enemyActionLeadMs + 200;
    const frames = motion.approach ? lungeFrames(motion.approach, ANIM.enemyActionLeadMs / duration)
      : motion.style === 'melee' ? ENEMY_ATTACK_POSE : HERO_POSES[motion.style === 'projectile' ? 'cast' : motion.kind];
    const anim = actorRef.current?.animate(frames, { duration });
    return () => anim?.cancel();
  }, [motion, isDying]);

  useLayoutEffect(() => {
    if (!impact || isDying || prefersReducedBattleMotion()) return;
    const recoil = actorRef.current?.animate(impact.blocked ? HERO_POSES.parry : ENEMY_IMPACT_POSE, { duration: ANIM.enemySlashMs });
    return () => recoil?.cancel();
  }, [impact, isDying]);

  return (
    <div
      onClick={onClick}
      className={`
        ash-combat-enemy flex flex-col items-center transition-all duration-200 relative
        ${isTargetable ? 'is-targetable' : ''}
      `}
      data-dying={isDying || undefined}
      data-rushing={!!motion?.approach || undefined}
      aria-hidden={isDying || undefined}
      // 倒下的暗灵（生命链接待复活）仍留在敌人列表里，画成灰暗的「残骸」以区别于活着的敌人
      style={enemy.isDead ? { opacity: 0.45, filter: 'grayscale(0.75)' } : undefined}
    >
      <div className="ash-enemy-intent">
        <CombatStatusBadge statusId={'intent-' + enemy.intent.type} kind="intent" category="敌人意图" label={intentLabel}
          tone={visual.tone} glyph={visual.glyph} secondary={visual.secondary}
          value={intentValue ?? enemy.intent.block} showLabel={intentValue === null && enemy.intent.block === undefined}
          description={intentValue ? '按当前状态，攻击会造成 ' + intentValue + ' 点伤害（格挡前）。' : enemy.intent.description}
          detail={intentValue && enemy.intent.block ? <span>同时获得 <strong>{enemy.intent.block}</strong> 格挡</span> : undefined}
        />
      </div>

      {/* 敌人立绘 */}
      <div
        className="ash-enemy-art relative"
        data-enemy-uid={enemy.uid}
        data-acting={motion?.style === 'projectile' ? 'attack' : motion?.kind}
        data-action-style={motion?.style}
        style={{ marginBottom: -10 }}
      >
        <div ref={actorRef} className={'ash-enemy-actor' + (isDying ? ' enemy-dying' : '')}>
          <PixelEnemy type={enemy.def.id} size={size} />
          {motion?.approach && <i className="ash-lunge-trail" data-tone={motion.tone} data-direction="-1" key={motion.token} aria-hidden="true" />}
        </div>
        {motion && !motion.approach && <i className="ash-hero-motion-fx" key={motion.token} data-motion={motion.kind} data-style={motion.style} data-tone={motion.tone} aria-hidden="true" />}
        {impact && <BattleImpact key={impact.token} impact={impact} />}
        {isDying && <i className="ash-death-ash enemy-dying-embers" aria-hidden="true" />}

        {isTargetable && <button type="button" className="ash-enemy-select" aria-label={'选择目标 ' + enemy.def.name}
          onClick={event => { event.stopPropagation(); onClick?.(); }} />}
        {enemy.block > 0 && <div className="ash-art-block" data-side="enemy"><CombatBlockBadge value={enemy.block} enemy /></div>}

        {/* 伤害/状态飘字层 - 立绘上方飘出 */}
        <div className="absolute inset-0 pointer-events-none overflow-visible">
          {damagePopups.map(p => (
            <div
              key={p.id}
              className={`sts-damage-popup ${p.crit ? 'crit' : ''}`}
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

      {/* 血条 - 立绘下方 */}
      <div className={`sts-hp-bar ${isLowHp ? 'low-hp' : ''}`} style={{ marginTop: 8 }}>
        <div
          className="sts-hp-fill"
          style={{ width: `${hpPercent}%` }}
        />
        {!!projection?.damage && (
          <div className="ash-hp-forecast" style={{ left: (enemy.currentHp - projection.damage) / enemy.maxHp * 100 + '%', width: projection.damage / enemy.maxHp * 100 + '%' }} />
        )}
        <div className="sts-hp-text">
          {enemy.currentHp} / {enemy.maxHp}
        </div>
      </div>

      {/* 敌人名称 */}
      <div
        className="mt-1 text-xs font-bold tracking-wide flex items-center gap-1 whitespace-nowrap"
        style={{
          fontFamily: 'var(--font-serif)',
          color: enemy.def.isBoss ? '#e8622c' : enemy.def.isElite ? '#c9a45c' : '#e8e0d4',
          textShadow: '0 1px 2px rgba(0, 0, 0, 0.8)',
          maxWidth: isMobile ? 100 : 140,
        }}
        title={enemy.def.name}
      >
        {enemy.def.isBoss && <span>♛</span>}
        {enemy.def.isElite && !enemy.def.isBoss && <span>★</span>}
        <span className="truncate">{enemy.def.name}</span>
      </div>

      {projection && (
        <div className="ash-target-forecast" aria-label="预计直击伤害">
          <span>{projection.lethal ? '可击倒' : '伤害 ' + projection.damage}</span>
          {projection.blocked > 0 && <span>格挡 {projection.blocked}</span>}
        </div>
      )}

      <CombatStatusRail buffs={enemy.buffs} label={enemy.def.name + '状态'} />
    </div>
  );
}

function getIntentBadge(type: IntentType): { glyph: CombatGlyphName; tone: StatusTone; secondary?: CombatGlyphName } {
  const secondary = type.includes('debuff') ? 'drain' : type.includes('buff') ? 'might' : type.includes('defend') ? 'shield' : undefined;
  if (type.includes('attack')) return { glyph: 'blade', tone: 'hazard', secondary };
  if (type.startsWith('defend')) return { glyph: 'shield', tone: 'guard', secondary: type === 'defend' ? undefined : secondary };
  if (type === 'buff') return { glyph: 'might', tone: 'boon' };
  if (type === 'debuff') return { glyph: 'drain', tone: 'hazard' };
  if (type === 'sleep') return { glyph: 'sleep', tone: 'neutral' };
  if (type === 'stun') return { glyph: 'burst', tone: 'neutral' };
  if (type === 'escape') return { glyph: 'exit', tone: 'neutral' };
  if (type === 'summon') return { glyph: 'pin', tone: 'omen' };
  return { glyph: 'question', tone: 'neutral' };
}
