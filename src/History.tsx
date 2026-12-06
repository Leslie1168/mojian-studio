import {useEffect,useState} from 'react';
import {invoke} from '@tauri-apps/api/core';
import {Draft} from './storage';
import {parse,plain} from './format';
export function History({draft,insert}:{draft:Draft;insert:(value:string)=>void}){
  const [versions,setVersions]=useState<string[]>([]),[selected,setSelected]=useState(''),[text,setText]=useState(''),[snippet,setSnippet]=useState(''),[error,setError]=useState('');
  useEffect(()=>{let live=true;invoke<string[]>('versions',{folder:draft.folder,name:draft.name}).then(v=>{if(live){setVersions(v);setSelected(v[0]??'');}}).catch(e=>live&&setError(String(e)));return ()=>{live=false;};},[draft]);
  useEffect(()=>{let live=true;setSnippet('');setText('');if(selected)invoke<string>('read_version',{folder:draft.folder,name:draft.name,version:selected}).then(s=>live&&setText(plain(parse(s)))).catch(e=>live&&setError(String(e)));return ()=>{live=false;};},[selected,draft]);
  return <><h2>版本回看</h2>{error&&<p>{error}</p>}{versions.length?<><label>保存时间 <select value={selected} onChange={e=>setSelected(e.target.value)}>{versions.map(v=><option key={v} value={v}>{new Date(Number(v.split('.')[0])*60000).toLocaleString('zh-CN')}</option>)}</select></label><p className="muted">选中旧稿中的文字，可插入当前光标位置。</p><textarea aria-label="历史版本正文" className="history-text" readOnly value={text} onSelect={e=>{const t=e.currentTarget;setSnippet(t.value.slice(t.selectionStart,t.selectionEnd));}}/><div className="actions"><button className="primary" disabled={!snippet} onClick={()=>insert(snippet)}>插入选中文字</button></div></>:<p className="muted">修改并保存章节后，这里会保留此前的正文。</p>}</>;
}
