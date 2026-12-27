import { useState } from "react";
import { ActionIcon, Button, Menu, Modal, TextInput, UnstyledButton } from "@mantine/core";
import {
  IconBolt, IconDots, IconEyeOff, IconFolderOpen, IconFolderPlus, IconGitBranch, IconMessage, IconSparkles,
} from "@tabler/icons-react";
import { folders, rows, scopeKind, scopes } from "./catalogue";
import type { Row, Scope } from "./catalogue";

const icons = { folder: IconFolderPlus, worktree: IconGitBranch, session: IconMessage, action: IconBolt, skill: IconSparkles };

function FolderRow({ row, onActivate, onHide, first }: {
  row: Row; onActivate: () => void; onHide: () => void; first: boolean;
}) {
  const Icon = row.title === "Open folder…" ? IconFolderOpen : icons[row.kind];
  return <div className="result" data-element={row.kind === "folder" ? "Folder result" : "Quick Open result"} data-first={first || undefined}>
    <UnstyledButton className="result-action" onClick={onActivate}>
      <Icon className="result-icon" size={18} stroke={1.7} aria-hidden />
      <span className="result-label">
        <span className="result-name">{row.title}</span>
        {row.kind === "folder" && <span className="result-detail">New session</span>}
        {row.detail && <span className="result-detail">{row.detail}</span>}
      </span>
    </UnstyledButton>
    {row.kind === "folder" && <Menu position="bottom-end" offset={5} shadow="md" withinPortal>
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" className="folder-menu" aria-label={`Actions for ${row.path}`} data-element="Folder actions">
          <IconDots size={18} aria-hidden />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<IconEyeOff size={16} aria-hidden />} onClick={onHide}>Hide folder</Menu.Item>
      </Menu.Dropdown>
    </Menu>}
  </div>;
}

export function HideFoldersMockup({ initialQuery }: { initialQuery: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [scope, setScope] = useState<Scope>("All");
  const [hidden, setHidden] = useState<string[]>([]);
  const [picker, setPicker] = useState(false);
  const [path, setPath] = useState("");
  const [notice, setNotice] = useState("");

  const needle = query.trim().toLowerCase();
  const matches = rows.filter(row => (!row.path || !hidden.includes(row.path))
    && (!scopeKind[scope] || scopeKind[scope] === row.kind)
    && [row.title, row.path, row.detail].some(text => (text ?? "").toLowerCase().includes(needle)));

  function activate(row: Row) {
    if (row.title === "Open folder…") {
      setPath(hidden[hidden.length - 1] ?? "");
      setPicker(true);
      return;
    }
    setNotice(row.kind === "folder" ? `New session in ${row.title} (mockup)` : `${row.title} (mockup)`);
  }

  function hideFolder(row: Row) {
    const path = row.path;
    if (!path) return;
    setHidden(current => [...current, path]);
    setNotice(`Hidden: ${row.title}`);
  }

  return <main className="app-backdrop">
    <aside className="app-sidebar" aria-hidden="true"><strong>Pi Chat</strong><span>Home</span><span>Sessions</span></aside>
    <div className="app-content" aria-hidden="true"><h1>Home</h1><div /><div /><div /></div>
    <section className="quick-open" aria-label="Quick Open" data-element="Quick Open">
      <TextInput autoFocus placeholder="Search or type a command" aria-label="Search Quick Open" value={query} onChange={event => {
        setQuery(event.currentTarget.value);
        setNotice("");
      }} classNames={{ input: "search-input" }} />
      <nav className="scopes" aria-label="Search scope">
        {scopes.map(option => <UnstyledButton key={option} className="scope" aria-pressed={scope === option} onClick={() => setScope(option)}>{option}</UnstyledButton>)}
      </nav>
      <div className="results">
        {matches.map((row, i) => <FolderRow key={`${row.kind}:${row.path ?? row.title}`} row={row}
          first={i === 0}
          onActivate={() => activate(row)} onHide={() => hideFolder(row)} />)}
        {matches.length === 0 && <p className="empty">No results</p>}
      </div>
      {notice && <div className="notice" role="status">{notice}</div>}
    </section>
    <Modal opened={picker} onClose={() => setPicker(false)} title="Open folder" centered size="sm">
      <form onSubmit={event => {
        event.preventDefault();
        if (!folders.some(folder => folder.path === path)) return;
        setHidden(current => current.filter(item => item !== path));
        setNotice("Folder opened");
        setPicker(false);
      }}>
        <TextInput label="Folder path" value={path} onChange={event => setPath(event.currentTarget.value)} />
        <div className="dialog-actions">
          <Button variant="default" onClick={() => setPicker(false)}>Cancel</Button>
          <Button type="submit" disabled={!folders.some(folder => folder.path === path)}>Open</Button>
        </div>
      </form>
    </Modal>
  </main>;
}
