// 遗物查看器 - 模态面板显示玩家持有的所有遗物
import type { RelicInstance, RelicRarity } from '../types';
import { useIsMobile } from '../hooks/useIsMobile';

interface RelicViewerProps {
  relics: RelicInstance[];
  onClose: () => void;
}

const rarityColors: Record<RelicRarity, string> = {
  starter: '#6a6560',
  common: '#8a8580',
  uncommon: '#3a6ea5',
  rare: '#c9a45c',
  boss: '#a32633',
  shop: '#1d6f42',
  special: '#6b3a8a',
};

const rarityLabels: Record<RelicRarity, string> = {
  starter: '初始',
  common: '普通',
  uncommon: '罕见',
  rare: '稀有',
  boss: 'Boss',
  shop: '商店',
  special: '特殊',
};

const triggerLabels: Record<string, string> = {
  passive: '被动',
  combat_start: '战斗开始',
  combat_end: '战斗结束',
  turn_start: '回合开始',
  turn_end: '回合结束',
  on_play_card: '打出卡牌',
  on_attack: '攻击时',
  on_take_damage: '受击时',
  on_kill: '击杀时',
  on_heal: '治疗时',
  on_enter_shop: '进入商店',
  on_enter_rest: '进入篝火',
  on_card_exhausted: '卡牌消耗',
  on_card_drawn: '抽牌时',
  on_potion_used: '使用药水',
  on_boss_victory: 'Boss胜利',
  on_elite_victory: '精英胜利',
  on_room_victory: '房间胜利',
  at_battle_start: '战斗开始',
  manual_use: '主动使用',
};

export function RelicViewer({ relics, onClose }: RelicViewerProps) {
  const isMobile = useIsMobile();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'rgba(0, 0, 0, 0.75)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        className="relative flex flex-col"
        style={{
          width: 'min(700px, 96vw)',
          height: 'min(600px, 94vh)',
          background: 'linear-gradient(180deg, #1c1916 0%, #151210 100%)',
          border: '2px solid #c9a45c',
          borderRadius: 12,
          boxShadow: '0 0 40px rgba(201, 164, 92, 0.4), 0 16px 48px rgba(0, 0, 0, 0.8)',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* 顶部标题栏 */}
        <div
          className={`flex items-center justify-between border-b-2 ${isMobile ? 'px-3 py-2' : 'px-6 py-4'}`}
          style={{ borderColor: '#3a342d', background: 'linear-gradient(180deg, #2a2520 0%, #1c1916 100%)' }}
        >
          <div className="flex items-center gap-3">
            <span className={isMobile ? 'text-lg' : 'text-2xl'}>{'\u{1F3FA}'}</span>
            <div>
              <h2
                className={`${isMobile ? 'text-base' : 'text-xl'} font-bold tracking-widest`}
                style={{ fontFamily: 'var(--font-serif)', color: '#e8e0d4', textShadow: '0 2px 4px rgba(0,0,0,0.8)' }}
              >
                遗物收藏
              </h2>
              <div className="text-xs text-parchment-dark mt-0.5">共 {relics.length} 件遗物</div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-full border-2 flex items-center justify-center transition-all hover:scale-110"
            style={{
              width: isMobile ? 44 : 36,
              height: isMobile ? 44 : 36,
              borderColor: '#c9a45c',
              background: 'radial-gradient(circle at 35% 30%, #e8622c 0%, #b84a1e 70%)',
              color: '#fff',
              fontSize: isMobile ? 20 : 18,
              fontWeight: 700,
              boxShadow: '0 0 12px rgba(232, 98, 44, 0.5)',
            }}
            aria-label="关闭"
          >
            ✕
          </button>
        </div>

        {/* 遗物列表 */}
        <div className={`flex-1 overflow-y-auto ${isMobile ? 'px-3 py-2' : 'px-6 py-4'}`}>
          {relics.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-gray-500">
              <span className="text-4xl mb-2">{'\u{1F3FA}'}</span>
              <span className="text-sm">尚无遗物</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2">
              {relics.map((relic, i) => (
                <RelicRow key={`${relic.id}-${i}`} relic={relic} />
              ))}
            </div>
          )}
        </div>

        {/* 底部信息 */}
        <div
          className="px-6 py-2 border-t text-center text-xs text-parchment-dark"
          style={{ borderColor: '#3a342d', background: 'rgba(42, 37, 32, 0.4)' }}
        >
          点击空白处或右上角 ✕ 关闭
        </div>
      </div>
    </div>
  );
}

function RelicRow({ relic }: { relic: RelicInstance }) {
  const rarityColor = rarityColors[relic.rarity] || '#4a4540';
  const isDisabled = !relic.enabled;

  return (
    <div
      className="flex items-start gap-3 px-3 py-2.5 rounded transition-all hover:translate-x-1"
      style={{
        background: 'linear-gradient(90deg, rgba(42, 37, 32, 0.8) 0%, rgba(28, 25, 22, 0.6) 100%)',
        border: `1px solid ${rarityColor}55`,
        borderLeft: `4px solid ${rarityColor}`,
        opacity: isDisabled ? 0.5 : 1,
      }}
    >
      {/* 遗物图标 */}
      <div
        className="flex-shrink-0 flex items-center justify-center rounded-full"
        style={{
          width: 40,
          height: 40,
          background: `radial-gradient(circle at 35% 30%, ${rarityColor}40, ${rarityColor}15)`,
          border: `2px solid ${rarityColor}`,
          boxShadow: `0 0 8px ${rarityColor}40`,
        }}
      >
        <span style={{ fontSize: 18 }}>{'\u{1F3FA}'}</span>
      </div>

      {/* 遗物信息 */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span
            className="text-sm font-bold"
            style={{
              fontFamily: 'var(--font-serif)',
              color: '#e8e0d4',
              textShadow: '0 1px 2px rgba(0,0,0,0.6)',
            }}
          >
            {relic.name}
          </span>
          {relic.counter > 0 && (
            <span
              className="text-[10px] font-bold px-1.5 py-0.5 rounded"
              style={{ background: '#c9a45c22', border: '1px solid #c9a45c55', color: '#c9a45c' }}
            >
              计数 {relic.counter}
            </span>
          )}
          {isDisabled && (
            <span className="text-[10px] text-gray-500">(已禁用)</span>
          )}
        </div>
        <div className="flex items-center gap-2 mb-1">
          <span
            className="text-[10px] font-bold px-1.5 py-0.5 rounded"
            style={{ background: `${rarityColor}22`, border: `1px solid ${rarityColor}55`, color: rarityColor }}
          >
            {rarityLabels[relic.rarity] || relic.rarity}
          </span>
          <span className="text-[10px] text-gray-500">
            {triggerLabels[relic.trigger] || relic.trigger}
          </span>
        </div>
        <div className="text-xs text-parchment-dark" style={{ lineHeight: 1.4 }}>
          {relic.description}
        </div>
        {relic.flavor && (
          <div className="text-[10px] text-gray-600 italic mt-1" style={{ lineHeight: 1.3 }}>
            "{relic.flavor}"
          </div>
        )}
      </div>
    </div>
  );
}
