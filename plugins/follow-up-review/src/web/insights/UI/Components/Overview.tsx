import { Group, Stack, Tabs, Title } from "@mantine/core";
import type { ReactNode, Ref } from "react";
import type { LocalOverview } from "../../../../insights-contract.js";
import { ProjectSelect } from "./ProjectSelect.js";

interface Props {
  project: string | null; projects: LocalOverview["projects"]; onProject: (project: string | null) => void;
  section: string; select: (section: string) => void; investigations: ReactNode;
  local: ReactNode; review: ReactNode; improvements: ReactNode; heading: Ref<HTMLHeadingElement>;
}

export function Overview({ project, projects, onProject, section, select, investigations, local, review, improvements, heading }: Props) {
  return <Stack component="section" aria-labelledby="session-insights-heading" gap="md">
    <Group justify="space-between" align="end" gap="sm">
      <div>
        <Title order={1} size="h2" id="session-insights-heading" tabIndex={-1} ref={heading}>Session Insights</Title>
      </div>
      <ProjectSelect project={project} projects={projects} onChange={onProject} />
    </Group>
    <Tabs value={section} onChange={value => value && select(value)} keepMounted={false}>
      <Tabs.List>
        <Tabs.Tab value="investigations">Investigations</Tabs.Tab>
        <Tabs.Tab value="recommendations">Recommendations</Tabs.Tab>
        <Tabs.Tab value="diagnostics">Diagnostics</Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel value="investigations" pt="md">{investigations}</Tabs.Panel>
      <Tabs.Panel value="recommendations" pt="md">{improvements}</Tabs.Panel>
      <Tabs.Panel value="diagnostics" pt="md">
        <div className="grid min-w-0 items-start gap-4 @[760px]:grid-cols-[minmax(0,4fr)_minmax(0,3fr)]">
          {local}
          {review}
        </div>
      </Tabs.Panel>
    </Tabs>
  </Stack>;
}
