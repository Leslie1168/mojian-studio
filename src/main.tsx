import {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {invoke} from '@tauri-apps/api/core';
import {getCurrentWindow} from '@tauri-apps/api/window';
import {open,save} from '@tauri-apps/plugin-dialog';
import type {Editor} from '@tiptap/core';
import {BookOpen,BookOpenText,ChevronRight,FileText,FolderOpen,FolderInput,PanelLeft,PanelRight,Plus,History as Clock,Upload,Download,X,Check,Search,Feather,Folder,ArrowUpRight,Save,Library,ChevronDown} from 'lucide-react';
import {Draft,chapterLabel,type Chapter} from './storage';
import {parse,plain,importPlain,blockText} from './format';
import {Writer,type OutlineItem} from './Writer';
import {History} from './History';
import {ImportBook,type ImportPart} from './ImportBook';
import {Materials} from './Materials';
import {BookTree,type RenameTarget} from './BookTree';
import './style.css';

const RECENT='mojian.recent';
function recent():string[]{try{const a=JSON.parse(localStorage.getItem(RECENT)??'[]');return Array.isArray(a)?a.filter(x=>typeof x==='string'):[];}catch{return [];}}
const basename=(s:string)=>s.split(/[\\/]/).filter(Boolean).at(-1)??s;
type Modal='new'|'history'|'import'|'search'|'rename'|'';
type Hit={name:string;index:number;line:string};

function App(){
  const [folder,setFolder]=useState(''),[names,setNames]=useState<string[]>([]),[headings,setHeadings]=useState<Record<string,string>>({});
  const [labels,setLabels]=useState<Record<string,string>>({});
  const [renaming,setRenaming]=useState<RenameTarget|null>(null);
  const [page,setPage]=useState(0);
  const pageSize=80;
  const [draft,setDraft]=useState<Draft|null>(null),[outline,setOutline]=useState<OutlineItem[]>([]);
  const [modal,setModal]=useState<Modal>(''),[chapterTitle,setChapterTitle]=useState(''),[error,setError]=useState('');
  const [busy,setBusy]=useState(false),[side,setSide]=useState(true),[materials,setMaterials]=useState(false);
  const [importing,setImporting]=useState<{bytes:Uint8Array;title:string}|null>(null);
  const [search,setSearch]=useState(''),[hits,setHits]=useState<Hit[]>([]),[searched,setSearched]=useState(false);
  const [,tick]=useState(0),[recents,setRecents]=useState(recent);
  const editor=useRef<Editor|null>(null),live=useRef<Draft|null>(null),gate=useRef(false),jump=useRef<number|null>(null);
  const cursor=useRef(1);
  const update=()=>tick(v=>v+1);
  const attach=(d:Draft|null)=>{live.current=d;setDraft(d);setOutline([]);};
  async function run(job:()=>Promise<void>,flush=true){
    if(gate.current)return;gate.current=true;setBusy(true);setError('');
    try {if(flush)await live.current?.flush();await job();} catch(e){setError(String(e));}
    finally{gate.current=false;setBusy(false);}
  }
  function moveTo(index:number){
    const e=editor.current;if(!e)return;
    let pos=1;
    for(let i=0;i<Math.min(index,e.state.doc.childCount);i++)pos+=e.state.doc.child(i).nodeSize;
    e.chain().focus().setTextSelection(Math.min(pos,e.state.doc.content.size-1)).scrollIntoView().run();
  }
  function register(e:Editor|null){
    editor.current=e;if(!e)return;
    const d=live.current;
    const last=d?Number(localStorage.getItem('mojian.cursor:'+d.folder+'/'+d.name)??1):1;
    const pos=Math.max(1,Math.min(last||1,e.state.doc.content.size-1));
    e.commands.setTextSelection(pos);cursor.current=pos;
    if(jump.current!==null){const index=jump.current;jump.current=null;requestAnimationFrame(()=>moveTo(index));}
    e.on('selectionUpdate',()=>{cursor.current=e.state.selection.from;if(d)localStorage.setItem('mojian.cursor:'+d.folder+'/'+d.name,String(cursor.current));});
  }
  function selectDoc(f:string,chapter:Chapter){
    attach(new Draft(f,chapter,update));localStorage.setItem('mojian.chapter:'+f,chapter.name);
    const first=parse(chapter.text).content?.find(b=>b.type==='heading');if(first)setHeadings(prev=>({...prev,[chapter.name]:blockText(first)}));
  }
  async function workspace(f:string){
    const list=await invoke<string[]>('chapters',{folder:f});
    const last=localStorage.getItem('mojian.chapter:'+f);
    const name=last&&list.includes(last)?last:list[0];
    const chapter=name?await invoke<Chapter>('load_chapter',{folder:f,name}):null;
    const titles=await invoke<Record<string,string>>('chapter_titles',{folder:f});
    setLabels(await invoke<Record<string,string>>('volume_labels',{folder:f}));
    setFolder(f);setNames(list);setHeadings(Object.fromEntries(Object.entries(titles).map(([key,line])=>[key,plain(parse(line))])));setMaterials(false);setModal('');
    if(chapter)selectDoc(f,chapter);else attach(null);
    const r=[f,...recent().filter(v=>v!==f)].slice(0,6);
    localStorage.setItem(RECENT,JSON.stringify(r));setRecents(r);
    localStorage.setItem('mojian.last',f);
  }
  useEffect(()=>{
    const last=localStorage.getItem('mojian.last');
    if(last)void run(()=>workspace(last));
    const kb=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void run(async()=>{});}
      if(e.key==='Escape'&&!gate.current){setModal('');setError('');}};
    window.addEventListener('keydown',kb);
    const un=getCurrentWindow().onCloseRequested(async ev=>{
      if(gate.current){ev.preventDefault();return;}
      if(live.current&&live.current.saved!==live.current.text){ev.preventDefault();await run(async()=>{await getCurrentWindow().destroy();});}
    });
    return ()=>{window.removeEventListener('keydown',kb);un.then(fn=>fn());};
  },[]);
  async function choose(){await run(async()=>{const p=await open({directory:true,multiple:false,title:'选择作品文件夹'});if(p)await workspace(p);});}
  async function openChapter(name:string,index?:number){
    if(name===draft?.name){if(index!==undefined)moveTo(index);setModal('');return;}
    await run(async()=>{const doc=await invoke<Chapter>('load_chapter',{folder,name});jump.current=index??null;selectDoc(folder,doc);setModal('');});
  }
  const newModal=()=>{setChapterTitle('');setModal('new');};
  async function addChapter(){
    const title=chapterTitle.trim();if(!title)return;
    await run(async()=>{const doc=await invoke<Chapter>('new_chapter',{folder,title,text:'## '+importPlain(title,false)+'\n'});setNames(v=>[...v,doc.name]);selectDoc(folder,doc);jump.current=1;setModal('');});
  }
  async function copyDraft(){if(!draft)return;await run(async()=>{const doc=await invoke<Chapter>('new_chapter',{folder,title:chapterLabel(draft.name)+' 副本',text:draft.text});setNames(v=>[...v,doc.name]);selectDoc(folder,doc);},false);}
  async function chooseImport(){await run(async()=>{const p=await open({multiple:false,filters:[{name:'纯文本',extensions:['txt']}],title:'选择要导入的旧稿'});if(!p)return;
    const bytes=new Uint8Array(await invoke<number[]>('import_text',{path:p}));setImporting({bytes,title:basename(p).replace(/\.txt$/i,'')});setModal('import');});}
  async function importParts(parts:ImportPart[]){await run(async()=>{const ids=await invoke<string[]>('import_chapters',{folder,parts});setNames(v=>[...v,...ids]);selectDoc(folder,await invoke<Chapter>('load_chapter',{folder,name:ids[0]}));setImporting(null);setModal('');});}
  async function exportBook(){await run(async()=>{const p=await save({defaultPath:basename(folder)+'.txt',filters:[{name:'纯文本',extensions:['txt']}]});if(!p)return;
    const parts:string[]=[];
    let previous:string[]=[];
    for(const name of names){
      const external=name.startsWith(':/');
      const groups=(external?name.slice(2):name).split('/').slice(0,-1);
      const keys=groups.map((_,i)=>(external?':/':'')+groups.slice(0,i+1).join('/'));
      keys.forEach((key,i)=>{if(key!==previous[i])parts.push(labels[key]||groups[i]);});
      previous=keys;
      const d=await invoke<Chapter>('load_chapter',{folder,name});
      parts.push(plain(parse(d.text)));
    }
    await invoke('export_text',{path:p,text:parts.join('\n\n')});});}
  async function searchBook(){await run(async()=>{const results:Hit[]=[];if(search.trim())for(const name of names){
    const d=await invoke<Chapter>('load_chapter',{folder,name});parse(d.text).content?.forEach((b,index)=>{const line=blockText(b),at=line.indexOf(search);if(at>=0)results.push({name,index,line:line.slice(Math.max(0,at-30),at+search.length+65)});});}
    setHits(results);setPage(0);setSearched(true);});}
  function promptRename(item:RenameTarget) {
    setRenaming(item);setChapterTitle(item.title);setModal('rename');
  }
  async function rename() {
    const item=renaming,title=chapterTitle.trim();
    if(!item||!title)return;
    await run(async()=>{
      if(item.kind==='volume') {
        await invoke('rename_volume',{folder,volume:item.key,title,expected:item.title});
        setLabels(current=>({...current,[item.key]:title}));
      } else {
        const d=live.current;
        const old=d?.name===item.key?{name:d.name,text:d.saved,revision:d.revision}:
          await invoke<Chapter>('load_chapter',{folder,name:item.key});
        const first=parse(old.text).content?.find(block=>block.type==='heading');
        if((first?blockText(first):chapterLabel(item.key))!==item.title)throw new Error('章名已变动，请重新打开作品核对。');
        const escaped=importPlain(title,false);
        // Preserve all other bytes, including existing line endings and a BOM.
        const heading=/^(\uFEFF?#{1,3} )[^\r\n]*/m;
        const text=heading.test(old.text)?old.text.replace(heading,(_,prefix:string)=>prefix+escaped):
          old.text.replace(/^(\uFEFF?)/,(_,bom:string)=>bom+'## '+escaped+(old.text.includes('\r\n')?'\r\n':'\n'));
        const revision=await invoke<string>('save_chapter',{folder,name:item.key,text,revision:old.revision});
        setHeadings(current=>({...current,[item.key]:title}));
        if(d?.name===item.key)selectDoc(folder,{name:item.key,text,revision});
      }
      setModal('');setRenaming(null);
    });
  }
  const currentTitle=outline[0]?.text|| (draft?chapterLabel(draft.name):'');
  const phase=draft?.phase??'saved';
  const wordCount=draft?editor.current?.getText().replace(/\s/gu,'').length??0:0;
  return <div className="app">
    <header className="appbar"><div className="brand"><span className="mark"><BookOpenText/></span>墨间<span className="brand-tail">写作台</span></div>
      {folder&&<><div className="divider"/><button className="work-name" onClick={choose} disabled={busy} title={folder}><Folder size={15}/>{basename(folder)}<ChevronDown size={13}/></button></>}
      <div className="header-actions">{folder&&<><button onClick={()=>setSide(!side)} aria-pressed={side} title="切换目录"><PanelLeft/></button><button onClick={()=>setMaterials(!materials)} aria-pressed={materials} title="打开或收起素材参考栏"><PanelRight/>素材</button></>}
      <button onClick={choose} disabled={busy} className="open-action"><FolderOpen/>打开作品</button></div>
    </header>
    {error&&<div className="alert" role="alert"><span>{error}</span><button onClick={()=>setError('')} aria-label="关闭提示"><X/></button></div>}
    {folder?<div className="desk">
      {side&&<nav className="sidebar"><div className="side-heading"><span><Library size={15}/>作品目录</span><button title="新建章节" aria-label="新建章节" onClick={newModal} disabled={busy}><Plus/></button></div>
        <BookTree key={folder} names={names} labels={labels} headings={headings} current={draft?.name??''}
          currentTitle={currentTitle} outline={outline} busy={busy} open={openChapter} jump={moveTo} rename={promptRename}/>
        <div className="side-foot"><button onClick={()=>{setSearch('');setHits([]);setSearched(false);setModal('search');}} disabled={!names.length||busy}><Search/>搜索正文</button><button onClick={chooseImport} disabled={busy}><Upload/>导入 TXT 旧稿</button><button onClick={exportBook} disabled={busy||!names.length}><Download/>导出整本 TXT</button></div>
      </nav>}
      <main className="workspace">{draft?<><div className="document-head"><div><div className="crumb">书稿 <ChevronRight size={12}/>{String(names.indexOf(draft.name)+1).padStart(2,'0')}</div><h1>{currentTitle}</h1></div>
        <button title="查看本章历史版本" onClick={()=>setModal('history')} disabled={busy}><Clock/>版本回看</button></div>
        {phase==='error'&&<div className="alert"><span>{draft.message}</span><button onClick={copyDraft} disabled={busy}>另存为新章</button></div>}
        <Writer key={draft.folder+'/'+draft.name} draft={draft} busy={busy} onEditor={register} onOutline={list=>{setOutline(list);setHeadings(current=>({...current,[draft.name]:list[0]?.text||chapterLabel(draft.name)}));}}/>
        <footer className="status"><span><span className={'dot '+phase}/>{{saved:'已保存',dirty:'待保存',saving:'正在保存',error:'保存失败'}[phase]}</span><span>{wordCount.toLocaleString()} 字符<i/>本地书稿<button title="立即保存 Ctrl+S" onClick={()=>run(async()=>{})}><Save/></button></span></footer>
      </>:<div className="start"><div className="start-inner"><Feather className="big-icon"/><h1>{basename(folder)}</h1><p>创建第一章，或将已有 TXT 书稿导入这个作品。</p><div className="start-actions"><button className="primary" onClick={newModal}><Plus/>新建章节</button><button onClick={chooseImport}><FolderInput/>导入旧稿</button></div></div></div>}</main>
      {materials&&<Materials folder={folder} back={()=>{setMaterials(false);editor.current?.commands.focus();}}/>}
    </div>:<main className="start library"><div className="start-inner"><div className="shelfglyph"><BookOpenText/></div><h1>打开你的作品</h1><p>选择一个文件夹，用来保存书稿和查阅素材。</p><button disabled={busy} onClick={choose} className="primary"><FolderOpen/>选择作品文件夹<ArrowUpRight size={15}/></button>
      {!!recents.length&&<div className="recent"><h3>最近作品</h3>{recents.map(p=><button key={p} disabled={busy} onClick={()=>run(()=>workspace(p))}><BookOpen/><span>{basename(p)}<small>{p}</small></span><ChevronRight/></button>)}</div>}</div></main>}
    {modal&&<div className="overlay"><div className="dialog" role="dialog" aria-modal="true"><button className="dialog-x" aria-label="关闭" disabled={busy} onClick={()=>setModal('')}><X/></button>
      {modal==='rename'&&renaming&&<form onSubmit={ev=>{ev.preventDefault();void rename();}}><h2>重命名{renaming.kind==='volume'?'卷':'章'}</h2><label>新名称<input autoFocus maxLength={120} value={chapterTitle} onFocus={ev=>ev.target.select()} onChange={ev=>setChapterTitle(ev.target.value)}/></label><div className="actions"><button className="primary" disabled={busy||!chapterTitle.trim()}>保存名称</button></div></form>}
      {modal==='new'&&<form onSubmit={e=>{e.preventDefault();void addChapter();}}><h2>新建章节</h2><label>章节标题<input autoFocus placeholder="例如：第一章 山雨" maxLength={120} value={chapterTitle} onChange={e=>setChapterTitle(e.target.value)}/></label><div className="actions"><button className="primary" disabled={busy||!chapterTitle.trim()}><Plus/>创建章节</button></div></form>}
      {modal==='history'&&draft&&<History draft={draft} insert={s=>{const e=editor.current;if(!e)return;const lines=s.split('\n');const content=lines.length===1?{type:'text',text:s}:lines.map(text=>({type:'paragraph',content:text?[{type:'text',text}]:[]}));e.chain().focus().setTextSelection(cursor.current).insertContent(content).run();setModal('');}}/>}
      {modal==='import'&&importing&&<ImportBook {...importing} busy={busy} onImport={importParts}/>}
      {modal==='search'&&<><h2>搜索整本正文</h2><form className="searchform" onSubmit={e=>{e.preventDefault();void searchBook();}}><input autoFocus value={search} placeholder="输入人物、地点或原句" onChange={e=>{setSearch(e.target.value);setSearched(false);setHits([]);}}/><button className="primary" disabled={busy||!search.trim()}><Search/>搜索</button></form><div className="hitlist">{searched&&<p>{hits.length} 处匹配</p>}{hits.slice(page*pageSize,(page+1)*pageSize).map(h=><button key={h.name+h.index} onClick={()=>openChapter(h.name,h.index)}><b>{headings[h.name]||chapterLabel(h.name)}</b>{h.line}</button>)}</div>{hits.length>pageSize&&<div className="actions"><button disabled={!page} onClick={()=>setPage(n=>n-1)}>上一页</button><span>{page+1} / {Math.ceil(hits.length/pageSize)}</span><button disabled={(page+1)*pageSize>=hits.length} onClick={()=>setPage(n=>n+1)}>下一页</button></div>}</>}
    </div></div>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
