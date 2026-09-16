// 顶栏 HUD 组件
import type { PlayerState, CharacterId } from '../types';
import { HeartIcon, CoinIcon } from './Icons';
import { useIsMobile } from '../hooks/useIsMobile';

interface HudBarProps {
  player: PlayerState;
  hp: number;
  maxHp: number;
  gold: number;
}

const characterColor: Record<CharacterId, string> = {
  ironclad: '#a32633',
  silent: '#1d6f42',
  defect: '#5b6fb8',
  watcher: '#6b3a8a',
};

export function HudBar({ player, hp, maxHp, gold }: HudBarProps) {
  const charColor = characterColor[player.character];
  const isMobile = useIsMobile();

  return (
    <div className={`hud-bar relative z-20 flex items-center justify-between ${isMobile ? 'px-2 py-1' : 'px-4 py-2'}`}>
      {/* 左侧：角色状态 */}
      <div className={`flex items-center ${isMobile ? 'gap-3' : 'gap-6'}`}>
        {/* 角色头像 + 血量 */}
        <div className="flex items-center gap-2">
          <div
            className={`${isMobile ? 'w-8 h-8' : 'w-10 h-10'} rounded-full border-2 flex items-center justify-center`}
            style={{
              borderColor: charColor,
              background: `radial-gradient(circle at 40% 35%, ${charColor}33, transparent)`,
            }}
          >
            <svg width={isMobile ? 16 : 20} height={isMobile ? 16 : 20} viewBox="0 0 24 24" fill="none" stroke={charColor} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="5" r="2.5" />
              <path d="M6 21C6 17 8 14 12 14C16 14 18 17 18 21" />
            </svg>
          </div>

          {/* 血量 */}
          <div className="flex items-center gap-1.5">
            <HeartIcon size={isMobile ? 16 : 20} color="#a32633" />
            <div className="flex flex-col">
              <div className={`${isMobile ? 'text-sm' : 'text-lg'} font-bold text-parchment`} style={{ fontFamily: 'var(--font-serif)' }}>
                {hp}/{maxHp}
              </div>
            </div>
          </div>
        </div>

        {/* 金币 */}
        <div className="flex items-center gap-1.5">
          <CoinIcon size={isMobile ? 16 : 20} color="#c9a45c" />
          <div className={`${isMobile ? 'text-sm' : 'text-lg'} font-bold text-gold`} style={{ fontFamily: 'var(--font-serif)' }}>
            {gold}
          </div>
        </div>

        {/* 资源槽位/背包图标已移除（原为空占位符，易误导玩家） */}
      </div>

      {/* 右侧：遗物数量（移动端隐藏，避免与音效按钮重叠） */}
      <div className="flex items-center gap-3 pr-10">
        {!isMobile && (
          <div className="flex items-center gap-1.5">
            <span className="text-lg">🏺</span>
            <div className={`${isMobile ? 'text-sm' : 'text-lg'} font-bold text-parchment`} style={{ fontFamily: 'var(--font-serif)' }}>
              {player.relics.length}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
