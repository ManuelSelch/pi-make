import { UnstyledButton } from '@mantine/core';
import { useId } from 'react';
import { stations, type Run, type Station } from '../home-workspace/sample';

const width = 900;
const height = 328;
const mainY = 166;
const agentY = 56;
const cardW = 124;
const cardH = 68;
const reworkY = 268;
const x: Record<Station, number> = { implement: 75, merge: 225, checks: 375, agent: 450, approval: 525, ci: 675, done: 825 };
const main = ['implement', 'merge', 'checks', 'approval', 'ci'] as const;
const reworkSources = ['merge', 'checks', 'approval', 'ci'] as const;

export const reworkLabels: Record<NonNullable<Run['returnedFrom']>, string> = {
  merge: 'Returned after a merge conflict',
  checks: 'Returned from Local checks',
  agent: 'Changes requested in agent review',
  approval: 'Changes requested at approval',
  ci: 'Returned from Push / CI',
};

function StationCard({ station, count, current, filtered, select, offset }: { station: Station; count: number; current: boolean; filtered: boolean; select: (station: Station) => void; offset: number }) {
  return <section className="map-station" style={{ left: `${x[station] / width * 100}%`, top: `${((station === 'agent' ? agentY : mainY) - offset) / (height - offset) * 100}%`, width: `${cardW / width * 100}%`, height: `${cardH / (height - offset) * 100}%` }}
    data-station={station} data-current={current} data-occupied={count > 0} data-element={`${stations[station]} station`}>
    <h3>{stations[station]}</h3>
    <UnstyledButton className="station-count" aria-label={`Filter by ${stations[station]} (${count} ${count === 1 ? 'run' : 'runs'})`} aria-pressed={filtered} aria-controls="factory-runs" onClick={() => select(station)}>{count}</UnstyledButton>
  </section>;
}

export function StationMap({ runs, selected, stationFilter, select, showAgent }: { runs: Run[]; selected?: Run; stationFilter?: Station; select: (station: Station) => void; showAgent: boolean }) {
  const marker = useId();
  const cardBottom = mainY + cardH / 2;
  const top = mainY - cardH / 2;
  const agentBottom = agentY + cardH / 2;
  const agentIn = x.agent - 31;
  const agentOut = x.agent + 31;
  const left = (station: Station) => x[station] - cardW / 2;
  const right = (station: Station) => x[station] + cardW / 2;
  const returnedFrom = selected?.stage === 'implement' ? selected.returnedFrom : undefined;
  const reworkX = returnedFrom && returnedFrom !== 'agent' ? x[returnedFrom] : undefined;
  const offset = showAgent ? 0 : 100;
  const agentActive = selected?.stage === 'agent';
  const agentReturn = selected?.stage === 'implement' && selected.returnedFrom === 'agent';
  return <div className="station-map-scroll" tabIndex={0} role="region" aria-label="Factory map. Rework paths lead back to Implement. Runs exit as Done after successful CI." data-element="Factory station map">
    <div className="station-map" style={{ aspectRatio: `${width} / ${height - offset}` }}>
      <svg viewBox={`0 ${offset} ${width} ${height - offset}`} aria-hidden="true" focusable="false">
        <defs>{(['forward', 'optional', 'rework', 'selected'] as const).map(kind => <marker key={kind} id={`${marker}-${kind}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path className={`edge-tip ${kind}`} d="M1 1L7 4L1 7" /></marker>)}</defs>
        {main.slice(0, -1).map((from, index) => <path key={from} className="map-edge forward" d={`M${right(from)} ${mainY}H${left(main[index + 1]) - 3}`} markerEnd={`url(#${marker}-forward)`} />)}
        <path className="map-edge forward" d={`M${right('ci')} ${mainY}H800`} markerEnd={`url(#${marker}-forward)`}/>
        <text x="810" y={mainY} dominantBaseline="middle" className="edge-label">Done</text>
        {showAgent && <>
          <path className={`map-edge ${agentActive ? 'selected' : 'optional'}`} d={`M${x.checks} ${top}V119Q${x.checks} 110 ${x.checks + 9} 110H${agentIn - 9}Q${agentIn} 110 ${agentIn} 101V${agentBottom + 3}`} markerEnd={`url(#${marker}-${agentActive ? 'selected' : 'optional'})`} />
          <path className="map-edge optional" d={`M${agentOut} ${agentBottom}V101Q${agentOut} 110 ${agentOut + 9} 110H${x.approval - 9}Q${x.approval} 110 ${x.approval} 119V${top - 3}`} markerEnd={`url(#${marker}-optional)`} />
          <path className={`map-edge ${agentReturn ? 'selected' : 'rework'}`} d={`M${left('agent')} ${agentY}H${x.implement + 10}Q${x.implement} ${agentY} ${x.implement} ${agentY + 10}V${top - 3}`} markerEnd={`url(#${marker}-${agentReturn ? 'selected' : 'rework'})`} />
          <text x={x.checks - 10} y="124" textAnchor="end" className="edge-label">Optional</text>
          <text x={x.implement + 75} y="46" className="edge-label return-label">Changes needed</text>
          <text x={x.approval + 10} y="124" className="edge-label">Pass</text>
        </>}
        <path className="map-edge rework" d={`M${x.ci} ${cardBottom}V${reworkY - 10}Q${x.ci} ${reworkY} ${x.ci - 10} ${reworkY}H${x.implement + 10}Q${x.implement} ${reworkY} ${x.implement} ${reworkY - 10}V${cardBottom + 3}`} markerEnd={`url(#${marker}-rework)`} />
        {reworkSources.slice(0, -1).map(station => <path key={station} className="map-edge rework" d={`M${x[station]} ${cardBottom}V${reworkY - 10}Q${x[station]} ${reworkY} ${x[station] - 10} ${reworkY}`} />)}
        {reworkX !== undefined && <path className="map-edge selected" d={`M${reworkX} ${cardBottom}V${reworkY - 10}Q${reworkX} ${reworkY} ${reworkX - 10} ${reworkY}H${x.implement + 10}Q${x.implement} ${reworkY} ${x.implement} ${reworkY - 10}V${cardBottom + 3}`} markerEnd={`url(#${marker}-selected)`} />}
        <text x={x.implement} y="291" textAnchor="middle" className="edge-label return-label">Rework</text>
        <text x={x.merge} y="291" textAnchor="middle" className="edge-label">Merge conflict</text>
        <text x={x.checks} y="291" textAnchor="middle" className="edge-label">Checks fail</text>
        <text x={x.approval} y="291" textAnchor="middle" className="edge-label">Changes requested</text>
        <text x={x.ci} y="291" textAnchor="middle" className="edge-label">CI fails</text>
      </svg>
      {[...main.slice(0, 3), ...(showAgent ? ['agent' as const] : []), ...main.slice(3)].map(station => <StationCard key={station} station={station} count={runs.filter(run => run.stage === station).length} current={stationFilter === station || selected?.stage === station} filtered={stationFilter === station} select={select} offset={offset} />)}
    </div>
  </div>;
}
