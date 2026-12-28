import { Select } from "@mantine/core";
import type { LocalOverview } from "../../../../insights-contract.js";

const byName = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

export function ProjectSelect({ projects, project, onChange, disabled }: {
  projects: LocalOverview["projects"]; project: string | null; onChange: (value: string | null) => void; disabled?: boolean;
}) {
  const sorted = projects.toSorted((a, b) => byName.compare(a.label, b.label));
  return <Select label="Project" size="xs" searchable openOnFocus nothingFoundMessage="No projects found" allowDeselect={false}
    onFocus={event => event.currentTarget.select()} value={project === null ? "all" : `project:${project}`}
    data={[{ value: "all", label: "All projects" }, ...sorted.map(({ id, label }) => ({ value: `project:${id}`, label }))]}
    disabled={disabled} onChange={value => { if (value) onChange(value === "all" ? null : value.slice("project:".length)); }} />;
}
