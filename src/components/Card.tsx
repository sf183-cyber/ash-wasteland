// 卡牌组件 - 杀戮尖塔原版大卡风格
// 特征：六边形费用宝石、大幅插画区、羊皮纸描述区、稀有度发光边框
import type { CardInstance } from '../types';
import { SwordIcon, ShieldIcon, StarIcon } from './Icons';

interface CardProps {
  card: CardInstance;
  onClick?: () => void;
  disabled?: boolean;
  selected?: boolean;
  small?: boolean;
}

const typeColors: Record<string, string> = {
  attack: '#a32633',
  skill: '#1d6f42',
  power: '#6b3a8a',
  status: '#5a5a5a',
  curse: '#3a2a4a',
};

const typeIcons: Record<string, typeof SwordIcon> = {
  attack: SwordIcon,
  skill: ShieldIcon,
  power: StarIcon,
};

const rarityBorder: Record<string, string> = {
  basic: '#4a4540',
  common: '#6a6560',
  uncommon: '#3a6ea5',
  rare: '#c9a45c',
  special: '#7a5a8a',
};

const rarityGlow: Record<string, string> = {
  basic: 'none',
  common: '0 0 4px rgba(106, 101, 96, 0.4)',
  uncommon: '0 0 10px rgba(58, 110, 165, 0.6)',
  rare: '0 0 14px rgba(201, 164, 92, 0.7)',
  special: '0 0 10px rgba(122, 90, 138, 0.5)',
};

export function Card({ card, onClick, disabled, selected, small }: CardProps) {
  const typeColor = typeColors[card.type] || '#4a4540';
  const borderColor = rarityBorder[card.rarity] || '#4a4540';
  const Icon = typeIcons[card.type] || SwordIcon;
  const glow = rarityGlow[card.rarity] || 'none';

  const w = small ? 90 : 130;
  const h = small ? 126 : 182;

  return (
    <div
      onClick={disabled ? undefined : onClick}
      className={`card-frame sts-card ${small ? 'sts-card-sm' : ''} ${disabled ? 'card-disabled' : ''} ${selected ? 'card-selected' : ''}`}
      style={{
        width: w,
        height: h,
        borderColor: borderColor,
        boxShadow: glow,
      }}
    >
      {/* 顶部装饰条 - 卡牌类型色 */}
      <div
        className="card-type-strip"
        style={{ background: `linear-gradient(180deg, ${typeColor}cc 0%, ${typeColor} 50%, ${typeColor}88 100%)` }}
      />

      {/* 费用宝石 - 六边形 */}
      <div
        className="card-cost-gem"
        style={{
          background: card.cost === -1
            ? 'radial-gradient(circle at 35% 35%, #e8622c, #b84a1e)'
            : 'radial-gradient(circle at 35% 35%, #5a9ecf, #2a4a6a)',
        }}
      >
        <span>{card.cost === -1 ? 'X' : card.cost}</span>
      </div>

      {/* 稀有度指示点 */}
      <div
        className="card-rarity-dot"
        style={{ backgroundColor: borderColor, boxShadow: `0 0 4px ${borderColor}` }}
      />

      {/* 卡名 */}
      <div className={`card-name ${small ? 'card-name-sm' : ''}`}>
        {card.name}
        {card.upgraded && <span className="card-upgraded-mark">+</span>}
      </div>

      {/* 插画区 */}
      <div
        className={`card-art-area ${small ? 'card-art-sm' : ''}`}
        style={{
          borderColor: `${typeColor}66`,
          background: `radial-gradient(ellipse at center, ${typeColor}22 0%, rgba(0,0,0,0.5) 100%)`,
        }}
      >
        <Icon size={small ? 28 : 42} color={typeColor} />
        {/* 卡牌类型标识 - 角落小图标 */}
        <div className="card-type-icon" style={{ color: typeColor }}>
          {card.type === 'attack' && '⚔'}
          {card.type === 'skill' && '🛡'}
          {card.type === 'power' && '★'}
          {card.type === 'status' && '⊙'}
          {card.type === 'curse' && '☠'}
        </div>
      </div>

      {/* 描述区 - 羊皮纸风格 */}
      <div className={`card-description ${small ? 'card-desc-sm' : ''}`}>
        <span className={card.upgraded ? 'desc-text-upgraded' : ''}>
          {card.description}
        </span>
      </div>

      {/* 关键词标识 */}
      {card.keywords && (card.keywords.exhaust || card.keywords.ethereal || card.keywords.retain || card.keywords.innate) && (
        <div className="card-keywords">
          {card.keywords.innate && <span className="kw-badge kw-innate">固有</span>}
          {card.keywords.ethereal && <span className="kw-badge kw-ethereal">虚无</span>}
          {card.keywords.retain && <span className="kw-badge kw-retain">保留</span>}
          {card.keywords.exhaust && <span className="kw-badge kw-exhaust">消耗</span>}
        </div>
      )}
    </div>
  );
}
