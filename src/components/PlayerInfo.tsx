// 玩家信息组件 - 左侧显示
import type { PlayerState, CharacterId } from '../types';
import { HealthBar } from './HealthBar';
import { ShieldIcon, SwordIcon } from './Icons';

interface PlayerInfoProps {
  player: PlayerState;
  hp: number;
  maxHp: number;
  block: number;
  strength: number;
  vulnerable: number;
  weak: number;
  energy: number;
  maxEnergy: number;
}

const characterColor: Record<CharacterId, string> = {
  ironclad: '#a32633',
  silent: '#1d6f42',
  defect: '#5b6fb8',
  watcher: '#6b3a8a',
};

const characterName: Record<CharacterId, string> = {
  ironclad: '铁甲战士',
  silent: '静默猎手',
  defect: '缺陷机器人',
  watcher: '观者',
};

export function PlayerInfo({
  player,
  hp,
  maxHp,
  block,
  strength,
  vulnerable,
  weak,
  energy,
  maxEnergy,
}: PlayerInfoProps) {
  const charColor = characterColor[player.character] ?? '#a32633';
  const charName = characterName[player.character] ?? '血誓者';

  return (
    <div className="flex items-center gap-4">
      {/* 能量球 */}
      <div className="energy-orb w-12 h-12 flex items-center justify-center">
        <div className="text-center">
          <div className="text-sm font-bold text-white" style={{ textShadow: '0 1px 2px rgba(0,0,0,0.5)' }}>
            {energy}/{maxEnergy}
          </div>
        </div>
      </div>

      {/* 玩家头像 */}
      <div
        className="w-14 h-14 rounded-full border-2 flex items-center justify-center"
        style={{
          borderColor: charColor,
          background: `radial-gradient(circle at 40% 35%, ${charColor}33, transparent)`,
        }}
      >
        {player.character === 'ironclad' ? (
          <SwordIcon size={24} color={charColor} />
        ) : (
          <NecroIcon size={24} color={charColor} />
        )}
      </div>

      {/* 玩家信息 */}
      <div className="flex flex-col gap-1">
        {/* 名称 */}
        <div className="text-sm font-bold text-parchment" style={{ fontFamily: 'var(--font-serif)' }}>
          {charName}
        </div>

        {/* 血条 */}
        <div className="w-48">
          <HealthBar current={hp} max={maxHp} height="h-4" />
        </div>

        {/* 状态效果 */}
        <div className="flex items-center gap-2 text-xs">
          {block > 0 && (
            <div className="flex items-center gap-1 text-mana">
              <ShieldIcon size={12} color="#3a6ea5" />
              <span>{block}</span>
            </div>
          )}
          {strength > 0 && (
            <div className="flex items-center gap-1 text-blood">
              <SwordIcon size={12} color="#a32633" />
              <span>+{strength}</span>
            </div>
          )}
          {vulnerable > 0 && (
            <div className="text-gold">易{vulnerable}</div>
          )}
          {weak > 0 && (
            <div className="text-parchment-dark">虚{weak}</div>
          )}
        </div>
      </div>
    </div>
  );
}

function NecroIcon({ size = 24, color }: { size?: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="5" r="3" />
      <path d="M7 10L12 8L17 10" />
      <path d="M5 21C5 17 8 14 12 14C16 14 19 17 19 21" />
      <circle cx="10.5" cy="4.5" r="1" fill={color} stroke="none" />
      <circle cx="13.5" cy="4.5" r="1" fill={color} stroke="none" />
    </svg>
  );
}
