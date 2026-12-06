import {mockWindows,mockIPC} from '@tauri-apps/api/mocks';
import {Editor} from '@tiptap/core';
import {extensions} from '../src/format';
import {trackImeLayout} from '../src/ime';

mockWindows('main');
mockIPC(()=>null,{shouldMockEvents:true});
const pane=document.createElement('section');
pane.style.cssText='height:200px;overflow:auto;width:500px';
document.body.appendChild(pane);
const other=document.body.appendChild(document.createElement('input'));
other.id='other';
const editor=new Editor({element:pane,extensions:extensions(),content:'<p>春山灯火</p>'});
trackImeLayout(editor,pane);
editor.chain().focus().setTextSelection({from:2,to:4}).run();
Object.assign(window,{editor,pane});
