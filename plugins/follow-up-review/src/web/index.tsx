import { createContext, useContext, type ReactNode } from "react";
import { definePlugin, type PluginSidePanelProps, type PluginUIHost, type PluginUIProviderProps } from "@manuelselch/pi-sdk/plugins";
import { IconChartBar } from "@tabler/icons-react";
import { reviewContract } from "../contract.js";
import { InsightsContainer } from "./insights/UI/Containers/InsightsContainer.js";

const HostContext = createContext<PluginUIHost | null>(null);
function HostProvider({ host, children }: PluginUIProviderProps<ReactNode>) {
  return <HostContext.Provider value={host}>{children}</HostContext.Provider>;
}

function ActiveInsights({ active, RefreshAction }: PluginSidePanelProps<ReactNode>) {
  const host = useContext(HostContext);
  if (!host) return null;
  return <InsightsContainer host={host} active={active !== false} RefreshAction={RefreshAction} />;
}

export const reviewPlugin = definePlugin({
  id: "follow-up-review", provides: [reviewContract],
  web: () => ({ Provider: HostProvider, contributions: [{
    id: "follow-up-review.queue", placement: "side-panel", label: "Session Insights", keepMounted: true,
    Icon: () => <IconChartBar size={16} />, Component: ActiveInsights,
  }] }),
});
