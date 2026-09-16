// 检测是否为手机横屏模式
// 判断标准：横屏 + 短边 <= 500px（典型手机横屏高度）
import { useEffect, useState } from 'react';

export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(() => checkMobile());

  useEffect(() => {
    const mq = window.matchMedia('(max-height: 500px) and (orientation: landscape)');
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', handler);
    // 也监听 resize 作为后备
    const resizeHandler = () => setIsMobile(checkMobile());
    window.addEventListener('resize', resizeHandler);
    return () => {
      mq.removeEventListener('change', handler);
      window.removeEventListener('resize', resizeHandler);
    };
  }, []);

  return isMobile;
}

function checkMobile(): boolean {
  if (typeof window === 'undefined') return false;
  // 横屏 + 短边 <= 500 视为手机横屏
  const isLandscape = window.innerWidth > window.innerHeight;
  const shortSide = Math.min(window.innerWidth, window.innerHeight);
  return isLandscape && shortSide <= 500;
}
