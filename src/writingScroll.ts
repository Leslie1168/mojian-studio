import type {Editor,EditorEvents} from '@tiptap/core';

/** Scroll the editor itself, using the caret's visual line (including soft wraps). */
export function trackWritingLine(editor:Editor, pane:HTMLElement, centered:boolean) {
  let frame=0;
  const element=editor.view.dom;
  function position() {
    frame=0;
    const height=pane.clientHeight;
    if (!height || editor.isDestroyed || editor.view.composing || !editor.state.selection.empty) return;
    const bounds=pane.getBoundingClientRect();
    const caret=editor.view.coordsAtPos(editor.state.selection.head);
    const middle=(caret.top+caret.bottom)/2-bounds.top-pane.clientTop;
    // In ordinary mode leave writing room below the line as the text grows.
    const lower=height*.74;
    const delta=centered ? middle-height/2 : Math.max(0,middle-lower);
    if (Math.abs(delta)>1) pane.scrollTop+=delta;
  }
  function schedule() {
    if (!frame) frame=requestAnimationFrame(position);
  }
  function resized() {
    pane.style.setProperty('--writing-half',pane.clientHeight/2+'px');
    if (centered || editor.view.hasFocus()) schedule();
  }
  const changed=({transaction}:EditorEvents['transaction'])=>{
    if ((transaction.docChanged || transaction.selectionSet) && editor.view.hasFocus()) schedule();
  };
  const observer=new ResizeObserver(resized);
  observer.observe(pane);
  resized();
  editor.on('transaction',changed);
  element.addEventListener('compositionend',schedule);
  return ()=>{
    observer.disconnect();
    cancelAnimationFrame(frame);
    editor.off('transaction',changed);
    element.removeEventListener('compositionend',schedule);
  };
}
