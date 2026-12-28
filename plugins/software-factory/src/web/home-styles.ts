export const homeStyles = `
.sf-home-title { display:flex; align-items:center; gap:8px; margin:0 0 10px; font-size:15px; font-weight:700; }
.sf-home-title svg { color:var(--mantine-color-dimmed); }
.sf-home-panel { min-width:0; border:1px solid var(--mantine-color-default-border); border-radius:12px; background:var(--mantine-color-default); }
.sf-home-filters { padding:10px 12px; }
.sf-home-filters > div { max-width:100%; }
.sf-home-filters > button { margin-inline-start:auto; }
.sf-home-notice { margin:8px 12px; }
.sf-home-group-toggle { display:flex; align-items:center; gap:8px; width:100%; min-height:42px; padding:8px 12px; border-radius:11px; }
.sf-home-group-toggle:hover { background:var(--mantine-color-default-hover); }
.sf-home-group-toggle span { margin-inline-start:auto; min-width:22px; text-align:center; font-size:12px; color:var(--mantine-color-dimmed); background:var(--mantine-color-default-hover); border-radius:4px; }
.sf-home-group-toggle[aria-expanded=true] svg { transform:rotate(180deg); }
.sf-home-list-row { display:flex; flex-wrap:wrap; align-items:center; gap:6px 12px; justify-content:space-between; padding:10px 12px; border-top:1px solid var(--mantine-color-default-border); }
.sf-home-task { min-width:0; overflow-wrap:anywhere; }
.sf-home-task > strong { display:block; font-size:var(--mantine-font-size-sm); }
.sf-home-task > div { display:flex; flex-wrap:wrap; align-items:center; gap:5px 8px; color:var(--mantine-color-dimmed); font-size:var(--mantine-font-size-xs); }
.sf-home-task code { font-family:var(--mantine-font-family-monospace); }
.sf-home-actions { margin-inline-start:auto; }
.sf-map-scroll { --sf-forward:var(--mantine-color-gray-6); --sf-back:var(--mantine-color-orange-7); --sf-selected:var(--mantine-color-blue-6); overflow-x:auto; background:var(--mantine-color-body); border-top:1px solid var(--mantine-color-default-border); border-radius:0 0 11px 11px; }
[data-mantine-color-scheme=dark] .sf-map-scroll { --sf-forward:var(--mantine-color-dark-2); --sf-back:var(--mantine-color-orange-4); --sf-selected:var(--mantine-color-blue-4); }
.sf-map-scroll:focus-visible { outline:2px solid var(--sf-selected); outline-offset:-2px; }
.sf-map { position:relative; min-width:720px; margin-inline:auto; }
.sf-map svg { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; }
.sf-map svg text { fill:var(--mantine-color-dimmed); font-size:13px; }
.sf-edge { fill:none; stroke-width:1.75; stroke-linecap:round; }
.sf-edge.forward,.sf-edge-tip.forward { stroke:var(--sf-forward); }
.sf-edge.back,.sf-edge-tip.back { stroke:var(--sf-back); }
.sf-edge.selected,.sf-edge-tip.selected { stroke:var(--sf-selected); }
.sf-edge-optional,.sf-edge.back { stroke-dasharray:5 5; }
.sf-edge.selected { stroke-width:2.5; }
.sf-edge-tip { fill:none; stroke-width:1.4; stroke-linecap:round; stroke-linejoin:round; }
.sf-map-station { position:absolute; transform:translate(-50%, -50%); display:grid; place-content:center; justify-items:center; gap:3px; border:1px solid var(--mantine-color-default-border); border-radius:8px; padding:3px; background:var(--mantine-color-default); }
.sf-map-station[data-current=true] { border-color:var(--sf-selected); box-shadow:inset 0 0 0 1px var(--sf-selected); }
.sf-map-station h3 { margin:0; text-align:center; font-size:12px; font-weight:700; line-height:1.2; }
.sf-map-count { display:grid; place-items:center; min-width:32px; min-height:25px; padding-inline:5px; border-radius:5px; font-size:15px; font-weight:700; line-height:1; font-variant-numeric:tabular-nums; background:var(--mantine-color-blue-light); color:var(--mantine-color-blue-light-color); }
.sf-map-station[data-occupied=false] .sf-map-count:not([aria-pressed=true]) { background:var(--mantine-color-default-hover); color:var(--mantine-color-dimmed); }
.sf-map-count:hover,.sf-map-count[aria-pressed=true] { background:var(--mantine-color-blue-light-hover); }
.sf-map-count[aria-pressed=true] { outline:1px solid var(--sf-selected); }
`;