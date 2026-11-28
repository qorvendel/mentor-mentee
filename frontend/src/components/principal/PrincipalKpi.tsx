import React from 'react';

export type PdTone = 'navy' | 'gold' | 'green' | 'amber' | 'red' | 'violet' | 'cyan';

interface TonePaint {
  /** Icon tile background. */
  bg: string;
  /** Icon glyph colour. */
  fg: string;
}

/**
 * Icon-tile paint per tone. All values are existing design-system tokens so the
 * Principal KPI grid stays visually consistent with the rest of the product.
 */
export const PD_TONE_PAINT: Record<PdTone, TonePaint> = {
  navy: { bg: 'var(--primary-lighter)', fg: 'var(--primary)' },
  gold: { bg: 'var(--accent-light)', fg: 'var(--accent-text)' },
  green: { bg: 'var(--tone-success-bg)', fg: 'var(--tone-success-fg)' },
  amber: { bg: 'var(--tone-warning-bg)', fg: 'var(--tone-warning-fg)' },
  red: { bg: 'var(--tone-danger-bg)', fg: 'var(--tone-danger-fg)' },
  violet: { bg: 'var(--tone-violet-bg, rgba(139, 92, 246, 0.14))', fg: 'var(--tone-violet-fg, #6D28D9)' },
  cyan: { bg: 'var(--tone-info-bg)', fg: 'var(--tone-info-fg)' },
};

export interface PrincipalKpiCardProps {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon: React.ReactNode;
  tone?: PdTone;
}

/**
 * A single executive KPI card: icon tile, label, prominent value and an
 * optional supporting hint. The card only ever renders the values it is given —
 * it performs no arithmetic and never invents a trend.
 */
export const PrincipalKpiCard: React.FC<PrincipalKpiCardProps> = ({
  label,
  value,
  hint,
  icon,
  tone = 'navy',
}) => {
  const paint = PD_TONE_PAINT[tone];
  return (
    <div className={`pd-kpi tone-${tone}`}>
      <div className="pd-kpi-icon" style={{ background: paint.bg, color: paint.fg }} aria-hidden="true">
        {icon}
      </div>
      <div className="pd-kpi-body">
        <div className="pd-kpi-label">{label}</div>
        <div className="pd-kpi-value">{value}</div>
        {hint ? <div className="pd-kpi-hint">{hint}</div> : null}
      </div>
    </div>
  );
};

export default PrincipalKpiCard;
