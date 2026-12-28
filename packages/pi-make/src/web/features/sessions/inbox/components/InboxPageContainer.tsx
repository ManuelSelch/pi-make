import type { PluginHomeSessionLink } from "@manuelselch/pi-sdk/plugins";
import { selectNavigation } from "../../../../app/stores/chat-selectors.js";
import { useState } from "react";
import { useAppController } from "../../../../app/AppControllerContext.js";
import { useInboxRows } from "../hooks/use-inbox-rows.js";
import { useSessionArchive } from "../../actions/stores/SessionActionsProvider.js";
import { InboxPage } from "./InboxPage.js";
import { unclaimedHomeSession } from "../utils/inbox-model.js";

export function InboxPageContainer({ compact = false, claimedSessions = [] }: { compact?: boolean; claimedSessions?: readonly PluginHomeSessionLink[] }) {
  const chat = useAppController(selectNavigation);
  const archive = useSessionArchive(chat.inbox.archive);
  const rows = useInboxRows(chat.app, chat.inbox.later, chat.inbox.archivingPaths);
  const [laterOpen, setLaterOpen] = useState(false);
  const unclaimed = unclaimedHomeSession(claimedSessions, chat.app.tabs);
  return <InboxPage compact={compact} rows={rows.filter(unclaimed)} later={chat.inbox.later.filter(unclaimed)} pending={chat.inbox.pending || chat.app.connection !== "open"} error={chat.inbox.error}
    laterOpen={laterOpen} onLaterToggle={() => setLaterOpen(value => !value)}
    onOpen={(row, later) => {
      if (later && row.path) void chat.inbox.resume(row.path);
      else if (row.sessionId) chat.focusTab(row.sessionId);
      else if (row.path) void chat.inbox.select(row.path);
    }}
    onPark={row => { const target = row.sessionId ?? row.path; if (target) void chat.inbox.park(target); }}
    onArchive={row => { if (row.path) archive(row.path); }} />;
}
