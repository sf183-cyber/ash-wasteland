import { useGame } from '../store';
import { useIsMobile } from '../hooks/useIsMobile';
import type { CardInstance } from '../types';

const RARITY_COLORS: Record<string, string> = {
  basic: '#bdc3c7',
  common: '#dcdcdc',
  uncommon: '#3498db',
  rare: '#f1c40f',
  special: '#9b59b6',
};

export function RewardScene() {
  const rewardCards = useGame(s => s.rewardCards);
  const rewardRelic = useGame(s => s.rewardRelic);
  const rewardGold = useGame(s => s.rewardGold);
  const rewardPotion = useGame(s => s.rewardPotion);
  const chooseRewardCard = useGame(s => s.chooseRewardCard);
  const takeRelic = useGame(s => s.takeRelic);
  const takeGold = useGame(s => s.takeGold);
  const takePotion = useGame(s => s.takePotion);
  const pickedRewards = useGame(s => s.pickedRewards);
  const player = useGame(s => s.player);
  const isMobile = useIsMobile();
  // 鸣碗：跳过卡牌奖励可换 2 点最大生命
  const hasSingingBowl = player.relics.some(r => r.enabled && r.id === 'singing_bowl');

  // 判断是否有可领取的非卡牌奖励
  const hasClaimableRewards =
    (rewardGold > 0 && !pickedRewards.goldTaken) ||
    (rewardRelic && !pickedRewards.relicTaken) ||
    (rewardPotion && !pickedRewards.potionTaken && player.potions.length < player.potionSlots);

  const claimAll = () => {
    if (rewardGold > 0 && !pickedRewards.goldTaken) takeGold();
    if (rewardRelic && !pickedRewards.relicTaken) takeRelic();
    if (rewardPotion && !pickedRewards.potionTaken && player.potions.length < player.potionSlots) takePotion();
  };

  return (
    <div
      className="w-screen h-screen flex flex-col items-center justify-center overflow-auto"
      style={{ background: 'radial-gradient(ellipse at center, #2a2a4e 0%, #1a1a2e 100%)' }}
    >
      <h2 className={`${isMobile ? 'text-xl mb-3' : 'text-3xl mb-6'} font-bold text-yellow-400`} style={{ textShadow: '0 2px 8px black' }}>
        战利品
      </h2>

      <div className={`flex flex-wrap ${isMobile ? 'gap-3' : 'gap-6'} justify-center max-w-5xl px-4`}>
        {/* 卡牌奖励 */}
        {!pickedRewards.cardTaken && rewardCards.length > 0 && (
          <div className="flex flex-col items-center">
            <h3 className="text-white mb-2 text-sm">选择一张卡牌</h3>
            <div className={`flex ${isMobile ? 'gap-2' : 'gap-3'}`}>
              {rewardCards.map((card, i) => (
                <RewardCard key={i} card={card} onPick={() => chooseRewardCard(card)} small={isMobile} />
              ))}
            </div>
            <button
              className={`mt-3 ${isMobile ? 'sts-mobile-btn px-4 py-2' : ''} text-xs text-gray-400 hover:text-white border border-gray-600/50 rounded`}
              style={isMobile ? { minHeight: 44 } : undefined}
              onClick={() => chooseRewardCard(null)}
            >
              {hasSingingBowl ? '跳过（+2 最大生命）' : '跳过'}
            </button>
          </div>
        )}

        {/* 金币奖励 */}
        {rewardGold > 0 && !pickedRewards.goldTaken && (
          <div className="flex flex-col items-center">
            <h3 className="text-white mb-2 text-sm">金币</h3>
            <button
              className={`${isMobile ? 'sts-reward-btn w-24 h-24' : 'w-32 h-32'} rounded-lg border-4 border-yellow-500 bg-yellow-900/40 flex flex-col items-center justify-center text-white hover:bg-yellow-800/60 transition-all`}
              onClick={takeGold}
            >
              <span className={isMobile ? 'text-3xl' : 'text-5xl'}>💰</span>
              <span className={`${isMobile ? 'text-base' : 'text-xl'} font-bold mt-2`}>+{rewardGold}</span>
            </button>
          </div>
        )}

        {/* 遗物奖励 */}
        {rewardRelic && !pickedRewards.relicTaken && (
          <div className="flex flex-col items-center">
            <h3 className="text-white mb-2 text-sm">遗物</h3>
            <button
              className={`${isMobile ? 'sts-reward-btn w-24 h-24' : 'w-32 h-32'} rounded-lg border-4 border-purple-500 bg-purple-900/40 flex flex-col items-center justify-center text-white p-2 hover:bg-purple-800/60 transition-all`}
              onClick={takeRelic}
            >
              <span className={isMobile ? 'text-3xl' : 'text-5xl'}>🏺</span>
              <div className={`${isMobile ? 'text-xs' : 'text-sm'} font-bold mt-2`}>{rewardRelic.name}</div>
              <div className="text-[9px] text-gray-300 text-center mt-1">{rewardRelic.description}</div>
            </button>
          </div>
        )}

        {/* 药水奖励 */}
        {rewardPotion && !pickedRewards.potionTaken && player.potions.length < player.potionSlots && (
          <div className="flex flex-col items-center">
            <h3 className="text-white mb-2 text-sm">药水</h3>
            <button
              className={`${isMobile ? 'sts-reward-btn w-24 h-24' : 'w-32 h-32'} rounded-lg border-4 border-green-500 bg-green-900/40 flex flex-col items-center justify-center text-white p-2 hover:bg-green-800/60 transition-all`}
              onClick={takePotion}
            >
              <span className={isMobile ? 'text-3xl' : 'text-5xl'}>🧪</span>
              <div className={`${isMobile ? 'text-xs' : 'text-sm'} font-bold mt-2`}>{rewardPotion.name}</div>
              <div className="text-[9px] text-gray-300 text-center mt-1">{rewardPotion.description}</div>
            </button>
          </div>
        )}
      </div>

      {/* 全部领取按钮（仅有非卡牌奖励且未全部领取时显示） */}
      {hasClaimableRewards && (
        <button
          className={`mt-6 ${isMobile ? 'sts-mobile-btn px-6 py-2' : 'px-8 py-2'} bg-yellow-700 hover:bg-yellow-600 text-white rounded-lg border-2 border-yellow-400 font-bold transition-all`}
          style={isMobile ? { minHeight: 44 } : undefined}
          onClick={claimAll}
        >
          全部领取
        </button>
      )}
    </div>
  );
}

function RewardCard({ card, onPick, small }: { card: CardInstance; onPick: () => void; small?: boolean }) {
  const color = RARITY_COLORS[card.rarity] || RARITY_COLORS.common;
  // 升级卡显示升级后的描述与数值（第二幕起有概率直接刷出升级卡，A12 会减半）
  const desc = card.upgraded ? (card.upgradedDescription ?? card.description) : card.description;
  return (
    <button
      className={`${small ? 'sts-shop-card w-24 h-32' : 'w-32 h-44'} rounded-md border-2 bg-gray-900 p-2 flex flex-col text-white hover:scale-105 transition-all`}
      style={{ borderColor: color }}
      onClick={onPick}
    >
      <div className="flex justify-between items-center mb-1">
        <span className="text-xs font-bold bg-blue-600 px-1.5 rounded">
          {card.upgraded ? (card.costOverrideOnUpgrade ?? card.cost) : card.cost}
        </span>
        <span className="text-[9px] text-gray-400">{card.rarity}</span>
      </div>
      <div className={`text-xs font-bold mb-1 ${card.upgraded ? 'text-green-400' : ''}`}>
        {card.name}{card.upgraded ? '+' : ''}
      </div>
      <div className="text-[9px] text-gray-300 flex-1 overflow-hidden">{desc}</div>
      <div className="text-[8px] text-gray-500 mt-1">{card.type}</div>
    </button>
  );
}
