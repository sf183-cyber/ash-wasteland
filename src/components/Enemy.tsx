// 敌人组件 - 按照杀戮尖塔2的实际布局重构
import type { EnemyInstance, BuffId } from '../types';
import { SwordIcon, ShieldIcon, ArrowUpIcon, ArrowDownIcon, SkullIcon } from './Icons';

interface EnemyProps {
  enemy: EnemyInstance;
  onClick?: () => void;
  isTargetable?: boolean;
}

// 从 BuffStack[] 读取指定 buff 的层数
function readBuff(buffs: { id: BuffId; amount: number }[], id: BuffId): number {
  return buffs.find(b => b.id === id)?.amount ?? 0;
}

export function Enemy({ enemy, onClick, isTargetable }: EnemyProps) {
  const hpPercent = Math.max(0, (enemy.currentHp / enemy.maxHp) * 100);
  const isLowHp = hpPercent < 30;
  const enemyColor = enemy.def.color;
  const strength = readBuff(enemy.buffs, 'strength');
  const vulnerable = readBuff(enemy.buffs, 'vulnerable');
  const weak = readBuff(enemy.buffs, 'weak');
  const poison = readBuff(enemy.buffs, 'poison');

  return (
    <div
      onClick={onClick}
      className={`
        relative flex flex-col items-center p-4 rounded-lg border-2 transition-all duration-200
        ${isTargetable ? 'border-ember hover:scale-105 cursor-pointer' : 'border-iron'}
        ${isTargetable ? 'shadow-lg shadow-ember/30' : ''}
      `}
      style={{
        background: 'linear-gradient(180deg, #1c1916, #12100d)',
        minWidth: '140px',
        boxShadow: isTargetable ? '0 0 20px rgba(232, 98, 44, 0.4)' : '0 4px 12px rgba(0,0,0,0.4)',
      }}
    >
      {/* 敌人头像 */}
      <div
        className="w-20 h-20 rounded-full border-2 flex items-center justify-center mb-3"
        style={{
          borderColor: enemyColor,
          background: `radial-gradient(circle at 40% 35%, ${enemyColor}33, ${enemyColor}11)`,
          boxShadow: `inset 0 -4px 8px rgba(0,0,0,0.4), 0 0 8px ${enemyColor}33`,
        }}
      >
        <SkullIcon size={32} color={enemyColor} />
      </div>

      {/* 名称 */}
      <div className="text-sm font-bold text-parchment text-center mb-2" style={{ fontFamily: 'var(--font-serif)' }}>
        {enemy.def.name}
        {enemy.def.isElite && <span className="text-gold ml-1">★</span>}
        {enemy.def.isBoss && <span className="ml-1">♛</span>}
      </div>

      {/* 意图图标 - 杀戮尖塔2的核心UI */}
      <div
        className="flex items-center gap-2 px-3 py-2 rounded border mb-2 w-full justify-center"
        style={{ background: 'rgba(0,0,0,0.3)', borderColor: '#3a342d' }}
      >
        <IntentIcon intent={enemy.intent} />
        <span className="text-xs text-parchment font-semibold">{enemy.intent.description}</span>
      </div>

      {/* 血条 */}
      <div className="w-full hp-bar-bg h-3 mb-1">
        <div
          className="hp-bar-fill h-full"
          style={{
            width: `${hpPercent}%`,
            animation: isLowHp ? 'pulse-red 1.5s infinite' : 'none',
          }}
        />
      </div>
      <div className="text-xs text-parchment-dark mb-2">
        {enemy.currentHp} / {enemy.maxHp}
      </div>

      {/* 格挡 */}
      {enemy.block > 0 && (
        <div className="text-xs text-mana flex items-center gap-1 mb-1">
          <ShieldIcon size={14} color="#3a6ea5" /> {enemy.block}
        </div>
      )}

      {/* 状态效果 */}
      <div className="flex gap-1 flex-wrap justify-center">
        {strength > 0 && <StatusBadge label={`+${strength}力`} color="#a32633" />}
        {vulnerable > 0 && <StatusBadge label={`易${vulnerable}`} color="#c9a45c" />}
        {weak > 0 && <StatusBadge label={`虚${weak}`} color="#7a5a8a" />}
        {poison > 0 && <StatusBadge label={`毒${poison}`} color="#5a8a4a" />}
      </div>
    </div>
  );
}

function IntentIcon({ intent }: { intent: { type: string } }) {
  const colors: Record<string, string> = {
    attack: '#a32633',
    defend: '#3a6ea5',
    buff: '#c9a45c',
    debuff: '#7a5a8a',
  };
  const color = colors[intent.type] || '#e8e0d4';

  switch (intent.type) {
    case 'attack': return <SwordIcon size={18} color={color} />;
    case 'defend': return <ShieldIcon size={18} color={color} />;
    case 'buff': return <ArrowUpIcon size={18} color={color} />;
    case 'debuff': return <ArrowDownIcon size={18} color={color} />;
    default: return null;
  }
}

function StatusBadge({ label, color }: { label: string; color: string }) {
  return (
    <span
      className="text-[10px] px-1.5 py-0.5 rounded-full border"
      style={{ borderColor: `${color}66`, color, background: `${color}15` }}
    >
      {label}
    </span>
  );
}
