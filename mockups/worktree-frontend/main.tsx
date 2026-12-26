import '@mantine/core/styles.css';
import './styles.css';
import '../dev-toolbar/embed.css';
import { Button, MantineProvider, Modal, Radio, TextInput, UnstyledButton, createTheme } from '@mantine/core';
import { IconAlertCircle, IconApple, IconArrowUp, IconBrandGit, IconChevronRight, IconFolder, IconLayoutSidebar, IconPlayerStopFilled } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';

const params = new URLSearchParams(location.search);
if (params.get('embed') === '1') document.body.dataset.devPreview = 'true';
if (import.meta.env.DEV) seedAgentationSettings();
const initial = params.get('state');
const example = 'http://127.0.0.1:5174';
const theme = createTheme({ fontFamily: 'system-ui, -apple-system, sans-serif', defaultRadius: 'md' });

type Source = 'bundled' | 'live' | 'offline';
const frontends = [
  { id: 'composer', branch: 'fix/composer-spacing', origin: example },
  { id: 'navigation', branch: 'feat/session-navigation', origin: 'http://127.0.0.1:5182' },
];
const discovered = initial === 'empty' ? [] : frontends;
const defaultSelection = discovered[0]?.id ?? 'manual';

function Session() {
  return <div className="workspace" data-element="Uninterrupted session">
    <aside className="sidebar">
      <h2>Projects</h2>
      <div className="project"><IconChevronRight size={13} /><IconFolder size={15} /> pi-make</div>
      <div className="selected-session"><span className="run-dot" /> Adjust composer spacing</div>
      <div className="other-session">Review session navigation</div>
    </aside>
    <section className="conversation" aria-label="Active session">
      <header className="conversation-header"><IconLayoutSidebar size={16} /><strong>Adjust composer spacing</strong><span><IconBrandGit size={14} /> fix/composer-spacing</span></header>
      <div className="transcript">
        <p className="prompt">Give the composer a little more room above the action row. Keep the rest of the layout as it is.</p>
        <p>I’ll adjust the spacing and check how it looks in the worktree preview.</p>
        <div className="activity"><span className="run-dot" /> Editing <code>Composer.module.css</code></div>
      </div>
      <div className="composer"><span>Send a follow-up…</span><span className="composer-actions" aria-hidden="true"><IconPlayerStopFilled size={12} /><IconArrowUp size={15} /></span></div>
    </section>
  </div>;
}

function WorktreeFrontend() {
  const [source, setSource] = useState<Source>(initial === 'live' || initial === 'offline' ? initial : 'bundled');
  const [menu, setMenu] = useState(!initial || initial === 'bundled');
  const [sheet, setSheet] = useState(initial === 'incompatible' || initial === 'empty');
  const [selection, setSelection] = useState(defaultSelection);
  const [url, setUrl] = useState('');
  const [active, setActive] = useState<{ origin: string; branch?: string }>({ origin: example, branch: frontends[0].branch });
  const selected = discovered.find(frontend => frontend.id === selection);
  const [error, setError] = useState(initial === 'incompatible' ? 'This frontend requires a newer Pi Make server. The bundled UI is still active.' : '');

  function openSheet() {
    setMenu(false);
    setSelection(source === 'bundled' ? defaultSelection : discovered.find(frontend => frontend.origin === active.origin)?.id ?? 'manual');
    setUrl(source === 'bundled' ? '' : active.origin);
    setError('');
    setSheet(true);
  }
  function restore() {
    setSource('bundled');
    setMenu(false);
  }
  function connect() {
    let target: URL;
    try { target = new URL(selected?.origin ?? url.trim()); }
    catch { setError('Enter the local URL printed by Vite.'); return; }
    if (!['http:', 'https:'].includes(target.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) || target.username || target.password || target.pathname !== '/' || target.search || target.hash) {
      setError('Use a loopback URL with no path, such as http://127.0.0.1:5174.');
      return;
    }
    if (initial === 'incompatible' && target.origin === example) {
      setError('This frontend requires a newer Pi Make server. The bundled UI is still active.');
      return;
    }
    setActive({ origin: target.origin, branch: selected?.branch });
    setSource('live');
    setSheet(false);
  }

  return <main className="desktop" onKeyDown={event => { if (event.key === 'Escape' && !sheet) setMenu(false); }}>
    <div className="mac-menu" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(false); }}>
      <IconApple size={15} aria-hidden="true" /><strong>Pi Make</strong><span>File</span><span>Edit</span>
      <UnstyledButton className="pi-trigger" aria-expanded={menu} aria-controls="pi-actions" onClick={() => setMenu(!menu)}>Pi</UnstyledButton>
      {menu && <div className="pi-actions" id="pi-actions" aria-label="Pi actions" data-element="Pi desktop menu">
        <div className="menu-caption">Local server running</div>
        <button disabled>Stop Server</button><button disabled>Restart Server</button>
        <hr />
        <button onClick={openSheet}>Use Worktree Frontend…</button>
        {source !== 'bundled' && <button onClick={restore}>Restore Bundled Frontend</button>}
        <hr />
        <button disabled>Reload UI</button><button disabled>Rebuild &amp; Restart</button>
      </div>}
    </div>
    <div className="window" onClick={() => { if (menu) setMenu(false); }}>
      <div className="titlebar"><span className="traffic-lights" aria-hidden="true"><i /><i /><i /></span><span>Pi Make</span></div>
      {(source === 'offline' || (source === 'live' && active.branch)) && <div className="source-bar" data-element="Desktop frontend status" data-offline={source === 'offline'}>
        {source === 'offline' && <IconAlertCircle size={16} />}
        <div className="source-text">{source === 'offline' && <strong>Worktree frontend disconnected</strong>}{active.branch && <code>{active.branch}</code>}</div>
        {source === 'offline' && <Button variant="subtle" size="compact-xs" onClick={() => setSource('live')}>Retry</Button>}
      </div>}
      <Session />
    </div>
    <Modal opened={sheet} onClose={() => setSheet(false)} title="Use Worktree Frontend" centered withCloseButton={false} size={440} classNames={{ content: 'native-sheet', title: 'sheet-title' }}>
      <form onSubmit={event => { event.preventDefault(); connect(); }} data-element="Trust worktree frontend sheet">
        {discovered.length ? <Radio.Group label="Running frontends" value={selection} onChange={value => { setSelection(value); setError(''); }}>
          <div className="frontend-list" data-element="Discovered worktree frontends">
            {discovered.map(frontend => <Radio key={frontend.id} value={frontend.id} data-selected={selection === frontend.id} className="frontend-choice" label={
              <span className="frontend-label"><strong>{frontend.branch}</strong><code>{frontend.origin}</code></span>
            } />)}
            <Radio className="manual-choice" value="manual" label="Enter URL manually" />
          </div>
        </Radio.Group> : <p className="empty-frontends">No running worktree frontends found.</p>}
        {selection === 'manual' && <TextInput className="manual-url" label="Local Vite URL" placeholder={example} value={url} onChange={event => { setUrl(event.currentTarget.value); setError(''); }} error={error} />}
        {selected && error && <p className="source-error" role="alert">{error}</p>}
        <div className="sheet-actions"><Button variant="default" onClick={() => setSheet(false)}>Cancel</Button><Button type="submit" disabled={!selected && !url.trim()}>Trust and Use</Button></div>
      </form>
    </Modal>
  </main>;
}

createRoot(document.getElementById('root')!).render(<MantineProvider defaultColorScheme="dark" theme={theme}>
  <WorktreeFrontend />
  {import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar" />}
</MantineProvider>);
