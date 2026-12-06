import {invoke} from '@tauri-apps/api/core';
export type Chapter = {name:string; text:string; revision:string};
export type Phase = 'saved'|'dirty'|'saving'|'error';
export class Draft {
  readonly folder:string;
  readonly name:string;
  text:string;
  saved:string;
  revision:string;
  phase:Phase = 'saved';
  message = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pending: Promise<void> | undefined;
  constructor(folder:string, doc:Chapter, private update:()=>void) {
    this.folder=folder; this.name=doc.name; this.saved=this.text=doc.text; this.revision=doc.revision;
  }
  edit(text:string) {
    this.text=text; this.phase=this.saved===text?'saved':'dirty'; this.update();
    clearTimeout(this.timer); this.timer=setTimeout(()=>{this.flush().catch(()=>{});},800);
  }
  async flush():Promise<void> {
    clearTimeout(this.timer);
    if(this.pending) return this.pending;
    this.pending=this.write().finally(()=>{this.pending=undefined;});
    return this.pending;
  }
  private async write() {
    try {
      while(this.text!==this.saved) {
        this.phase='saving'; this.update();
        const text=this.text;
        this.revision=await invoke<string>('save_chapter',{folder:this.folder,name:this.name,revision:this.revision,text});
        this.saved=text;
      }
      this.phase='saved'; this.message='';
    } catch(error) {
      this.phase='error'; this.message=String(error); throw error;
    } finally { this.update(); }
  }
}
export const chapterLabel=(name:string)=>name.slice(name.lastIndexOf('/')+1).replace(/^\d+-/,'').replace(/\.md$/i,'');

