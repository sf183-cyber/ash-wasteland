// 牌组查看器 - 杀戮尖塔原版风格模态面板
// 显示牌组统计 + 按类型分组的卡牌列表
import { useState, useMemo } from 'react';
import type { CardInstance, CardType } from '../types';
import { useIsMobile } from '../hooks/useIsMobile';

interface DeckViewerProps {
  deck: CardInstance[];
  onClose: () => void;
}

const typeLabels: Record<CardType, string> = {
  attack: '攻击',
  skill: '技能',
  power: '能力',
  status: '状态',
  curse: '诅咒',
};

const typeColors: Record<CardType, string> = {
  attack: '#a32633',
  skill: '#1d6f42',
  power: '#6b3a8a',
  status: '#5a5a5a',
  curse: '#3a2a4a',
};

const rarityBorder: Record<string, string> = {
  basic: '#4a4540',
  common: '#6a6560',
  uncommon: '#3a6ea5',
  rare: '#c9a45c',
  special: '#7a5a8a',
};

type SortKey = 'type' | 'cost' | 'rarity' | 'name';

export function DeckViewer({ deck, onClose }: DeckViewerProps) {
  const isMobile = useIsMobile();
  const [sortKey, setSortKey] = useState<SortKey>('type');

  // 统计信息
  const stats = useMemo(() => {
    const byType: Record<string, number> = {};
    let totalCost = 0;
    let costCount = 0;
    for (const c of deck) {
      byType[c.type] = (byType[c.type] || 0) + 1;
      if (c.cost >= 0) {
        totalCost += c.cost;
        costCount += 1;
      }
    }
    return {
      total: deck.length,
      byType,
      avgCost: costCount > 0 ? (totalCost / costCount).toFixed(1) : '0',
    };
  }, [deck]);

  // 排序后的卡牌列表
  const sortedDeck = useMemo(() => {
    const arr = [...deck];
    switch (sortKey) {
      case 'type':
        return arr.sort((a, b) => {
          const order: CardType[] = ['attack', 'skill', 'power', 'status', 'curse'];
          const d = order.indexOf(a.type) - order.indexOf(b.type);
          if (d !== 0) return d;
          return a.cost - b.cost;
        });
      case 'cost':
        return arr.sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name));
      case 'rarity':
        return arr.sort((a, b) => {
          const order = ['rare', 'uncommon', 'common', 'basic', 'special'];
          const d = order.indexOf(a.rarity) - order.indexOf(b.rarity);
          if (d !== 0) return d;
          return a.cost - b.cost;
        });
      case 'name':
        return arr.sort((a, b) => a.name.localeCompare(b.name));
    }
  }, [deck, sortKey]);

  // 分组（按类型分组时使用）
  const grouped = useMemo(() => {
    if (sortKey !== 'type') return null;
    const groups: Record<string, CardInstance[]> = {};
    for (const c of sortedDeck) {
      if (!groups[c.type]) groups[c.type] = [];
      groups[c.type].push(c);
    }
    return groups;
  }, [sortedDeck, sortKey]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'rgba(0, 0, 0, 0.75)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        className="relative flex flex-col"
        style={{
          width: 'min(900px, 96vw)',
          height: 'min(680px, 94vh)',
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
            <span className={isMobile ? 'text-lg' : 'text-2xl'}>📜</span>
            <div>
              <h2
                className={`${isMobile ? 'text-base' : 'text-xl'} font-bold tracking-widest`}
                style={{ fontFamily: 'var(--font-serif)', color: '#e8e0d4', textShadow: '0 2px 4px rgba(0,0,0,0.8)' }}
              >
                我的牌组
              </h2>
              <div className="text-xs text-parchment-dark mt-0.5">共 {stats.total} 张卡牌</div>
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

        {/* 统计信息条 */}
        <div
          className={`flex items-center border-b ${isMobile ? 'gap-2 px-3 py-1.5 flex-wrap' : 'gap-6 px-6 py-3'}`}
          style={{ borderColor: '#3a342d', background: 'rgba(42, 37, 32, 0.4)' }}
        >
          <StatChip label="总卡数" value={stats.total} color="#e8e0d4" compact={isMobile} />
          <StatChip label="攻击" value={stats.byType.attack || 0} color="#a32633" compact={isMobile} />
          <StatChip label="技能" value={stats.byType.skill || 0} color="#1d6f42" compact={isMobile} />
          <StatChip label="能力" value={stats.byType.power || 0} color="#6b3a8a" compact={isMobile} />
          {stats.byType.curse > 0 && <StatChip label="诅咒" value={stats.byType.curse} color="#3a2a4a" compact={isMobile} />}
          {stats.byType.status > 0 && <StatChip label="状态" value={stats.byType.status} color="#5a5a5a" compact={isMobile} />}
          {!isMobile && <div className="flex-1" />}
          <StatChip label="均费" value={stats.avgCost} color="#c9a45c" compact={isMobile} />
        </div>

        {/* 排序选择器 */}
        <div className={`flex items-center gap-2 border-b ${isMobile ? 'px-3 py-1.5' : 'px-6 py-2'}`} style={{ borderColor: '#3a342d' }}>
          <span className="text-xs text-parchment-dark mr-2">排序：</span>
          {(['type', 'cost', 'rarity', 'name'] as SortKey[]).map(k => (
            <button
              key={k}
              onClick={() => setSortKey(k)}
              className="rounded text-xs font-bold transition-all"
              style={{
                padding: isMobile ? '6px 10px' : '4px 12px',
                minHeight: isMobile ? 36 : undefined,
                background: sortKey === k ? 'linear-gradient(180deg, #e8622c 0%, #b84a1e 100%)' : 'rgba(42, 37, 32, 0.6)',
                color: sortKey === k ? '#fff' : '#b8ad9e',
                border: `1px solid ${sortKey === k ? '#c9a45c' : '#4a4540'}`,
                boxShadow: sortKey === k ? '0 0 8px rgba(232, 98, 44, 0.5)' : 'none',
              }}
            >
              {sortLabel(k)}
            </button>
          ))}
        </div>

        {/* 卡牌列表区域 */}
        <div className={`flex-1 overflow-y-auto ${isMobile ? 'px-3 py-2' : 'px-6 py-4'}`}>
          {grouped ? (
            // 按类型分组显示
            <div className="space-y-5">
              {(['attack', 'skill', 'power', 'status', 'curse'] as CardType[]).map(t => {
                const cards = grouped[t];
                if (!cards || cards.length === 0) return null;
                return (
                  <div key={t}>
                    <div className="flex items-center gap-2 mb-2">
                      <div
                        className="w-3 h-3 rounded-full"
                        style={{ background: typeColors[t], boxShadow: `0 0 8px ${typeColors[t]}` }}
                      />
                      <h3
                        className="text-sm font-bold tracking-wider"
                        style={{ fontFamily: 'var(--font-serif)', color: typeColors[t] }}
                      >
                        {typeLabels[t]} ({cards.length})
                      </h3>
                      <div className="flex-1 h-px" style={{ background: `linear-gradient(90deg, ${typeColors[t]}66, transparent)` }} />
                    </div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {cards.map(card => (
                        <DeckCardRow key={card.uid} card={card} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            // 平铺列表
            <div className="grid grid-cols-1 gap-1.5">
              {sortedDeck.map(card => (
                <DeckCardRow key={card.uid} card={card} />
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

// 统计小芯片
function StatChip({ label, value, color, compact = false }: { label: string; value: number | string; color: string; compact?: boolean }) {
  return (
    <div
      className={`flex items-center gap-1.5 rounded ${compact ? 'px-2 py-0.5' : 'px-3 py-1'}`}
      style={{ background: `${color}22`, border: `1px solid ${color}55` }}
    >
      <span className={compact ? 'text-[10px]' : 'text-xs'} style={{ color: '#b8ad9e' }}>{label}</span>
      <span
        className={`${compact ? 'text-xs' : 'text-sm'} font-bold`}
        style={{ color, fontFamily: 'var(--font-serif)' }}
      >
        {value}
      </span>
    </div>
  );
}

// 牌组中的单行卡牌
function DeckCardRow({ card }: { card: CardInstance }) {
  const typeColor = typeColors[card.type] || '#4a4540';
  const borderColor = rarityBorder[card.rarity] || '#4a4540';
  const isUpgraded = card.upgraded;

  return (
    <div
      className="flex items-center gap-3 px-3 py-2 rounded transition-all hover:translate-x-1"
      style={{
        background: 'linear-gradient(90deg, rgba(42, 37, 32, 0.8) 0%, rgba(28, 25, 22, 0.6) 100%)',
        border: `1px solid ${borderColor}55`,
        borderLeft: `4px solid ${typeColor}`,
      }}
    >
      {/* 费用宝石 */}
      <div
        className="flex-shrink-0 flex items-center justify-center"
        style={{
          width: 28,
          height: 32,
          clipPath: 'polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)',
          background: card.cost === -1
            ? 'radial-gradient(circle at 35% 35%, #e8622c, #b84a1e)'
            : 'radial-gradient(circle at 35% 35%, #5a9ecf, #2a4a6a)',
          boxShadow: '0 2px 4px rgba(0,0,0,0.6)',
        }}
      >
        <span
          style={{
            color: '#fff',
            fontWeight: 900,
            fontSize: 14,
            textShadow: '0 1px 2px rgba(0,0,0,0.8)',
            fontFamily: 'var(--font-serif)',
          }}
        >
          {card.cost === -1 ? 'X' : card.cost}
        </span>
      </div>

      {/* 卡名 */}
      <div className="flex-shrink-0 w-32">
        <span
          className="text-sm font-bold"
          style={{
            fontFamily: 'var(--font-serif)',
            color: isUpgraded ? '#ffe08a' : '#e8e0d4',
            textShadow: '0 1px 2px rgba(0,0,0,0.6)',
          }}
        >
          {card.name}
          {isUpgraded && <span style={{ color: '#ffe08a', marginLeft: 2 }}>+</span>}
        </span>
      </div>

      {/* 类型标签 */}
      <div
        className="flex-shrink-0 px-2 py-0.5 rounded text-[10px] font-bold"
        style={{
          background: `${typeColor}33`,
          border: `1px solid ${typeColor}66`,
          color: typeColor,
        }}
      >
        {typeLabels[card.type]}
      </div>

      {/* 描述 */}
      <div className="flex-1 text-xs text-parchment-dark truncate" style={{ lineHeight: 1.4 }}>
        {isUpgraded && card.upgradedDescription ? card.upgradedDescription : card.description}
      </div>

      {/* 稀有度指示点 */}
      <div
        className="flex-shrink-0 w-2 h-2 rounded-full"
        style={{ background: borderColor, boxShadow: `0 0 4px ${borderColor}` }}
        title={card.rarity}
      />
    </div>
  );
}

function sortLabel(k: SortKey): string {
  switch (k) {
    case 'type': return '按类型';
    case 'cost': return '按费用';
    case 'rarity': return '按稀有度';
    case 'name': return '按名称';
  }
}
