import "@mantine/core/styles.css";
import "./styles.css";
import "../dev-toolbar/embed.css";
import { ActionIcon, createTheme, MantineProvider, UnstyledButton } from "@mantine/core";
import { IconActivity, IconArchive, IconCircleCheck, IconClockPause, IconLoader2 } from "@tabler/icons-react";
import { Agentation } from "agentation";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { seedAgentationSettings } from "../dev-toolbar/agentation-settings";
import logo from "../factory-home/pi.svg";

type Group = "Ready" | "Working" | "Later";
type Session = {
  id: string;
  title: string;
  group: Group;
  time: string;
  worktree?: string;
  shared?: boolean;
};

const groups = [
  { name: "Ready", Icon: IconCircleCheck },
  { name: "Working", Icon: IconLoader2 },
  { name: "Later", Icon: IconClockPause },
] as const;
const initialSessions: Session[] = [
  { id: "1", group: "Ready", title: "Clean up extension settings", time: "1m" },
  { id: "2", group: "Working", title: "Fix clipped session titles", worktree: "fix/home-session-cut", time: "just now" },
  { id: "3", group: "Working", title: "Make Factory replies and steering work in the transcript", worktree: "feat/factory-transcript", shared: true, time: "1m" },
  { id: "4", group: "Working", title: "Review keyboard navigation and focus after a Factory reply", worktree: "feat/factory-transcript", shared: true, time: "2m" },
  { id: "5", group: "Working", title: "Cancel a Factory run", worktree: "pic-40-cancel-a-factory-run-and-remove-it-from-history", time: "7m" },
  { id: "6", group: "Later", title: "Review session history filters", time: "1h" },
  { id: "7", group: "Later", title: "Check project settings on mobile", time: "2h" },
];

function ActivityRow({ session, onPark, onArchive }: { session: Session; onPark(): void; onArchive(): void }) {
  const title = session.worktree && !session.shared ? session.worktree : session.title;
  return <div className="activity-row" data-element="Activity session row">
    <span className="marker"><span className="dot" /></span>
    <div className="session-labels">
      <strong data-element="Primary session label">{title}</strong>
      <span className="metadata" data-element="Repository and worktree">pi-chat{session.shared ? ` / ${session.worktree}` : ""}</span>
    </div>
    <div className="tools">
      {session.group === "Ready" && <ActionIcon className="park" variant="subtle" color="gray" size={28} onClick={onPark} aria-label={`Move ${title} to Later`}><IconClockPause size={15} /></ActionIcon>}
      {session.group !== "Working" && <ActionIcon className="archive" variant="subtle" color="gray" size={28} onClick={onArchive} aria-label={`Archive ${title}`}><IconArchive size={15} /></ActionIcon>}
      <small>{session.time}</small>
    </div>
  </div>;
}

function HomeActivityMockup() {
  const [sessions, setSessions] = useState(initialSessions);
  const [expanded, setExpanded] = useState({ Ready: true, Working: true, Later: false });
  return <main className="home">
    <header className="masthead"><img src={logo} alt="" width={40} height={40} /><h1>Let’s cook</h1></header>
    <section className="activity" aria-labelledby="activity-heading">
      <h2 id="activity-heading"><IconActivity size={18} />Activity</h2>
      {groups.map(({ name, Icon }) => {
        const rows = sessions.filter(session => session.group === name);
        if (!rows.length) return null;
        return <section className="group" data-group={name} key={name} aria-label={name}>
          <h3><UnstyledButton className="group-heading" aria-expanded={expanded[name]} onClick={() => setExpanded({ ...expanded, [name]: !expanded[name] })}>
            <span className="group-icon"><Icon size={15} /></span>{name}<small>{rows.length}</small>
          </UnstyledButton></h3>
          {expanded[name] && <div className="rows">{rows.map(session => <ActivityRow key={session.id} session={session}
            onPark={() => setSessions(items => items.map(item => item.id === session.id ? { ...item, group: "Later" } : item))}
            onArchive={() => setSessions(items => items.filter(item => item.id !== session.id))} />)}</div>}
        </section>;
      })}
    </section>
  </main>;
}

if (new URLSearchParams(location.search).get("embed") === "1") document.documentElement.dataset.mockupEmbed = "1";
if (import.meta.env.DEV) seedAgentationSettings();
const theme = createTheme({ fontFamily: "system-ui, sans-serif", defaultRadius: "md" });
createRoot(document.getElementById("root")!).render(
  <MantineProvider theme={theme}>
    <HomeActivityMockup />
    {import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar" />}
  </MantineProvider>,
);
