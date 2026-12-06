import {lazy,Suspense,useMemo} from 'react';
import {invoke} from '@tauri-apps/api/core';
type Entry={name:string;path:string;kind:'file'|'directory'};
type Props={workspaceKey:string;source:{list:(p:string)=>Promise<Entry[]>;read:(p:string)=>Promise<Uint8Array>};onReturnToEditor:()=>void};
const modules=import.meta.glob<{MaterialsPanel:React.ComponentType<Props>}>('../packages/materials/src/index.ts');
const load=Object.values(modules)[0];
const Panel=load?lazy(()=>load().then(m=>({default:m.MaterialsPanel}))):null;
export function Materials({folder,back}:{folder:string;back:()=>void}){
  const source=useMemo(()=>({list:(path:string)=>invoke<Entry[]>('list_materials',{folder,path}),read:async(path:string)=>new Uint8Array(await invoke<ArrayBuffer>('read_material',{folder,path}))}),[folder]);
  return <aside className="materials"><Suspense fallback={<p>正在打开素材栏…</p>}>{Panel?<Panel key={folder} workspaceKey={folder} source={source} onReturnToEditor={back}/>:<p>素材模块等待接入。</p>}</Suspense></aside>
}
