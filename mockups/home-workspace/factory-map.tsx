import { ActionIcon, Badge, Button, Menu, Select, UnstyledButton } from '@mantine/core';
import { IconArrowLeft, IconArrowUpRight, IconChevronDown, IconDots, IconGitBranch, IconMapPin, IconRefresh, IconRobot } from '@tabler/icons-react';
import { useState } from 'react';
import { isAttention, isPast, otherRepo, repo, stageLabel, stations, type Run, type Station } from './sample';
import { reworkLabels, StationMap } from './station-map';

export type Open = (title: string, context: string, detail?: string) => void;
export type OpenRun = (run: Run) => void;

function RunMeta({ run }: { run: Run }) {
  return <small><IconGitBranch size={13} aria-hidden /><span>{run.repo}</span><span className="run-id">{run.id}</span></small>;
}

function RunStatus({ run }: { run: Run }) {
  return <Badge variant="light" color={isAttention(run) ? 'yellow' : run.status === 'Done' ? 'teal' : run.status === 'In progress' ? 'blue' : 'gray'} radius="sm" className="status">{run.status}</Badge>;
}

function RunMenu({ run, open, openRun }: { run: Run; open: Open; openRun: OpenRun }) {
  return <Menu shadow="sm" position="bottom-end" withinPortal>
    <Menu.Target><ActionIcon size={28} variant="subtle" color="gray" aria-label={`Actions for ${run.id}`}><IconDots size={17} /></ActionIcon></Menu.Target>
    <Menu.Dropdown><Menu.Item onClick={() => openRun(run)}>Open session</Menu.Item><Menu.Item onClick={() => open(run.title, 'Run details preview', run.note ?? `${run.id} / ${stageLabel(run)}`)}>Run details</Menu.Item></Menu.Dropdown>
  </Menu>;
}

function RunList({ label, id, runs, open, openRun, expanded, setExpanded, selected, select }: {
  label: string; id: string; runs: Run[]; open: Open; openRun: OpenRun; expanded: boolean; setExpanded: (value: boolean) => void; selected?: Run; select?: (id: string) => void;
}) {
  if (!runs.length) return null;
  return <section className="surface run-section" aria-label={label} data-element={label}>
    <UnstyledButton className="group-toggle" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}><span>{label}</span><span className="count">{runs.length}</span><IconChevronDown size={15} className="disclosure" data-open={expanded} aria-hidden /></UnstyledButton>
    <div id={id} hidden={!expanded}>{runs.map(run => {
      const locate = select && run.status !== 'Cancelled' && run.status !== 'Queued';
      return <article key={run.id} className="run-row">
        <div className="run-line">
          <div className="run-copy">
            <strong>{run.title}</strong>
            <RunMeta run={run} />
          </div>
          <div className="run-actions">
            {locate && run.status !== 'Done' && <span className="run-stage">{stageLabel(run)}</span>}
            <RunStatus run={run} />
            {locate && <ActionIcon size={28} color={selected?.id === run.id ? 'blue' : 'gray'} variant={selected?.id === run.id ? 'light' : 'subtle'} aria-label={`Locate ${run.id} on Factory map`} aria-pressed={selected?.id === run.id} onClick={() => select(run.id)}><IconMapPin size={16} /></ActionIcon>}
            <ActionIcon size={28} color="gray" variant="subtle" aria-label={`Open session for ${run.id}`} onClick={() => openRun(run)}><IconArrowUpRight size={16} /></ActionIcon>
            <RunMenu run={run} open={open} openRun={openRun} />
          </div>
        </div>
        {selected?.id === run.id && run.returnedFrom && run.stage === 'implement' && !isPast(run) && <p className="rework-note">{reworkLabels[run.returnedFrom]}</p>}
        {run.note && <p className="run-note">{run.note}</p>}
      </article>;
    })}</div>
  </section>;
}

export function FactoryDetails({ runs, open, openRun, onClose, showAgent }: { runs: Run[]; open: Open; openRun: OpenRun; onClose?: () => void; showAgent: boolean }) {
  const [repository, setRepository] = useState('All repositories');
  const [status, setStatus] = useState('All statuses');
  const [selectedId, setSelectedId] = useState<string>();
  const [stationFilter, setStationFilter] = useState<Station>();
  const [activeOpen, setActiveOpen] = useState(true);
  const [queueOpen, setQueueOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const filtered = runs.filter(run => repository === 'All repositories' || run.repo === repository).filter(run => {
    if (status === 'Needs attention') return isAttention(run);
    if (status === 'Run history') return isPast(run);
    return status === 'All statuses' || status === run.status;
  });
  const history = filtered.filter(isPast);
  const queue = filtered.filter(run => run.status === 'Queued');
  const order = Object.keys(stations);
  const active = filtered.filter(run => !isPast(run) && run.status !== 'Queued').sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage));
  const mapped = [...active, ...history.filter(run => run.status === 'Done')];
  const graphVisible = status !== 'Queued' && status !== 'Run history';
  const visibleActive = stationFilter ? active.filter(run => run.stage === stationFilter) : active;
  const visibleQueue = stationFilter ? [] : queue;
  const visibleHistory = stationFilter === 'done' ? history.filter(run => run.status === 'Done') : stationFilter ? [] : history;
  const selected = mapped.find(run => run.id === selectedId);
  function filterStation(station?: Station) {
    const next = station === stationFilter ? undefined : station;
    setStationFilter(next);
    setSelectedId(undefined);
    if (next === 'done') setHistoryOpen(true);
    else if (next) setActiveOpen(true);
  }
  function togglePin(id: string) {
    setSelectedId(current => current === id ? undefined : id);
  }
  return <section className="factory-details" aria-label="Tiny Software Factory" data-element="Tiny Software Factory details">
    <div className="section-bar"><h2 className="section-title"><IconRobot /> Tiny Software Factory</h2>{onClose && <Button variant="subtle" color="gray" size="compact-sm" leftSection={<IconArrowLeft size={15} />} onClick={onClose}>Overview</Button>}</div>
    <div className="surface factory-graph">
      <div className="filters">
        <Select aria-label="Repository" size="xs" allowDeselect={false} value={repository} onChange={value => { if (!value) return; setRepository(value); filterStation(); }} data={['All repositories', repo, otherRepo]} />
        <Select aria-label="Run status" size="xs" allowDeselect={false} value={status} onChange={value => { if (!value) return; setStatus(value); filterStation(); if (value === 'Queued') setQueueOpen(true); if (value === 'Run history') setHistoryOpen(true); }} data={['All statuses', 'Needs attention', 'In progress', 'Queued', 'Run history']} />
        <ActionIcon variant="subtle" color="gray" size={30} aria-label="Reload Factory runs" loading={refreshing} onClick={() => { setRefreshing(true); window.setTimeout(() => setRefreshing(false), 350); }}><IconRefresh size={16} /></ActionIcon>
      </div>
      {!filtered.length && !stationFilter && <p className="empty">{runs.length ? 'No matching runs.' : 'No Factory runs yet.'}</p>}
      {graphVisible && <StationMap runs={mapped} selected={selected} stationFilter={stationFilter} select={filterStation} showAgent={showAgent} />}
    </div>
    <div id="factory-runs" className="run-sections">
      {stationFilter && <div className="stage-filter-bar">
        <strong role="status">{stations[stationFilter]}: {visibleActive.length + visibleHistory.length} {(visibleActive.length + visibleHistory.length) === 1 ? 'run' : 'runs'}</strong>
        <Button size="compact-sm" variant="subtle" color="gray" onClick={() => filterStation()}>Clear filter</Button>
      </div>}
      {stationFilter && !visibleActive.length && !visibleHistory.length && <p className="surface empty">No runs at this stage.</p>}
      <RunList label="Active runs" id="active-rows" runs={visibleActive} open={open} openRun={openRun} expanded={activeOpen} setExpanded={setActiveOpen} selected={selected} select={togglePin} />
      <RunList label="Queued" id="queue-rows" runs={visibleQueue} open={open} openRun={openRun} expanded={queueOpen} setExpanded={setQueueOpen} />
      <RunList label="Run history" id="history-rows" runs={visibleHistory} open={open} openRun={openRun} expanded={historyOpen} setExpanded={setHistoryOpen} selected={graphVisible ? selected : undefined} select={graphVisible ? togglePin : undefined} />
    </div>
  </section>;
}
