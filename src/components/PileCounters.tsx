// 牌堆计数器组件
interface PileCountersProps {
  drawCount: number;
  discardCount: number;
}

export function PileCounters({ drawCount, discardCount }: PileCountersProps) {
  return (
    <div className="flex items-center gap-4">
      {/* 抽牌堆 */}
      <div className="flex flex-col items-center">
        <div
          className="w-10 h-12 rounded border border-iron flex items-center justify-center text-sm text-parchment"
          style={{ background: 'linear-gradient(180deg, #1c1916, #12100d)' }}
        >
          {drawCount}
        </div>
        <div className="text-[10px] text-parchment-dark mt-1">抽牌堆</div>
      </div>

      {/* 弃牌堆 */}
      <div className="flex flex-col items-center">
        <div
          className="w-10 h-12 rounded border border-iron flex items-center justify-center text-sm text-parchment"
          style={{ background: 'linear-gradient(180deg, #1c1916, #12100d)' }}
        >
          {discardCount}
        </div>
        <div className="text-[10px] text-parchment-dark mt-1">弃牌堆</div>
      </div>
    </div>
  );
}
