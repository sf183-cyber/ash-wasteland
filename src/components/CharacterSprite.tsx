// 角色站位组件 - 杀戮尖塔原版风格
// 布局：立绘（大尺寸） + 下方血条 + 左侧格挡盾牌 + 下方 buff 图标
// 缺陷机器人：立绘旁显示能量球槽位（最多 maxOrbs 个）
// 观者：立绘周围显示姿态光环 + 下方诵经计数器
import { useLayoutEffect, useRef } from 'react';
import { ANIM, HERO_POSES, HERO_RELEASE, lungeFrames, type BattleCue } from '../constants/anim';
import type { CharacterId, BuffStack, Orb, StanceId } from '../types';
import { getCharacter } from '../data/characters';
import { PixelCharacter } from './PixelCharacter';
import type { CombatGlyphName } from './CombatGlyph';
import { BattleImpact, BattleSwing, type AttackImpact } from './BattleEffects';
import { prefersReducedBattleMotion } from '../utils/combatMotion';
import { CombatBlockBadge, CombatStatusBadge, CombatStatusRail } from './CombatStatus';
import type { StatusTone } from '../data/combatStatus';

interface CharacterSpriteProps {
  name: CharacterId;
  hp: number;
  maxHp: number;
  block: number;
  buffs: BuffStack[];
  character: CharacterId;
  size?: number;
  motion?: BattleCue;
  impact?: AttackImpact;
  // 缺陷机器人能量球系统
  orbs?: Orb[];
  maxOrbs?: number;
  // 观者姿态系统
  stance?: StanceId;
  mantra?: number;
}

const orbVisual = {
  lightning: { name: '闪电球', glyph: 'lightning', tone: 'boon' },
  frost: { name: '冰霜球', glyph: 'frost', tone: 'guard' },
  dark: { name: '暗影球', glyph: 'crescent', tone: 'omen' },
  plasma: { name: '等离子球', glyph: 'sun', tone: 'arcane' },
} satisfies Record<Orb['type'], { name: string; glyph: CombatGlyphName; tone: StatusTone }>;

const stanceTable = {
  calm: { name: '平静', color: '#77abc5', ring: '#a6d4ec', tone: 'guard', glyph: 'scale', desc: '进入平静姿态时获得 2 点能量。' },
  wrath: { name: '怒火', color: '#db7357', ring: '#fba97c', tone: 'hazard', glyph: 'flame', desc: '造成和受到的攻击伤害均翻倍。' },
  divinity: { name: '神格', color: '#dbb151', ring: '#ffe4a2', tone: 'boon', glyph: 'sun', desc: '进入时获得 3 点能量和 3 点集中。攻击伤害变为三倍。' },
} satisfies Partial<Record<StanceId, { name: string; color: string; ring: string; tone: StatusTone; glyph: CombatGlyphName; desc: string }>>;

export function CharacterSprite({
  name,
  hp,
  maxHp,
  block,
  buffs,
  character,
  size = 160,
  motion,
  impact,
  orbs = [],
  maxOrbs = 0,
  stance = 'none',
  mantra = 0,
}: CharacterSpriteProps) {
  const hpPercent = Math.max(0, (hp / maxHp) * 100);
  const isLowHp = hpPercent < 30;
  const charDef = getCharacter(name);
  const displayName = charDef.name;
  const actorRef = useRef<HTMLDivElement>(null);
  const caster = character === 'watcher' || character === 'defect';
  const guard = character === 'ironclad' && (motion?.kind === 'guard' || motion?.kind === 'parry');
  const casting = caster && (motion?.style === 'projectile' || motion?.style === 'wave' || motion?.style === 'magic');
  const action = motion?.approach ? (motion.form === 'strike' ? 'unarmed' : 'swing') : casting ? 'cast' : guard ? 'parry' : undefined;
  useLayoutEffect(() => {
    if (!motion || prefersReducedBattleMotion()) return;
    const approach = motion.approach;
    const duration = approach ? ANIM.meleeActionMs : ANIM.heroActionMs;
    const ranged = motion.style === 'projectile' || motion.style === 'wave';
    const frames = approach ? lungeFrames(approach, ANIM.meleeContactMs / duration)
      : ranged ? HERO_RELEASE : HERO_POSES[motion.kind];
    const animation = actorRef.current?.animate(frames, { duration });
    return () => animation?.cancel();
  }, [motion]);

  const stanceVisual = stance === 'none' || stance === 'empty' ? undefined : stanceTable[stance];
  const showOrbs = character === 'defect' && maxOrbs > 0;
  const showStance = character === 'watcher';

  return (
    <div className="flex flex-col items-center relative">
      {/* 角色立绘 + 能量球容器（水平布局） */}
      <div className="flex items-center gap-2 relative" style={{ marginBottom: -8 }}>
        {/* 立绘本体 */}
        <div className="relative ash-hero-visual" data-motion={motion?.kind} data-style={motion?.style} data-form={motion?.form}>
          <div ref={actorRef} className="ash-hero-actor">
            <div className="ash-hero-frames" key={motion?.token} data-action={action}>
              <PixelCharacter type={character} size={size} />
              {caster
                ? <><PixelCharacter type={character} size={size} frame="charge" /><PixelCharacter type={character} size={size} frame="release" /></>
                : <><PixelCharacter type={character} size={size} frame="windup" /><PixelCharacter type={character} size={size} frame="follow-through" /></>}
              {character === 'ironclad' && <PixelCharacter type={character} size={size} frame="parry" />}
              {motion?.approach && <>
                <i className="ash-lunge-trail" data-tone={motion.tone} aria-hidden="true" />
                <BattleSwing form={motion.form} tone={motion.tone} />
              </>}
            </div>
          </div>
          {motion?.style && !motion.approach && <i key={motion.token} className="ash-hero-motion-fx" data-motion={motion.kind} data-style={motion.style} data-tone={motion.tone} aria-hidden="true" />}
          {impact && <BattleImpact key={impact.token} impact={impact} direction={-1} />}

          {/* 姿态光环 - 立绘周围的彩色光晕（观者） */}
          {showStance && stanceVisual && (
            <div
              className="absolute inset-0 pointer-events-none rounded-full"
              style={{
                boxShadow: `0 0 ${size * 0.25}px ${stanceVisual.ring}, inset 0 0 ${size * 0.15}px ${stanceVisual.color}`,
                border: `2px solid ${stanceVisual.ring}`,
                animation: stance === 'divinity'
                  ? 'stance-divinity-pulse 1.5s ease-in-out infinite'
                  : 'stance-aura-glow 2s ease-in-out infinite',
                opacity: 0.85,
              }}
            />
          )}

        {block > 0 && <div className="ash-art-block" data-side="player"><CombatBlockBadge value={block} /></div>}
      </div>

      {showOrbs && (
        <div className="ash-orb-rail" data-crowded={maxOrbs > 4 || undefined} role="group" aria-label="能量球槽位">
          {Array.from({ length: maxOrbs }, (_, index) => {
            const orb = orbs[index];
            if (!orb) return <span key={'empty-' + index} className="ash-orb-empty" aria-label="空槽位" />;
            const visual = orbVisual[orb.type];
            const passiveDescription = {
              lightning: '回合结束时造成伤害；引发会造成额外伤害。',
              frost: '被动与引发都提供格挡。',
              dark: '回合结束时积累伤害，引发时释放已存的伤害。',
              plasma: '被动和引发提供额外能量。',
            }[orb.type];
            return (
              <CombatStatusBadge key={orb.uid} statusId={'orb-' + orb.type} kind="orb" glyph={visual.glyph}
                label={visual.name} description={passiveDescription} category="能量球" tone={visual.tone}
                value={orb.type === 'frost' || orb.type === 'plasma' ? orb.passiveAmount : orb.evokeAmount}
                detail={<><span>被动 <strong>{orb.passiveAmount}</strong></span><span>引发 <strong>{orb.evokeAmount}</strong></span></>} />
            );
          })}
        </div>
      )}
      </div>

      {/* 血条 - 立绘下方（原版风格） */}
      <div className={`sts-hp-bar ${isLowHp ? 'low-hp' : ''}`} style={{ marginTop: 8 }}>
        <div
          className="sts-hp-fill"
          style={{ width: `${hpPercent}%` }}
        />
        <div className="sts-hp-text">
          {hp} / {maxHp}
        </div>
      </div>

      {/* 角色名 */}
      <div
        className="mt-1 text-sm font-bold tracking-wider"
        style={{
          fontFamily: 'var(--font-serif)',
          color: '#e8e0d4',
          textShadow: '0 1px 2px rgba(0, 0, 0, 0.8)',
        }}
      >
        {displayName}
      </div>

      {showStance && (stanceVisual || mantra > 0) && (
        <div className="ash-status-rail ash-stance-rail" role="group" aria-label="姿态和诵经">
          {stanceVisual && <CombatStatusBadge statusId={'stance-' + stance} kind="stance" label={stanceVisual.name}
            description={stanceVisual.desc} category="姿态" tone={stanceVisual.tone} glyph={stanceVisual.glyph} showLabel />}
          {mantra > 0 && <CombatStatusBadge statusId="mantra-meter" kind="stance" label="诵经" description="累积到 10 时进入神格姿态。"
            category="姿态" tone="arcane" glyph="sun" value={mantra + '/10'} />}
        </div>
      )}
      <CombatStatusRail buffs={buffs} label="角色状态" />
    </div>
  );
}
