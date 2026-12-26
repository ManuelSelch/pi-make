import { useState, type ReactNode } from "react";
import { ActionIcon, Button } from "@mantine/core";
import {
  IconArchive, IconArrowBarToLeft, IconArrowsMaximize, IconArrowsMinimize, IconChevronRight,
  IconClockPause, IconFile, IconFileCode, IconFolder, IconLayoutColumns, IconLayoutSidebar,
  IconLayoutSidebarRight, IconWorld, IconX,
} from "@tabler/icons-react";

export type Concept = "panel-local" | "directional" | "labeled" | "panel-focus" | "current";
export type Layout = "hidden" | "split" | "expanded";
type Session = "open" | "closed" | "later" | "archived";
const sessionResult = { closed: "Session view closed", later: "Session moved to Later", archived: "Session archived" };

type IconButtonProps = { label: string; children: ReactNode; onClick: () => void; expanded?: boolean; controls?: string; active?: boolean };
function IconButton({ label, children, onClick, expanded, controls, active }: IconButtonProps) {
  return <ActionIcon size={34} variant="subtle" color="gray" className="icon-button"
    aria-label={label} aria-expanded={expanded} aria-controls={controls} data-active={active || undefined}
    data-element={label} onClick={onClick}>{children}</ActionIcon>;
}

function ResizeControl({ variant, layout, onClick }: { variant: Concept; layout: Layout; onClick: () => void }) {
  const expanded = layout === "expanded";
  const label = expanded ? "Restore split view" : "Expand side panel";
  if (variant === "labeled" || variant === "panel-focus") {
    const text = variant === "panel-focus"
      ? expanded ? "Back to split view" : "Expand panel"
      : expanded ? "Split view" : "Panel only";
    return <Button className="layout-label" h={34} variant="subtle" color="gray" size="compact-sm"
      aria-controls="side-panel" data-element={label} onClick={onClick}>{text}</Button>;
  }

  const fullscreen = variant === "current";
  const Glyph = fullscreen ? (expanded ? IconArrowsMinimize : IconArrowsMaximize) : (expanded ? IconLayoutColumns : IconArrowBarToLeft);
  return <IconButton label={label} controls="side-panel" onClick={onClick}><Glyph size={19} /></IconButton>;
}

function SidePanel({ layout, resize, textOnly }: { layout: Layout; resize?: ReactNode; textOnly: boolean }) {
  const [active, setActive] = useState<"files" | "previews">("files");
  return <aside id="side-panel" aria-label="Side panel" className="side-panel" hidden={layout === "hidden"}>
    <div className="panel-bar" data-element="Side panel toolbar">
      <Button variant="subtle" color="gray" size="compact-sm" leftSection={textOnly ? undefined : <IconFolder size={15} />}
        className="panel-tab" aria-pressed={active === "files"} onClick={() => setActive("files")}>Files</Button>
      <Button variant="subtle" color="gray" size="compact-sm" leftSection={textOnly ? undefined : <IconWorld size={15} />}
        className="panel-tab" aria-pressed={active === "previews"} onClick={() => setActive("previews")}>Previews</Button>
      {resize && <div className="panel-resize">{resize}</div>}
    </div>
    {active === "files" ? <ul className="file-list">
      <li><IconFolder size={16} /> components</li>
      <li><IconFileCode size={16} /> Header.tsx</li>
      <li><IconFileCode size={16} /> styles.css</li>
      <li><IconFile size={16} /> README.md</li>
    </ul> : <div className="preview-content"><IconWorld size={22} /> No active previews</div>}
  </aside>;
}

function SessionContent({ session, reopen }: { session: Session; reopen: () => void }) {
  if (session !== "open") return <section className="session-result" aria-live="polite">
    <strong>{sessionResult[session]}</strong>
    <Button size="compact-sm" variant="subtle" color="gray" onClick={reopen}>Reset demo</Button>
  </section>;
  return <section className="chat-content" aria-label="Conversation">
    <div className="chat-message">How could we make the header easier to scan?</div>
    <p>The workspace header has two jobs: managing this session and changing the layout. Giving those actions separate homes makes it clearer what each button affects.</p>
  </section>;
}

export function HeaderMockup({ variant, initialLayout }: { variant: Concept; initialLayout: Layout }) {
  const [layout, setLayout] = useState(initialLayout);
  const [session, setSession] = useState<Session>("open");
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const open = session === "open";
  const current = variant === "current";
  const localResize = variant === "panel-local" || variant === "panel-focus";
  const focusMode = variant === "panel-focus" && layout === "expanded";
  const panelOpen = layout !== "hidden";
  const resize = <ResizeControl variant={variant} layout={layout} onClick={() => setLayout(layout === "expanded" ? "split" : "expanded")} />;
  const changeSession = (next: Session) => { setSession(next); if (next !== "open" && layout === "expanded") setLayout("split"); };
  const status = <span className="status-dot" role="img" aria-label="Session idle" data-element="Session status" />;
  const close = <IconButton label="Close current session view" onClick={() => changeSession("closed")}><IconX size={19} /></IconButton>;

  return <div className="workspace">
    <header className="workspace-header" data-element="Workspace header" hidden={focusMode}>
      <IconButton label="Sessions" expanded={sessionsOpen} controls="sessions-drawer" active={sessionsOpen}
        onClick={() => setSessionsOpen(!sessionsOpen)}><IconLayoutSidebar size={19} /></IconButton>
      <div className="breadcrumb" data-element="Session breadcrumb">
        {open && <span className="project-name">Pi Chat</span>}
        {open && <IconChevronRight className="breadcrumb-divider" size={13} />}
        {open && !current && status}
        <span className="session-title">{open ? "Header icons" : "Home"}</span>
        {open && !current && close}
      </div>
      {open && <div className="session-actions" role="group" aria-label="Session actions">
        {current && status}
        <IconButton label="Move current session to Later" onClick={() => changeSession("later")}><IconClockPause size={19} /></IconButton>
        <IconButton label="Archive current session" onClick={() => changeSession("archived")}><IconArchive size={19} /></IconButton>
        {current && close}
      </div>}
      <div className="layout-actions" role="group" aria-label="Side panel layout">
        {!localResize && panelOpen && resize}
        {(localResize || layout !== "expanded") && <IconButton label={panelOpen ? "Hide side panel" : "Show side panel"} expanded={panelOpen}
          controls="side-panel" active={panelOpen} onClick={() => setLayout(panelOpen ? "hidden" : "split")}><IconLayoutSidebarRight size={19} /></IconButton>}
      </div>
    </header>
    <div className="workspace-body" data-layout={layout}>
      <nav id="sessions-drawer" aria-label="Sessions" className="sessions-drawer" hidden={!sessionsOpen || focusMode}>
        <Button size="compact-sm" variant="subtle" color="gray" onClick={() => { changeSession("open"); setSessionsOpen(false); }}>Header icons</Button>
      </nav>
      {layout !== "expanded" && <SessionContent session={session} reopen={() => changeSession("open")} />}
      <SidePanel layout={layout} resize={localResize ? resize : undefined} textOnly={variant === "panel-focus"} />
    </div>
  </div>;
}
