import fs from "node:fs/promises";
import path from "node:path";
import { getSession } from "@/lib/auth";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const ROOT="/data/uploads";
const MAX_ENTRIES=40000;
const PROTECTED=[".wwebjs_auth",".waweb_profile","session","sessions","auth","comprovantes","clientes","documentos"];
const TEMP_EXT=/\.(tmp|temp|part|partial)$/i;
const DAY=86400000;
type DirStat={path:string;bytes:number;files:number;directories:number};
type FileCandidate={path:string;bytes:number;ageDays:number};

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
  const folders=new Map<string,DirStat>();
  const candidates:FileCandidate[]=[];
  const errors:string[]=[];
  let examined=0,totalBytes=0,totalFiles=0;
  async function walk(dir:string,relative:string,depth:number){
    if(depth>16||examined>=MAX_ENTRIES)return;
    let entries;
    try{entries=await fs.readdir(dir,{withFileTypes:true});}
    catch(err:any){errors.push(relative+": "+String(err?.code||err?.message||err));return;}
    for(const entry of entries){
      if(examined++>=MAX_ENTRIES)break;
      const rel=relative?relative+"/"+entry.name:entry.name;
      const full=path.join(dir,entry.name);
      if(entry.isSymbolicLink())continue;
      const group=rel.split("/")[0];
      if(!folders.has(group))folders.set(group,{path:group,bytes:0,files:0,directories:0});
      const item=folders.get(group)!;
      if(entry.isDirectory()){
        item.directories++;
        await walk(full,rel,depth+1);
      }else if(entry.isFile()){
        try{
          const st=await fs.stat(full);
          item.bytes+=st.size;item.files++;totalBytes+=st.size;totalFiles++;
          const protectedPath=rel.split("/").some(part=>PROTECTED.some(v=>part.toLowerCase().includes(v)));
          if(!protectedPath&&TEMP_EXT.test(entry.name)&&Date.now()-st.mtimeMs>=7*DAY)
            candidates.push({path:rel,bytes:st.size,ageDays:Math.floor((Date.now()-st.mtimeMs)/DAY)});
        }catch(err:any){errors.push(rel+": "+String(err?.code||err?.message||err));}
      }
    }
  }
  await walk(ROOT,"",0);
  let capacityBytes:null|number=null;
  try{const stat=await fs.statfs(ROOT);capacityBytes=stat.blocks*stat.bsize;}catch{}
  return Response.json({
    ok:true,root:ROOT,readOnly:true,deleted:0,
    scannedEntries:examined,truncated:examined>=MAX_ENTRIES,
    capacityBytes,totalBytes,totalFiles,
    folders:[...folders.values()].sort((a,b)=>b.bytes-a.bytes),
    cleanupCandidates:candidates.sort((a,b)=>b.bytes-a.bytes).slice(0,100),
    cleanupCandidateBytes:candidates.reduce((x,y)=>x+y.bytes,0),
    errors:errors.slice(0,25),
    warning:"Diagnóstico somente leitura. Nenhum arquivo, cache ou sessão foi apagado."
  },{headers:{"Cache-Control":"no-store"}});
}
