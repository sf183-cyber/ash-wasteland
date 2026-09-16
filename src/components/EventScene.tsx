import { useGame } from '../store';
import { useIsMobile } from '../hooks/useIsMobile';

// 事件场景：
//  1) 结果面板（options 结算完之后展示 outcome.description 与数值变化）
//  2) 选牌面板（事件要求玩家移除 / 指定升级卡牌时）
//  3) 选项列表
export function EventScene() {
  const event = useGame(s => s.currentEvent);
  const eventSelect = useGame(s => s.eventSelect);
  const eventResult = useGame(s => s.eventResult);
  const player = useGame(s => s.player);
  const chooseEventChoice = useGame(s => s.chooseEventChoice);
  const skipEvent = useGame(s => s.skipEvent);
  const closeEventResult = useGame(s => s.closeEventResult);
  const toggleEventCardSelect = useGame(s => s.toggleEventCardSelect);
  const confirmEventCardSelect = useGame(s => s.confirmEventCardSelect);
  const cancelEventCardSelect = useGame(s => s.cancelEventCardSelect);
  const isMobile = useIsMobile();

  // ---------------- 1. 结算结果 ----------------
  if (eventResult) {
    return (
      <div
        className={`w-screen h-screen flex flex-col items-center justify-center ${isMobile ? 'p-2 overflow-auto' : 'p-8'}`}
        style={{ background: 'radial-gradient(ellipse at center, #3a2a4e 0%, #1a1a2e 100%)' }}
      >
        <div className={`max-w-2xl w-full bg-black/40 border border-white/30 rounded-lg ${isMobile ? 'p-3' : 'p-6'}`}>
          <h2 className={`${isMobile ? 'text-xl mb-1' : 'text-3xl mb-2'} text-white`} style={{ textShadow: '0 2px 4px black' }}>
            {eventResult.title}
          </h2>
          <p className={`text-gray-200 ${isMobile ? 'mb-3 text-xs' : 'mb-4'}`}>{eventResult.text}</p>

          {eventResult.changes.length > 0 && (
            <div className="flex flex-col gap-1 mb-4">
              {eventResult.changes.map((c, i) => (
                <div key={i} className={`text-amber-200 ${isMobile ? 'text-[11px]' : 'text-sm'}`}>
                  · {c}
                </div>
              ))}
            </div>
          )}

          <button
            className={`w-full bg-gray-800/60 hover:bg-gray-700 border border-white/20 rounded text-white ${isMobile ? 'sts-mobile-btn px-3 py-2 text-xs' : 'px-4 py-2 text-sm'}`}
            style={isMobile ? { minHeight: 44 } : undefined}
            onClick={closeEventResult}
          >
            继续
          </button>
        </div>
      </div>
    );
  }

  // ---------------- 2. 选牌 ----------------
  if (eventSelect) {
    const selectedCount = eventSelect.selected.length;
    const canConfirm = selectedCount >= eventSelect.count;
    return (
      <div
        className={`w-screen h-screen flex flex-col items-center justify-center ${isMobile ? 'p-2 overflow-auto' : 'p-6'}`}
        style={{ background: 'radial-gradient(ellipse at center, #3a2a4e 0%, #1a1a2e 100%)' }}
      >
        <h2 className={`${isMobile ? 'text-lg' : 'text-2xl'} text-white mb-1`}>{eventSelect.prompt}</h2>
        <p className={`text-gray-400 mb-3 ${isMobile ? 'text-[11px]' : 'text-sm'}`}>
          已选择 {selectedCount} / {eventSelect.count}
        </p>

        <div className={`grid ${isMobile ? 'grid-cols-4 gap-2' : 'grid-cols-5 gap-3'} max-w-4xl max-h-[55vh] overflow-y-auto p-2`}>
          {player.deck.map(card => {
            const selected = eventSelect.selected.includes(card.uid);
            const disabled = eventSelect.mode === 'upgrade' && (card.upgraded || card.infiniteUpgrades);
            return (
              <button
                key={card.uid}
                className={`${isMobile ? 'w-24 h-32' : 'w-32 h-44'} rounded border-2 bg-gray-900 p-2 flex flex-col text-white transition-all ${disabled ? 'opacity-40' : 'hover:scale-105'}`}
                style={{ borderColor: selected ? '#e8622c' : card.upgraded ? '#27ae60' : '#7f8c8d' }}
                disabled={disabled}
                onClick={() => toggleEventCardSelect(card.uid)}
              >
                <div className="text-xs font-bold">
                  {card.name}{card.upgraded ? '+' : ''}
                </div>
                <div className="text-[9px] text-gray-400 mt-1">{card.cost}费 {card.type}</div>
                <div className="text-[9px] text-gray-300 mt-1 flex-1 overflow-hidden">{card.description}</div>
                {selected && <div className="text-[8px] text-orange-300">已选中</div>}
              </button>
            );
          })}
        </div>

        <div className="flex gap-3 mt-4">
          <button
            className={`border border-white/20 rounded ${canConfirm ? 'bg-green-800/70 hover:bg-green-700 text-white' : 'bg-gray-800/40 text-gray-500 cursor-not-allowed'} ${isMobile ? 'sts-mobile-btn px-4 py-2 text-xs' : 'px-6 py-2 text-sm'}`}
            style={isMobile ? { minHeight: 44 } : undefined}
            disabled={!canConfirm}
            onClick={confirmEventCardSelect}
          >
            确认
          </button>
          <button
            className={`border border-white/20 rounded text-gray-300 hover:text-white ${isMobile ? 'sts-mobile-btn px-4 py-2 text-xs' : 'px-4 py-2 text-sm'}`}
            style={isMobile ? { minHeight: 44 } : undefined}
            disabled={selectedCount === 0}
            onClick={cancelEventCardSelect}
          >
            清空
          </button>
        </div>
      </div>
    );
  }

  // ---------------- 3. 选项列表 ----------------
  if (!event) return null;

  return (
    <div
      className={`w-screen h-screen flex flex-col items-center justify-center ${isMobile ? 'p-2 overflow-auto' : 'p-8'}`}
      style={{ background: 'radial-gradient(ellipse at center, #3a2a4e 0%, #1a1a2e 100%)' }}
    >
      <div className={`max-w-2xl w-full bg-black/40 border border-white/30 rounded-lg ${isMobile ? 'p-3' : 'p-6'}`}>
        <h2 className={`${isMobile ? 'text-xl mb-1' : 'text-3xl mb-2'} text-white`} style={{ textShadow: '0 2px 4px black' }}>{event.name}</h2>
        {event.flavor && <p className="text-xs text-gray-400 italic mb-2">{event.flavor}</p>}
        <p className={`text-gray-200 ${isMobile ? 'mb-3 text-xs' : 'mb-6'}`}>{event.description}</p>

        <div className="flex flex-col gap-2">
          {event.choices.map((choice, i) => {
            const locked =
              (choice.requires?.gold !== undefined && player.gold < choice.requires.gold) ||
              (choice.requires?.hp !== undefined && player.hp < choice.requires.hp);
            return (
              <button
                key={i}
                className={`text-left border border-white/20 rounded ${locked ? 'bg-gray-900/60 text-gray-500 cursor-not-allowed' : 'bg-gray-800/60 hover:bg-gray-700 text-white'} ${isMobile ? 'sts-mobile-btn px-3 py-2 text-xs' : 'px-4 py-2 text-sm'}`}
                style={isMobile ? { minHeight: 44 } : undefined}
                disabled={locked}
                onClick={() => chooseEventChoice(i)}
              >
                {choice.text}
                {locked && <span className="ml-2 text-[10px] text-red-300">条件不足</span>}
              </button>
            );
          })}
          <button
            className={`text-left text-gray-400 hover:text-white ${isMobile ? 'sts-mobile-btn px-3 py-2 text-xs mt-1' : 'px-4 py-2 text-sm mt-2'}`}
            style={isMobile ? { minHeight: 44 } : undefined}
            onClick={skipEvent}
          >
            离开
          </button>
        </div>
      </div>
    </div>
  );
}
