import { sum } from './fixtures';

type Row = { label: string; counts: readonly number[] };
type Series = { label: string; tone: 'blue' | 'teal' | 'amber' | 'gray' };

export function StackedBreakdown({ rows, series, mode = 'share', countLabel }: {
  rows: readonly Row[]; series: readonly Series[]; mode?: 'share' | 'count'; countLabel: string;
}) {
  const maximum = Math.max(1, ...rows.map(row => sum(row.counts)));
  return <div className="breakdown">
    {rows.map(({ label, counts }) => {
      const total = sum(counts);
      return <div className="breakdown-row" key={label}>
        <p><strong>{label}</strong><small>{total} {countLabel}</small></p>
        <div className="breakdown-track" role="img" aria-label={`${label}: ${series.map(({ label }, i) => `${counts[i] ?? 0} ${label}`).join(', ')}`}>
          <div className="breakdown-fill" style={{ width: `${mode === 'count' ? total / maximum * 100 : total ? 100 : 0}%` }}>
            {series.map(({ label, tone }, i) => {
              const count = counts[i] ?? 0;
              return count > 0 && <span aria-hidden="true" key={label} className={`chart-${tone}`} style={{ flexGrow: count }} title={`${label}: ${count}`}>
                {total && count / total >= 0.18 ? count : ''}
              </span>;
            })}
          </div>
        </div>
      </div>;
    })}
    <ul className="breakdown-legend">{series.map(({ label, tone }) => <li key={label}><span className={`chart-${tone}`} aria-hidden="true" />{label}</li>)}</ul>
  </div>;
}
