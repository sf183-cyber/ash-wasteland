// 选牌模态层 — 用于 discard/exhaust/putOnTop/returnToHand 等需要玩家选牌的效果
import type { CardInstance } from '../types';
import { useGame } from '../store';
import { useIsMobile } from '../hooks/useIsMobile';
import { Card } from './Card';
import { SFX } from '../utils/sfx';

export function CardSelectOverlay() {
  const combat = useGame(s => s.combat);
  const toggleCardSelect = useGame(s => s.toggleCardSelect);
  const confirmCardSelect = useGame(s => s.confirmCardSelect);
  const cancelCardSelect = useGame(s => s.cancelCardSelect);
  const isMobile = useIsMobile();

  if (!combat?.cardSelect) return null;

  const sel = combat.cardSelect as any;
  const source: 'hand' | 'discard' = sel.source || 'hand';
  const pile: CardInstance[] = source === 'discard' ? combat.discardPile : combat.hand;
  const selected = sel.selected as string[];
  const count = sel.count as number;
  // count === -1 表示「任意数量」（圣水、赌徒之酿）
  const isAnyCount = count < 0;
  const canConfirm = isAnyCount || selected.length === count;

  const handleToggle = (uid: string) => {
    SFX.confirm();
    toggleCardSelect(uid);
  };

  const handleConfirm = () => {
    if (!canConfirm) return;
    SFX.confirm();
    confirmCardSelect();
  };

  const handleCancel = () => {
    if (!sel.allowCancel) return;
    SFX.cancel();
    cancelCardSelect();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center"
      style={{ background: 'rgba(0, 0, 0, 0.8)', backdropFilter: 'blur(4px)' }}
    >
      {/* 标题 */}
      <div
        className={`text-center mb-4 ${isMobile ? 'px-3' : 'px-6'}`}
      >
        <h2
          className={`${isMobile ? 'text-base' : 'text-xl'} font-bold tracking-widest text-gold`}
          style={{ fontFamily: 'var(--font-serif)', textShadow: '0 2px 4px rgba(0,0,0,0.8)' }}
        >
          {sel.prompt}
        </h2>
        <div className="text-xs text-parchment-dark mt-1">
          已选 {selected.length}
          {isAnyCount ? '（任意数量）' : ` / ${count}`}
          {source === 'discard' && ' （来源：弃牌堆）'}
        </div>
      </div>

      {/* 卡牌网格 */}
      <div
        className={`flex-1 overflow-y-auto w-full flex flex-wrap gap-2 justify-center items-start ${isMobile ? 'px-2 py-2' : 'px-6 py-4'}`}
      >
        {pile.length === 0 ? (
          <div className="text-gray-500 text-sm">无可选卡牌</div>
        ) : (
          pile.map(card => {
            const isSelected = selected.includes(card.uid);
            const isDisabled = !isAnyCount && !isSelected && selected.length >= count;
            return (
              <button
                key={card.uid}
                onClick={() => handleToggle(card.uid)}
                disabled={isDisabled}
                className="transition-all"
                style={{
                  transform: isSelected ? 'translateY(-12px) scale(1.05)' : 'none',
                  opacity: isDisabled ? 0.4 : 1,
                  cursor: isDisabled ? 'not-allowed' : 'pointer',
                }}
              >
                <div
                  className="relative rounded-lg overflow-hidden"
                  style={{
                    border: isSelected
                      ? '3px solid #c9a45c'
                      : '2px solid #3a342d',
                    boxShadow: isSelected
                      ? '0 0 20px rgba(201, 164, 92, 0.6)'
                      : 'none',
                  }}
                >
                  <Card
                    card={card}
                    small={isMobile}
                  />
                  {isSelected && (
                    <div
                      className="absolute top-1 right-1 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold"
                      style={{ background: '#c9a45c', color: '#1c1916' }}
                    >
                      ✓
                    </div>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* 操作按钮 */}
      <div className={`flex gap-3 ${isMobile ? 'pb-4' : 'pb-6'}`}>
        {sel.allowCancel && (
          <button
            onClick={handleCancel}
            className={`rounded-lg border border-gray-500 text-gray-300 hover:bg-gray-800 transition-all ${isMobile ? 'sts-mobile-btn px-4 py-2 text-xs' : 'px-5 py-2 text-sm'}`}
            style={isMobile ? { minHeight: 44 } : undefined}
          >
            取消
          </button>
        )}
        <button
          onClick={handleConfirm}
          disabled={!canConfirm}
          className={`rounded-lg border-2 font-bold tracking-wider transition-all ${
            canConfirm
              ? 'border-gold text-gold hover:bg-gold/20'
              : 'border-gray-600 text-gray-600 cursor-not-allowed'
          } ${isMobile ? 'sts-mobile-btn px-6 py-2 text-sm' : 'px-8 py-2.5 text-base'}`}
          style={isMobile ? { minHeight: 44 } : undefined}
        >
          确认 ({isAnyCount ? selected.length : `${selected.length}/${count}`})
        </button>
      </div>
    </div>
  );
}
