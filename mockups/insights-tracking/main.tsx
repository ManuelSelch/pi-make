import '@mantine/core/styles.css';
import './styles.css';
import '../dev-toolbar/embed.css';
import {Accordion,Badge,Button,CopyButton,createTheme,Group,MantineProvider,Modal,Paper,SegmentedControl,Select,SimpleGrid,Stack,Tabs,Text,Textarea,Title} from '@mantine/core';
import {IconCheck,IconCopy,IconSearch} from '@tabler/icons-react';
import {Agentation} from 'agentation';
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {seedAgentationSettings} from '../dev-toolbar/agentation-settings';
import {Approvals} from './Approvals';
const params=new URLSearchParams(location.search);
if(params.get('embed')==='1') document.body.dataset.devPreview='true';
if(import.meta.env.DEV) seedAgentationSettings();
const state=params.get('state');
const stages=['Proposed','Accepted','Tracking','Evaluated','Dismissed'];
const seed=[
 {project:'pi-chat',title:'Avoid duplicate ways to dismiss a dialog',summary:'Four sessions asked to remove either Cancel or ×. The repeated request was to keep one, not to prefer a specific control.',action:'Check for duplicate dismissal controls before sharing a dialog. Preserve Escape and a visible way to cancel.',evidence:['Worktree menu · “Remove Cancel. The close button is the same.”','Terminal · “Remove the X because I can just tap anywhere or press cancel.”','Plugin reload · “I can just use the close X button.”','Open folder · “Remove the cancel button.”'],counter:'Terminal already hides ×. Open URL still shows both. Two requests were consecutive user messages, not failed retries.',metric:'Dialog reviews requesting removal of duplicate controls',before:'4 of 12',after:'—',target:'≤ 1 of 10 reviews',stage:'Proposed'},
 {project:'pi-chat',title:'Use distinctive anchors for multi-edits',summary:'Short anchors appeared in more ambiguous edits. Longer anchors sometimes failed too.',action:'Include a unique neighboring line when an edit anchor is ambiguous.',evidence:['Session A · Multiple occurrences of the requested text','Session B · Ambiguous replacement rejected'],counter:'The batches differed in size. Anchor length alone does not establish cause.',metric:'Ambiguous edits per multi-edit attempt',before:'7 / 309 · 2.3%',after:'1 / 28 · 3.6%',target:'< 1.5% after 100 attempts',stage:'Tracking'},
 {project:'Warehouse',title:'Check the document converter before batch imports',summary:'Repeated Office imports stopped because the converter was unavailable.',action:'Check converter availability once before starting a batch.',evidence:['Import A · Missing LibreOffice','Import B · Missing LibreOffice'],counter:'No failures on PDF uploads. Exclude them from the comparison.',metric:'Failed Office imports',before:'8 / 24 · 33%',after:'0 / 30 · 0%',target:'< 5% after 20 imports',stage:'Evaluated'}
];
type Item=typeof seed[number]&{history:string[];result?:string};
function Investigation({item,change}:{item:Item;change:(stage:string,note?:string,result?:string)=>void}){
 const [modal,setModal]=useState('');const [note,setNote]=useState('');const [result,setResult]=useState('Insufficient evidence');
 const active=item.stage==='Tracking',done=item.stage==='Evaluated';
 function close(){setModal('');setNote('')}
 return <Paper p="md" withBorder data-element="Investigation"><Stack gap="sm">
 <Group justify="space-between"><Text c="dimmed" size="xs">{item.project}</Text><Badge variant="light" color={done?'teal':active?'orange':'blue'}>{item.result||item.stage}</Badge></Group>
 <Title order={3} size="h4">{item.title}</Title><Text size="sm">{item.summary}</Text>
 <Text size="sm"><b>Change: </b>{item.action}</Text>
 <Paper bg="var(--mantine-color-dark-8)" p="sm"><Stack gap={6}><Text size="xs" c="dimmed">{item.metric}</Text><SimpleGrid cols={{base:1,xs:3}}>{[['Baseline',item.before],['Target',item.target],['After change',active||done?item.after:'—']].map(([label,value])=><div key={label}><Text size="xs" c="dimmed">{label}</Text><Text size="sm" fw={600} className="metric">{value}</Text></div>)}</SimpleGrid>{active&&item.after.startsWith('1 / 28')&&<Text size="xs" c="orange">Insufficient evidence · 72 more attempts needed</Text>}</Stack></Paper>
 <Accordion multiple variant="default" chevronPosition="left"><Accordion.Item value="evidence"><Accordion.Control><Text size="sm">Evidence ({item.evidence.length})</Text></Accordion.Control><Accordion.Panel><Stack gap="xs">{item.evidence.map(line=><Text key={line} size="sm">{line}</Text>)}<Text size="sm" c="dimmed">{item.counter}</Text></Stack></Accordion.Panel></Accordion.Item><Accordion.Item value="history"><Accordion.Control><Text size="sm">History</Text></Accordion.Control><Accordion.Panel>{item.history.map((line,i)=><Text size="sm" key={i}>{line}</Text>)}</Accordion.Panel></Accordion.Item></Accordion>
 <Group gap="xs" justify="end">{item.stage==='Proposed'?<><Button variant="subtle" size="xs" color="gray" onClick={()=>change('Dismissed')}>Dismiss</Button><Button size="xs" onClick={()=>change('Accepted')}>Accept proposal</Button></>:item.stage==='Accepted'?<><Button size="xs" variant="subtle" color="gray" onClick={()=>change('Proposed')}>Undo acceptance</Button><Button size="xs" onClick={()=>setModal('Record implementation')}>Mark implemented</Button></>:active?<Button size="xs" onClick={()=>setModal('Evaluate change')}>Evaluate</Button>:<Button variant="default" size="xs" onClick={()=>change(done?'Tracking':'Proposed')}>Reopen</Button>}</Group>
 <Modal opened={!!modal} title={modal} onClose={close} centered><Stack>{active&&<Select label="Outcome" data={['Insufficient evidence','Effective','Ineffective']} value={result} onChange={v=>v&&setResult(v)}/>}<Textarea label={active?'What did you observe?':'What changed today?'} value={note} onChange={e=>setNote(e.currentTarget.value)} placeholder={active?'Include the comparison and any limitations':'Describe the change or link a commit'}/><Button disabled={!note.trim()} onClick={()=>{change(active&&result!=='Insufficient evidence'?'Evaluated':'Tracking',note,active?result:undefined);close()}}>Save</Button></Stack></Modal>
 </Stack></Paper>
}
function Preview(){
 const [project,setProject]=useState('All projects');const [stage,setStage]=useState(state==='limited'?'Tracking':'Proposed');
 const [items,setItems]=useState<Item[]>(()=>state==='empty'?[]:seed.map(item=>({...item,result:item.stage==='Evaluated'?'Effective':undefined,history:['Dec 2 · Investigation saved',...(item.stage==='Proposed'?[]:['Dec 4 · Accepted','Dec 5 · Implemented']),...(item.stage==='Evaluated'?['Dec 27 · Effective · No failures in 30 imports']:[])]})));
 const scoped=items.filter(i=>project==='All projects'||project===i.project);const visible=scoped.filter(i=>i.stage===stage);
 return <Stack component="main" gap="md"><Group justify="space-between"><Title order={1} size="h2">Session Insights</Title><Select size="xs" searchable allowDeselect={false} leftSection={<IconSearch size={15}/>} aria-label="Project" value={project} onChange={p=>p&&setProject(p)} data={['All projects','pi-chat','Warehouse']}/></Group>
 <Tabs defaultValue="investigations"><Tabs.List><Tabs.Tab value="investigations">Investigations</Tabs.Tab><Tabs.Tab value="signals">Recommendations</Tabs.Tab><Tabs.Tab value="diagnostics">Diagnostics</Tabs.Tab></Tabs.List>
 <Tabs.Panel value="investigations" pt="md"><Stack gap="md"><Group justify="space-between"><div className="tabs"><SegmentedControl size="xs" value={stage} onChange={setStage} data={stages.map(value=>({value,label:`${value} ${scoped.filter(i=>i.stage===value).length}`}))}/></div>
 <CopyButton value={`Investigate recurring problems for ${project} with session_insights. Compare counterexamples and save supported proposals with a metric and target.`}>{({copied,copy})=><Button variant="default" size="xs" onClick={copy} leftSection={copied?<IconCheck size={14}/>:<IconCopy size={14}/>}>{copied?'Copied':'Copy agent prompt'}</Button>}</CopyButton></Group>
 {visible.length===0&&<Text c="dimmed" size="sm">No {stage.toLowerCase()} investigations for this selection.</Text>}
 {visible.map(item=><Investigation key={item.title} item={item} change={(next,note,result)=>{setItems(prev=>prev.map(i=>i!==item?i:{...i,stage:next,result,after:next==='Tracking'&&item.stage==='Accepted'?'No observations yet':item.after,history:[...i.history,`Today · ${result||next}${note?' · '+note:''}`]}));setStage(next)}}/>)}
 </Stack></Tabs.Panel>
 <Tabs.Panel value="signals" pt="md"><Stack><Title order={2} size="h4">Repository improvements</Title><Text size="sm" c="dimmed">{project==='Warehouse'?'Check the Office converter before parsing documents':'Make ambiguous edits recoverable without another file scan'}</Text><Approvals project={project}/></Stack></Tabs.Panel>
 <Tabs.Panel value="diagnostics" pt="md"><SimpleGrid cols={{base:1,sm:2}}><Paper p="md" withBorder><Title order={2} size="h4">Local activity</Title><Text size="sm">185 sessions · 867 follow-ups</Text></Paper><Paper p="md" withBorder><Title order={2} size="h4">Episode review</Title><Text size="sm">367 reviewed · 123 no clear finding</Text></Paper></SimpleGrid></Tabs.Panel></Tabs></Stack>
}
createRoot(document.getElementById('root')!).render(<MantineProvider defaultColorScheme="dark" theme={createTheme({primaryColor:'blue',defaultRadius:'sm',fontFamily:'system-ui, sans-serif'})}><Preview/>{import.meta.env.DEV&&<Agentation className="mockup-annotation-toolbar"/>}</MantineProvider>);
