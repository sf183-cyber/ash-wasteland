import { useGame } from '../store';
import { useState } from 'react';
import { useIsMobile } from '../hooks/useIsMobile';
import { computeRelicFlags } from '../engine/relics';

// 篝火场景
// 基础动作：休息 / 升级
// 遗物解锁的额外动作：捕梦网（加牌）/ 吉里亚（锻炼 +1 力量，最多 3 次）/
//                     和平烟斗（移除一张牌）/ 铲子（挖掘获得遗物）
// 与原版一致：每次篝火只能执行一个动作（动作完成后直接回地图）。
export function RestScene() {
  const player = useGame(s => s.player);
  const restHeal = useGame(s => s.restHeal);
  const restUpgrade = useGame(s => s.restUpgrade);
  const restDreamCatcher = useGame(s => s.restDreamCatcher);
  const restPickDreamCard = useGame(s => s.restPickDreamCard);
  const restGirya = useGame(s => s.restGirya);
  const restMeditate = useGame(s => s.restMeditate);
  const restDig = useGame(s => s.restDig);
  const restCardChoices = useGame(s => s.restCardChoices);
  const isMobile = useIsMobile();

  const [mode, setMode] = useState<'main' | 'upgrade' | 'dream' | 'meditate'>('main');

  const relics = player.relics;
  const flags = computeRelicFlags(relics);
  const has = (id: string) => relics.some(r => r.enabled && r.id === id);

  const healAmount = Math.floor(player.maxHp * 0.3);
  const canRest = !flags.noRest;
  const canSmith = !flags.noSmith;

  const girdLifted = relics.find(r => r.id === 'girya')?.counter ?? 0;
  const canGirya = has('girya') && girdLifted < 3 && canRest;
  const canMeditate = has('peace_pipe') && player.deck.length > 1 && canRest;
  const canDig = has('shovel') && canRest;
  const canDream = has('dream_catcher') && canRest;

  // ---- 捕梦网：三选一 ----
  if (mode === 'dream') {
    return (
      <div className="w-screen h-screen flex flex-col items-center justify-center overflow-auto" style={{ background: 'radial-gradient(ellipse at center, #2a4e2a 0%, #1a2e1a 100%)' }}>
        <h2 className={`${isMobile ? 'text-xl' : 'text-3xl'} text-white mb-2`}>捕梦网</h2>
        <p className="text-gray-400 mb-4 text-sm">选择一张牌加入牌组</p>
        <div className={`flex ${isMobile ? 'gap-2' : 'gap-4'}`}>
          {restCardChoices.map((card, i) => (
            <button
              key={`${card.id}_${i}`}
              className={`${isMobile ? 'w-24 h-32' : 'w-32 h-44'} sts-shop-card rounded border-2 bg-gray-900 p-2 flex flex-col text-white hover:scale-105 transition-all`}
              style={{ borderColor: card.rarity === 'rare' ? '#f1c40f' : card.rarity === 'uncommon' ? '#3498db' : '#dcdcdc' }}
              onClick={() => restPickDreamCard(i)}
            >
              <div className="text-xs font-bold bg-blue-600 px-1.5 rounded self-start">{card.cost}</div>
              <div className="text-xs font-bold mt-1">{card.name}</div>
              <div className="text-[9px] text-gray-300 mt-1 flex-1 overflow-hidden">{card.description}</div>
            </button>
          ))}
        </div>
        <button
          className={`mt-4 ${isMobile ? 'sts-mobile-btn px-4 py-2' : ''} text-gray-400 hover:text-white border border-gray-600/50 rounded`}
          style={isMobile ? { minHeight: 44 } : undefined}
          onClick={() => setMode('main')}
        >
          返回
        </button>
      </div>
    );
  }

  // ---- 升级 / 冥想：都是「从牌组里选一张」 ----
  if (mode === 'upgrade' || mode === 'meditate') {
    const isUpgrade = mode === 'upgrade';
    return (
      <div className="w-screen h-screen flex flex-col items-center justify-center overflow-auto" style={{ background: 'radial-gradient(ellipse at center, #2a4e2a 0%, #1a2e1a 100%)' }}>
        <h2 className={`${isMobile ? 'text-xl' : 'text-3xl'} text-white mb-4`}>
          {isUpgrade ? '选择要升级的卡牌' : '选择要移除的卡牌'}
        </h2>
        <div className={`grid ${isMobile ? 'grid-cols-4 gap-2' : 'grid-cols-5 gap-3'} max-w-4xl max-h-[60vh] overflow-y-auto p-4`}>
          {player.deck.map(card => (
            <button
              key={card.uid}
              className={`${isMobile ? 'w-24 h-32' : 'w-32 h-44'} sts-shop-card rounded border-2 bg-gray-900 p-2 flex flex-col text-white hover:scale-105 transition-all`}
              style={{ borderColor: card.upgraded ? '#27ae60' : '#7f8c8d' }}
              disabled={isUpgrade && (card.upgraded || card.infiniteUpgrades)}
              onClick={() => (isUpgrade ? restUpgrade(card.uid) : restMeditate(card.uid))}
            >
              <div className="text-xs font-bold">{card.name}{card.upgraded ? '+' : ''}</div>
              <div className="text-[9px] text-gray-400 mt-1">{card.cost}费 {card.type}</div>
              <div className="text-[9px] text-gray-300 mt-1 flex-1 overflow-hidden">{card.description}</div>
              {card.upgraded && <div className="text-[8px] text-green-400">已升级</div>}
            </button>
          ))}
        </div>
        <button
          className={`mt-4 ${isMobile ? 'sts-mobile-btn px-4 py-2' : ''} text-gray-400 hover:text-white border border-gray-600/50 rounded`}
          style={isMobile ? { minHeight: 44 } : undefined}
          onClick={() => setMode('main')}
        >
          返回
        </button>
      </div>
    );
  }

  return (
    <div className="w-screen h-screen flex flex-col items-center justify-center overflow-auto" style={{ background: 'radial-gradient(ellipse at center, #2a4e2a 0%, #1a2e1a 100%)' }}>
      <div className={`${isMobile ? 'text-5xl' : 'text-8xl'} mb-4`}>🏕️</div>
      <h2 className={`${isMobile ? 'text-xl' : 'text-3xl'} text-white mb-2`}>篝火</h2>
      <p className="text-gray-400 mb-6 text-sm">休整片刻，为接下来的旅程做准备</p>

      <div className="flex flex-wrap gap-4 justify-center max-w-5xl px-4">
        {canRest && (
          <button
            className={`${isMobile ? 'sts-rest-btn w-32 h-32' : 'w-44 h-44'} rounded-lg border-4 border-green-500 bg-green-900/40 flex flex-col items-center justify-center text-white p-3 hover:bg-green-800/60 transition-all`}
            onClick={restHeal}
          >
            <span className={isMobile ? 'text-3xl' : 'text-5xl'}>❤️</span>
            <div className={`${isMobile ? 'text-sm' : 'text-lg'} font-bold mt-2`}>休息</div>
            <div className="text-xs text-gray-300 mt-1">回复 {healAmount + flags.restHealBonus} HP</div>
          </button>
        )}

        {canSmith && (
          <button
            className={`${isMobile ? 'sts-rest-btn w-32 h-32' : 'w-44 h-44'} rounded-lg border-4 border-blue-500 bg-blue-900/40 flex flex-col items-center justify-center text-white p-3 hover:bg-blue-800/60 transition-all`}
            onClick={() => setMode('upgrade')}
          >
            <span className={isMobile ? 'text-3xl' : 'text-5xl'}>⬆️</span>
            <div className={`${isMobile ? 'text-sm' : 'text-lg'} font-bold mt-2`}>升级</div>
            <div className="text-xs text-gray-300 mt-1">升级一张卡牌</div>
          </button>
        )}

        {canDream && (
          <button
            className={`${isMobile ? 'sts-rest-btn w-32 h-32' : 'w-44 h-44'} rounded-lg border-4 border-purple-500 bg-purple-900/40 flex flex-col items-center justify-center text-white p-3 hover:bg-purple-800/60 transition-all`}
            onClick={() => { restDreamCatcher(); setMode('dream'); }}
          >
            <span className={isMobile ? 'text-3xl' : 'text-5xl'}>🌙</span>
            <div className={`${isMobile ? 'text-sm' : 'text-lg'} font-bold mt-2`}>捕梦网</div>
            <div className="text-xs text-gray-300 mt-1">三选一加入牌组</div>
          </button>
        )}

        {canGirya && (
          <button
            className={`${isMobile ? 'sts-rest-btn w-32 h-32' : 'w-44 h-44'} rounded-lg border-4 border-orange-500 bg-orange-900/40 flex flex-col items-center justify-center text-white p-3 hover:bg-orange-800/60 transition-all`}
            onClick={restGirya}
          >
            <span className={isMobile ? 'text-3xl' : 'text-5xl'}>🏋️</span>
            <div className={`${isMobile ? 'text-sm' : 'text-lg'} font-bold mt-2`}>锻炼</div>
            <div className="text-xs text-gray-300 mt-1">+1 力量（{girdLifted}/3）</div>
          </button>
        )}

        {canMeditate && (
          <button
            className={`${isMobile ? 'sts-rest-btn w-32 h-32' : 'w-44 h-44'} rounded-lg border-4 border-teal-500 bg-teal-900/40 flex flex-col items-center justify-center text-white p-3 hover:bg-teal-800/60 transition-all`}
            onClick={() => setMode('meditate')}
          >
            <span className={isMobile ? 'text-3xl' : 'text-5xl'}>🧘</span>
            <div className={`${isMobile ? 'text-sm' : 'text-lg'} font-bold mt-2`}>冥想</div>
            <div className="text-xs text-gray-300 mt-1">移除一张卡牌</div>
          </button>
        )}

        {canDig && (
          <button
            className={`${isMobile ? 'sts-rest-btn w-32 h-32' : 'w-44 h-44'} rounded-lg border-4 border-yellow-500 bg-yellow-900/40 flex flex-col items-center justify-center text-white p-3 hover:bg-yellow-800/60 transition-all`}
            onClick={restDig}
          >
            <span className={isMobile ? 'text-3xl' : 'text-5xl'}>⛏️</span>
            <div className={`${isMobile ? 'text-sm' : 'text-lg'} font-bold mt-2`}>挖掘</div>
            <div className="text-xs text-gray-300 mt-1">获得一件遗物</div>
          </button>
        )}
      </div>
    </div>
  );
}
