import "@mantine/core/styles.css";
import "./styles.css";
import "../dev-toolbar/embed.css";
import {Button, createTheme, Group, MantineProvider, Paper, Select, Stack, Table, Text, Title} from "@mantine/core";
import {IconSearch} from "@tabler/icons-react";
import {Agentation} from "agentation";
import {useState} from "react";
import {createRoot} from "react-dom/client";
import {seedAgentationSettings} from "../dev-toolbar/agentation-settings";

const params = new URLSearchParams(location.search);
if (params.get("embed") === "1") document.body.dataset.devPreview = "true";
if (import.meta.env.DEV) seedAgentationSettings();

const projects = [
  {name:"pi-chat", title:"Check for conflicts in mockups/dev-toolbar/registry.ts", counts:[[5,1,3,2,1],[2,1,1,0,1]], replies:["Approved. Implement the dialog.", "Move the search field to the header."]},
  {name:"Warehouse", title:"Check the Office converter before parsing documents", counts:[[3,2,1,0,2],[4,2,2,1,0]], replies:["Remove the extra label.", "Approved. Use this layout."]},
];
function summarize(scope: typeof projects) {
  return ["UI controls and dialogs", "Layouts and workflows"].map((feature,i) => {
    const totals = [0,1,2,3,4].map(j=>scope.reduce((n,p)=>n+p.counts[i][j],0));
    const [direct,afterDiscussion,revisedAndApproved,revisedNotApproved,open]=totals;
    return {feature,direct,afterDiscussion,revisedAndApproved,revisedNotApproved,open,observed:totals.reduce((a,b)=>a+b),examples:scope.map(p=>p.name+" · "+p.replies[i])};
  });
}
type Approval = ReturnType<typeof summarize>[number];
function MockupApprovals({ rows }: { rows: Approval[] }) {
  const [feature, setFeature] = useState<string | null>(null);
  const examples = rows.find(row => row.feature === feature)?.examples;
  return <Paper p="md" withBorder component="section" aria-label="Mockup approvals">
    <Stack gap="xs">
      <Title order={4} size="h4">Mockup approvals</Title>
      <Table.ScrollContainer minWidth={720}>
        <Table verticalSpacing="xs">
          <Table.Thead><Table.Tr>{["Feature", "First reply", "After questions", "Revised and approved", "Revisions, no approval", "No decision", "Observed"].map(label => <Table.Th scope="col" key={label}>{label}</Table.Th>)}</Table.Tr></Table.Thead>
          <Table.Tbody>{rows.map(row => <Table.Tr key={row.feature}>
            <Table.Th scope="row"><Button size="compact-xs" variant="subtle" color="gray" aria-expanded={feature === row.feature}
              onClick={() => setFeature(feature === row.feature ? null : row.feature)}>{row.feature}</Button></Table.Th>
            <Table.Td>{row.direct}</Table.Td><Table.Td>{row.afterDiscussion}</Table.Td><Table.Td>{row.revisedAndApproved}</Table.Td>
            <Table.Td>{row.revisedNotApproved}</Table.Td><Table.Td>{row.open}</Table.Td><Table.Td>{row.observed}</Table.Td>
          </Table.Tr>)}</Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {examples && examples.map(example => <Text key={example} size="sm">{example}</Text>)}
      {rows.filter(row => row.observed >= 10 && row.direct === row.observed).map(row => <Text key={row.feature} size="xs">
        Review your gate for {row.feature}: {row.direct} observed first-reply approvals. Confirm the examples and define a low-risk trial before changing any rule.
      </Text>)}
    </Stack>
  </Paper>;
}


function Preview(){
  const [project,setProject]=useState<string|null>("All projects");
  const scope=projects.filter(p=>project==="All projects"||project===p.name);
  return <Stack component="main" gap="sm">
    <Group justify="space-between"><Title order={2} size="h4">Repository improvements</Title>
      <Select searchable allowDeselect={false} aria-label="Project" leftSection={<IconSearch size={16}/>} data={["All projects",...projects.map(p=>p.name)]} value={project} onChange={setProject}/>
    </Group>
    {scope.map(p=><Stack key={p.name} gap="xs"><Title order={3} size="sm" c="dimmed">{p.name}</Title><Paper withBorder p="md"><Text fw={600}>{p.title}</Text></Paper></Stack>)}
    {params.get("state")!=="empty" && <MockupApprovals key={project} rows={summarize(scope)}/>}
  </Stack>;
}
createRoot(document.getElementById("root")!).render(<MantineProvider defaultColorScheme="dark" theme={createTheme({primaryColor:"blue",defaultRadius:"sm",fontFamily:"system-ui, sans-serif"})}><Preview/>{import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar"/>}</MantineProvider>);
