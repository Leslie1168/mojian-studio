import {createRoot} from 'react-dom/client';
import {mockIPC,mockWindows} from '@tauri-apps/api/mocks';
import {Draft} from '../src/storage';
import {Writer} from '../src/Writer';
import '../src/style.css';

mockWindows('main');
mockIPC(cmd=>cmd==='save_chapter'?'next':null,{shouldMockEvents:true});
const draft=new Draft('fixture',{name:'chapter.md',text:'原文',revision:'initial'},()=>{});
const root=document.body.appendChild(document.createElement('div'));
root.className='app';
createRoot(root).render(<Writer draft={draft} busy={false} onOutline={()=>{}} onEditor={editor=>{
  if(editor){editor.commands.focus('end');Object.assign(window,{editor,draft});}
}}/>);
