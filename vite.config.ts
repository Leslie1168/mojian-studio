import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {resolve} from 'node:path';
import {cpSync,mkdirSync} from 'node:fs';
const resources=resolve('.generated/public');
for(const name of ['cmaps','standard_fonts']){
  const destination=resolve(resources,'pdfjs',name);
  mkdirSync(destination,{recursive:true});
  cpSync(resolve('packages/materials/node_modules/pdfjs-dist',name),destination,{recursive:true});
}
export default defineConfig({
  plugins:[react()],
  publicDir:resources,
  resolve:{dedupe:['react','react-dom']},
  server:{port:1420,strictPort:true},
  clearScreen:false,
});
