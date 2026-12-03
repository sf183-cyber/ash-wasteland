import { useState } from 'react';
import { useGame } from '../store';
import { useIsMobile } from '../hooks/useIsMobile';
import { Card } from './Card';
import { CoinIcon, DiamondIcon, PotionIcon } from './Icons';
import { hasRelic } from '../engine/relics';
import { getBuildForCard } from '../data/builds';

export function RewardScene() {
  const rewardCards = useGame(s => s.rewardCards);
  const rewardRelic = useGame(s => s.rewardRelic);
  const rewardRelicChoices = useGame(s => s.rewardRelicChoices);
  const rewardGold = useGame(s => s.rewardGold);
  const rewardPotion = useGame(s => s.rewardPotion);
  const chooseRewardCard = useGame(s => s.chooseRewardCard);
  const takeRelic = useGame(s => s.takeRelic);
  const takeGold = useGame(s => s.takeGold);
  const takePotion = useGame(s => s.takePotion);
  const skipPotion = useGame(s => s.skipRewardPotion);
  const picked = useGame(s => s.pickedRewards);
  const player = useGame(s => s.player);
  const act = useGame(s => s.act);
  const region = useGame(s => s.map.region);
  const floor = useGame(s => s.floor);
  const isMobile = useIsMobile();
  const [selectedUid, setSelectedUid] = useState<string>();
  const [selectedRelic, setSelectedRelic] = useState<string>();
  const [replacementOpen, setReplacementOpen] = useState(false);
  const selected = rewardCards.find(card => card.uid === selectedUid);

  const showCards = !picked.cardTaken && rewardCards.length > 0;
  const showGold = !picked.goldTaken && rewardGold > 0;
  const showRelic = !picked.relicTaken && rewardRelic !== null;
  const showRelicChoices = !picked.relicTaken && !showRelic && rewardRelicChoices.length > 0;
  const showPotion = !picked.potionTaken && rewardPotion !== null;
  const potionFull = player.potions.length >= player.potionSlots && player.potions.every(Boolean);
  const autoPotion = showPotion && !potionFull;
  const hasAutoLoot = showGold || showRelic || autoPotion;
  const showLoot = showGold || showRelic || showRelicChoices || showPotion;

  const claimLoot = () => {
    if (showGold) takeGold();
    if (showRelic) takeRelic();
    if (autoPotion) takePotion();
  };

  return (
    <div className="ash-reward-scene" data-act={act} data-region={region}>
      <div className="ash-reward-scroll">
        <div className="ash-reward-sheet">
          <header className="ash-reward-header">
            <p>第 {act} 幕 · 第 {floor} 层</p>
            <h2>战利品</h2>
          </header>

          <div className={'ash-reward-body' + (showCards && showLoot ? ' has-loot' : '')}>
            {showCards && (
              <section className="ash-reward-card-section" aria-labelledby="reward-card-heading">
                <div className="ash-reward-section-head">
                  <h3 id="reward-card-heading">选择一张卡牌</h3>
                  <span>当前牌组 {player.deck.length} 张</span>
                </div>
                <div className="ash-reward-cards">
                  {rewardCards.map(card => (
                    <button
                      key={card.uid}
                      className="ash-reward-card"
                      aria-pressed={card.uid === selectedUid}
                      onClick={() => setSelectedUid(card.uid)}
                    >
                      <Card card={card} small={isMobile} selected={card.uid === selectedUid} />
                      {getBuildForCard(player.character, card.id) && <span className="ash-reward-affinity">{getBuildForCard(player.character, card.id)}</span>}
                    </button>
                  ))}
                </div>
                <div className="ash-reward-actions">
                  <button className="ash-ui-button" onClick={() => chooseRewardCard(null)}>
                    {hasRelic(player.relics, 'singing_bowl') ? '跳过（+2 最大生命）' : '跳过'}
                  </button>
                  <button className="ash-ui-button ash-ui-primary" disabled={!selected} onClick={() => selected && chooseRewardCard(selected)}>
                    加入牌组
                  </button>
                </div>
              </section>
            )}

            {showLoot && (
              <section className="ash-reward-loot" aria-labelledby="reward-loot-heading">
                <div className="ash-reward-section-head"><h3 id="reward-loot-heading">可领取奖励</h3></div>
                {showGold && (
                  <button className="ash-loot-row" onClick={takeGold}>
                    <CoinIcon size={24} color="#efd08b" />
                    <span><strong>金币</strong></span>
                    <b>+{rewardGold}</b>
                  </button>
                )}
                {showRelic && (
                  <button className="ash-loot-row" onClick={() => takeRelic()}>
                    <DiamondIcon size={24} color="#e9b071" />
                    <span><strong>{rewardRelic.name}</strong><small>{rewardRelic.description}</small></span>
                  </button>
                )}
                {showRelicChoices && (
                  <div className="ash-loot-choice-group" aria-label="首领遗物">
                    <h4>首领遗物 · 选择一件</h4>
                    {rewardRelicChoices.map(relic => (
                      <button key={relic.id} className="ash-loot-row" aria-pressed={selectedRelic === relic.id} onClick={() => setSelectedRelic(relic.id)}>
                        <DiamondIcon size={22} color="#e9b071" />
                        <span><strong>{relic.name}</strong><small>{relic.description}</small></span>
                      </button>
                    ))}
                    <button className="ash-ui-button ash-ui-primary" disabled={!rewardRelicChoices.some(relic => relic.id === selectedRelic)}
                      onClick={() => selectedRelic && takeRelic(selectedRelic)}>领取选中的遗物</button>
                  </div>
                )}
                {showPotion && (
                  <div className="ash-loot-choice-group">
                    <button className="ash-loot-row" onClick={() => potionFull ? setReplacementOpen(open => !open) : takePotion()}
                      aria-expanded={potionFull ? replacementOpen : undefined}>
                      <PotionIcon size={24} color="#8fceb3" />
                      <span><strong>{rewardPotion.name}</strong><small>{rewardPotion.description}</small></span>
                      {potionFull && <b>替换</b>}
                    </button>
                    {potionFull && replacementOpen && (
                      <div className="ash-loot-replacements" aria-label="选择要替换的药水">
                        {player.potions.map((potion, index) => (
                          <button className="ash-ui-button" key={index} onClick={() => takePotion(index)}>替换 {potion?.name ?? '空瓶'}</button>
                        ))}
                      </div>
                    )}
                    <button className="ash-ui-button" onClick={skipPotion}>跳过药水</button>
                  </div>
                )}
                {hasAutoLoot && <button className="ash-ui-button" onClick={claimLoot}>全部领取</button>}
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
