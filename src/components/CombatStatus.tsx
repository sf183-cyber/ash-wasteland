import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { CombatGlyph, type CombatGlyphName } from './CombatGlyph';
import { getCombatStatus, type StatusTone } from '../data/combatStatus';
import type { BuffStack } from '../types';

interface ActiveTip { id: string; trigger: HTMLButtonElement; pinned: boolean }

interface TooltipController {
  active: ActiveTip | null;
  preview: (id: string, trigger: HTMLButtonElement) => void;
  leave: (id: string) => void;
  toggle: (id: string, trigger: HTMLButtonElement) => void;
  dismiss: (id: string) => void;
}

const TipContext = createContext<TooltipController | null>(null);

export function CombatStatusProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<ActiveTip | null>(null);
  const preview = useCallback((id: string, trigger: HTMLButtonElement) => {
    setActive(current => current?.pinned || current?.id === id ? current : { id, trigger, pinned: false });
  }, []);
  const leave = useCallback((id: string) => {
    setActive(current => current?.id === id && !current.pinned ? null : current);
  }, []);
  const toggle = useCallback((id: string, trigger: HTMLButtonElement) => {
    setActive(current => current?.id === id && current.pinned ? null : { id, trigger, pinned: true });
  }, []);
  const dismiss = useCallback((id: string) => {
    setActive(current => current?.id === id ? null : current);
  }, []);

  useEffect(() => {
    if (!active) return;
    const outside = (event: PointerEvent) => {
      if (!active.trigger.contains(event.target as Node)) dismiss(active.id);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      event.preventDefault();
      dismiss(active.id);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [active, dismiss]);

  return <TipContext.Provider value={{ active, preview, leave, toggle, dismiss }}>{children}</TipContext.Provider>;
}

interface StatusBadgeProps {
  statusId: string;
  label: string;
  description: string;
  category: string;
  tone: StatusTone;
  glyph: CombatGlyphName;
  value?: string | number;
  secondary?: CombatGlyphName;
  detail?: ReactNode;
  kind?: 'effect' | 'block' | 'orb' | 'stance' | 'intent';
  showLabel?: boolean;
}

function StatusPopover({
  anchor, id, label, description, category, tone, glyph, value, detail,
}: StatusBadgeProps & { anchor: RefObject<HTMLButtonElement | null>; id: string }) {
  const popup = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const trigger = anchor.current;
      const target = popup.current;
      if (!trigger || !target) return;
      const a = trigger.getBoundingClientRect();
      const { width, height } = target.getBoundingClientRect();
      const gutter = 8;
      const gap = 7;
      const left = Math.max(gutter, Math.min(window.innerWidth - width - gutter, a.left + (a.width - width) / 2));
      const above = a.top - height - gap;
      const below = a.bottom + gap;
      const top = Math.max(gutter, Math.min(window.innerHeight - height - gutter, above >= gutter ? above : below));
      target.style.left = left + 'px';
      target.style.top = top + 'px';
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    const observer = new ResizeObserver(place);
    if (popup.current) observer.observe(popup.current);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor]);

  return createPortal(
    <div className="ash-status-popover" data-tone={tone} id={id} role="tooltip" ref={popup}>
      <div className="ash-status-popover-head">
        <span className="ash-status-popover-glyph"><CombatGlyph name={glyph} /></span>
        <div><div className="ash-status-popover-category">{category}</div><strong>{label}</strong></div>
        {value !== undefined && <span className="ash-status-popover-value">{value}</span>}
      </div>
      <div className="ash-status-popover-desc">{description}</div>
      {detail && <div className="ash-status-popover-detail">{detail}</div>}
    </div>,
    document.body,
  );
}

export function CombatStatusBadge(props: StatusBadgeProps) {
  const { statusId, label, tone, glyph, value, secondary, kind = 'effect', showLabel } = props;
  const id = useId();
  const anchor = useRef<HTMLButtonElement>(null);
  const controller = useContext(TipContext);
  const dismiss = controller?.dismiss;
  useEffect(() => () => dismiss?.(id), [dismiss, id]);
  const active = controller?.active?.id === id;
  const pinned = active && controller?.active?.pinned;
  const tooltipId = id + '-tip';

  return (
    <>
      <button
        type="button"
        className={'ash-status-badge' + (kind === 'effect' ? ' sts-buff-icon' : '')}
        data-status-id={statusId}
        data-tone={tone}
        data-kind={kind}
        data-open={active || undefined}
        ref={anchor}
        aria-label={label + (value !== undefined ? ' ' + value : '')}
        aria-describedby={active ? tooltipId : undefined}
        onPointerEnter={event => {
          if (event.pointerType === 'mouse') controller?.preview(id, event.currentTarget);
        }}
        onPointerLeave={() => controller?.leave(id)}
        onFocus={event => {
          if (event.currentTarget.matches(':focus-visible')) controller?.preview(id, event.currentTarget);
        }}
        onBlur={() => controller?.leave(id)}
        onKeyDown={event => {
          if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
        }}
        onClick={event => {
          event.stopPropagation();
          controller?.toggle(id, event.currentTarget);
        }}
        aria-expanded={!!pinned}
      >
        <span className="ash-status-badge-mark"><CombatGlyph name={glyph} /></span>
        {secondary && <span className="ash-status-badge-secondary"><CombatGlyph name={secondary} /></span>}
        {showLabel && <span className="ash-status-badge-label">{label}</span>}
        {value !== undefined && <span className={'ash-status-badge-value' + (kind === 'effect' ? ' sts-buff-stack' : '')}>{value}</span>}
      </button>
      {active && <StatusPopover {...props} anchor={anchor} id={tooltipId} />}
    </>
  );
}

export function CombatBlockBadge({ value, enemy = false }: { value: number; enemy?: boolean }) {
  return <CombatStatusBadge statusId="block" kind="block" label="格挡" value={value} category="防护" tone="guard" glyph="shield"
    description={enemy ? '抵消受到的伤害。部分敌人的格挡可以跨回合保留。' : '抵消受到的伤害。通常在你的回合开始时清除。'} />;
}

export function CombatStatusRail({ buffs, label }: { buffs: BuffStack[]; label: string }) {
  if (!buffs.length) return null;
  return (
    <div className="ash-status-rail" role="group" aria-label={label}>
      {buffs.map(buff => {
        const info = getCombatStatus(buff.id, buff.amount);
        return <CombatStatusBadge key={buff.id} statusId={buff.id} glyph={info.glyph} tone={info.tone}
          category={info.category} label={info.name} description={info.desc} value={buff.amount} />;
      })}
    </div>
  );
}
