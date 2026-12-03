import { useEffect } from 'react';

// ============================================================
// 全局键盘操作
// ============================================================
// 改造前整个 src 下 onKeyDown / keydown / KeyboardEvent 零匹配 ——
// 纯鼠标操作，打牌要靠精确点击手牌扇形区，长时间玩非常累。
//
// 键位：
//   1..9 / 0      打出第 1..10 张手牌（需要目标的牌自动选第一个存活敌人）
//   空格 / 回车    结束回合
//   Q / W / E     使用第 1..3 瓶药水
//   Esc           关闭浮层 / 取消选牌与指定目标
// ============================================================

export interface KeyboardHandlers {
  /** 数字键：1..10（'0' 映射为 10） */
  onNumber?: (n: number) => void;
  /** 空格或回车 */
  onEndTurn?: () => void;
  /** Q/W/E：1..3 */
  onPotion?: (n: number) => void;
  /** Esc */
  onEscape?: () => void;
  /** 其它任意单键（小写字母，已在上面几类之外的键） */
  onKey?: (key: string) => void;
  /** 是否额外拦截 Esc（有浮层/选牌/指定目标时用） */
  captureEscape?: boolean;
}

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/**
 * @param enabled 整体开关（不在玩家可操作状态时应传 false）
 */
export function useKeyboardShortcuts(
  enabled: boolean,
  handlers: KeyboardHandlers
): void {
  const {
    onNumber, onEndTurn, onPotion, onEscape, onKey, captureEscape,
  } = handlers;

  useEffect(() => {
    const hasAnyHandler = !!(onNumber || onEndTurn || onPotion || onEscape || onKey);
    if (!hasAnyHandler) return;

    const handleKey = (e: KeyboardEvent) => {
      // 组合键一律不拦（Ctrl+C / Cmd+R 等）
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;

      // Esc 单独放行：它用于「关闭浮层」，即使 enabled=false 也应该能用
      if (e.key === 'Escape') {
        if (!captureEscape && !enabled) return;
        if (onEscape) {
          e.preventDefault();
          onEscape();
        }
        return;
      }

      if (!enabled) return;

      // 数字键：1-9 → 1-9，0 → 10
      if (onNumber && /^[0-9]$/.test(e.key)) {
        const n = e.key === '0' ? 10 : Number(e.key);
        e.preventDefault();
        onNumber(n);
        return;
      }

      if (onEndTurn && (e.key === ' ' || e.key === 'Spacebar' || e.key === 'Enter')) {
        if (e.target instanceof HTMLElement && e.target.closest('button, [role="button"], a[href]')) return;
        e.preventDefault();
        onEndTurn();
        return;
      }

      if (onPotion) {
        const k = e.key.toLowerCase();
        const idx = k === 'q' ? 1 : k === 'w' ? 2 : k === 'e' ? 3 : 0;
        if (idx > 0) {
          e.preventDefault();
          onPotion(idx);
          return;
        }
      }

      // 兜底：单字母键（D 看牌组 / R 看遗物 之类）
      if (onKey && e.key.length === 1) {
        e.preventDefault();
        onKey(e.key.toLowerCase());
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [enabled, onNumber, onEndTurn, onPotion, onEscape, onKey, captureEscape]);
}
