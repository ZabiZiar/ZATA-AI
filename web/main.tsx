import {useEffect,useRef,useState} from 'react';
import type {FormEvent,ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import type {Chat, Control, Post, Role} from '../src/core.ts';
import {translate} from './strings.ts';
import type {Lang} from './strings.ts';
import './style.css';

type Metric = {key:string;day:string;value:number};
type Snapshot = {chat:string;day:string;members:number};
type Dashboard = {
  role:Role; state:Control; chats:Chat[]; posts:Post[]; feeds:{id:number;channel:string;url:string;format:string}[];
  telegramChannels?:{id:string;title:string;username:string|null;connected:number;can_post:number}[];
  telegramRoutes?:{source_chat:string;destination:string;enabled:number}[];
  telegramQueue?:{state:string;destination:string;value:number}[];
  counts:{state:string;value:number}[]; daily:Metric[]; snapshots:Snapshot[];
  activity:{time:number;kind:string;detail:string}[];
  moderation:{id:string;chat:string;member?:string;reason:string;state:string;created:number}[];
  reports:{period:string;day:string;content:string}[]; ai:{enabled:boolean;callLimit:number;neurons:number|null};cloudflareUsage:null;
};
type Action = (payload:Record<string,unknown>,refresh?:boolean)=>Promise<{text?:string|null;id?:string}|null>;
type T = (key:string)=>string;
const navigation = [
  {label:'workspaceNav', items:[['overview','◫'],['channels','◉'],['groups','◎'],['agents','✧']]},
  {label:'publishingNav', items:[['editor','◇'],['calendar','▦'],['scheduled','◷'],['pending','✓']]},
  {label:'insightsNav', items:[['moderation','⚑'],['analytics','▥'],['activity','≡']]},
  {label:'systemNav', items:[['security','⌁'],['backup','▣'],['health','♡'],['usage','◌'],['settings','⚙']]},
] as const;
type Section = (typeof navigation)[number]['items'][number][0];
const dateText = (value:number|null) => value ? new Date(value*1000).toLocaleString() : '—';
const dayText = (date:Date) => [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
const localInput = (value:number) => {
  const date = new Date(value*1000);
  return dayText(date) + 'T' + date.toTimeString().slice(0,5);
};
const utcDay = () => new Date().toISOString().slice(0,10);
const empty = (t:T) => <p className="empty">{t('noData')}</p>;
const field = (label:string, child:ReactNode) => <label className="field"><span>{label}</span>{child}</label>;
const checked = (name:string,label:string,value?:number) => <label className="check"><input type="checkbox" name={name} defaultChecked={!!value}/>{label}</label>;
const textInput = (name:string,value?:string|number,type='text',required=false) => <input name={name} defaultValue={value} type={type} required={required}/>;
const options = (chats:Chat[]) => chats.map(chat=><option key={chat.id} value={chat.id}>{chat.title}</option>);
const languages = <><option value="ps">پښتو</option><option value="fa">دری</option><option value="en">English</option></>;
const panel = (title:string,child:ReactNode,extra='') => <section className={'panel ' + extra}><h2>{title}</h2>{child}</section>;

async function request<T = {error?:string}>(path:string,body?:object) {
  const response = await fetch(path,body ? {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)} : undefined);
  const result = await response.json() as T & {error?:string};
  if (!response.ok) throw new Error(result.error || 'request');
  return result;
}

function Chart({items,t}:{items:{label:string;value:number}[];t:T}) {
  const [selected,select] = useState<string|null>(null);
  if (!items.length) return empty(t);
  const max = Math.max(1,...items.map(item=>item.value));
  const current = items.find(item=>item.label===selected) ?? items.at(-1);
  return <><p className="chart-readout"><strong>{current?.value.toLocaleString()}</strong><bdi>{current?.label}</bdi></p>
    <div className="chart" dir="ltr">{items.map(item=><button type="button" key={item.label} aria-label={item.label+' · '+item.value}
      title={item.label+' · '+item.value} onClick={()=>select(item.label)} aria-pressed={item.label===current?.label}
      style={{height:Math.max(4,item.value/max*100) + '%'}}/>)}</div></>;
}

function Chats({data,kind,t,act}:{data:Dashboard;kind:'group'|'channel';t:T;act:Action}) {
  const chats = data.chats.filter(c=>c.kind===kind);
  const [selected,select] = useState('');
  const [summary,setSummary] = useState('');
  const chat = chats.find(c=>c.id===selected);
  const owner = data.role === 'owner';
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await act({...Object.fromEntries(form),action:'chat',kind,frequency:Number(form.get('frequency')||3600),
      flood:Number(form.get('flood')||8),restrict_seconds:Number(form.get('restrict_seconds')||0),
      auto_publish:form.has('auto_publish'),auto_join:form.has('auto_join'),summaries:form.has('summaries')});
  }
  return <div className="grid-panels">
    {panel(t(kind==='group'?'groups':'channels'),<><div className="rows">{chats.map(c=><button key={c.id} className="row choice" aria-pressed={selected===c.id}
      onClick={()=>{select(c.id);setSummary('')}}><strong>{c.title}</strong><bdi>{c.id}</bdi></button>)}</div>{!chats.length && empty(t)}
      {owner && selected && <button className="button flat" onClick={()=>select('')}>{t('add')}</button>}</>)}
    {kind==='channel' && owner && <TelegramConnect data={data} t={t} act={act}/>}
    {owner && panel(chat?.title || t('add'),<form className="stack" onSubmit={save} key={selected}>
      {field(t('chatId'),<input name="id" dir="ltr" pattern="-[0-9]+" required readOnly={!!chat} defaultValue={chat?.id}/>)}
      {field(t('title'),textInput('title',chat?.title,'text',true))}
      {field(t('language'),<select name="language" defaultValue={chat?.language||'ps'}>{languages}</select>)}
      {kind==='channel' ? <>
        {field(t('keywords'),textInput('keywords',chat?.keywords))}
        {field(t('style'),textInput('style',chat?.style))}
        {field(t('interval'),textInput('frequency',chat?.frequency??3600,'number'))}
        {checked('auto_publish',t('autoPublish'),chat?.auto_publish)}
      </> : <>
        {field(t('welcome'),textInput('welcome',chat?.welcome))}
        {field(t('rules'),<textarea name="rules" defaultValue={chat?.rules}/>)}
        {field(t('faq'),<textarea name="faq" dir="ltr" defaultValue={chat?.faq||'{}'}/>)}
        {field(t('domains'),textInput('allowed_hosts',chat?.allowed_hosts))}
        {field(t('flood'),textInput('flood',chat?.flood??8,'number'))}
        {field(t('restrict'),textInput('restrict_seconds',chat?.restrict_seconds??0,'number'))}
        {checked('auto_join',t('autoJoin'),chat?.auto_join)}
        {checked('summaries',t('summaries'),chat?.summaries)}
      </>}
      <button className="button primary">{t('save')}</button>
    </form>)}
    {kind==='group' && chat?.summaries===1 && data.role!=='viewer' && panel(t('discussion'),<>
      <button className="button" onClick={async()=>{const out=await act({action:'discussion',chat:chat.id},false);setSummary(out?.text||t('aiUnavailable'))}}>{t('summary')}</button>
      {summary && <p className="copy" dir="auto">{summary}</p>}
    </>)}
    {kind==='channel' && chat && <TelegramRoutes data={data} destination={chat.id} t={t} act={act}/>}
    {kind==='channel' && chat && panel(t('feed'),<>
      <div className="rows">{data.feeds.filter(f=>f.channel===chat.id).map(f=><div className="row" key={f.id}>
        <bdi>{f.url}</bdi>{owner && <button className="button" onClick={()=>void act({action:'feed_remove',feed:f.id})}>{t('remove')}</button>}</div>)}</div>
      {owner && <form className="stack" onSubmit={event=>{event.preventDefault();const form=new FormData(event.currentTarget);void act({action:'feed',chat:chat.id,url:form.get('url'),format:form.get('format')})}}>
        {field(t('source'),<input type="url" name="url" dir="ltr" required placeholder="https://"/>)}
        {field(t('feed'),<select name="format"><option value="rss">RSS / Atom</option><option value="json">JSON Feed</option></select>)}
        <button className="button primary">{t('add')}</button></form>}
    </>)}
  </div>;
}

function TelegramConnect({data,t,act}:{data:Dashboard;t:T;act:Action}) {
  const [checking,setChecking]=useState(false);
  const [reference,setReference]=useState('');
  const listed=(data.telegramChannels||[]);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (checking || !reference.trim()) return;
    setChecking(true);
    try {
      const result=await act({action:'telegram_connect',reference:reference.trim()});
      if (result) setReference('');
    } finally {setChecking(false);}
  }
  return panel(t('telegramConnect'),<>
    <p className="muted">{t('telegramConnectHint')}</p>
    <form className="stack" onSubmit={submit}>
      {field(t('telegramReference'),<input name="reference" dir="ltr" value={reference} onChange={event=>setReference(event.target.value)}
        placeholder="@channel" maxLength={120} autoCapitalize="none" required/>)}
      <button className="button primary" disabled={checking||!reference.trim()}>{t(checking?'loading':'telegramCheck')}</button>
    </form>
    <div className="rows">{listed.map(channel=><div className="row" key={channel.id}>
      <bdi>{channel.title}</bdi><span>{t(!channel.connected?'telegramDisconnected':channel.can_post?'telegramCanPost':'telegramReadOnly')}</span>
    </div>)}</div>
  </>);
}

function TelegramRoutes({data,destination,t,act}:{data:Dashboard;destination:string;t:T;act:Action}) {
  const channels=data.telegramChannels||[];
  const routes=(data.telegramRoutes||[]).filter(route=>route.enabled && route.destination===destination);
  const activeRoutes=(data.telegramRoutes||[]).filter(route=>route.enabled);
  const destinationReady=channels.some(channel=>channel.id===destination && channel.connected && channel.can_post);
  const sources=channels.filter(channel=>channel.connected && channel.id!==destination &&
    !routes.some(route=>route.source_chat===channel.id) && !activeRoutes.some(route=>route.destination===channel.id));
  const auto=data.chats.some(chat=>chat.id===destination && chat.auto_publish);
  const status=!destinationReady?'telegramDestinationMissing':
    !data.ai.enabled||!data.ai.callLimit?'telegramAiOff':
    data.state.paused||!['semi','auto'].includes(data.state.mode)?'telegramPaused':
    data.state.mode==='auto'&&auto?'telegramAutoReady':'telegramDraftOnly';
  const queue=(data.telegramQueue||[]).filter(item=>item.destination===destination);
  return panel(t('telegramRelay'),<>
    <p className="muted">{t('telegramRelayHint')}</p>
    <p>{t(status)}</p>
    {!sources.length && !routes.length && <p className="muted">{t('telegramNoSource')}</p>}
    <div className="rows">{routes.map(route=><div className="row" key={route.source_chat}>
      <bdi>{channels.find(channel=>channel.id===route.source_chat)?.title||route.source_chat}</bdi>
      {data.role==='owner' && <button className="button" onClick={()=>void act({
        action:'telegram_route',source:route.source_chat,destination,enabled:false,
      })}>{t('remove')}</button>}
    </div>)}</div>
    {queue.length>0 && <p className="muted">{queue.map(item=>t('relay_'+item.state)+': '+item.value).join(' · ')}</p>}
    {data.role==='owner' && <form className="stack" onSubmit={event=>{
      event.preventDefault();
      if (!destinationReady) return;
      const form=new FormData(event.currentTarget);
      void act({action:'telegram_route',source:form.get('source'),destination,enabled:true,authorized:form.has('authorized')});
    }}>
      {field(t('telegramSource'),<select name="source" defaultValue="" required><option value="">—</option>
        {sources.map(source=><option key={source.id} value={source.id}>{source.title}</option>)}</select>)}
      <label className="check"><input name="authorized" type="checkbox" required/>{t('telegramRights')}</label>
      <button className="button primary" disabled={!sources.length||!destinationReady}>{t('add')}</button>
    </form>}
  </>);
}

function Editor({data,post,t,act,onSaved,agents=false}:{data:Dashboard;post:Post|null;t:T;act:Action;onSaved:()=>void;agents?:boolean}) {
  const [chat,setChat] = useState(post?.chat||data.chats.find(c=>c.kind==='channel')?.id||'');
  const [body,setBody] = useState(post?.body||'');
  const [source,setSource] = useState(post?.source||'');
  const [lang,setLang] = useState('ps');
  const [result,setResult] = useState('');
  const [working,setWorking] = useState(false);
  const [media,setMedia] = useState(post?.media||'');
  const [mediaKind,setMediaKind] = useState(post?.media_kind||'photo');
  const disabled = data.role==='viewer';
  async function inference(task:string) {
    setWorking(true);
    try {
      const out = await act({action:'ai',task,body,language:lang,style:data.chats.find(c=>c.id===chat)?.style},false);
      setResult(out?.text||t('aiUnavailable'));
    } finally {setWorking(false)}
  }
  return <div className="grid-panels">
    {panel(t(agents?'agents':'editor'),<form className="stack" onSubmit={async event=>{
      event.preventDefault();
      const form=new FormData(event.currentTarget);
      const when=String(form.get('due')||'');
      const saved=await act({action:'save_post',id:post?.id,chat,body,source,media:form.get('media'),media_kind:mediaKind,due:when ? Math.floor(new Date(when).getTime()/1000) : undefined});
      if (saved) onSaved();
    }}>
      {!agents && field(t('channel'),<select value={chat} onChange={e=>setChat(e.target.value)} disabled={!!post||disabled} required><option value="">—</option>{options(data.chats.filter(c=>c.kind==='channel'))}</select>)}
      {field(t('body'),<textarea className="editor-input" dir="auto" value={body} onChange={e=>setBody(e.target.value)} maxLength={3900} required={!media.trim()} readOnly={disabled}/>)}
      {!agents && <>
        {field(t('source'),<input type="url" dir="ltr" value={source} readOnly={!!post||disabled} onChange={e=>setSource(e.target.value)}/>)}
        {field(t('media'),<input dir="ltr" value={media} onChange={e=>setMedia(e.target.value)} name="media" readOnly={disabled}/>)}
        {field(t('mediaType'),<select value={mediaKind} onChange={e=>setMediaKind(e.target.value)} disabled={disabled}><option value="photo">{t('photo')}</option><option value="video">{t('video')}</option><option value="document">{t('document')}</option></select>)}
        {field(t('date'),<input type="datetime-local" dir="ltr" name="due" readOnly={disabled} defaultValue={post ? localInput(post.due) : ''}/>)}
        {!disabled && <button className="button primary">{t('save')}</button>}
      </>}
    </form>)}
    <div className="stack">
      {panel(t('preview'),<div className="telegram-preview" dir="auto">{body||'—'}{source && <p><bdi>{source}</bdi></p>}</div>)}
      {panel(t('agents'),<div className="stack">
        <span className="tag">{t(data.ai.enabled?'enabled':'disabled')}</span>
        {field(t('language'),<select value={lang} onChange={e=>setLang(e.target.value)}>{languages}</select>)}
        <div className="actions">{[['draft','draftAI'],['translate','translate'],['summary','summary'],['answer','answer']].map(([key,label])=>
          <button className="button" key={key} disabled={working||disabled||!body.trim()||!data.ai.enabled} onClick={()=>void inference(key)}>{t(label)}</button>)}</div>
        {result && <><p className="copy" dir="auto" role="status">{result}</p>{result!==t('aiUnavailable') && <button className="button" onClick={()=>{setBody(result);setResult('')}}>{t('edit')}</button>}</>}
      </div>)}
    </div>
  </div>;
}

function Posts({data,posts,t,act,edit}:{data:Dashboard;posts:Post[];t:T;act:Action;edit:(p:Post)=>void}) {
  if (!posts.length) return empty(t);
  return <div className="rows">{posts.map(post=><article className="post" key={post.id}>
    <div className="line"><strong>{data.chats.find(c=>c.id===post.chat)?.title||post.chat}</strong><span className="tag">{t(post.state)}</span></div>
    <p className="copy" dir="auto">{post.body}</p>
    {post.source && <p className="muted"><bdi>{post.source}</bdi></p>}
    <div className="muted"><bdi>{dateText(post.published||post.due)}</bdi>{post.error && <bdi> · {post.error}</bdi>}</div>
    <div className="actions">
      {post.state==='draft' && data.role!=='viewer' && <button className="button" onClick={()=>edit(post)}>{t('edit')}</button>}
      {data.role==='owner' && post.state==='draft' && <button className="button primary" onClick={()=>void act({action:'approve',id:post.id})}>{t('approve')}</button>}
      {data.role==='owner' && ['draft','scheduled'].includes(post.state) && <button className="button" onClick={()=>void act({action:'cancel',id:post.id})}>{t('cancel')}</button>}
      {data.role==='owner' && ['failed','uncertain'].includes(post.state) && <button className="button" onClick={()=>void act({action:'retry_post',id:post.id})}>{t('retry')}</button>}
      {data.role==='owner' && post.state==='uncertain' && <button className="button" onClick={()=>void act({action:'confirm_published',id:post.id})}>{t('confirm')}</button>}
    </div>
  </article>)}</div>;
}

function Analytics({data,t}:{data:Dashboard;t:T}) {
  const [chat,setChat] = useState(data.chats[0]?.id||'');
  const samples = data.snapshots.filter(sample=>sample.chat===chat);
  const growth = samples.length>=2 ? samples.at(-1)!.members-samples[0].members : null;
  return <div className="grid-panels">
    {panel(t('member'),<>{field(t('chatId'),<select value={chat} onChange={e=>setChat(e.target.value)}><option value="">—</option>{options(data.chats)}</select>)}
      <Chart t={t} items={samples.map(s=>({label:s.day,value:s.members}))}/><p className="muted">{t('growth')} <bdi>{growth===null?'—':(growth>0?'+':'')+growth}</bdi></p></>)}
    {panel(t('published'),<><Chart t={t} items={data.daily.filter(d=>d.key==='published').map(d=>({label:d.day,value:d.value}))}/><p className="muted">{t('telegramStats')}</p></>)}
    {panel(t('report'),data.reports.length ? <div className="rows">{data.reports.map(report=>{
      const events=JSON.parse(report.content) as Metric[];
      return <details key={report.period+report.day}><summary>{t(report.period)} · <bdi>{report.day}</bdi></summary>
        <ul>{events.map(event=><li key={event.key}>{t(event.key)} · {event.value}</li>)}</ul>{!events.length&&empty(t)}</details>;
    })}</div> : empty(t),'wide')}
  </div>;
}

function Calendar({data,t,act,edit}:{data:Dashboard;t:T;act:Action;edit:(p:Post)=>void}) {
  const [month,setMonth] = useState(dayText(new Date()).slice(0,7));
  const [picked,pick] = useState('');
  const [calendar,setCalendar] = useState<{posts:Post[];limited:boolean}|null>(null);
  const [failed,setFailed] = useState(false);
  const current = month ? new Date(month+'-01T12:00:00') : new Date();
  const count = new Date(current.getFullYear(),current.getMonth()+1,0).getDate();
  const first = new Date(current.getFullYear(),current.getMonth(),1).getDay();
  useEffect(()=>{
    let live=true;
    const start=new Date(current.getFullYear(),current.getMonth(),1).getTime()/1000;
    const end=new Date(current.getFullYear(),current.getMonth()+1,1).getTime()/1000;
    setCalendar(null);
    setFailed(false);
    void request<{posts:Post[];limited:boolean}>('/api/calendar?from='+start+'&to='+end)
      .then(value=>{if(live)setCalendar(value)})
      .catch(()=>{if(live)setFailed(true)});
    return ()=>{live=false};
  },[month,data]);
  const scheduled=calendar?.posts||[];
  return panel(t('calendar'),<>
    {field(t('month'),<input dir="ltr" type="month" value={month} onChange={e=>{setMonth(e.target.value);pick('')}}/>)}
    <div className="calendar" dir="ltr">
      {Array.from({length:first},(_,i)=><i key={'skip'+i}/>)}
      {Array.from({length:count},(_,i)=>{
        const day=dayText(new Date(current.getFullYear(),current.getMonth(),i+1));
        const total=scheduled.filter(p=>dayText(new Date((p.published||p.due)*1000))===day).length;
        return <button key={day} className={total?'has-post':''} aria-label={day+' · '+total} aria-pressed={picked===day} onClick={()=>pick(day)}>{i+1}{total>0&&<small>{total}</small>}</button>;
      })}
    </div>
    {calendar?.limited&&<p className="notice">{t('calendarLimit')}</p>}
    {calendar ? <Posts data={data} posts={scheduled.filter(p=>!picked||dayText(new Date((p.published||p.due)*1000))===picked)} t={t} act={act} edit={edit}/>
      : <p role="status">{t(failed?'requestFailed':'loading')}</p>}
  </>);
}

function Navigation({current,t,role,go,refresh}:{current:Section;t:T;role:Role;go:(section:Section)=>void;refresh:()=>void}) {
  const drawer=useRef<HTMLDialogElement>(null);
  const [open,setOpen]=useState(false);
  const close=()=>drawer.current?.close();
  return <>
    <button type="button" className="button menu-trigger" aria-haspopup="dialog" aria-controls="dashboard-menu" aria-expanded={open}
      onClick={()=>{drawer.current?.showModal();setOpen(true)}}>
      <span className="hamburger" aria-hidden="true"><i/><i/><i/></span>{t('menu')}
    </button>
    <dialog ref={drawer} id="dashboard-menu" className="drawer" aria-labelledby="dashboard-menu-title"
      onClose={()=>setOpen(false)} onClick={event=>{if(event.target===event.currentTarget)close()}}>
      <div className="drawer-frame">
        <div className="drawer-top">
          <div><h2 id="dashboard-menu-title">{t('menu')}</h2><span className="muted">{t(role)}</span></div>
          <button type="button" className="button icon-button" aria-label={t('closeMenu')} onClick={close} autoFocus>×</button>
        </div>
        <nav className="drawer-nav" aria-label={t('handbook')}>
          {navigation.map(({label,items})=><section className="nav-group" key={label}>
            <h3>{t(label)}</h3>
            <div>{items.map(([item,icon])=><button type="button" key={item} aria-current={current===item?'page':undefined}
              onClick={()=>{close();if(item!==current)go(item)}}><span aria-hidden="true">{icon}</span>{t(item)}</button>)}</div>
          </section>)}
        </nav>
        <div className="drawer-bottom"><button type="button" className="button flat" onClick={()=>{close();refresh()}}>{t('refresh')}</button></div>
      </div>
    </dialog>
  </>;
}

function App() {
  const preferred = localStorage.getItem('zata-lang');
  const [lang,setLang] = useState<Lang>(preferred==='en'||preferred==='fa'?preferred:'ps');
  const [theme,setTheme] = useState(localStorage.getItem('zata-theme')||'dark');
  const [section,setSection] = useState<Section>('overview');
  const [data,setData] = useState<Dashboard|null>(null);
  const [status,setStatus] = useState('');
  const [ready,setReady] = useState(false);
  const [page,setPage] = useState(0);
  const [post,setPost] = useState<Post|null>(null);
  const [busy,setBusy] = useState(false);
  const heading=useRef<HTMLHeadingElement>(null);
  const t = (key:string)=>translate(lang,key);
  const go = (next:Section)=>{
    if(next==='editor')setPost(null);
    setSection(next);
    setStatus('');
    window.scrollTo(0,0);
    requestAnimationFrame(()=>heading.current?.focus({preventScroll:true}));
  };
  const edit = (item:Post)=>{go('editor');setPost(item)};
  async function load(next=page) {
    try {const value=await request<Dashboard>('/api/overview?page='+next);setData(value);setPage(next)}
    catch(error) {
      if (error instanceof Error && error.message==='unauthorized') setData(null);
      else setStatus('requestFailed');
    } finally {setReady(true)}
  }
  useEffect(()=>{
    document.documentElement.lang = lang;
    document.documentElement.dir = lang==='en'?'ltr':'rtl';
    localStorage.setItem('zata-lang',lang);
  },[lang]);
  useEffect(()=>{document.documentElement.dataset.theme=theme;localStorage.setItem('zata-theme',theme)},[theme]);
  useEffect(()=>{
    const code = location.hash.match(/^#login=([a-f0-9]{64})$/)?.[1];
    if (code) history.replaceState(null,'',location.pathname);
    void (async()=>{if(code)try{await request('/api/login',{code})}catch{setStatus('requestFailed')} await load(0)})();
  },[]);
  const act:Action = async(payload,refresh=true)=>{
    if(busy)return null;
    setBusy(true);
    try{const result=await request<{text?:string|null;id?:string}>('/api/action',payload);if(refresh){setStatus('saved');await load()}return result}
    catch(error){
      const key=error instanceof Error?error.message:'';
      setStatus(payload.action==='telegram_connect' && [
        'telegram_channel_reference','telegram_owner_not_admin','telegram_bot_not_admin','telegram_permissions','telegram_check_failed',
      ].includes(key)?key:'requestFailed');
      return null;
    } finally{setBusy(false)}
  };
  const locale = <div className="actions">
    <label className="sr-only" htmlFor="ui-language">{t('language')}</label>
    <select id="ui-language" value={lang} onChange={e=>setLang(e.target.value as Lang)}>{languages}</select>
    <button className="button" aria-label={t('theme')} title={t('theme')} onClick={()=>setTheme(theme==='dark'?'light':'dark')}>{theme==='dark'?'☀':'☾'}</button>
  </div>;
  if (!data) return <main className="login">
    <div className="login-top">{locale}</div><section className="panel login-panel"><div className="logo" aria-hidden="true">Z</div>
      <h1 dir="ltr">ZATA <span>AI</span></h1><p className="muted">{t('handbook')}</p>
      <p>{t(ready?'login':'loading')}</p>{status&&<p role="status">{t(status)}</p>}
    </section>
  </main>;
  const total = (state:string)=>data.counts.find(c=>c.state===state)?.value||0;
  const todayCalls = data.daily.find(d=>d.day===utcDay()&&d.key==='ai_calls')?.value||0;
  const isPaused = !!data.state.paused||data.state.mode==='safe';
  const isOwner = data.role==='owner';
  const recordRows = (logs:Dashboard['activity'])=>logs.length ? <div className="rows">{logs.map((a,i)=><div className="row" key={i}>
    <span><strong>{t(a.kind)}</strong><br/><bdi>{a.detail}</bdi></span><bdi>{dateText(a.time)}</bdi></div>)}</div> : empty(t);
  const postPages = ['pending','scheduled'].includes(section);
  let view:ReactNode;
  switch(section){
    case 'overview': view=<>
      <section className="hero">
        <div className="hero-content"><span className={'tag'+(isPaused?' stopped':'')}><i className={isPaused?'dot stopped':'dot'}/>{t(isPaused?'paused':'running')}</span>
          <h2>{t('handbook')}</h2><p>{t('mode')} · {t(data.state.mode)}</p>
          <div className="actions hero-actions">
            <button className="button primary" onClick={()=>go('channels')}>{t('channels')}</button>
            <button className="button flat" onClick={()=>go('pending')}>{t('pending')} <strong>{total('draft')}</strong></button>
          </div>
        </div>
        <div className="hero-visual" aria-hidden="true"><span>↗</span></div>
      </section>
      <div className="stats">{([
        ['channels','channels',data.chats.filter(c=>c.kind==='channel').length,'◉'],
        ['groups','groups',data.chats.filter(c=>c.kind==='group').length,'◎'],
        ['published','analytics',total('published'),'✓'],
        ['scheduled','scheduled',total('scheduled'),'◷'],
      ] as const).map(([name,target,value,icon])=>
        <button type="button" className="panel stat" key={name} onClick={()=>go(target)}>
          <span className="stat-icon" aria-hidden="true">{icon}</span><span className="stat-label">{t(name)}</span><strong>{value}</strong>
        </button>)}</div>
      <div className="grid-panels">{panel(t('published'),<Chart t={t} items={data.daily.filter(d=>d.key==='published').map(d=>({label:d.day,value:d.value}))}/>)}
        {panel(t('activity'),recordRows(data.activity.slice(0,5)))}</div></>;break;
    case 'channels':case 'groups':view=<Chats key={section} data={data} kind={section==='channels'?'channel':'group'} t={t} act={act}/>;break;
    case 'editor':case 'agents':view=<Editor key={section+(post?.id||'')} data={data} post={post} t={t} act={act} onSaved={()=>go('pending')} agents={section==='agents'}/>;break;
    case 'calendar':view=<Calendar data={data} t={t} act={act} edit={edit}/>;break;
    case 'pending':case 'scheduled':view=panel(t(section),<Posts data={data} posts={data.posts.filter(p=>(section==='pending'?['draft','uncertain','failed']:['scheduled','sending','published','cancelled']).includes(p.state))} t={t} act={act} edit={edit}/>);break;
    case 'analytics':view=<Analytics data={data} t={t}/>;break;
    case 'moderation':view=panel(t('moderation'),data.moderation.length?<div className="rows">{data.moderation.map(item=><article className="post" key={item.id}>
      <div className="line"><strong>{t(item.reason==='flood'?'floodEvent':item.reason)}</strong><span className="tag">{t(item.state)}</span></div>
      <p><bdi>{data.chats.find(c=>c.id===item.chat)?.title||item.chat}</bdi> · <bdi>{dateText(item.created)}</bdi></p>
      {item.member&&<p><bdi>{item.member}</bdi></p>}
      {item.state==='review'&&isOwner&&<div className="actions">{(item.reason==='join'?[['join_approve','joinApprove'],['join_decline','joinDecline']]:[['dismiss','dismiss']]).map(([decision,label])=>
        <button key={decision} className="button" onClick={()=>void act({action:'review',id:item.id,decision})}>{t(label)}</button>)}</div>}
    </article>)}</div>:empty(t));break;
    case 'activity':case 'security':view=panel(t(section),recordRows(section==='activity'?data.activity:data.activity.filter(a=>/error|uncertain|pause|mode|restriction|source|moderation/.test(a.kind))));break;
    case 'health':view=panel(t('health'),<p>{t('cron')} · <bdi>{dateText(data.state.heartbeat)}</bdi></p>);break;
    case 'backup':view=panel(t('backup'),<><p>{t('timeTravel')} · 7 {lang==='ps'?'ورځې':lang==='fa'?'روز':'days'}</p><p>{t('backupStamp')} · <bdi>{dateText(data.state.backup_at)}</bdi></p>
      {isOwner&&<button className="button" onClick={()=>void act({action:'backup_confirm'})}>{t('backupConfirm')}</button>}</>);break;
    case 'usage':view=panel(t('usage'),<><p>{t('calls')} · <bdi>{todayCalls} / {data.ai.callLimit}</bdi></p><p>{t('neurons')} · {t('unavailable')}</p><p>{t('workerUsage')} · {t('unavailable')}</p></>);break;
    case 'settings':view=panel(t('settings'),<>
      {field(t('mode'),<select value={data.state.mode} disabled={!isOwner||busy} onChange={e=>void act({action:'mode',mode:e.target.value})}>{['manual','semi','auto','safe'].map(mode=><option key={mode} value={mode}>{t(mode)}</option>)}</select>)}
      <div className="actions">{locale}<button className="button" onClick={async()=>{try{await request('/api/logout',{});setData(null)}catch{setStatus('requestFailed')}}}>{t('signout')}</button></div>
    </>);break;
  }
  return <div className="shell">
    <header className="app-bar">
      <div className="bar-content">
        <div className="brand"><span className="logo" aria-hidden="true">Z</span><strong dir="ltr">ZATA <b>AI</b></strong></div>
        <div className="bar-actions">
          {isOwner&&<button className={'button emergency '+(isPaused?'':'danger')} disabled={busy}
            onClick={()=>void act({action:'pause',paused:!isPaused})}>{t(isPaused?'resume':'stop')}</button>}
          <Navigation current={section} t={t} role={data.role} go={go} refresh={()=>void load()}/>
        </div>
      </div>
    </header>
    <main className="workspace">
      <header className="page-heading"><h1 tabIndex={-1} ref={heading}>{t(section)}</h1></header>
      <div className="feed" aria-busy={busy}>{status&&<p className="notice" role="status">{t(status)}</p>}{view}
        {postPages&&<div className="actions"><button className="button" disabled={!page} onClick={()=>void load(page-1)}>{t('previous')}</button>
          <button className="button" disabled={data.posts.length<40||page>=50} onClick={()=>void load(page+1)}>{t('next')}</button></div>}</div>
    </main>
  </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
