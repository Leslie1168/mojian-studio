import React,{useEffect,useRef,useState} from 'react';
import {Editor,type JSONContent} from '@tiptap/core';
import {Bold,Undo2,Redo2,Monitor,Smartphone,Eye,EyeOff,ScanLine,AlignVerticalJustifyCenter,Search,X,ChevronDown,BookOpen,PenLine,ArrowDown,Replace} from 'lucide-react';
import {blockText,extensions,parse,serialize,sizes} from './format';
import {Draft} from './storage';
import {trackImeLayout} from './ime';
import {trackWritingLine} from './writingScroll';

export function RenderBlock({block}:{block:JSONContent}) {
  const type=block.type==='heading'?'h'+block.attrs?.level:'p';
  return React.createElement(type,{style:/^[\s　]/u.test(blockText(block))?{textIndent:0}:undefined}, ...(block.content?.length ? block.content.map((node,k)=>{
    if(node.type==='hardBreak') return <br key={k}/>;
    const px=node.marks?.find(m=>m.type==='size')?.attrs?.px;
    return <span key={k} style={{fontSize:px, fontWeight:node.marks?.some(m=>m.type==='bold')?700:undefined}}>{node.text}</span>;
  }) : [<br key="empty"/>]));
}

export type OutlineItem={index:number;level:number;text:string};
export function Writer({draft,busy,onEditor,onOutline}:{draft:Draft;busy:boolean;onEditor:(e:Editor|null)=>void;onOutline:(list:OutlineItem[])=>void}) {
  const mount=useRef<HTMLDivElement>(null), reader=useRef<HTMLDivElement>(null), outer=useRef<HTMLDivElement>(null);
  const editor=useRef<Editor|null>(null);
  const writingPane=useRef<HTMLDivElement>(null);
  const [sizeMenu,setSizeMenu]=useState(false);
  const [doc,setDoc]=useState(()=>parse(draft.text)), [active,setActive]=useState(0);
  const [,refresh]=useState(0);
  const [phone,setPhone]=useState(false),[follow,setFollow]=useState(true);
  const [preview,setPreview]=useState(()=>localStorage.getItem('mojian.preview')!=='off');
  const [centered,setCentered]=useState(()=>localStorage.getItem('mojian.centered')==='on');
  useEffect(()=>{localStorage.setItem('mojian.preview',preview?'on':'off');},[preview]);
  useEffect(()=>{localStorage.setItem('mojian.centered',centered?'on':'off');},[centered]);
  const [ratio,setRatio]=useState(43),[find,setFind]=useState(false),[query,setQuery]=useState(''),[replacement,setReplacement]=useState(''),[result,setResult]=useState('');
  useEffect(()=>{
    let composing=false;
    let previous:Editor['state']['doc']|undefined;
    let alive=true;
    function publish(editor:Editor) {
      if(!alive||composing||editor.view.composing||editor.state.doc===previous)return;
      previous=editor.state.doc;
      const committed=editor.getJSON();
      setDoc(committed);
      draft.edit(serialize(committed));
    }
    const e=new Editor({element:mount.current!,extensions:extensions(),content:parse(draft.text),
      editorProps:{attributes:{class:'ms-editor',spellcheck:'false','aria-label':'章节正文',role:'textbox','aria-multiline':'true'}},
      onUpdate:({editor:e})=>publish(e),
      onSelectionUpdate:({editor:e})=>{setActive(e.state.selection.$from.index(0));refresh(v=>v+1);},
      onTransaction:()=>refresh(v=>v+1)});
    previous=e.state.doc;
    setDoc(e.getJSON());
    const start=()=>{composing=true;};
    const finish=()=>{
      composing=false;
      // ProseMirror may deliver the final DOM transaction after compositionend.
      // Read the settled state even when that transaction equals the last preedit.
      window.setTimeout(()=>publish(e),0);
    };
    e.view.dom.addEventListener('compositionstart',start,true);
    e.view.dom.addEventListener('compositionend',finish,true);
    editor.current=e;onEditor(e);
    const stop=trackImeLayout(e,mount.current!.closest('.edit-scroll') as HTMLElement);
    return ()=>{alive=false;e.view.dom.removeEventListener('compositionstart',start,true);e.view.dom.removeEventListener('compositionend',finish,true);stop();onEditor(null);e.destroy();editor.current=null;};
  },[draft]);
  useEffect(()=>{
    if (editor.current && writingPane.current) return trackWritingLine(editor.current,writingPane.current,centered);
  },[draft,centered]);
  useEffect(()=>{editor.current?.setEditable(!busy,false);},[busy,draft]);
  useEffect(()=>{onOutline((doc.content??[]).flatMap((x,index)=>x.type==='heading'?[{index,level:x.attrs?.level,text:blockText(x)}]:[]));},[doc]);
  useEffect(()=>{
    if(!follow || !preview || !reader.current) return;
    const pane=reader.current, article=pane.querySelector('article'), line=article?.children[active];
    if(!line)return;
    const box=line.getBoundingClientRect(), frame=pane.getBoundingClientRect();
    if(box.top<frame.top+8 || box.bottom>frame.bottom-12) pane.scrollTop+=box.top-frame.top-22;
  },[doc,active,follow,preview,phone]);
  useEffect(()=>{
    const kb=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();setFind(true);}if(e.key==='F6'){e.preventDefault();if(!e.repeat)setPreview(v=>!v);}};
    window.addEventListener('keydown',kb);return ()=>window.removeEventListener('keydown',kb);
  },[]);
  function findNext(replace:boolean) {
    const e=editor.current;if(!e || !query)return;
    const hits:{from:number;to:number}[]=[];
    e.state.doc.descendants((node,pos)=>{
      if(!node.isTextblock)return true;
      const content=node.textBetween(0,node.content.size,'','\n');
      let start=0;
      while(start<content.length){const at=content.indexOf(query,start);if(at<0)break;hits.push({from:pos+1+at,to:pos+1+at+query.length});start=at+query.length;}
      return false;
    });
    if(!hits.length){setResult('没有匹配');return;}
    const sel=e.state.selection;
    const hit=(replace&&hits.find(h=>h.from===sel.from&&h.to===sel.to))||hits.find(h=>h.from>=sel.to)||hits[0];
    if(replace){
      const tr=e.state.tr.insertText(replacement,hit.from,hit.to);e.view.dispatch(tr.scrollIntoView());
      setResult('已替换一处');
    } else { e.chain().setTextSelection(hit).scrollIntoView().run();setResult((hits.indexOf(hit)+1)+' / '+hits.length); }
  }
  const e=editor.current;
  const level=e?.isActive('heading')?e.getAttributes('heading').level:0;
  return <div className="writer" ref={outer}>
    {preview&&<><section className="preview" style={{height:ratio+'%'}}>
      <div className="strip"><span><BookOpen size={15}/>成稿预览</span><div className="tools">
        <button title="桌面宽度" aria-label="桌面宽度" aria-pressed={!phone} onClick={()=>setPhone(false)}><Monitor/></button>
        <button title="手机宽度" aria-label="手机宽度" aria-pressed={phone} onClick={()=>setPhone(true)}><Smartphone/></button>
        <i/><button className="word" title="定位到正在编辑的段落" onClick={()=>{setFollow(true);setActive(e?.state.selection.$from.index(0)??0); if(follow) reader.current?.querySelector('article')?.children[active]?.scrollIntoView({block:'nearest'});}}><ScanLine/>{follow?'跟随光标':'回到当前段'}</button>
        <button className="word" title="收起预览 (F6)" onMouseDown={ev=>ev.preventDefault()} onClick={()=>setPreview(false)}><EyeOff/>收起预览</button>
      </div></div>
      <div ref={reader} className={'read-scroll '+(phone?'phone':'')} onWheel={()=>setFollow(false)} onTouchMove={()=>setFollow(false)} onPointerDown={ev=>{if(ev.target===reader.current)setFollow(false);}}>
        <article>{doc.content?.map((b,k)=><RenderBlock block={b} key={k}/>)}</article>
      </div></section>
      <div className="resize" role="separator" aria-label="预览区高度" title="拖动调整预览高度" onPointerDown={ev=>{ev.currentTarget.setPointerCapture(ev.pointerId);}}
        onPointerMove={ev=>{if(!ev.currentTarget.hasPointerCapture(ev.pointerId)||!outer.current)return;const r=outer.current.getBoundingClientRect();setRatio(Math.max(20,Math.min(69,100*(ev.clientY-r.top)/r.height)));}}/></>}
    <section className="compose">
      <div className="strip format"><span><PenLine size={15}/>正文</span>
        <div className="tools format-tools">
        <label><select aria-label="段落样式" value={level??0} disabled={busy} onChange={ev=>{const n=Number(ev.target.value); if(n)e?.chain().focus().setHeading({level:n as 1|2|3}).run();else e?.chain().focus().setParagraph().run();}}><option value={0}>正文</option><option value={1}>卷名</option><option value={2}>章名</option><option value={3}>小标题</option></select><ChevronDown/></label>
        <div className="size-menu" onBlur={ev=>{if(!ev.currentTarget.contains(ev.relatedTarget))setSizeMenu(false);}} onKeyDown={ev=>{if(ev.key==='Escape')setSizeMenu(false);}}>
          <button aria-label="选择字号" aria-expanded={sizeMenu} disabled={busy} onMouseDown={ev=>ev.preventDefault()} onClick={()=>setSizeMenu(v=>!v)}>{e?.getAttributes('size').px?e.getAttributes('size').px+' px':'默认字号'}<ChevronDown size={12}/></button>
          {sizeMenu&&<div className="size-options">{[0,...sizes].map(px=><button key={px} onMouseDown={ev=>ev.preventDefault()} onClick={()=>{if(px)e?.chain().focus().setMark('size',{px}).run();else e?.chain().focus().unsetMark('size').run();setSizeMenu(false);}}>{px?px+' px':'默认字号'}</button>)}</div>}
        </div>
        <button title="加粗 Ctrl+B" aria-label="加粗" disabled={busy} aria-pressed={e?.isActive('bold')??false} onMouseDown={ev=>ev.preventDefault()} onClick={()=>e?.chain().focus().toggleBold().run()}><Bold/></button>
        <i/><button title="撤销" aria-label="撤销" disabled={busy||!e?.can().undo()} onClick={()=>e?.chain().focus().undo().run()}><Undo2/></button>
        <button title="重做" aria-label="重做" disabled={busy||!e?.can().redo()} onClick={()=>e?.chain().focus().redo().run()}><Redo2/></button>
        <i/><button title="查找与替换 Ctrl+F" aria-label="查找与替换" onClick={()=>setFind(v=>!v)}><Search/></button>
        <button className="word" title="写作时让光标所在行保持在编辑区中央" aria-pressed={centered} onMouseDown={ev=>ev.preventDefault()} onClick={()=>setCentered(v=>!v)}><AlignVerticalJustifyCenter/>当前行居中</button>
        {!preview&&<button className="word" title="显示预览 (F6)" onMouseDown={ev=>ev.preventDefault()} onClick={()=>setPreview(true)}><Eye/>显示预览</button>}</div>
      </div>
      {find&&<div className="findbar"><input autoFocus value={query} placeholder="查找本章" onChange={ev=>{setQuery(ev.target.value);setResult('');}} onKeyDown={ev=>ev.key==='Enter'&&findNext(false)}/><button title="下一处" onClick={()=>findNext(false)}><ArrowDown/></button><input value={replacement} placeholder="替换为" onChange={ev=>setReplacement(ev.target.value)}/><button title="替换一处" disabled={busy} onClick={()=>findNext(true)}><Replace/></button><small>{result}</small><button title="关闭查找" onClick={()=>setFind(false)}><X/></button></div>}
      <div ref={writingPane} className={'edit-scroll'+(centered?' centered':'')}><div className="edit-sheet" ref={mount}/></div>
    </section>
  </div>
}
