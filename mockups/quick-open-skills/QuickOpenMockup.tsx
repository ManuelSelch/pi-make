import { useRef, useState, type KeyboardEvent } from "react";
import { Button, Group, Paper, ScrollArea, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { IconBolt, IconBook, IconCircle, IconFolder, IconGitBranch } from "@tabler/icons-react";
import classes from "./QuickOpen.module.css";

const scopes = [
  { prefix: "", label: "All" },
  { prefix: "#", label: "# Folders" },
  { prefix: "%", label: "% Worktrees" },
  { prefix: "@", label: "@ Sessions" },
  { prefix: "/", label: "/ Actions" },
  { prefix: "/skill:", label: "Skills" },
] as const;
type Prefix = (typeof scopes)[number]["prefix"];
interface Result { prefix: Exclude<Prefix, "">; title: string; detail?: string }
const results: Result[] = [
  { prefix: "@", title: "Quick Open improvements", detail: "Pi Chat, 2 minutes ago" },
  { prefix: "@", title: "Document parser fixtures", detail: "Pi Chat, 1 hour ago" },
  { prefix: "#", title: "Pi Chat", detail: "~/projects/pi-chat" },
  { prefix: "%", title: "quick-open-skills", detail: "Pi Chat" },
  { prefix: "/", title: "Settings" },
  { prefix: "/", title: "New session" },
  { prefix: "/", title: "compact" },
  { prefix: "/skill:", title: "code-reviewer" },
  { prefix: "/skill:", title: "developer" },
  { prefix: "/skill:", title: "system-documentation" },
  { prefix: "/skill:", title: "web-ui" },
];
const icons = { "@": IconCircle, "#": IconFolder, "%": IconGitBranch, "/": IconBolt, "/skill:": IconBook };

export function QuickOpenMockup({ hasSkills }: { hasSkills: boolean }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [command, setCommand] = useState<Result>();
  const [submitted, setSubmitted] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const priorSearch = useRef({ query: "", active: 0 });
  const search = (command ? priorSearch.current.query : query).trim();
  const scope = [...scopes].reverse().find(item => search.toLowerCase().startsWith(item.prefix)) ?? scopes[0];
  const term = search.slice(scope.prefix.length).trim().toLowerCase();
  const shown = results.filter(result => (hasSkills || result.prefix !== "/skill:")
    && (scope.prefix ? result.prefix === scope.prefix : term || result.prefix === "@")
    && result.title.toLowerCase().includes(term));

  function update(value: string) {
    setCommand(undefined);
    setSubmitted("");
    setActive(0);
    setQuery(value);
  }

  function choose(result: Result) {
    if (result.prefix !== "/skill:") { setSubmitted(result.title); return; }
    priorSearch.current = { query, active };
    setCommand(result);
    setQuery(`/skill:${result.title} `);
    inputRef.current?.focus();
  }

  function run() {
    setSubmitted(query.trim());
    setCommand(undefined);
    setQuery(priorSearch.current.query);
    setActive(priorSearch.current.active);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape" && command) {
      update(priorSearch.current.query);
      setActive(priorSearch.current.active);
    } else if (event.key === "Tab") {
      event.preventDefault();
      const step = event.shiftKey ? -1 : 1;
      const next = scopes[(scopes.indexOf(scope) + step + scopes.length) % scopes.length]!;
      update(next.prefix + term);
    } else if (event.key === "Enter") {
      if (command) run();
      else if (shown[active]) choose(shown[active]);
    } else if (!command && shown.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((active + step + shown.length) % shown.length);
    }
  }

  return <Paper role="dialog" aria-label="Quick switcher" data-element="Quick Open"
    radius="md" shadow="xl" mt="var(--mantine-spacing-xl)" mx="auto" p={8}
    w="min(calc(100% - 24px), 620px)" bg="dark.7">
    <Stack gap="xs">
      <TextInput autoFocus ref={inputRef} value={query} onChange={event => {
        if (command) setQuery(event.currentTarget.value);
        else update(event.currentTarget.value);
      }} onKeyDown={onKeyDown} aria-label="Search folders, worktrees, sessions, actions and skills"
        placeholder="Search folders, worktrees, sessions, actions and skills…" variant="unstyled" size="md"
        styles={{ input: { paddingInline: 10 } }} />
      <Group gap={4} px={8} aria-label="Search scopes">
        {scopes.map(item => <UnstyledButton key={item.prefix} className={classes.scope} aria-pressed={scope === item}
          data-element={`${item.label} scope`} onClick={() => { update(item.prefix); inputRef.current?.focus(); }}>{item.label}</UnstyledButton>)}
      </Group>
      {command ? <Group gap="xs" px={10} pb={6}>
        <Text size="xs" c="dimmed">&lt;task&gt;</Text>
        <Button ml="auto" size="compact-sm" onClick={run}>Run</Button>
      </Group> : <ScrollArea.Autosize mah="55vh" scrollbarSize={6} offsetScrollbars="y">
        <Stack gap={2} role="listbox" aria-label="Quick Open results">
          {shown.map((result, index) => {
            const Icon = icons[result.prefix];
            return <UnstyledButton key={result.title} className={classes.row} p="8px 12px" role="option"
              aria-selected={index === active} onPointerMove={() => setActive(index)} onClick={() => choose(result)}>
              <Group gap="xs" wrap="nowrap">
                <Icon size={16} color="var(--mantine-color-dimmed)" aria-hidden="true" />
                <Stack gap={1}><Text size="sm">{result.title}</Text>
                  {result.detail && <Text size="xs" c="dimmed">{result.detail}</Text>}
                </Stack>
              </Group>
            </UnstyledButton>;
          })}
          {!shown.length && <Text size="sm" c="dimmed" p="8px 12px">
            {term ? `Nothing matches “${search}”.` : "No skills available."}
          </Text>}
        </Stack>
      </ScrollArea.Autosize>}
      {submitted && <Text role="status" size="xs" c="dimmed" px={12} pb={4}>Selected: {submitted} (mockup)</Text>}
    </Stack>
  </Paper>;
}
