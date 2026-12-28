import { Stack, Text } from "@mantine/core";
import type { EvidenceRow } from "../../../../insights-contract.js";

const roles = { user: "User", assistant: "Assistant", toolResult: "Tool result" };

export function EvidenceRows({ rows }: { rows: EvidenceRow[] }) {
  return <Stack component="dl" gap="xs" m={0}>
    {rows.map(({ role, text }, index) => <div key={index}>
      <Text component="dt" size="xs" fw={600}>{roles[role]}</Text>
      <Text component="dd" m={0} size="xs" className="whitespace-pre-wrap wrap-anywhere">{text}</Text>
    </div>)}
  </Stack>;
}
