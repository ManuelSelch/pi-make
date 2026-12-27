import { useId, useRef, useState } from "react";
import { ActionIcon, Tooltip, UnstyledButton } from "@mantine/core";
import { IconArchive, IconClockPause } from "@tabler/icons-react";
import type { InboxRow } from "../utils/inbox-model.js";
import { relativeTime } from "../../../../utils/relative-time.js";
import { InboxStatus } from "./InboxStatus.js";
import styles from "./InboxPage.module.css";

interface InboxCardProps {
  row: InboxRow; later: boolean; pending: boolean;
  onOpen(): void; onPark(): void; onArchive(): void;
}
export function InboxCard({ row, later, pending, onOpen, onPark, onArchive }: InboxCardProps) {
  const labelId = useId();
  const contextId = `${labelId}-context`;
  const labelRef = useRef<HTMLElement>(null);
  const contextRef = useRef<HTMLSpanElement>(null);
  const [clippedLabels, setClippedLabels] = useState<string[]>([]);
  const soloWorktree = row.worktreeLabel && !row.sharedWorktree;
  const label = soloWorktree ? row.worktreeLabel : row.title;
  const context = row.sharedWorktree && row.worktreeLabel ? `${row.project} / ${row.worktreeLabel}` : row.project;
  const ready = !later && row.status === "idle";
  const canMutate = !pending && row.status === "idle" && Boolean(row.path);
  function updateClippedLabels() {
    setClippedLabels([labelRef.current, contextRef.current].flatMap(element =>
      element && (element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth) ? [element.textContent] : []));
  }
  return <div className={styles.card}>
    <Tooltip label={[...new Set(clippedLabels)].map(text => <div key={text}>{text}</div>)} disabled={clippedLabels.length === 0}
      classNames={{ tooltip: styles.labelTooltip }} multiline events={{ hover: true, focus: true, touch: false }}>
      <UnstyledButton className={styles.open} disabled={pending && !row.sessionId}
        aria-label={`${later ? "Resume" : "Open"} ${row.title}`} aria-describedby={soloWorktree ? `${labelId} ${contextId}` : contextId} onClick={onOpen}
        onMouseEnter={updateClippedLabels} onFocus={updateClippedLabels}>
        <span className={styles.marker}><InboxStatus status={row.status} later={later} /></span>
        <span className={styles.cardText}>
          <strong ref={labelRef} className={styles.label} id={labelId}>{label}</strong>
          <span ref={contextRef} className={styles.metadata} id={contextId}>{context}</span>
        </span>
      </UnstyledButton>
    </Tooltip>
    <div className={styles.tools}>
      {ready && <ActionIcon className={styles.park} size={28} variant="subtle" color="gray" aria-label={`Move ${row.title} to Later`} disabled={!canMutate} onClick={onPark}><IconClockPause size={15} /></ActionIcon>}
      {(ready || (later && row.status === "idle")) && <ActionIcon className={styles.archive} size={28} variant="subtle" color="gray" aria-label={`Archive ${row.title}`} disabled={!canMutate} onClick={onArchive}><IconArchive size={15} /></ActionIcon>}
      {row.modified !== undefined && <small className={styles.time}>{relativeTime(row.modified).replace(/ ago$/, "")}</small>}
    </div>
  </div>;
}
