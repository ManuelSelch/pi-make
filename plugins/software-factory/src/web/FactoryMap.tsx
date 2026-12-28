import { UnstyledButton } from "@mantine/core";
import { useId } from "react";
import type { Board } from "../contract.js";

export const stations = ["Working", "Sync with main", "Local checks", "Branch CI", "Approval", "Publish to main", "CI on main"] as const;
export type Station = (typeof stations)[number];
const phaseStation: Record<Board["active"][number]["phase"], Station> = {
  Queued: "Working", Working: "Working", Merge: "Sync with main", "Local checks": "Local checks", "Branch CI": "Branch CI",
  Approval: "Approval", Push: "Publish to main", "CI on main": "CI on main", Done: "CI on main",
};
export const runStation = (run: Board["active"][number]) => run.returnedFrom ? "Working" : phaseStation[run.phase];
export const returnLabels = { Merge: "Merge conflict", "Local checks": "Fixing local checks", "Branch CI": "Fixing branch CI failure", Approval: "Changes requested", "CI on main": "Fixing main CI failure" };
const reasons = { Merge: "Merge conflict", "Local checks": "Checks fail", "Branch CI": "Branch CI fails", Approval: "Changes requested", "CI on main": "Main CI fails" };
const sources = Object.keys(reasons) as (keyof typeof reasons)[];
const width = 1200, height = 231, centerY = 106, cardWidth = 124, cardHeight = 68, reworkY = 185;
const x = (station: Station) => 75 + stations.indexOf(station) * 150;

export function FactoryMap({ counts, filter, onFilter, returnedFrom, located }: {
  counts: ReadonlyMap<Station, number>; filter?: Station; onFilter(station: Station): void;
  returnedFrom?: keyof typeof reasons; located?: Station;
}) {
  const marker = useId();
  const top = centerY - cardHeight / 2, bottom = centerY + cardHeight / 2;
  const repair = (from: number) => `M${from} ${bottom}V${reworkY - 10}Q${from} ${reworkY} ${from - 10} ${reworkY}H85Q75 ${reworkY} 75 ${reworkY - 10}V${bottom + 3}`;
  const targetMoved = (from: number) => `M${from} ${top}V44Q${from} 34 ${from - 10} 34H235Q225 34 225 44V${top - 3}`;
  // WebKit skips the scroll region in the Tab order without an explicit focus stop.
  return <section className="sf-map-scroll" aria-label="Factory map" aria-description="Runs exit as Done after successful CI." tabIndex={0 /* NOSONAR: S6845 */}>
    <div className="sf-map" style={{ aspectRatio: `${width} / ${height}` }}>
      <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">
        <defs>{(["forward", "back", "selected"] as const).map(kind => <marker key={kind} id={`${marker}-${kind}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path className={`sf-edge-tip ${kind}`} d="M1 1L7 4L1 7"/></marker>)}</defs>
        {stations.slice(0, -1).map((station, index) => <path key={station} className="sf-edge forward" d={`M${x(station) + cardWidth / 2} ${centerY}H${x(stations[index + 1]!) - cardWidth / 2 - 3}`} markerEnd={`url(#${marker}-forward)`}/>)}
        <path className="sf-edge forward" d={`M${x("CI on main") + cardWidth / 2} ${centerY}H1100`} markerEnd={`url(#${marker}-forward)`}/>
        <text x="1110" y={centerY} dominantBaseline="middle">Done</text>
        <path className="sf-edge forward sf-edge-optional" d={targetMoved(x("Publish to main"))} markerEnd={`url(#${marker}-forward)`}/>
        <path className="sf-edge forward sf-edge-optional" d={`M${x("Local checks")} ${top}V44Q${x("Local checks")} 34 ${x("Local checks") - 10} 34`}/>
        <text x="525" y="23" textAnchor="middle">Target branch moved</text>
        <path className="sf-edge back" d={repair(x("CI on main"))} markerEnd={`url(#${marker}-back)`}/>
        {sources.slice(0, -1).map(source => {
          const from = x(phaseStation[source]);
          return <path key={source} className="sf-edge back" d={`M${from} ${bottom}V${reworkY - 10}Q${from} ${reworkY} ${from - 10} ${reworkY}`}/>;
        })}
        {returnedFrom && <path className="sf-edge selected" d={repair(x(phaseStation[returnedFrom]))} markerEnd={`url(#${marker}-selected)`}/>}
        <text x="75" y="209" textAnchor="middle">Rework</text>
        {sources.map(source => <text key={source} x={x(phaseStation[source])} y="209" textAnchor="middle">{reasons[source]}</text>)}
      </svg>
      {stations.map(station => {
        const count = counts.get(station) ?? 0;
        return <section key={station} className="sf-map-station" data-current={filter === station || located === station} data-occupied={count > 0}
          style={{ left: `${x(station) / width * 100}%`, top: `${centerY / height * 100}%`, width: `${cardWidth / width * 100}%`, height: `${cardHeight / height * 100}%` }}>
          <h3>{station}</h3>
          <UnstyledButton className="sf-map-count" aria-label={`Filter by ${station} (${count} ${count === 1 ? "run" : "runs"})`} aria-pressed={filter === station} aria-controls="sf-factory-runs" onClick={() => onFilter(station)}>{count}</UnstyledButton>
        </section>;
      })}
    </div>
  </section>;
}
