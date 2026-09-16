// 结束回合按钮（椭圆形）
interface EndTurnButtonProps {
  onClick: () => void;
  disabled: boolean;
}

export function EndTurnButton({ onClick, disabled }: EndTurnButtonProps) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="end-turn-btn disabled:opacity-40 disabled:cursor-not-allowed"
    >
      结束回合
    </button>
  );
}
