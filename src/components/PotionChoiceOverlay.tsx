// 「攻击/技能/能力/无色药水」的三选一面板
// 引擎把候选放在 combat.potionChoices，玩家选中的那张以 0 费加入手牌。
import { useGame } from '../store';
import { useIsMobile } from '../hooks/useIsMobile';

export function PotionChoiceOverlay() {
  const choices = useGame(s => s.combat?.potionChoices ?? null);
  const pick = useGame(s => s.pickPotionCard);
  const isMobile = useIsMobile();

  if (!choices || choices.length === 0) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/75 overflow-auto p-4">
      <h2 className={`${isMobile ? 'text-xl' : 'text-2xl'} text-white font-bold mb-1`}>选择一张牌</h2>
      <p className="text-gray-400 mb-4 text-sm">选中的牌会以 0 费加入手牌</p>
      <div className={`flex ${isMobile ? 'gap-2' : 'gap-4'}`}>
        {choices.map((card, i) => (
          <button
            key={`${card.id}_${i}`}
            className={`${isMobile ? 'w-24 h-32' : 'w-32 h-44'} sts-shop-card rounded border-2 bg-gray-900 p-2 flex flex-col text-white hover:scale-105 transition-all`}
            style={{
              borderColor: card.rarity === 'rare' ? '#f1c40f'
                : card.rarity === 'uncommon' ? '#3498db' : '#dcdcdc',
            }}
            onClick={() => pick(i)}
          >
            <div className="text-xs font-bold bg-blue-600 px-1.5 rounded self-start">{card.cost}</div>
            <div className="text-xs font-bold mt-1">{card.name}</div>
            <div className="text-[9px] text-gray-300 mt-1 flex-1 overflow-hidden">{card.description}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
