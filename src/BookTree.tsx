import {useEffect, useMemo, useState} from 'react';
import {ChevronDown, ChevronRight, FileText, Pencil} from 'lucide-react';
import {chapterLabel} from './storage';
import type {OutlineItem} from './Writer';

export type RenameTarget = {kind:'volume'|'chapter'; key:string; title:string};
type Node = {key:string; label:string; children?:Node[]};
function tree(names:string[]) {
  const roots:Node[]=[];
  const groups=new Map<string,Node>();
  for (const name of names) {
    const external=name.startsWith(':/');
    const parts=(external?name.slice(2):name).split('/');
    let parent=roots, path=external?':/':'';
    for (const part of parts.slice(0,-1)) {
      path+=part;
      let group=groups.get(path);
      if (!group) {
        group={key:path,label:part,children:[]};
        groups.set(path,group);
        parent.push(group);
      }
      parent=group.children!;
      path+='/';
    }
    parent.push({key:name,label:chapterLabel(name)});
  }
  return roots;
}

type Props={
  names:string[]; labels:Record<string,string>; headings:Record<string,string>; current:string;
  currentTitle:string; outline:OutlineItem[]; busy:boolean;
  open:(name:string)=>void; jump:(n:number)=>void; rename:(item:RenameTarget)=>void;
};
export function BookTree(props:Props) {
  const nodes=useMemo(()=>tree(props.names),[props.names]);
  const [closed,setClosed]=useState<Set<string>>(new Set());
  useEffect(()=>{
    setClosed(previous=>new Set([...previous].filter(key=>!props.current.startsWith(key+'/'))));
  },[props.current]);
  function toggle(key:string){
    setClosed(previous=>{const next=new Set(previous);if(next.has(key))next.delete(key);else next.add(key);return next;});
  }
  function rows(entries:Node[]) {
    return entries.map(node=>{
      const group=!!node.children, active=props.current===node.key;
      const title=(group?props.labels[node.key]:active?props.currentTitle:props.headings[node.key])||node.label;
      const kind=group?'卷':'章';
      return <div key={node.key}>
        <div className="toc-row">
          <button className={'chapter '+(active?'current':'')} disabled={props.busy}
            aria-expanded={group?!closed.has(node.key):undefined} title={title}
            onClick={()=>group?toggle(node.key):props.open(node.key)}>
            {group?(closed.has(node.key)?<ChevronRight/>:<ChevronDown/>):<FileText/>}<span>{title}</span>
          </button>
          <button className="toc-pencil" aria-label={'重命名'+kind+'：'+title} title={'重命名'+kind}
            disabled={props.busy} onClick={()=>props.rename({kind:group?'volume':'chapter',key:node.key,title})}><Pencil/></button>
        </div>
        {group && !closed.has(node.key) && <div className="toc-children">{rows(node.children!)}</div>}
        {active && props.outline.length>1 && <div className="outline">{props.outline.map(h=>
          <button key={h.index} style={{paddingLeft:6+h.level*6}} onClick={()=>props.jump(h.index)}>{h.text||'无标题'}</button>)}</div>}
      </div>;
    });
  }
  return <div className="chapter-list">{rows(nodes)}{!nodes.length&&<p className="side-empty">还没有章节</p>}</div>;
}
