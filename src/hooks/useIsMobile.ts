import { useEffect, useState } from 'react';

const COMPACT_VIEWPORT = '(max-height: 500px) and (orientation: landscape)';

export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia(COMPACT_VIEWPORT).matches
  );

  useEffect(() => {
    const mq = window.matchMedia(COMPACT_VIEWPORT);
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  return isMobile;
}
