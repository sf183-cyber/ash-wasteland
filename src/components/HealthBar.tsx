interface HealthBarProps {
  current: number;
  max: number;
  showText?: boolean;
  height?: string;
}

export function HealthBar({ current, max, showText = true, height = 'h-5' }: HealthBarProps) {
  const percent = Math.max(0, Math.min(100, (current / max) * 100));
  const isLow = percent < 30;

  return (
    <div className="w-full">
      <div className={`relative ${height} hp-bar-bg`}>
        <div
          className="hp-bar-fill h-full"
          style={{
            width: `${percent}%`,
            animation: isLow ? 'pulse-red 1.5s infinite' : 'none',
          }}
        />
      </div>
      {showText && (
        <div className="text-center text-xs mt-0.5 text-parchment-dark">
          {current} / {max}
        </div>
      )}
    </div>
  );
}
