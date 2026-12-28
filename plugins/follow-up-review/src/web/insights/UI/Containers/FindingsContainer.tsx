import { useId, useRef, useState } from "react";
import type { Finding, Findings, InsightsHandlers, LocalOverview } from "../../../../insights-contract.js";
import { useInsightsQuery } from "../../App/use-insights-query.js";
import { FindingCard } from "../Components/FindingCard.js";
import { FindingsPage } from "../Components/FindingsPage.js";

function FindingContainer({ finding, rpc, connected }: { finding: Finding; rpc: InsightsHandlers; connected: boolean }) {
  const [open, setOpen] = useState(false);
  const evidenceId = useId();
  const evidence = useInsightsQuery(finding.episode.id, open && connected, () => rpc.evidence({ id: finding.episode.id }));
  return <FindingCard finding={finding} open={open} onToggle={() => setOpen(value => !value)} evidence={evidence} evidenceId={evidenceId} />;
}

interface Props {
  project: string | null; projects: LocalOverview["projects"]; period?: string;
  connected: boolean; rpc: InsightsHandlers; savedRevision?: string; onBack: () => void;
}

export function FindingsContainer({ project, projects, period, connected, rpc, savedRevision, onBack }: Props) {
  const [filters, setFilters] = useState({ project, worktree: null, session: null, page: 1 } as Parameters<InsightsHandlers["findings"]>[0]);
  const query = useInsightsQuery(JSON.stringify([filters, savedRevision]), connected, () => rpc.findings(filters));
  const last = useRef<{ filters: typeof filters; options: Findings["options"] } | null>(null);
  if (query.data) last.current = { filters, options: query.data.options };
  const cached = last.current;
  const options = {
    projects: [...new Map([...projects, ...(cached?.options.projects ?? [])].map(item => [item.id, item])).values()],
    worktrees: cached && filters.project === cached.filters.project ? cached.options.worktrees : [],
    sessions: cached && filters.project === cached.filters.project && filters.worktree === cached.filters.worktree ? cached.options.sessions : [],
  };
  return <FindingsPage filters={filters} query={query} options={options} period={period} onChange={setFilters} onBack={onBack}
    renderFinding={finding => <FindingContainer key={finding.episode.id} finding={finding} rpc={rpc} connected={connected} />} />;
}
