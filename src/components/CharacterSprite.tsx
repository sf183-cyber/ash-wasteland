// 角色站位组件 - 杀戮尖塔原版风格
// 布局：立绘（大尺寸） + 下方血条 + 左侧格挡盾牌 + 下方 buff 图标
// 缺陷机器人：立绘旁显示能量球槽位（最多 maxOrbs 个）
// 观者：立绘周围显示姿态光环 + 下方诵经计数器
import { useEffect, useState } from 'react';
import { ANIM } from '../constants/anim';
import type { CharacterId, BuffId, BuffStack, Orb, StanceId } from '../types';
import { getCharacter } from '../data/characters';
import { getBuffInfo } from '../data/buffInfo';
import { PixelCharacter } from './PixelCharacter';
import { BuffTooltip } from './BuffTooltip';
import { useIsMobile } from '../hooks/useIsMobile';

// 获取 buff 简称（图标上显示的单字）
function getBuffLabel(id: BuffId): string {
  return getBuffInfo(id).name.charAt(0);
}

// 获取 buff 颜色
function getBuffColor(id: BuffId): string {
  return getBuffInfo(id).isDebuff ? '#a32633' : '#3a8a4a';
}

interface CharacterSpriteProps {
  name: CharacterId;
  hp: number;
  maxHp: number;
  block: number;
  buffs: BuffStack[];
  character: CharacterId;
  isAttacking?: boolean;
  size?: number;
  shieldEffect?: number; // 盾牌加持特效触发时间戳
  // 缺陷机器人能量球系统
  orbs?: Orb[];
  maxOrbs?: number;
  focus?: number;
  // 观者姿态系统
  stance?: StanceId;
  mantra?: number;
}

// 能量球图标与配色
function getOrbVisual(type: Orb['type']): { icon: string; color: string; glow: string } {
  switch (type) {
    case 'lightning': return { icon: '⚡', color: '#fce46a', glow: '#ffeb3b' };
    case 'frost':     return { icon: '❄', color: '#a8d8ff', glow: '#5a9ecf' };
    case 'dark':      return { icon: '◉', color: '#c980ff', glow: '#7a3aff' };
    case 'plasma':    return { icon: '✦', color: '#ffc8e8', glow: '#ff5ab8' };
  }
}

// 姿态配色、名称与效果描述
function getStanceVisual(stance: StanceId): { name: string; color: string; ring: string; desc: string } | null {
  switch (stance) {
    case 'calm':     return { name: '平静', color: '#5a9ecf', ring: '#a8d8ff', desc: '退出姿态时获得 2 能量。' };
    case 'wrath':    return { name: '怒火', color: '#e84a3a', ring: '#ff6b4a', desc: '造成和受到的攻击伤害翻倍。' };
    case 'divinity': return { name: '神格', color: '#ffd700', ring: '#fff4a8', desc: '攻击伤害 3 倍。进入时获得 3 能量和 3 集中。' };
    case 'empty':    return null;
    default:         return null; // none
  }
}

export function CharacterSprite({
  name,
  hp,
  maxHp,
  block,
  buffs,
  character,
  isAttacking,
  size = 160,
  shieldEffect,
  orbs = [],
  maxOrbs = 0,
  focus = 0,
  stance = 'none',
  mantra = 0,
}: CharacterSpriteProps) {
  const isMobile = useIsMobile();
  const hpPercent = Math.max(0, (hp / maxHp) * 100);
  const isLowHp = hpPercent < 30;
  const charDef = getCharacter(name);
  const displayName = charDef.name;

  // 盾牌光环触发控制
  const [showShield, setShowShield] = useState(false);
  useEffect(() => {
    if (shieldEffect && shieldEffect > 0) {
      setShowShield(true);
      const t = setTimeout(() => setShowShield(false), ANIM.playerShieldMs);
      return () => clearTimeout(t);
    }
  }, [shieldEffect]);

  const stanceVisual = getStanceVisual(stance);
  const showOrbs = character === 'defect' && maxOrbs > 0;
  const showStance = character === 'watcher';
  const showMantra = character === 'watcher';

  return (
    <div className="flex flex-col items-center relative">
      {/* 角色立绘 + 能量球容器（水平布局） */}
      <div className="flex items-center gap-2 relative" style={{ marginBottom: -8 }}>
        {/* 立绘本体 */}
        <div className="relative">
          <PixelCharacter
            type={character}
            size={size}
            isAttacking={isAttacking}
          />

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

          {/* 盾牌加持光环特效 */}
        {showShield && (
          <>
            {/* 主体光环 - 脉动圆环 */}
            <div
              className="absolute inset-0 pointer-events-none flex items-center justify-center"
              style={{
                animation: 'shield-aura 0.7s ease-out forwards',
              }}
            >
              <svg
                width={size * 1.4}
                height={size * 1.4}
                viewBox="0 0 100 100"
                style={{ overflow: 'visible' }}
              >
                <defs>
                  <radialGradient id={`shield-aura-grad-${character}`} cx="50%" cy="50%" r="50%">
                    <stop offset="60%" stopColor="#3a6ea5" stopOpacity="0" />
                    <stop offset="85%" stopColor="#5a9ecf" stopOpacity="0.6" />
                    <stop offset="100%" stopColor="#5a9ecf" stopOpacity="0" />
                  </radialGradient>
                </defs>
                <circle
                  cx="50"
                  cy="50"
                  r="45"
                  fill={`url(#shield-aura-grad-${character})`}
                />
                {/* 双层圆环 */}
                <circle
                  cx="50"
                  cy="50"
                  r="42"
                  stroke="#5a9ecf"
                  strokeWidth="2"
                  fill="none"
                  opacity="0.8"
                  style={{ filter: 'drop-shadow(0 0 4px #5a9ecf)' }}
                />
                <circle
                  cx="50"
                  cy="50"
                  r="38"
                  stroke="#a8c8e8"
                  strokeWidth="1"
                  fill="none"
                  opacity="0.6"
                />
              </svg>
            </div>
            {/* 旋转盾牌虚影 */}
            <div
              className="absolute inset-0 pointer-events-none flex items-center justify-center"
              style={{
                animation: 'shield-ring 0.7s ease-out forwards',
              }}
            >
              <div
                style={{
                  width: size * 0.9,
                  height: size * 0.9,
                  border: '3px solid #5a9ecf',
                  borderRadius: '50%',
                  borderStyle: 'dashed',
                  boxShadow: '0 0 12px rgba(90, 158, 207, 0.8), inset 0 0 12px rgba(90, 158, 207, 0.4)',
                }}
              />
            </div>
            {/* 盾牌图标闪现 - 中央 */}
            <div
              className="absolute pointer-events-none flex items-center justify-center"
              style={{
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                animation: 'shield-aura 0.7s ease-out forwards',
              }}
            >
              <span
                style={{
                  fontSize: size * 0.4,
                  color: '#a8c8e8',
                  textShadow: '0 0 8px #5a9ecf, 0 0 16px #fff',
                  opacity: 0.9,
                }}
              >
                🛡
              </span>
            </div>
          </>
        )}

        {/* 格挡盾牌 - 立绘左下角，hover 显示说明 */}
        {block > 0 && (
          <div
            className="absolute group"
            style={{ left: -16, bottom: 32 }}
          >
            <div className="sts-block-shield">
              <span>{block}</span>
            </div>
            {/* 格挡悬浮提示 */}
            <div className="stance-tooltip" style={{ width: 180 }}>
              <div className="stance-tooltip-title" style={{ color: '#5a9ecf' }}>格挡 {block}</div>
              <div className="stance-tooltip-desc">抵挡敌人攻击伤害。每回合开始时清除（壁垒除外）。</div>
            </div>
          </div>
        )}
      </div>

      {/* 能量球槽位 - 立绘右侧（缺陷机器人） */}
      {showOrbs && (
        <div className="flex flex-col gap-1 items-center" style={{ marginLeft: 4 }}>
          {/* 集中值徽章，hover 显示说明 */}
          {focus !== 0 && (
            <div
              className="sts-focus-badge group relative"
              style={{ marginBottom: 2 }}
            >
              <span className="text-[9px] opacity-80">集中</span>
              <span className="font-bold">{focus}</span>
              {/* 集中悬浮提示 */}
              <div className="stance-tooltip" style={{ width: 180 }}>
                <div className="stance-tooltip-title" style={{ color: '#5a9ecf' }}>集中 +{focus}</div>
                <div className="stance-tooltip-desc">每点集中使能量球的被动和引发效果 +1。</div>
              </div>
            </div>
          )}
          {/* 槽位列表（从上到下，最上方是最老的球） */}
          <div className="flex flex-col gap-1">
            {Array.from({ length: maxOrbs }).map((_, i) => {
              const orb = orbs[i];
              if (orb) {
                const v = getOrbVisual(orb.type);
                return (
                  <div
                    key={orb.uid}
                    className="sts-orb-slot sts-orb-filled"
                    style={{
                      borderColor: v.color,
                      boxShadow: `0 0 8px ${v.glow}, inset 0 0 6px ${v.glow}`,
                    }}
                    title={`${orb.type === 'lightning' ? '闪电' : orb.type === 'frost' ? '冰霜' : orb.type === 'dark' ? '暗影' : '等离子'}：被动 ${orb.passiveAmount} / 引发 ${orb.evokeAmount}`}
                  >
                    <span style={{ color: v.color, textShadow: `0 0 4px ${v.glow}` }}>
                      {v.icon}
                    </span>
                    {/* 被动/引发数值小标 */}
                    <span className="sts-orb-amount">
                      {orb.type === 'lightning' ? orb.evokeAmount : orb.passiveAmount}
                    </span>
                  </div>
                );
              }
              // 空槽位
              return (
                <div key={`empty-${i}`} className="sts-orb-slot sts-orb-empty" />
              );
            })}
          </div>
        </div>
      )}
      </div>

      {/* 姿态徽章 - 立绘下方（观者），hover 显示效果说明 */}
      {showStance && stanceVisual && (
        <div
          className="sts-stance-badge group relative"
          style={{
            color: stanceVisual.color,
            borderColor: stanceVisual.color,
            background: `${stanceVisual.color}22`,
            textShadow: `0 0 6px ${stanceVisual.ring}`,
          }}
        >
          {stanceVisual.name}
          {/* 悬浮提示 */}
          <div className="stance-tooltip">
            <div className="stance-tooltip-title" style={{ color: stanceVisual.color }}>
              {stanceVisual.name}
            </div>
            <div className="stance-tooltip-desc">{stanceVisual.desc}</div>
          </div>
        </div>
      )}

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

      {/* 诵经计数器 - 角色名下方（观者），hover 显示说明 */}
      {showMantra && mantra > 0 && (
        <div className="mt-1 flex items-center gap-1 group relative">
          <span className="text-[10px] text-gold" style={{ textShadow: '0 0 4px #ffd700' }}>☸</span>
          <div className="sts-mantra-bar">
            <div
              className="sts-mantra-fill"
              style={{ width: `${Math.min(100, (mantra / 10) * 100)}%` }}
            />
            <span className="sts-mantra-text">{mantra}/10</span>
          </div>
          {/* 诵经悬浮提示 */}
          <div className="stance-tooltip" style={{ width: 180 }}>
            <div className="stance-tooltip-title" style={{ color: '#ffd700' }}>诵经 {mantra}/10</div>
            <div className="stance-tooltip-desc">累积到 10 时进入神格姿态（攻击伤害 3 倍）。</div>
          </div>
        </div>
      )}

      {/* 状态效果图标条 - 所有状态都用 BuffTooltip 显示 */}
      {buffs.length > 0 && (
        <div className="flex gap-1.5 mt-2 justify-center flex-wrap" style={{ maxWidth: isMobile ? 130 : 180 }}>
          {buffs.map(buff => (
            <BuffTooltip
              key={buff.id}
              buffId={buff.id}
              amount={buff.amount}
              label={getBuffLabel(buff.id)}
              color={getBuffColor(buff.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
