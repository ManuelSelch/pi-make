import { Box } from "@mantine/core";
import { useLayoutEffect, useRef, useState } from "react";
import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import type { Feedback } from "../../../../analysis-contract.js";
import type { LocalOverview } from "../../../../insights-contract.js";
import { insightsRpc } from "../../App/rpc.js";
import { useInsightsQuery } from "../../App/use-insights-query.js";
import { useReviewConsent } from "../../App/use-review-consent.js";
import { useReviewOverview } from "../../App/use-review-overview.js";
import { EpisodeConsent } from "../Components/EpisodeConsent.js";
import { LocalActivity, periodLabel } from "../Components/LocalActivity.js";
import { Overview } from "../Components/Overview.js";
import { SavedReview } from "../Components/SavedReview.js";
import { RepositoryImprovements } from "../Components/RepositoryImprovements.js";
import { Investigations } from "./Investigations.js";
import { FindingsContainer } from "./FindingsContainer.js";

export function InsightsContainer({ host, active }: { host: PluginUIHost; active: boolean }) {
  const { connected, request } = host;
  const rpc = insightsRpc(request);
  const [project, setProject] = useState<string | null>(null);
  const [section, select] = useState("investigations");
  const [browse, setBrowse] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusOverview = useRef(false);
  const local = useInsightsQuery(JSON.stringify(project), connected, () => rpc.local({ project, refresh: false }));
  const [analysisRevision, setAnalysisRevision] = useState(0);
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string>();
  const analysis = useInsightsQuery(JSON.stringify([project, analysisRevision]), active && connected && section === "recommendations", () => rpc.analysis({ project }));
  async function saveFeedback(repository: string, signal: string, value: Feedback | null) {
    setSavingFeedback(true);
    setFeedbackError(undefined);
    try {
      const result = await rpc.feedback({ project: repository, signal, value });
      if (result.ok) setAnalysisRevision(value => value + 1);
      else setFeedbackError(result.message);
    } catch { setFeedbackError("Could not save your feedback. Please try again."); }
    finally { setSavingFeedback(false); }
  }
  const consent = useReviewConsent(rpc, project, active && !browse && section === "diagnostics", connected);
  const approval = consent.approval?.project === project ? consent.approval : undefined;
  const saved = useReviewOverview(rpc, project, connected, consent.revision, !!approval);
  const focus = host.useOverlayFocus(consent.preview !== null);
  const job = !saved.reconciled && approval?.job ? approval.job : saved.query.data?.job;
  const seekingStatus = !!approval && !saved.reconciled;
  const projects = useRef<LocalOverview["projects"]>([]);
  if (local.data) projects.current = [...new Map([...projects.current, ...local.data.projects].map(item => [item.id, item])).values()];
  const scope = project === null ? "All projects" : projects.current.find(item => item.id === project)?.label ?? project;
  const period = local.data && periodLabel(local.data.current);
  const currentJob = saved.query.data?.job;
  const savedRevision = currentJob ? JSON.stringify(currentJob) : undefined;

  useLayoutEffect(() => {
    if (!browse && focusOverview.current) {
      heading.current?.focus();
      focusOverview.current = false;
    }
  }, [browse]);

  return <>
    <Box p="md" className="@container min-h-0 min-w-0 flex-1 overflow-y-auto">
      {browse ? <FindingsContainer project={project} projects={projects.current} period={period} connected={connected} rpc={rpc}
        savedRevision={currentJob?.status === "running" ? currentJob.id : savedRevision}
        onBack={() => { focusOverview.current = true; setBrowse(false); }} />
        : <Overview project={project} projects={projects.current} onProject={setProject}
          heading={heading} section={section} select={select}
          investigations={<Investigations key={JSON.stringify(project)} host={host} rpc={rpc} project={project} active={active} />}
          improvements={<RepositoryImprovements query={analysis} saving={savingFeedback || !connected} feedbackError={feedbackError}
            onFeedback={(repository, signal, value) => { void saveFeedback(repository, signal, value); }} />}
          local={<LocalActivity query={local} />}
          review={<SavedReview query={saved.query} scope={scope} period={period} connected={connected} job={job}
            preparing={consent.busy === "prepare"} locked={!!consent.busy || !!consent.preview}
            seekingStatus={seekingStatus} uncertain={!!approval && !approval.job && saved.reconciled && !job}
            error={consent.preview ? undefined : consent.error}
            onReview={() => { void consent.prepare(); }} onBrowse={() => setBrowse(true)} />} />}
    </Box>
    <EpisodeConsent preview={consent.preview} approving={consent.busy === "approve"} connected={connected}
      error={consent.error} onApprove={() => { void consent.approve(); }} onClose={consent.dismiss} onExit={focus.onExitTransitionEnd} />
  </>;
}
