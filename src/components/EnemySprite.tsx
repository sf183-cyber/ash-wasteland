// 敌人站位组件 - 杀戮尖塔原版风格
// 布局：顶部意图图标 + 立绘（大尺寸） + 下方血条 + buff 图标条
import { useEffect, useState } from 'react';
import { ANIM } from '../constants/anim';
import type { EnemyInstance, BuffId, IntentType } from '../types';
import { PixelEnemy } from './PixelEnemy';
import { BuffTooltip } from './BuffTooltip';
import { getBuffInfo } from '../data/buffInfo';
import { SwordIcon, ShieldIcon, ArrowUpIcon, ArrowDownIcon, FlameIcon, SkullIcon, QuestionIcon } from './Icons';
import { useIsMobile } from '../hooks/useIsMobile';

// 获取 buff 简称（图标上显示的单字）
function getBuffLabel(id: BuffId): string {
  const info = getBuffInfo(id);
  return info.name.charAt(0);
}

// 获取 buff 颜色
function getBuffColor(id: BuffId): string {
  return getBuffInfo(id).isDebuff ? '#a32633' : '#3a8a4a';
}

interface EnemySpriteProps {
  enemy: EnemyInstance;
  onClick?: () => void;
  isTargetable?: boolean;
  isHit?: boolean;
  isActing?: boolean;
  size?: number;
  slashEffect?: number; // 刀光特效触发时间戳，变化即触发
  damagePopups?: { id: number; text: string; color: string; crit: boolean }[]; // 伤害/状态飘字
  /** 击败残影：只渲染立绘并播放淡出消散，不显示意图/血条/名称/buff */
  isDying?: boolean;
}

export function EnemySprite({ enemy, onClick, isTargetable, isHit, isActing, size = 140, slashEffect, damagePopups = [], isDying }: EnemySpriteProps) {
  const isMobile = useIsMobile();
  const hpPercent = Math.max(0, (enemy.currentHp / enemy.maxHp) * 100);
  const isLowHp = hpPercent < 30;

  // 从意图中提取伤害值
  const intentDamage = enemy.intent.damage ?? 0;
  const intentColor = getIntentColor(enemy.intent.type);

  // 刀光特效触发控制
  const [showSlash, setShowSlash] = useState(false);
  useEffect(() => {
    if (slashEffect && slashEffect > 0) {
      setShowSlash(true);
      const t = setTimeout(() => setShowSlash(false), ANIM.enemySlashMs);
      return () => clearTimeout(t);
    }
  }, [slashEffect]);

  // 残影：只留立绘 + 消散动画，其余战斗 UI（意图/血条/名称/buff）一律不渲染
  if (isDying) {
    return (
      <div className="relative flex flex-col items-center pointer-events-none" aria-hidden>
        <div className="relative enemy-dying">
          <PixelEnemy type={enemy.def.id} size={size} />
          {/* 脚下升起的余烬 */}
          {[0, 1, 2].map(i => (
            <div
              key={i}
              className="absolute rounded-full enemy-dying-embers"
              style={{
                left: `${30 + i * 20}%`,
                bottom: '8%',
                width: `${5 - i}px`,
                height: `${5 - i}px`,
                backgroundColor: i === 1 ? '#ffd890' : '#e8622c',
                boxShadow: '0 0 6px #ffb060',
                animationDelay: `${i * 0.08}s`,
              }}
            />
          ))}
        </div>
        {/* 占位：保持与存活敌人一致的高度，避免残影消失时布局跳动 */}
        <div className="sts-hp-bar" style={{ marginTop: 8, visibility: 'hidden' }}>
          <div className="sts-hp-fill" style={{ width: '100%' }} />
          <div className="sts-hp-text">{enemy.currentHp} / {enemy.maxHp}</div>
        </div>
        <div className="mt-1 text-xs whitespace-nowrap" style={{ visibility: 'hidden' }}>
          <span>{enemy.def.name}</span>
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={onClick}
      className={`
        flex flex-col items-center cursor-pointer transition-all duration-200 relative
        ${isTargetable ? 'hover:scale-105' : ''}
      `}
      // 倒下的暗灵（生命链接待复活）仍留在敌人列表里，画成灰暗的「残骸」以区别于活着的敌人
      style={enemy.isDead ? { opacity: 0.45, filter: 'grayscale(0.75)' } : undefined}
    >
      {/* 意图图标 - 顶部，hover 显示效果说明 */}
      <div className="mb-2 relative group">
        <div
          className="sts-intent-badge"
          style={{
            borderColor: intentColor,
            background: `${intentColor}33`,
          }}
        >
          <IntentIcon intent={enemy.intent} />
          {/* 伤害数值 */}
          {intentDamage > 0 && (
            <div className="sts-intent-damage">
              {intentDamage}
            </div>
          )}
        </div>
        {/* 意图悬浮提示 */}
        <div className="stance-tooltip" style={{ width: 200 }}>
          <div className="stance-tooltip-title" style={{ color: intentColor }}>
            {enemy.intent.type === 'attack' && '攻击'}
            {enemy.intent.type === 'attack_defend' && '攻击+防御'}
            {enemy.intent.type === 'attack_buff' && '攻击+增益'}
            {enemy.intent.type === 'attack_debuff' && '攻击+减益'}
            {enemy.intent.type === 'defend' && '防御'}
            {enemy.intent.type === 'defend_buff' && '防御+增益'}
            {enemy.intent.type === 'defend_debuff' && '防御+减益'}
            {enemy.intent.type === 'buff' && '增益'}
            {enemy.intent.type === 'debuff' && '减益'}
            {enemy.intent.type === 'unknown' && '未知'}
            {enemy.intent.type === 'sleep' && '沉睡'}
            {enemy.intent.type === 'stun' && '眩晕'}
            {enemy.intent.type === 'escape' && '逃跑'}
          </div>
          <div className="stance-tooltip-desc">{enemy.intent.description}</div>
        </div>
      </div>

      {/* 敌人立绘 */}
      <div
        className={`relative ${isTargetable ? 'ring-4 ring-ember/70 rounded-lg' : ''} ${isActing ? 'enemy-acting' : ''}`}
        style={{
          marginBottom: -10,
          transform: isActing ? 'translateY(-8px) scale(1.08)' : 'none',
          transition: 'transform 0.2s ease-out',
          animation: showSlash ? 'enemy-hit-shake 0.45s ease-out' : undefined,
        }}
      >
        <PixelEnemy
          type={enemy.def.id}
          size={size}
          isHit={isHit}
        />

        {/* 刀光斩击特效 */}
        {showSlash && (
          <>
            {/* 主刀光 - 对角光弧 */}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                animation: 'slash-sweep 0.45s ease-out forwards',
              }}
            >
              <svg
                className="absolute inset-0"
                width={size}
                height={size}
                viewBox="0 0 100 100"
                style={{ overflow: 'visible' }}
              >
                <defs>
                  <linearGradient id={`slash-grad-${enemy.uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
                    <stop offset="50%" stopColor="#ffe6a8" stopOpacity="1" />
                    <stop offset="100%" stopColor="#e8622c" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path
                  d="M 10,90 Q 50,40 90,10"
                  stroke={`url(#slash-grad-${enemy.uid})`}
                  strokeWidth="5"
                  fill="none"
                  strokeLinecap="round"
                  style={{ filter: 'drop-shadow(0 0 4px #fff)' }}
                />
                <path
                  d="M 15,85 Q 50,45 85,15"
                  stroke="#ffffff"
                  strokeWidth="2"
                  fill="none"
                  strokeLinecap="round"
                  opacity="0.9"
                />
              </svg>
            </div>
            {/* 火花粒子 */}
            {[...Array(6)].map((_, i) => (
              <div
                key={i}
                className="absolute rounded-full pointer-events-none"
                style={{
                  left: '50%',
                  top: '50%',
                  width: '4px',
                  height: '4px',
                  backgroundColor: i % 2 === 0 ? '#ffd890' : '#fff',
                  boxShadow: '0 0 6px #ffd890',
                  animation: `ember-float ${0.4 + i * 0.05}s ease-out forwards`,
                  animationDelay: `${i * 0.02}s`,
                  transform: `rotate(${i * 60}deg) translateY(-${20 + i * 4}px)`,
                }}
              />
            ))}
          </>
        )}

        {/* 格挡盾牌 - 立绘右下角 */}
        {enemy.block > 0 && (
          <div
            className="absolute"
            style={{ right: -16, bottom: 32 }}
          >
            <div className="sts-block-shield">
              <span>{enemy.block}</span>
            </div>
          </div>
        )}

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

      {/* 意图描述 */}
      {enemy.intent.description && !isMobile && (
        <div className="text-[10px] text-parchment-dark mt-0.5 max-w-[140px] text-center leading-tight">
          {enemy.intent.description}
        </div>
      )}

      {/* buff/debuff 图标条 - 所有状态都用 BuffTooltip 显示 */}
      {enemy.buffs.length > 0 && (
        <div className="flex gap-1.5 mt-2 justify-center flex-wrap max-w-[160px]">
          {enemy.buffs.map(buff => (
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

function IntentIcon({ intent }: { intent: { type: IntentType } }) {
  const color = getIntentColor(intent.type);
  switch (intent.type) {
    case 'attack':
    case 'attack_defend':
    case 'attack_buff':
    case 'attack_debuff':
    case 'debuff_attack':
    case 'buff_attack':
      return <SwordIcon size={20} color={color} />;
    case 'defend':
    case 'defend_buff':
    case 'defend_debuff':
      return <ShieldIcon size={20} color={color} />;
    case 'buff':
      return <ArrowUpIcon size={20} color={color} />;
    case 'debuff':
      return <ArrowDownIcon size={20} color={color} />;
    case 'sleep':
      return <SkullIcon size={20} color={color} />;
    case 'stun':
      return <QuestionIcon size={20} color={color} />;
    case 'escape':
      return <ArrowDownIcon size={20} color={color} />;
    case 'unknown':
      return <QuestionIcon size={20} color={color} />;
    default:
      return <FlameIcon size={20} color={color} />;
  }
}

function getIntentColor(type: IntentType): string {
  switch (type) {
    case 'attack':
    case 'attack_defend':
    case 'attack_buff':
    case 'attack_debuff':
    case 'debuff_attack':
    case 'buff_attack':
      return '#a32633';
    case 'defend':
    case 'defend_buff':
    case 'defend_debuff':
      return '#3a6ea5';
    case 'buff':
      return '#c9a45c';
    case 'debuff':
      return '#7a5a8a';
    case 'sleep':
      return '#5a5a5a';
    case 'stun':
      return '#e8e0d4';
    case 'escape':
      return '#5a8a4a';
    case 'unknown':
      return '#b8ad9e';
    default:
      return '#e8e0d4';
  }
}
