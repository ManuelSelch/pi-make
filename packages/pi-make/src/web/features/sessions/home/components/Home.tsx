import { useState, type ReactNode } from "react";
import type { PluginCommand, PluginUIContribution } from "@manuelselch/pi-sdk/plugins";
import { ActionIcon, Group, Tabs } from "@mantine/core";
import { IconActivity, IconPlus } from "@tabler/icons-react";
import styles from "./Home.module.css";

type HomeTab = Extract<PluginUIContribution<ReactNode>, { placement: "home.tab" }>;
const activity = "activity";
export function Home({ children, commands = [], tabs = [] }: { children?: ReactNode; commands?: readonly PluginCommand[]; tabs?: readonly HomeTab[] }) {
  const [selected, select] = useState(activity);
  return <section aria-label="Session activity" className={styles.page}>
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
      <Tabs.Panel value={activity} keepMounted><div className={styles.activity}>{children}</div></Tabs.Panel>
      {tabs.map(({ id, Component }) => <Tabs.Panel key={id} pt="md" value={id}><Component/></Tabs.Panel>)}
    </Tabs> : <div className={styles.activity}>{children}</div>}
  </section>;
}
