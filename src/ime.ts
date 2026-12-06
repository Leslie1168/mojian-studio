import type {Editor} from '@tiptap/core';
import {getCurrentWindow} from '@tauri-apps/api/window';

// WebView2 can retain the old TSF caret rectangle after a native window move,
// DPI change, or resize. Re-enter the editing surface once the layout settles.
export function trackImeLayout(editor:Editor, pane:HTMLElement) {
  const element=editor.view.dom;
  const host=getCurrentWindow();
  let idle=0, resume=0, pending=true, composing=false, releasing=false, disposed=false;
  const endPause=()=>{
    if(!releasing)return;
    releasing=false;
    window.clearTimeout(resume);
    if(!disposed && document.hasFocus() && document.activeElement===document.body &&
       element.isConnected && editor.isEditable) {
      // ProseMirror owns the selection. Its focus() restores both ends without
      // resetting the document or scrolling the editor to the top.
      editor.view.focus();
    }
  };
  const abandon=()=>{releasing=false;window.clearTimeout(resume);};
  const repair=()=>{
    if(!pending || disposed || releasing || !document.hasFocus() || !editor.isEditable || !editor.view.hasFocus())return;
    if(composing || editor.view.composing)return;
    pending=false;releasing=true;
    element.blur();
    resume=window.setTimeout(endPause,65);
  };
  const schedule=()=>{
    pending=true;
    window.clearTimeout(idle);
    idle=window.setTimeout(repair,150);
  };
  const begin=()=>{composing=true;};
  const end=()=>{composing=false;if(pending)schedule();};
  const onKey=()=>{
    if(releasing)endPause();
    if(pending)schedule();
  };
  const focusIn=(ev:FocusEvent)=>{
    if(ev.target!==element)abandon();
    else if(pending)schedule();
  };
  const onPointer=()=>{if(releasing)abandon();};
  let width=pane.clientWidth,height=pane.clientHeight;
  const observer=new ResizeObserver(()=>{
    const w=pane.clientWidth,h=pane.clientHeight;
    if(w!==width||h!==height){width=w;height=h;schedule();}
  });
  observer.observe(pane);
  element.addEventListener('compositionstart',begin);
  element.addEventListener('compositionend',end);
  document.addEventListener('keydown',onKey,true);
  document.addEventListener('focusin',focusIn,true);
  document.addEventListener('pointerdown',onPointer,true);
  window.addEventListener('blur',abandon);
  window.addEventListener('focus',schedule);
  window.addEventListener('resize',schedule);
  // onMoved also covers moving between equal-DPI monitors without a resize.
  const listeners=[host.onMoved(schedule),host.onScaleChanged(schedule)];
  return ()=>{
    disposed=true;abandon();window.clearTimeout(idle);observer.disconnect();
    element.removeEventListener('compositionstart',begin);element.removeEventListener('compositionend',end);
    document.removeEventListener('keydown',onKey,true);document.removeEventListener('focusin',focusIn,true);
    document.removeEventListener('pointerdown',onPointer,true);
    window.removeEventListener('blur',abandon);window.removeEventListener('focus',schedule);
    for(const subscription of listeners)void subscription.then(unlisten=>unlisten());
  };
}
