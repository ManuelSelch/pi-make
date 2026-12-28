import { Select } from "@mantine/core";
import type { LocalOverview } from "../../../../insights-contract.js";

export function ProjectSelect({ projects, project, onChange, disabled }: {
  projects: LocalOverview["projects"]; project: string | null; onChange: (value: string | null) => void; disabled?: boolean;
}) {
  return <Select label="Project" size="xs" allowDeselect={false} value={project === null ? "all" : `project:${project}`}
    data={[{ value: "all", label: "All projects" }, ...projects.map(({ id, label }) => ({ value: `project:${id}`, label }))]}
    disabled={disabled} onChange={value => { if (value) onChange(value === "all" ? null : value.slice("project:".length)); }} />;
}
