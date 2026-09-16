// 回合计数器（六边形），hover 显示说明
interface TurnCounterProps {
  current: number;
}

export function TurnCounter({ current }: TurnCounterProps) {
  return (
    <div className="relative group">
      <div
        className="w-16 h-16 hex-counter flex items-center justify-center"
        style={{ boxShadow: '0 4px 12px rgba(232, 98, 44, 0.4)' }}
      >
        <div className="text-center">
          <div className="text-2xl font-bold text-white leading-none" style={{ fontFamily: 'var(--font-serif)' }}>
            {current}
          </div>
          <div className="text-[10px] text-parchment/80">回合</div>
        </div>
      </div>
      {/* 回合悬浮提示 */}
      <div className="stance-tooltip" style={{ width: 160 }}>
        <div className="stance-tooltip-title" style={{ color: '#e8622c' }}>第 {current} 回合</div>
        <div className="stance-tooltip-desc">每回合获得能量并抽牌，打出卡牌消耗能量。</div>
      </div>
    </div>
  );
}
