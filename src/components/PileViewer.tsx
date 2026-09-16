// 抽牌堆 / 弃牌堆 / 消耗堆 查看器
// 冰冻之眼（frozen_eye）：抽牌堆按真实顺序显示；未持有时只给数量与「牌序未知」提示。
import type { CardInstance } from '../types';
import { useIsMobile } from '../hooks/useIsMobile';

interface PileViewerProps {
  title: string;
  /** #1 = 最上方（下一张会被抽到） */
  cards: CardInstance[];
  /** 是否按真实顺序展示 */
  ordered: boolean;
  hint?: string;
  onClose: () => void;
}

export function PileViewer({ title, cards, ordered, hint, onClose }: PileViewerProps) {
  const isMobile = useIsMobile();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70"
      onClick={onClose}
    >
      <div
        className={`${isMobile ? 'w-[92vw] max-h-[80vh]' : 'w-[760px] max-h-[80vh]'} overflow-auto rounded-xl border-2 border-iron bg-ash-lighter p-4`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-parchment font-bold">
            {title}（{cards.length} 张）
          </h3>
          <button
            aria-label="关闭"
            className="text-parchment-dark hover:text-parchment px-2 py-1 rounded"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        {hint && <p className="text-xs text-gold mb-3">{hint}</p>}

        {ordered ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {cards.map((c, i) => (
              <div
                key={c.uid}
                className="rounded border border-iron bg-black/40 p-2 text-xs text-parchment"
              >
                <div className="flex justify-between items-center">
                  <span className="text-[10px] text-parchment-dark">#{i + 1}</span>
                  <span className="text-[10px] text-blue-300">{c.cost} 费</span>
                </div>
                <div className="font-bold mt-1">
                  {c.name}
                  {c.upgraded ? '+' : ''}
                </div>
                <div className="text-[10px] text-parchment-dark mt-1">{c.description}</div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-parchment-dark">
            未持有「冰冻之眼」，无法查看抽牌堆的牌序（共 {cards.length} 张）。
          </p>
        )}
      </div>
    </div>
  );
}
