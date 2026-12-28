import { IconCalendarMonth } from '@tabler/icons-react';
import { activityFor, nextReplies, periods, sum, type Scope } from './fixtures';
import { StackedBreakdown } from './charts';

const number = new Intl.NumberFormat('en-US');

function DailyVolume({ current, previous }: Pick<ReturnType<typeof activityFor>, 'current' | 'previous'>) {
  const top = 2 * Math.ceil(Math.max(2, ...current, ...previous) / 2);
  const coordinates = (values: number[]) => values.map((value, day) => `${day * 580 / 29},${100 - 100 * value / top}`).join(' ');
  const currentPoints = coordinates(current);
  return <figure className="daily" data-element="Daily prompt comparison chart">
    <figcaption className="section-head">
      <h3>Daily prompt volume</h3>
      <div className="legend"><span>Apr</span><span>Mar</span></div>
    </figcaption>
    <div className="plot" role="img" aria-label={`Prompts by day in each window. Apr: ${current.join(', ')}. Mar: ${previous.join(', ')}.`}>
      <div className="axis-y" aria-hidden="true"><span>{top}</span><span>{top / 2}</span><span>0</span></div>
      <svg viewBox="0 0 580 100" preserveAspectRatio="none" aria-hidden="true">
        <path className="plot-grid" d="M0 0H580 M0 50H580 M0 100H580" vectorEffect="non-scaling-stroke" />
        <polygon className="plot-area" points={`0,100 ${currentPoints} 580,100`} />
        <polyline className="plot-prior" points={coordinates(previous)} vectorEffect="non-scaling-stroke" />
        <polyline className="plot-current" points={currentPoints} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="axis-x" aria-hidden="true"><span>Day 1</span><span>15</span><span>30</span></div>
    </div>
  </figure>;
}

export function LocalActivity({ scope }: { scope: Scope }) {
  const activity = activityFor(scope);
  const difference = activity.total - activity.previousTotal;
  const replyTones = ['teal', 'gray', 'blue', 'amber'] as const;
  const rows = activity.replyRows.map(({ action, counts }) => ({ label: action, counts }));
  const mostProblemReports = [...rows].sort((a, b) => b.counts[3]! - a.counts[3]!)[0];
  return <section className="surface activity" aria-labelledby="activity-heading" data-element="Local activity dashboard">
    <div className="section-head surface-header">
      <div><h2 id="activity-heading">Local activity</h2><p className="muted note">Two complete 30-day windows</p></div>
      <span className="date-year"><IconCalendarMonth size={14} aria-hidden="true" /> 2026</span>
    </div>
    <div className="periods" data-element="Date windows and today">
      <div className="period period-current"><span>{periods.current.label}</span><strong>{number.format(activity.total)}</strong><small>prompts</small></div>
      <div className="period"><span>{periods.previous.label}</span><strong>{number.format(activity.previousTotal)}</strong><small>prompts</small></div>
      <div className="period period-today"><span>Today, {periods.today.label}</span><strong>{number.format(activity.today)}</strong><small>excluded above</small></div>
    </div>
    <p className="comparison">{difference === 0 ? 'No change from the previous window' : `${difference > 0 ? '+' : '−'}${number.format(Math.abs(difference))} prompts vs. the previous window`}</p>
    <DailyVolume current={activity.current} previous={activity.previous} />
    <section className="activity-details" data-element="Next replies after agent actions">
      <h3>What you did after the agent</h3>
      <p className="muted note">{activity.matchedReplies} of {activity.total} prompts matched a recorded agent action. Reply types are estimated.</p>
      <StackedBreakdown rows={rows} series={nextReplies.map((label, index) => ({ label, tone: replyTones[index]! }))} countLabel="replies" />
      {mostProblemReports && mostProblemReports.counts[3]! > 0 && <p className="chart-insight">
        <strong>Most problem reports: {mostProblemReports.label.toLowerCase()}.</strong> {mostProblemReports.counts[3]} of {sum(mostProblemReports.counts)} linked replies reported a problem. That doesn’t establish a missed requirement.
      </p>}
    </section>
  </section>;
}
