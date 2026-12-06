import {useMemo,useState} from 'react';
import {headingLevel,importPlain} from './format';
export type ImportPart={title:string;text:string};
export function ImportBook({bytes,title,onImport,busy}:{bytes:Uint8Array;title:string;onImport:(files:ImportPart[])=>void;busy:boolean}){
  const [enc,setEnc]=useState(()=>{
    if(bytes[0]===255&&bytes[1]===254)return 'utf-16le';
    if(bytes[0]===254&&bytes[1]===255)return 'utf-16be';
    try{new TextDecoder('utf-8',{fatal:true}).decode(bytes);return 'utf-8';}catch{return 'gb18030';}
  });
  const [split,setSplit]=useState(true),[exclude,setExclude]=useState<Set<number>>(new Set());
  const lines=useMemo(()=>new TextDecoder(enc).decode(bytes).split(/\r\n?|\n/),[bytes,enc]);
  const headings=useMemo(()=>lines.flatMap((line,i)=>headingLevel(line)?[i]:[]),[lines]);
  function submit(){
    const parts:ImportPart[]=[]; let current:string[]=[],label=title;
    const add=()=>{if(current.length)parts.push({title:label,text:current.join('\n')});current=[];};
    lines.forEach((line,i)=>{
      const level=exclude.has(i)?0:headingLevel(line);
      if(split&&level){if(!parts.length && !current.some(s=>s.trim()))current=[];add();label=line.trim();}
      current.push((level?'#'.repeat(level)+' ':'')+importPlain(line,false));
    }); add();onImport(parts);
  }
  return <><h2>导入旧稿</h2><p className="muted">{title} · {lines.length.toLocaleString()} 行</p>
    <label>文本编码 <select value={enc} onChange={e=>{setEnc(e.target.value);setExclude(new Set());}}>{['utf-8','gb18030','utf-16le','utf-16be'].map(v=><option key={v}>{v}</option>)}</select></label>
    <pre className="excerpt">{lines.slice(0,12).join('\n')}</pre>
    <h3>识别到的标题 · {headings.length}</h3>
    <div className="heading-choices">{headings.map(i=><label key={i}><input type="checkbox" checked={!exclude.has(i)} onChange={()=>{const next=new Set(exclude);if(next.has(i))next.delete(i);else next.add(i);setExclude(next);}}/>{lines[i]}</label>)}</div>
    <label><input type="checkbox" checked={split} onChange={e=>setSplit(e.target.checked)}/>按选中标题拆成独立章节</label>
    <div className="actions"><button className="primary" disabled={busy} onClick={submit}>导入到作品</button></div></>;
}
