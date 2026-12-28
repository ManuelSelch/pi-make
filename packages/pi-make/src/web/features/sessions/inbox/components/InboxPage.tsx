import { useState, type ReactNode } from "react";
import { Alert, Button, Tabs, UnstyledButton } from "@mantine/core";
import { IconActivity, IconAlertCircle, IconCircleCheck, IconClockPause, IconLoader2 } from "@tabler/icons-react";
import type { InboxRow } from "../utils/inbox-model.js";
import { InboxCard } from "./InboxCard.js";
import styles from "./InboxPage.module.css";

export interface InboxPageProps {
  rows: readonly InboxRow[]; later: readonly InboxRow[]; pending: boolean; error?: string; compact?: boolean;
  laterOpen: boolean; onLaterToggle(): void;
  onOpen(row: InboxRow, later: boolean): void; onPark(row: InboxRow): void; onArchive(row: InboxRow): void;
}

const sections = {
  blocked: { label: "Blocked", icon: IconAlertCircle },
  ready: { label: "Ready", icon: IconCircleCheck },
  working: { label: "Working", icon: IconLoader2 },
  later: { label: "Later", icon: IconClockPause },
} as const;

export function InboxPage(p: InboxPageProps) {
  if (!p.rows.length && !p.later.length && !p.error) return null;
  const blocked = p.rows.filter(row => row.status === "blocked");
  const ready = p.rows.filter(row => row.status === "idle");
  const working = p.rows.filter(row => row.status === "running");
  const card = (row: InboxRow, later = false) => <InboxCard key={row.key} row={row} later={later} pending={p.pending}
    onOpen={() => p.onOpen(row, later)} onPark={() => p.onPark(row)} onArchive={() => p.onArchive(row)} />;
  if (p.compact) return <CompactInbox groups={{ blocked, ready, working, later: p.later }} card={card} error={p.error}/>;
  return <div className={styles.inbox}>
    {p.error && <Alert color="red" role="alert">{p.error}</Alert>}
    {blocked.length > 0 && <InboxSection type="blocked" count={blocked.length}>{blocked.map(row => card(row))}</InboxSection>}
    {ready.length > 0 && <InboxSection type="ready" count={ready.length}>{ready.map(row => card(row))}</InboxSection>}
    {working.length > 0 && <WorkingSection count={working.length}>{working.map(row => card(row))}</WorkingSection>}
    {p.later.length > 0 && <InboxSection type="later" count={p.later.length} expanded={p.laterOpen} onToggle={p.onLaterToggle}>
      {p.later.map(row => card(row, true))}
    </InboxSection>}
  </div>;
}

const groupKeys = Object.keys(sections) as (keyof typeof sections)[];
const compactLimit = 3;
function CompactInbox({ groups, card, error }: {
  groups: Record<keyof typeof sections, readonly InboxRow[]>; card(row: InboxRow, later?: boolean): ReactNode; error?: string;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const visible = groupKeys.filter(group => groups[group].length > 0);
  const current = visible.find(group => group === picked) ?? visible[0];
  const rows = current ? groups[current] : [];
  return <div className={`${styles.inbox} ${styles.compact}`}>
    <h2 className={styles.compactTitle}><IconActivity size={17} aria-hidden/> Sessions</h2>
    {error && <Alert color="red" role="alert">{error}</Alert>}
    {current && <Tabs value={current} onChange={value => { setPicked(value); setExpanded(false); }} className={styles.section} data-status={current}>
      <Tabs.List aria-label="Session status" className={styles.compactTabs}>
        {visible.map(group => {
          const { label, icon: Icon } = sections[group];
          return <Tabs.Tab key={group} value={group} leftSection={<Icon size={15} aria-hidden/>} rightSection={<small className={styles.count}>{groups[group].length}</small>}>{label}</Tabs.Tab>;
        })}
      </Tabs.List>
      {visible.map(group => <Tabs.Panel key={group} value={group}>{current === group && <>
        {(expanded ? rows : rows.slice(0, compactLimit)).map(row => card(row, current === "later"))}
        {rows.length > compactLimit && <Button className={styles.compactMore} size="compact-sm" variant="subtle" onClick={() => setExpanded(!expanded)}>{expanded ? "Show fewer" : `Show all ${rows.length}`}</Button>}
      </>}</Tabs.Panel>)}
    </Tabs>}
  </div>;
}

function InboxSection({ type, count, children, expanded, onToggle }: {
  type: keyof typeof sections; count: number; children: ReactNode; expanded?: boolean; onToggle?: () => void;
}) {
  const { label, icon: Icon } = sections[type];
  const heading = <>
    <span className={styles.icon} aria-hidden="true"><Icon size={16} stroke={1.7} /></span>
    <span>{label}</span>
    <small className={styles.count}>{count}</small>
  </>;
  return <section className={styles.section} aria-label={label} data-status={type}>
    {onToggle ? <h2><UnstyledButton className={`${styles.heading} ${styles.toggle}`} aria-expanded={expanded} onClick={onToggle}>
      {heading}
    </UnstyledButton></h2> : <h2 className={styles.heading}>{heading}</h2>}
    {expanded !== false && <div className={styles.cards}>{children}</div>}
  </section>;
}

function WorkingSection({ count, children }: { count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <InboxSection type="working" count={count} expanded={open} onToggle={() => setOpen(value => !value)}>
    {children}
  </InboxSection>;
}
