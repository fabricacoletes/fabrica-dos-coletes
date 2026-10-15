import fs from "node:fs/promises";
import path from "node:path";
import { getSession } from "@/lib/auth";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const ROOT=process.env.UPLOAD_DIR||process.env.UPLOADS_DIR||"/data/uploads";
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
  const subfolders=new Map<string,DirStat>();
  const candidates:FileCandidate[]=[];
  const errors:string[]=[];
  const browserComponents=new Map<string,{path:string;bytes:number;files:number}>();
  const whatsappMedia={images:{bytes:0,files:0},videos:{bytes:0,files:0},documents:{bytes:0,files:0},other:{bytes:0,files:0},older30Days:{bytes:0,files:0},older90Days:{bytes:0,files:0}};
  const CACHE_CANDIDATES=new Set(["component_crx_cache","WasmTtsEngine","OnDeviceHeadSuggestModel","BrowserMetrics-spare.pma"]);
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
      const parts=rel.split("/");
      const subgroup=parts.length>1?parts.slice(0,2).join("/"):(entry.isFile()?group+"/(arquivos na raiz)":null);
      if(subgroup&&!subfolders.has(subgroup))subfolders.set(subgroup,{path:subgroup,bytes:0,files:0,directories:0});
      const subitem=subgroup?subfolders.get(subgroup)!:null;
      if(entry.isDirectory()){
        item.directories++;
        if(subitem)subitem.directories++;
        await walk(full,rel,depth+1);
      }else if(entry.isFile()){
        try{
          const st=await fs.stat(full);
          item.bytes+=st.size;item.files++;totalBytes+=st.size;totalFiles++;
          if(subitem){subitem.bytes+=st.size;subitem.files++;}
          if(group===".waweb_profile" && parts.length>1 && CACHE_CANDIDATES.has(parts[1])){
            const key=parts.slice(0,2).join("/");
            const item=browserComponents.get(key)||{path:key,bytes:0,files:0};
            item.bytes+=st.size;item.files++;browserComponents.set(key,item);
          }
          if(group==="whatsapp"){
            const name=entry.name.toLowerCase();
            const media=/\.(png|jpg|jpeg|webp|gif)$/i.test(name)?"images":/\.(mp4|mov|webm)$/i.test(name)?"videos":/\.(pdf|docx?|xlsx?|txt)$/i.test(name)?"documents":"other";
            whatsappMedia[media].bytes+=st.size;whatsappMedia[media].files++;
            if(Date.now()-st.mtimeMs>30*DAY){whatsappMedia.older30Days.bytes+=st.size;whatsappMedia.older30Days.files++;}
            if(Date.now()-st.mtimeMs>90*DAY){whatsappMedia.older90Days.bytes+=st.size;whatsappMedia.older90Days.files++;}
          }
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
    subfolders:[...subfolders.values()].sort((a,b)=>b.bytes-a.bytes).slice(0,100),
    browserComponents:[...browserComponents.values()].sort((a,b)=>b.bytes-a.bytes),
    browserComponentsPotentialBytes:[...browserComponents.values()].reduce((sum,item)=>sum+item.bytes,0),
    browserComponentsCanBeDeletedNow:false,
    whatsappMedia,
    cleanupCandidates:candidates.sort((a,b)=>b.bytes-a.bytes).slice(0,100),
    cleanupCandidateBytes:candidates.reduce((x,y)=>x+y.bytes,0),
    errors:errors.slice(0,25),
    warning:"Diagnóstico somente leitura. Nenhum arquivo, cache ou sessão foi apagado."
  },{headers:{"Cache-Control":"no-store"}});
}

export async function POST(request:Request){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
  const data=await request.json().catch(()=>({}));
  if(data.confirmacao!=="LIMPAR_TEMPORARIOS_ANTIGOS")
    return Response.json({ok:false,erro:"Confirmação obrigatória."},{status:400});
  const base=await fs.realpath(ROOT).catch(()=>null);
  if(!base)return Response.json({ok:false,erro:"Volume indisponível"},{status:503});
  let removed=0,bytes=0,examined=0;
  const errors:string[]=[];
  async function clean(dir:string,relative:string,depth:number){
    if(depth>12||examined>=MAX_ENTRIES)return;
    let items;
    try{items=await fs.readdir(dir,{withFileTypes:true});}
    catch{return;}
    for(const item of items){
      if(examined++>=MAX_ENTRIES)break;
      if(item.isSymbolicLink())continue;
      const rel=relative?relative+"/"+item.name:item.name;
      const parts=rel.split("/");
      if(parts.some(part=>PROTECTED.some(p=>part.toLowerCase().includes(p))))continue;
      const full=path.join(dir,item.name);
      if(item.isDirectory()){await clean(full,rel,depth+1);continue;}
      if(!item.isFile()||!TEMP_EXT.test(item.name))continue;
      try{
        const canonical=await fs.realpath(full);
        if(!canonical.startsWith(base+path.sep))continue;
        const before=await fs.lstat(full);
        if(!before.isFile()||Date.now()-before.mtimeMs<7*DAY)continue;
        await fs.unlink(full);
        removed++;bytes+=before.size;
      }catch(err:any){errors.push(rel+": "+String(err?.code||err?.message||err));}
    }
  }
  await clean(base,"",0);
  return Response.json({ok:true,removed,freedBytes:bytes,examined,errors:errors.slice(0,20),
    detail:"Somente arquivos .tmp/.temp/.part/.partial com mais de 7 dias fora das pastas protegidas. Sessões, mídia e documentos preservados."
  },{headers:{"Cache-Control":"no-store"}});
}
