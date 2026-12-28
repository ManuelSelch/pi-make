import { Button, Text, UnstyledButton } from "@mantine/core";
import { IconArrowUpRight, IconChevronDown, IconChevronRight, IconFileCheck, IconRefresh, IconRobot } from "@tabler/icons-react";
import { useId, useState, type ReactNode } from "react";
import { FactoryHomeBoard, homeStage, needsAttention, useRetryChecks, type HomeBoardProps, type HomeRepo, type HomeRun } from "./HomeBoard.js";
import { overviewStyles } from "./home-styles.js";

const stages = ["Build", "Merge / checks", "Review", "Push / CI"];
const maxHandoffs = 3;
type Entry = { repo: HomeRepo; run: HomeRun };
type Actions = Omit<HomeBoardProps, "snapshot">;

export function FactoryHomeSection({ children }: { children: ReactNode }) {
  const heading = useId();
  return <section className="sf-home-overview" aria-labelledby={heading}>
    <style>{overviewStyles}</style>
    <h2 className="sf-home-section-heading" id={heading}><IconRobot size={16} aria-hidden/> Factory</h2>
    <div className="sf-home-summary">{children}</div>
  </section>;
}

function StageCounts({ entries }: { entries: Entry[] }) {
  const counts = stages.map(() => ({ active: 0, waiting: 0 }));
  for (const { run } of entries) {
    const count = counts[run.returnedFrom ? 0 : homeStage[run.phase]];
    if (!count) continue;
    count.active++;
    if (needsAttention(run)) count.waiting++;
  }
  return <ol className="sf-home-stages" aria-label="Active runs by stage">
    {stages.map((label, index) => {
      const { active, waiting } = counts[index]!;
      return <li key={label} data-state={waiting ? "waiting" : active ? "active" : "idle"} aria-label={`${label}: ${active} active, ${waiting} need attention`}>
        <span className="sf-home-count">{active}</span><span>{label}</span>
      </li>;
    })}
  </ol>;
}

function Handoff({ repo, run, openReview, openSession, retryChecks }: Entry & Actions) {
  const { retry, retrying, retryFailed } = useRetryChecks(() => retryChecks(repo, run));
  const canOpen = Boolean(run.sessionId || run.sessionPath);
  const action = run.issue === "approval" ? { label: "Review code", icon: IconFileCheck, run: () => openReview(repo, run) }
    : run.canRetryChecks ? { label: "Retry local checks", icon: IconRefresh, run: () => { void retry(); } }
    : canOpen ? { label: run.issue === "question" ? "Open agent discussion" : run.issue === "paused" ? "Open session to continue" : "Open session for review", icon: IconArrowUpRight, run: () => openSession(run) }
    : undefined;
  const copy = <span className="sf-home-handoff-copy"><strong>{run.title}</strong><small>{run.issue === "paused" ? "Paused — continue in session" : action?.label ?? (run.issue === "question" ? "Question" : "Needs review")} / {repo.repository}</small></span>;
  return <li>
    {action ? <UnstyledButton type="button" className="sf-home-handoff-row" aria-label={`${action.label}: ${run.title} (${repo.repository} ${run.ticket})`}
      aria-busy={retrying || undefined} disabled={retrying} onClick={action.run}>
      <action.icon size={16} aria-hidden/>{copy}<IconChevronRight size={14} className="sf-home-handoff-chevron" aria-hidden/>
    </UnstyledButton> : <div className="sf-home-handoff-row">{copy}</div>}
    {retryFailed && <Text className="sf-home-handoff-error" size="xs" c="orange" role="status">Could not queue local checks.</Text>}
  </li>;
}

export function FactoryHomeOverview({ snapshot, ...actions }: HomeBoardProps) {
  const workflow = useId();
  const [expanded, setExpanded] = useState(false);
  const entries = snapshot.repositories.filter(repo => repo.board.status === "ready")
    .flatMap(repo => repo.board.active.map(run => ({ repo, run })));
  const waiting = entries.filter(({ run }) => needsAttention(run));
  const replies = entries.filter(({ run }) => run.replyQueued).length;
  const remaining = waiting.length - maxHandoffs;
  const unavailable = snapshot.repositories.filter(repo => repo.board.status === "unavailable");
  return <>
    <FactoryHomeSection>
      {snapshot.status === "unavailable" && <Text role="status" c="orange" size="sm">Factory could not load its repositories.</Text>}
      {unavailable.map(repo => <Text key={repo.repositoryId} role="status" c="orange" size="sm">{repo.repository} is unavailable.</Text>)}
      {!!entries.length && <StageCounts entries={entries}/>}
      {replies > 0 && <Text role="status" size="sm" c="dimmed">{replies === 1 ? "Reply queued" : `${replies} replies queued`}</Text>}
      {waiting.length ? <section className="sf-home-handoffs" aria-label="Needs you">
        <h3>Needs you <small>{waiting.length}</small></h3>
        <ul>{waiting.slice(0, maxHandoffs).map(entry => <Handoff key={`${entry.repo.repositoryId}/${entry.run.id}`} {...entry} {...actions}/>)}</ul>
      </section> : !!entries.length && <Text size="sm" c="dimmed">{unavailable.length ? "Nothing needs your attention in available repositories." : "Nothing needs your attention."}</Text>}
      {!entries.length && snapshot.status === "ready" && (snapshot.repositories.length === 0 || unavailable.length !== snapshot.repositories.length) && <Text size="sm" c="dimmed">
        {snapshot.repositories.length ? "No active Factory runs." : "Configure Factory from a session in a mapped repository."}
      </Text>}
      <Button className="sf-home-workflow-toggle" type="button" size="compact-sm" variant="subtle" color="gray" leftSection={<IconChevronDown size={14} aria-hidden/>}
        aria-expanded={expanded} aria-controls={workflow} onClick={() => setExpanded(value => !value)}>
        {expanded ? "Hide full workflow" : `Show full workflow${remaining > 0 ? ` (${remaining} more need you)` : ""}`}
      </Button>
    </FactoryHomeSection>
    <section className="sf-home-workflow" id={workflow} aria-label="Factory workflow" hidden={!expanded}>
      <h2 className="sf-home-section-heading">Factory workflow</h2>
      <FactoryHomeBoard snapshot={snapshot} {...actions}/>
    </section>
  </>;
}
