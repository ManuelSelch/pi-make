import { Button, Group, Stack, Text, Title } from "@mantine/core";
import { IconGitBranch } from "@tabler/icons-react";
import type { ReactNode, Ref } from "react";
import type { LocalOverview } from "../../../../insights-contract.js";
import { ProjectSelect } from "./ProjectSelect.js";

interface Props {
  project: string | null; projects: LocalOverview["projects"]; onProject: (project: string | null) => void;
  onWorktree: () => void; local: ReactNode; review: ReactNode; improvements: ReactNode; heading: Ref<HTMLHeadingElement>;
}

export function Overview({ project, projects, onProject, onWorktree, local, review, improvements, heading }: Props) {
  return <Stack component="section" aria-labelledby="session-insights-heading" gap="md">
    <Group justify="space-between" align="end" gap="sm">
      <div>
        <Title order={1} size="h2" id="session-insights-heading" tabIndex={-1} ref={heading}>Session Insights</Title>
        <Text size="sm" c="dimmed">Compare activity and review follow-ups.</Text>
      </div>
      <Group gap="xs" align="end">
        <ProjectSelect project={project} projects={projects} onChange={onProject} />
        <Button size="xs" variant="default" leftSection={<IconGitBranch size={14} />} onClick={onWorktree}>Worktree review</Button>
      </Group>
    </Group>
    {improvements}
    <div className="grid min-w-0 items-start gap-4 @[760px]:grid-cols-[minmax(0,4fr)_minmax(0,3fr)]">
      {local}
      {review}
    </div>
  </Stack>;
}
