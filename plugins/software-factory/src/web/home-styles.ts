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
.sf-home-list-row + .sf-home-list-row { border-top: 1px solid var(--mantine-color-default-border); }
.sf-home-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; }
`;
