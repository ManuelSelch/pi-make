export const boardStyles = `
.sf-panel { container-type:inline-size; --sf-card: var(--mantine-color-default); --sf-line: var(--mantine-color-default-border); --sf-muted: var(--mantine-color-dimmed); --sf-blue: var(--mantine-color-blue-light-color); --sf-green: var(--mantine-color-teal-light-color); --sf-amber: var(--mantine-color-orange-light-color); }
.sf-map { margin: 15px 0 12px; }
.sf-map[data-blocked=true] { padding-top: 47px; }
.sf-steps { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); margin:0; padding:0; list-style:none; }
.sf-steps li { position:relative; display:grid; justify-items:center; align-content:start; gap:4px; color:var(--sf-muted); text-align:center; font-size:11px; line-height:1.2; }
.sf-steps li:not(:last-child)::after { content:''; position:absolute; transform:translateX(50%); right:0; top:9px; width:calc(100% - 24px); height:1px; background:var(--sf-line); }
.sf-dot { display:grid; place-items:center; border-radius:50%; width:19px; height:19px; border:1px solid var(--sf-line); }
[data-step=passed] > .sf-dot { color:var(--sf-green); background:var(--mantine-color-teal-light); }
.sf-steps li[data-step=current] { color:var(--sf-blue); font-weight:650; }
[data-step=current] > .sf-dot { background:var(--mantine-color-blue-light); border-color:currentColor; }
.sf-steps li[data-step=failed] { color:var(--mantine-color-red-light-color); font-weight:650; }
[data-step=failed] > .sf-dot { background:var(--mantine-color-red-light); border-color:currentColor; }
.sf-blocked { position:absolute; top:-46px; display:grid; justify-items:center; gap:3px; color:var(--sf-amber); font-weight:650; }
.sf-blocked::after { content:''; position:absolute; top:100%; left:50%; width:1px; height:13px; background:currentColor; }
.sf-blocked .sf-dot { border-color:currentColor; background:var(--mantine-color-orange-light); }
.sf-routes { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); padding:3px calc(100% / 14) 0; margin:0; list-style:none; }
.sf-return { position:relative; display:flex; align-items:flex-end; justify-content:center; min-height:22px; color:var(--sf-muted); border:1px solid var(--sf-line); border-top:0; border-radius:0 0 6px 6px; }
.sf-return::before { content:''; position:absolute; width:5px; height:5px; top:0; left:-3px; border-top:1px solid; border-left:1px solid; transform:rotate(45deg); }
.sf-return-local { grid-column:2 / 4; grid-row:1; }
.sf-return-ci { grid-column:2 / 6; grid-row:2; margin-top:3px; }
.sf-return > span { display:flex; align-items:center; gap:3px; position:relative; top:5px; background:var(--sf-card); padding:0 5px; font-size:10px; white-space:nowrap; }
.sf-return[data-active=true] { border-color:var(--sf-amber); color:var(--sf-amber); font-weight:650; }
.sf-return svg { display:none; }
.sf-destination { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
@container (max-width: 430px) {
  .sf-map[data-blocked=true] { padding-top:0; }
  .sf-steps { grid-template-columns:1fr; }
  .sf-steps li { grid-template-columns:19px 1fr; justify-items:start; align-items:center; padding:2px 0; text-align:left; }
  .sf-steps li:not(:last-child)::after { top:auto; bottom:-1px; left:9px; width:1px; height:2px; transform:none; }
  .sf-blocked { position:relative; top:auto; grid-column:1 / -1; display:flex; flex-direction:row-reverse; gap:5px; align-items:center; padding-bottom:9px; }
  .sf-blocked::after { top:20px; left:9px; height:9px; }
  .sf-routes { display:flex; flex-direction:column; gap:4px; padding:7px 0 0; align-items:flex-start; }
  .sf-return { min-height:0; margin:0; border:0; }
  .sf-return::before { display:none; }
  .sf-return > span { top:0; padding:0; }
  .sf-return svg { display:inline; }
  .sf-destination { position:static; width:auto; height:auto; overflow:visible; clip-path:none; }
}
`;
