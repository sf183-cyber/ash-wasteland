// Buff 提示框组件
// PC端：hover 显示；移动端：tap 显示/隐藏
import { useState, useRef, useEffect } from 'react';
import { ANIM } from '../constants/anim';
import type { BuffId } from '../types';
import { getBuffInfo } from '../data/buffInfo';

interface BuffTooltipProps {
  buffId: BuffId;
  amount?: number;
  label?: string;     // 自定义显示文字（如"力"、"易"）
  color?: string;     // 自定义颜色
  children?: React.ReactNode;
}

export function BuffTooltip({ buffId, amount, label, color, children }: BuffTooltipProps) {
  const [show, setShow] = useState(false);
  const [tapToggled, setTapToggled] = useState(false);
  const timerRef = useRef<number | null>(null);
  const info = getBuffInfo(buffId);

  const handleMouseEnter = () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setShow(true);
  };
  const handleMouseLeave = () => {
    setTapToggled(false);
    timerRef.current = window.setTimeout(() => setShow(false), ANIM.buffTooltipHideMs);
  };
  const handleClick = () => {
    // 移动端 tap 切换
    setTapToggled(prev => !prev);
    setShow(true);
  };

  // 点击外部关闭（移动端）
  useEffect(() => {
    if (!tapToggled) return;
    const handler = () => {
      setTapToggled(false);
      setShow(false);
    };
    window.addEventListener('touchstart', handler);
    return () => window.removeEventListener('touchstart', handler);
  }, [tapToggled]);

  const displayLabel = label ?? info.name;
  const displayColor = color ?? (info.isDebuff ? '#a32633' : '#3a8a4a');

  return (
    <div
      className="relative inline-block"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onClick={handleClick}
      style={{ cursor: 'help' }}
    >
      {/* buff 图标主体 */}
      <div
        className="sts-buff-icon"
        style={{
          background: `${displayColor}33`,
          borderColor: displayColor,
          color: '#fff',
        }}
      >
        {displayLabel}
        {amount !== undefined && amount !== 1 && (
          <span className="sts-buff-stack">{amount}</span>
        )}
      </div>

      {/* 提示框 */}
      {show && (
        <div
          className="buff-tooltip"
          style={{
            borderColor: displayColor,
          }}
        >
          <div className="buff-tooltip-title" style={{ color: displayColor }}>
            {info.name}{amount !== undefined && amount > 1 ? ` ×${amount}` : ''}
          </div>
          <div className="buff-tooltip-desc">{info.desc}</div>
          <div className={`buff-tooltip-type ${info.isDebuff ? 'debuff' : 'buff'}`}>
            {info.isDebuff ? '负面状态' : '增益状态'}
          </div>
        </div>
      )}

      {children}
    </div>
  );
}
