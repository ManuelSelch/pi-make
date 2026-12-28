import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { PluginCommand, PluginHomeSessionLink, PluginUIContribution } from "@manuelselch/pi-sdk/plugins";
import { ActionIcon, Group, Tabs } from "@mantine/core";
import { IconActivity, IconPlus } from "@tabler/icons-react";
import styles from "./Home.module.css";

type HomeTab = Extract<PluginUIContribution<ReactNode>, { placement: "home.tab" }>;
type HomeSection = Extract<PluginUIContribution<ReactNode>, { placement: "home.section" }>;
const activity = "activity";
type Claims = readonly PluginHomeSessionLink[];
const noClaims: Claims = [];

function HomeSectionView({ section: { id, Component }, publish }: { section: HomeSection; publish(id: string, claims: Claims): void }) {
  const setClaimedSessions = useCallback((claims: Claims) => publish(id, claims), [id, publish]);
  useEffect(() => () => publish(id, noClaims), [id, publish]);
  return <Component setClaimedSessions={setClaimedSessions}/>;
}

export function Home({ children, renderActivity, commands = [], tabs = [], sections = [] }: {
  children?: ReactNode; renderActivity?(options: { compact: boolean; claimedSessions: Claims }): ReactNode;
  commands?: readonly PluginCommand[]; tabs?: readonly HomeTab[]; sections?: readonly HomeSection[];
}) {
  const [selected, select] = useState(activity);
  const [claims, setClaims] = useState<ReadonlyMap<string, Claims>>(() => new Map());
  const publish = useCallback((id: string, links: Claims) => setClaims(current => {
    const previous = current.get(id) ?? noClaims;
    if (previous.length === links.length && previous.every((link, index) => link.sessionId === links[index]?.sessionId && link.sessionPath === links[index]?.sessionPath)) return current;
    const next = new Map(current);
    if (links.length) next.set(id, links);
    else next.delete(id);
    return next;
  }), []);
  const lead = sections.filter(section => section.layout === "lead");
  const side = sections.filter(section => section.layout !== "lead");
  const inbox = renderActivity ? renderActivity({ compact: !!lead.length, claimedSessions: sections.flatMap(section => claims.get(section.id) ?? noClaims) }) : children;
  const content = sections.length ? <div className={styles.overview} data-lead={!!lead.length} data-side={!!side.length}>
    {lead.length ? <section className={styles.sessionStrip} aria-label="Session activity">{inbox}</section> : <section className={styles.sessions} aria-label="Session activity">
      <h2 className={styles.sectionHeading}><IconActivity size={16} aria-hidden/> Activity</h2>
      <div className={styles.activity}>{inbox}</div>
      <p className={styles.emptyActivity}>No session activity.</p>
    </section>}
    {lead.map(section => <div key={section.id} className={styles.lead}><HomeSectionView section={section} publish={publish}/></div>)}
    {side.map(section => <HomeSectionView key={section.id} section={section} publish={publish}/>)}
  </div> : <div className={styles.activity}>{inbox}</div>;
  return <section aria-label={sections.length ? "Home" : "Session activity"} className={styles.page} data-lead={!!lead.length}>
    <header className={styles.masthead}>
      <img className={styles.logo} src={`${import.meta.env.BASE_URL}pi.svg`} alt="Pi Make" width={58} height={58} />
      <h1>Let’s cook</h1>
    </header>
    {commands.length > 0 && <Group className={styles.commands} justify="flex-end" gap="xs">{commands.map(command => <ActionIcon key={command.id} size={28} color="gray" variant="light" disabled={command.disabled}
      aria-label={command.name} onClick={() => command.run()}><IconPlus size={17}/></ActionIcon>)}</Group>}
    {tabs.length ? <Tabs keepMounted={false} value={tabs.some(tab => tab.id === selected) ? selected : activity} onChange={value => select(value ?? activity)}>
      <Tabs.List aria-label="Home views">
        <Tabs.Tab value={activity} leftSection={<IconActivity size={16}/>}>Activity</Tabs.Tab>
        {tabs.map(({ id, label, Icon }) => <Tabs.Tab key={id} value={id} leftSection={<Icon/>}>{label}</Tabs.Tab>)}
      </Tabs.List>
      <Tabs.Panel value={activity} pt="md" keepMounted>{content}</Tabs.Panel>
      {tabs.map(({ id, Component }) => <Tabs.Panel key={id} pt="md" value={id}><Component/></Tabs.Panel>)}
    </Tabs> : content}
  </section>;
}
