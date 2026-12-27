export const overviewStyles = `
.sf-home-overview, .sf-home-workflow { min-width: 0; }
.sf-home-workflow { grid-column: 1 / -1; }
.sf-home-section-heading { display: flex; align-items: center; gap: 8px; margin: 0 0 var(--home-heading-gap, var(--mantine-spacing-md)); padding-block-end: 9px; border-bottom: 1px solid var(--mantine-color-default-border); font-size: 15px; font-weight: 650; }
.sf-home-section-heading svg { color: var(--mantine-color-dimmed); }
.sf-home-summary { display: grid; gap: 12px; }
.sf-home-stages, .sf-home-handoffs { border: 1px solid var(--mantine-color-default-border); border-radius: var(--mantine-radius-md); background: var(--mantine-color-body); }
.sf-home-stages { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 0; padding: 11px 6px 9px; list-style: none; }
.sf-home-stages li { display: grid; justify-items: center; align-content: start; gap: 4px; position: relative; font-size: 11px; color: var(--mantine-color-dimmed); text-align: center; }
.sf-home-stages li:not(:last-child)::after { content: ''; position: absolute; inset: 10px -50% auto 50%; border-block-start: 1px solid var(--mantine-color-default-border); }
.sf-home-count { display: grid; place-items: center; z-index: 1; min-width: 22px; min-height: 22px; border: 1px solid var(--mantine-color-default-border); border-radius: 1rem; padding-inline: 5px; background: var(--mantine-color-body); font-variant-numeric: tabular-nums; }
.sf-home-stages [data-state='waiting'] .sf-home-count { border-color: var(--mantine-color-orange-outline); color: var(--mantine-color-orange-light-color); background: var(--mantine-color-default); }
.sf-home-stages [data-state='active'] .sf-home-count { border-color: var(--mantine-primary-color-filled); color: var(--mantine-primary-color-light-color); background: var(--mantine-color-default); }
.sf-home-handoffs h3 { display: flex; gap: 9px; align-items: center; margin: 0; padding: 8px 11px; font-size: 13px; }
.sf-home-handoffs h3 small, .sf-home-handoff-copy small { color: var(--mantine-color-dimmed); }
.sf-home-handoffs ul { list-style: none; padding: 0; margin: 0; }
.sf-home-handoffs li { border-top: 1px solid var(--mantine-color-default-border); }
.sf-home-handoff-row { display: flex; width: 100%; gap: 9px; align-items: center; padding: 7px 11px; font-size: 13px; }
button.sf-home-handoff-row:hover { background: var(--mantine-color-default-hover); }
.sf-home-handoff-row svg { flex: none; color: var(--mantine-color-orange-light-color); }
.sf-home-handoff-row .sf-home-handoff-chevron { margin-inline-start: auto; color: var(--mantine-color-dimmed); }
.sf-home-handoff-copy { overflow-wrap: anywhere; }
.sf-home-handoff-copy small { display: block; font-size: 11px; }
.sf-home-handoff-error { padding: 0 11px 7px; }
.sf-home-workflow-toggle { justify-self: start; }
.sf-home-workflow-toggle[aria-expanded='true'] svg { transform: rotate(180deg); }
`;

export const homeStyles = `
.sf-home-panel { border: 1px solid var(--mantine-color-default-border); border-radius: var(--mantine-radius-md); background: var(--mantine-color-body); }
.sf-home-scroll { overflow-x: auto; }
.sf-home-grid { --lane-label: 40%; min-width: 565px; }
.sf-home-head { display: grid; grid-template-columns: var(--lane-label) repeat(5, minmax(0, 1fr)); align-items: center; padding: 10px 0; color: var(--mantine-color-dimmed); font-size: 11px; text-align: center; }
.sf-home-head strong { text-align: start; padding-inline-start: 12px; color: var(--mantine-color-text); font-size: 13px; }
.sf-home-lane { display: grid; grid-template-columns: var(--lane-label) minmax(0, 1fr); border-top: 1px solid var(--mantine-color-default-border); }
.sf-home-lane-label { display: grid; grid-template-columns: minmax(0, 1fr) max-content; column-gap: 4px; min-height: 65px; padding: 8px 8px 8px 12px; align-content: center; align-items: center; border-inline-end: 1px solid var(--mantine-color-default-border); }
.sf-home-lane-label > p { grid-column: 1; }
.sf-home-task { min-width: 0; overflow-wrap: anywhere; }
.sf-home-task strong { font-size: 14px; font-weight: 600; }
.sf-home-task > div { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; color: var(--mantine-color-dimmed); font-size: 12px; }
.sf-home-task code { margin-inline-start: 3px; }
.sf-home-actions { grid-column: 2; grid-row: 1 / span 2; }
.sf-home-progress { display: flex; flex-direction: column; justify-content: center; }
.sf-home-progress[data-return='true'] { padding-bottom: 5px; }
.sf-home-track { list-style: none; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); margin: 0; padding: 0; position: relative; }
.sf-home-track::before { content: ''; position: absolute; inset: 50% 10% auto; border-top: 1px solid var(--mantine-color-default-border); }
.sf-home-track li { position: relative; display: grid; justify-items: center; }
.sf-home-dot { z-index: 1; width: 15px; height: 15px; display: grid; place-items: center; border: 1px solid var(--mantine-color-default-border); background: var(--mantine-color-body); border-radius: 50%; font-size: 10px; line-height: 1; }
.sf-home-track [data-state='passed'] .sf-home-dot { border-color: var(--mantine-color-teal-outline); color: var(--mantine-color-teal-light-color); background: var(--mantine-color-teal-light); }
.sf-home-track :is([data-state='waiting'], [data-state='returned']) .sf-home-dot { border-color: var(--mantine-color-orange-outline); color: var(--mantine-color-orange-light-color); }
.sf-home-track [data-state='working'] .sf-home-dot { border-color: var(--mantine-primary-color-filled); background: var(--mantine-primary-color-filled); box-shadow: 0 0 0 3px var(--mantine-primary-color-light); }
.sf-home-branch { position: relative; margin-top: -3px; height: 24px; color: var(--mantine-color-orange-light-color); }
.sf-home-branch svg { display: block; width: 100%; height: 100%; }
.sf-home-branch path { fill: none; stroke: currentColor; stroke-width: 1; vector-effect: non-scaling-stroke; }
.sf-home-branch span { position: absolute; top: 16px; transform: translate(-50%, -50%); background: var(--mantine-color-body); padding: 0 5px; white-space: nowrap; font-size: 10px; }
.sf-home-list-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 7px 12px; }
.sf-home-history-row { flex-wrap: wrap; }
.sf-home-history-row .sf-home-task { flex: 1 1 12rem; }
.sf-home-list-row + .sf-home-list-row { border-top: 1px solid var(--mantine-color-default-border); }
.sf-home-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; }
`;
