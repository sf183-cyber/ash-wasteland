// 大卡预览组件
import type { CardInstance } from '../types';
import { SwordIcon, ShieldIcon, StarIcon } from './Icons';

interface CardPreviewProps {
  card: CardInstance;
}

const typeColors: Record<string, string> = {
  attack: '#a32633',
  skill: '#3a6ea5',
  power: '#7a5a8a',
};

const typeIcons: Record<string, typeof SwordIcon> = {
  attack: SwordIcon,
  skill: ShieldIcon,
  power: StarIcon,
};

export function CardPreview({ card }: CardPreviewProps) {
  const borderColor = typeColors[card.type] || '#4a4540';
  const Icon = typeIcons[card.type] || SwordIcon;

  return (
    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 pointer-events-none">
      <div
        className="card-preview w-48 h-64 flex flex-col"
        style={{ borderColor }}
      >
        {/* 费用角标 */}
        <div
          className="absolute -top-3 -left-3 w-10 h-10 rounded-full flex items-center justify-center text-lg font-bold"
          style={{
            background: 'linear-gradient(180deg, #3a6ea5, #2a4a6a)',
            border: '2px solid #c9a45c',
            color: '#fff',
            boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
          }}
        >
          {card.cost}
        </div>

        {/* 类型图标 */}
        <div className="flex justify-center pt-6">
          <Icon size={48} color={borderColor} />
        </div>

        {/* 卡牌名称 */}
        <div
          className="text-center text-lg font-bold text-parchment mt-4"
          style={{ fontFamily: 'var(--font-serif)' }}
        >
          {card.name}
        </div>

        {/* 分隔线 */}
        <div className="divider-diamond mt-3 mx-4">
          <div className="w-2 h-2 rotate-45 border border-gold/50"></div>
        </div>

        {/* 效果描述 */}
        <div className="flex-1 px-4 py-3 text-sm text-parchment text-center leading-relaxed">
          {card.description}
        </div>

        {/* 稀有度 */}
        <div className="text-center pb-2">
          <span
            className="text-[10px] px-2 py-0.5 rounded-full"
            style={{
              background: card.rarity === 'rare' ? '#c9a45c' : card.rarity === 'uncommon' ? '#3a6ea5' : '#4a4540',
              color: '#fff',
            }}
          >
            {card.rarity === 'rare' ? '稀有' : card.rarity === 'uncommon' ? '罕见' : '普通'}
          </span>
        </div>

        {/* 升级标记 */}
        {card.upgraded && (
          <div
            className="absolute -bottom-2 left-1/2 -translate-x-1/2 text-xs font-bold px-2 py-0.5 rounded"
            style={{ background: '#c9a45c', color: '#12100d' }}
          >
            +UP
          </div>
        )}
      </div>
    </div>
  );
}
