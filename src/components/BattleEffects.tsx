import type { CSSProperties } from 'react';
import type { BattleForm, BattleStyle, BattleTone, MotionVector } from '../constants/anim';

export type AttackImpact = {
  token: number;
  blocked: boolean;
  hits: number;
  style: BattleStyle;
  tone: BattleTone;
  form?: BattleForm;
  heavy?: boolean;
};

export type BattleTrajectory = {
  origin: MotionVector;
  distance: MotionVector;
  duration: number;
  style: 'projectile' | 'wave';
  tone: BattleTone;
  form: BattleForm;
  target: string;
  traced?: boolean;
};

export function BattleTravel({ flight }: { flight: BattleTrajectory }) {
  const { origin, distance, duration, style, tone, form, target, traced } = flight;
  const css = {
    left: origin.x, top: origin.y,
    '--fight-dx': `${distance.x}px`, '--fight-dy': `${distance.y}px`,
    '--fight-angle': `${Math.atan2(distance.y, distance.x)}rad`, '--fight-time': `${duration}ms`,
    '--fight-length': `${Math.hypot(distance.x, distance.y)}px`,
  } as CSSProperties;
  return (
    <i className="ash-battle-travel" data-style={style} data-tone={tone} data-form={form} data-flight-target={target}
      data-traced={traced || undefined} style={css} aria-hidden="true">
      {traced && form === 'fireball' ? (
        <i className="ash-fireball-axis"><span className="ash-fireball-projectile"><b /></span></i>
      ) : form === 'lightning' ? (
        <i className="ash-lightning-axis"><span className="ash-lightning-bolt"><i className="ash-lightning-forks" /><b /></span></i>
      ) : <i><b /></i>}
    </i>
  );
}

export function BattleSwing({ form, tone }: { form?: BattleForm; tone?: BattleTone }) {
  return <i className="ash-weapon-swing" data-form={form} data-tone={tone} aria-hidden="true"><i /><i /></i>;
}

export function BattleImpact({ impact, direction = 1 }: { impact: AttackImpact; direction?: 1 | -1 }) {
  const lightning = impact.form === 'lightning' && !impact.blocked;
  const sparks = lightning ? (impact.heavy ? 13 : 9) : impact.heavy ? 8 : 5;
  const trails = impact.blocked ? 0 : Math.min(impact.hits, 4);
  return (
    <div className="ash-impact-flare" data-impact={impact.blocked ? 'block' : 'hit'} data-style={impact.style}
      data-tone={impact.tone} data-form={impact.form} data-heavy={impact.heavy || undefined} data-direction={direction} aria-hidden="true">
      <i className="ash-impact-core" />
      {lightning && <i className="ash-electric-ring" />}
      {Array.from({ length: trails }, (_, index) => (
        <i className="ash-impact-streak" key={index} style={{ '--streak': index } as CSSProperties} />
      ))}
      {Array.from({ length: sparks }, (_, index) => (
        <i className="ash-impact-spark" key={index} style={{ '--spark-angle': `${index * 360 / sparks + 17}deg`, '--spark-length': `${22 + (index % 3) * 13}px` } as CSSProperties} />
      ))}
    </div>
  );
}
