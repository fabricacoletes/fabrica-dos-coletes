const http=require("http");
const fs=require("fs");
const path=require("path");
const puppeteer=require("puppeteer-core");
const QRCode=require("qrcode");
const {spawn,spawnSync}=require("child_process");
// photo-worker-v4-volume-cleanup

const PORT=Number(process.env.PORT||8080);
const PERSIST_PROFILE=process.env.WHATSAPP_WEB_PROFILE_PATH||"/data/profile";
const PERSIST_ARCHIVE=process.env.WHATSAPP_WEB_PROFILE_ARCHIVE_PATH||"/data/profile.tar.gz";
const PERSIST_LINKED_MARKER=process.env.WHATSAPP_WEB_LINKED_MARKER_PATH||"/data/.fabrica-linked";
const PROFILE=process.env.WHATSAPP_WEB_WORK_PROFILE_PATH||"/tmp/waweb-profile";
const CHROME=process.env.CHROME_PATH||"/usr/bin/chromium";
const CACHE_MS=6*60*60*1000;
const PHOTO_MEMORY_MAX_BYTES=16*1024*1024;
const PHOTO_MEMORY_MAX_ENTRIES=256;
const PHOTO_MISS_MAX_ENTRIES=1024;
const API_PAGE_IDLE_MS=2*60*1000;
const MISS_CACHE_MS=30*60*1000;
const PHOTO_CACHE_DIR=process.env.WHATSAPP_PROFILE_PHOTO_CACHE_PATH||"/data/profile-photo-cache";
const PHOTO_ATTEMPTS_FILE=process.env.WHATSAPP_PROFILE_ATTEMPTS_PATH||"/data/profile-photo-attempts.json";
const ACCESS_TOKEN=String(process.env.WORKER_ACCESS_TOKEN||"");
const PHOTO_DISK_MAX_AGE_MS=30*24*60*60*1000;
const PHOTO_DISK_MAX_BYTES=64*1024*1024;
const SAFE_CACHE_DIR_NAMES=new Set([
  "Cache","Code Cache","GPUCache","DawnCache","DawnWebGPUCache",
  "GrShaderCache","ShaderCache","GraphiteDawnCache","Media Cache",
  "CacheStorage"
]);

function safeStatSize(target){
  try{
    const st=fs.lstatSync(target);
    if(st.isSymbolicLink())return 0;
    if(st.isFile())return st.size;
    if(!st.isDirectory())return 0;
    let total=0;
    for(const name of fs.readdirSync(target)){
      total+=safeStatSize(path.join(target,name));
    }
    return total;
  }catch{return 0}
}

function topLevelUsage(root){
  const out={};
  try{
    if(!fs.existsSync(root))return out;
    for(const name of fs.readdirSync(root)){
      out[name]=safeStatSize(path.join(root,name));
    }
  }catch{}
  return out;
}

function formatMB(bytes){return Math.round(bytes/1024/1024*10)/10}

function removeSafeCacheDirs(root){
  let removedBytes=0;
  let removedDirs=0;
  function walk(dir){
    let names=[];
    try{names=fs.readdirSync(dir)}catch{return}
    for(const name of names){
      const full=path.join(dir,name);
      let st;
      try{st=fs.lstatSync(full)}catch{continue}
      if(st.isSymbolicLink())continue;
      if(st.isDirectory()&&SAFE_CACHE_DIR_NAMES.has(name)){
        const size=safeStatSize(full);
        try{
          fs.rmSync(full,{recursive:true,force:true});
          removedBytes+=size;
          removedDirs++;
        }catch{}
        continue;
      }
      if(st.isDirectory())walk(full);
    }
  }
  if(fs.existsSync(root))walk(root);
  return {removedBytes,removedDirs};
}

function prunePhotoDiskCache(){
  let removedBytes=0;
  let removedFiles=0;
  try{
    if(!fs.existsSync(PHOTO_CACHE_DIR))return {removedBytes,removedFiles};
    const now=Date.now();
    for(const name of fs.readdirSync(PHOTO_CACHE_DIR)){
      const full=path.join(PHOTO_CACHE_DIR,name);
      let st;
      try{st=fs.statSync(full)}catch{continue}
      if(!st.isFile())continue;
      let stale=now-st.mtimeMs>PHOTO_DISK_MAX_AGE_MS;
      if(name.endsWith(".json")){
        try{
          const meta=JSON.parse(fs.readFileSync(full,"utf8"));
          if(meta?.at)stale=now-Number(meta.at)>PHOTO_DISK_MAX_AGE_MS;
        }catch{}
      }
      if(stale){
        try{
          removedBytes+=st.size;
          fs.rmSync(full,{force:true});
          removedFiles++;
        }catch{}
      }
    }
  }catch{}
  return {removedBytes,removedFiles};
}

function limitPhotoDiskCache(){
  try{
    const files=fs.readdirSync(PHOTO_CACHE_DIR).filter(n=>/^\\d+\\.bin$/.test(n)).map(n=>{
      const full=path.join(PHOTO_CACHE_DIR,n),st=fs.lstatSync(full);return {full,st};
    }).filter(x=>x.st.isFile()&&!x.st.isSymbolicLink()).sort((a,b)=>a.st.mtimeMs-b.st.mtimeMs);
    let bytes=files.reduce((s,x)=>s+x.st.size,0);
    for(const item of files){
      if(bytes<=PHOTO_DISK_MAX_BYTES)break;
      fs.unlinkSync(item.full);bytes-=item.st.size;
      try{fs.unlinkSync(item.full.replace(/\\.bin$/,".json"))}catch{}
    }
  }catch{}
}

function cleanupPersistentStorage(reason="manual"){
  const before=topLevelUsage("/data");
  const profileClean=removeSafeCacheDirs(PERSIST_PROFILE);
  const photoClean=prunePhotoDiskCache();
  limitPhotoDiskCache();
  const after=topLevelUsage("/data");
  const beforeTotal=Object.values(before).reduce((a,b)=>a+Number(b||0),0);
  const afterTotal=Object.values(after).reduce((a,b)=>a+Number(b||0),0);
  console.log("[profile-worker-storage]",JSON.stringify({
    reason,
    beforeMB:formatMB(beforeTotal),
    afterMB:formatMB(afterTotal),
    freedMB:formatMB(Math.max(0,beforeTotal-afterTotal)),
    profileCacheFreedMB:formatMB(profileClean.removedBytes),
    profileCacheDirsRemoved:profileClean.removedDirs,
    photoCacheFreedMB:formatMB(photoClean.removedBytes),
    photoFilesRemoved:photoClean.removedFiles,
    topBefore:Object.fromEntries(Object.entries(before).map(([k,v])=>[k,formatMB(v)])),
    topAfter:Object.fromEntries(Object.entries(after).map(([k,v])=>[k,formatMB(v)]))
  }));
}

const rt={browser:null,page:null,apiPage:null,apiLastUsedAt:0,state:"INATIVO",error:null,qrData:null,sawQr:false,starting:false,recovering:false,launchPromise:null,recoveryPromise:null,heartbeatFailures:0,syncSince:0,connectedCandidateSince:0,lastInboxAt:0,activePhotoLookups:0,warmed:false,cache:new Map(),missCache:new Map(),photoQueue:Promise.resolve(),photoPending:new Map()};

function marker(dir=PROFILE){return path.join(dir,".fabrica-linked")}
function hasLinked(){
  try{
    return fs.existsSync(marker(PROFILE))||
      fs.existsSync(PERSIST_LINKED_MARKER)||
      fs.existsSync(marker(PERSIST_PROFILE))||
      fs.existsSync(PERSIST_ARCHIVE);
  }catch{return false}
}
function markLinked(){
  const value=new Date().toISOString();
  try{fs.mkdirSync(PROFILE,{recursive:true});fs.writeFileSync(marker(PROFILE),value)}catch{}
  try{fs.writeFileSync(PERSIST_LINKED_MARKER,value)}catch{}
}

function tarRun(args){
  const r=spawnSync("tar",args,{stdio:["ignore","pipe","pipe"]});
  if(r.status!==0){
    throw new Error(String(r.stderr||"tar falhou").trim()||"tar falhou");
  }
}

function persistWorkingProfile(){
  if(!fs.existsSync(PROFILE))return false;

  const tempArchive="/tmp/waweb-profile-"+process.pid+".tar.gz";
  try{
    removeSafeCacheDirs(PROFILE);
    try{fs.rmSync(tempArchive,{force:true})}catch{}

    // Compacta no disco efêmero primeiro. Assim não precisamos de espaço livre
    // extra no volume persistente, que pode já estar próximo do limite.
    tarRun(["-czf",tempArchive,"-C",path.dirname(PROFILE),path.basename(PROFILE)]);
    const archiveSize=safeStatSize(tempArchive);
    if(archiveSize<1024)throw new Error("Arquivo compactado do perfil ficou inválido.");

    try{fs.rmSync(PERSIST_ARCHIVE,{force:true})}catch{}
    try{fs.rmSync(PERSIST_PROFILE,{recursive:true,force:true})}catch{}
    fs.copyFileSync(tempArchive,PERSIST_ARCHIVE);
    fs.writeFileSync(PERSIST_LINKED_MARKER,new Date().toISOString());
    try{fs.rmSync(tempArchive,{force:true})}catch{}

    console.log("[profile-worker] perfil ativo salvo compactado",JSON.stringify({
      archiveMB:formatMB(archiveSize),
      sourceMB:formatMB(safeStatSize(PROFILE))
    }));
    return true;
  }catch(e){
    try{fs.rmSync(tempArchive,{force:true})}catch{}
    console.warn("[profile-worker] falha ao salvar perfil persistente compactado",String(e?.message||e));
    return false;
  }
}

function prepareWorkingProfile(){
  try{
    fs.rmSync(PROFILE,{recursive:true,force:true});
  }catch{}
  fs.mkdirSync(path.dirname(PROFILE),{recursive:true});

  if(fs.existsSync(PERSIST_ARCHIVE)){
    try{
      tarRun(["-xzf",PERSIST_ARCHIVE,"-C",path.dirname(PROFILE)]);
      clearLocks();
      console.log("[profile-worker] perfil persistente compactado restaurado",JSON.stringify({
        archiveMB:formatMB(safeStatSize(PERSIST_ARCHIVE)),
        restoredMB:formatMB(safeStatSize(PROFILE))
      }));
      return;
    }catch(e){
      console.warn("[profile-worker] restauração do perfil compactado falhou",String(e?.message||e));
      try{fs.rmSync(PROFILE,{recursive:true,force:true})}catch{}
      fs.mkdirSync(PROFILE,{recursive:true});
    }
  }

  // Compatibilidade/migração do formato antigo. Após a primeira persistência
  // bem-sucedida ele será substituído pelo arquivo profile.tar.gz.
  if(!fs.existsSync(PERSIST_PROFILE))return;

  const skipNames=new Set(["SingletonLock","SingletonSocket","SingletonCookie"]);
  try{
    fs.cpSync(PERSIST_PROFILE,PROFILE,{
      recursive:true,
      force:true,
      filter:(src)=>{
        const name=path.basename(src);
        if(skipNames.has(name))return false;
        if(["Cache","Code Cache","GPUCache","DawnCache","GrShaderCache","ShaderCache"].includes(name))return false;
        return true;
      }
    });
    console.log("[profile-worker] perfil persistente legado copiado para disco local; será compactado");
  }catch(e){
    console.warn("[profile-worker] copia do perfil persistente legado falhou",String(e?.message||e));
  }
}

function clearLocks(){for(const n of ["SingletonLock","SingletonSocket","SingletonCookie"]){try{fs.rmSync(path.join(PROFILE,n),{force:true,recursive:true})}catch{}}}
let xvfbProcess=null;
function ensureVirtualDisplay(){
  if(process.env.DISPLAY)return;
  process.env.DISPLAY=":99";
  try{
    xvfbProcess=spawn("Xvfb",[":99","-screen","0","1365x900x24","-ac","-nolisten","tcp"],{
      stdio:"ignore",
      detached:false
    });
    xvfbProcess.on("error",e=>console.error("[profile-worker] Xvfb falhou",String(e?.message||e)));
    xvfbProcess.on("exit",(code,signal)=>console.warn("[profile-worker] Xvfb encerrou",code,signal));
    console.log("[profile-worker] tela virtual iniciada",process.env.DISPLAY);
  }catch(e){
    console.error("[profile-worker] não foi possível iniciar Xvfb",String(e?.message||e));
  }
}

function wait(ms){return new Promise(r=>setTimeout(r,ms))}
function digits(v){return String(v||"").replace(/\D/g,"")}

function phoneCandidates(value){
  const raw=digits(value);
  if(!raw)return [];
  const list=[raw];
  if(raw.startsWith("55")&&raw.length===12)list.push(raw.slice(0,4)+"9"+raw.slice(4));
  if(raw.startsWith("55")&&raw.length===13&&raw.charAt(4)==="9")list.push(raw.slice(0,4)+raw.slice(5));
  return [...new Set(list)];
}

function rememberPhotoAliases(requested,matched,item){
  for(const key of [...new Set([...phoneCandidates(requested),...phoneCandidates(matched)])]){
    rememberPhoto(key,item);
  }
  return item;
}

// Disk cache and linked session are preserved; only RAM entries expire here.
function pruneMemoryCaches(now=Date.now()){
  for(const [key,item] of rt.cache){
    if(!item?.body?.length||now-Number(item.at)>=CACHE_MS)rt.cache.delete(key);
  }
  let bytes=0;
  for(const item of rt.cache.values())bytes+=item.body.length;
  for(const [key,item] of rt.cache){
    if(bytes<=PHOTO_MEMORY_MAX_BYTES&&rt.cache.size<=PHOTO_MEMORY_MAX_ENTRIES)break;
    rt.cache.delete(key);bytes-=item.body.length;
  }
  for(const [key,at] of rt.missCache){
    if(now-at>=MISS_CACHE_MS)rt.missCache.delete(key);
  }
  while(rt.missCache.size>PHOTO_MISS_MAX_ENTRIES)rt.missCache.delete(rt.missCache.keys().next().value);
  return {entries:rt.cache.size,bytes,misses:rt.missCache.size};
}
function cachePhotoInMemory(key,item){
  rt.cache.delete(key);rt.cache.set(key,item);pruneMemoryCaches();
}

function findCachedPhoto(value){
  for(const key of phoneCandidates(value)){
    const memory=rt.cache.get(key);
    if(memory&&Date.now()-memory.at<CACHE_MS){
      for(const alias of phoneCandidates(value))cachePhotoInMemory(alias,memory);
      return memory;
    }
    const disk=readDiskPhoto(key);
    if(disk){
      for(const alias of phoneCandidates(value)){
        cachePhotoInMemory(alias,disk);
        if(alias!==key)writeDiskPhoto(alias,disk);
      }
      return disk;
    }
  }
  return null;
}


function photoCachePaths(phone){
  const safe=digits(phone);
  return {
    body:path.join(PHOTO_CACHE_DIR,safe+".bin"),
    meta:path.join(PHOTO_CACHE_DIR,safe+".json")
  };
}

function readDiskPhoto(phone){
  try{
    const p=photoCachePaths(phone);
    if(!fs.existsSync(p.body)||!fs.existsSync(p.meta))return null;
    const meta=JSON.parse(fs.readFileSync(p.meta,"utf8"));
    if(!meta?.at||Date.now()-Number(meta.at)>PHOTO_DISK_MAX_AGE_MS)return null;
    const body=fs.readFileSync(p.body);
    if(!body.length)return null;
    return {body,contentType:meta.contentType||"image/jpeg",at:Number(meta.at)};
  }catch{return null}
}

function writeDiskPhoto(phone,item){
  try{
    fs.mkdirSync(PHOTO_CACHE_DIR,{recursive:true});
    const p=photoCachePaths(phone);
    fs.writeFileSync(p.body,item.body);
    fs.writeFileSync(p.meta,JSON.stringify({contentType:item.contentType,at:item.at}));
    limitPhotoDiskCache();
  }catch{}
}

function rememberPhoto(phone,item){
  cachePhotoInMemory(phone,item);
  writeDiskPhoto(phone,item);
  rt.missCache.delete(phone);
  return item;
}

function photoMissedRecently(phone){
  const at=rt.missCache.get(phone);
  return Boolean(at&&Date.now()-at<MISS_CACHE_MS);
}

function rememberPhotoMiss(phone){
  rt.missCache.set(phone,Date.now());
  pruneMemoryCaches();
}


function rememberAttempt(phone){
  try{
    const safe=digits(phone);
    if(!safe)return;
    let list=[];
    try{list=JSON.parse(fs.readFileSync(PHOTO_ATTEMPTS_FILE,"utf8"))||[]}catch{}
    list=[safe,...list.filter(x=>x!==safe)].slice(0,30);
    fs.writeFileSync(PHOTO_ATTEMPTS_FILE,JSON.stringify(list));
  }catch{}
}

function recentAttempts(){
  let list=[];
  try{list=JSON.parse(fs.readFileSync(PHOTO_ATTEMPTS_FILE,"utf8"))||[]}catch{}
  const diagnostic=String(process.env.PHOTO_DIAGNOSTIC_PHONES||"").split(",").map(digits).filter(Boolean);
  return [...new Set([...diagnostic,...list.map(digits).filter(Boolean)])].slice(0,12);
}

async function warmRecentPhotosDuringSync(){
  const list=recentAttempts();
  if(!list.length)return;
  console.log("[profile-worker] testando fotos diretas durante sincronizacao",list.length);

  for(const phone of list){
    if(rt.state!=="SINCRONIZANDO")break;
    try{
      const item=await fetchPhotoDuringSync(phone);
      console.log("[profile-worker] teste resync",phone,item?.body?.length?"OK "+item.body.length:"SEM FOTO");
    }catch(e){
      console.warn("[profile-worker] teste resync falhou",phone,String(e?.message||e));
    }
  }
}

async function warmRecentPhotos(){
  const list=recentAttempts();
  if(!list.length)return;
  console.log("[profile-worker] aquecendo cache de fotos",list.length);
  for(const phone of list){
    if(rt.state!=="CONECTADO")break;
    try{
      const item=await fetchPhotoNow(phone);
      console.log("[profile-worker] aquecimento",phone,item?.body?.length?"OK "+item.body.length:"SEM FOTO");
      if(item?.body?.length){
        const check=findCachedPhoto(phone);
        console.log("[profile-worker] autoteste cache",phone,check?.body?.length||0,check?"OK":"FALHOU");
      }
    }catch(e){
      console.warn("[profile-worker] aquecimento falhou",phone,String(e?.message||e));
    }
  }
}


async function closeBrowser(){
  const b=rt.browser;
  const p=b?.process?.()||null;
  rt.browser=null;
  rt.page=null;
  rt.apiPage=null;
  rt.lastInboxAt=0;

  if(b){
    try{
      await Promise.race([
        b.close(),
        new Promise((_,reject)=>setTimeout(()=>reject(new Error("browser close timeout")),5000))
      ]);
    }catch{
      try{p?.kill("SIGKILL")}catch{}
    }
  }

  if(p&&!p.killed){
    try{p.kill("SIGKILL")}catch{}
  }

  await wait(800);
  clearLocks();
  if(hasLinked())persistWorkingProfile();
}


async function connected(page){
  try{
    return await page.evaluate(()=>{
      const selectors=[
        '[data-testid="chat-list"]','#side',
        '[aria-label="Lista de conversas"]','[aria-label="Chat list"]',
        '[data-icon="new-chat-outline"]','[data-icon="new-chat"]',
        'button[aria-label*="Nova conversa"]','button[aria-label*="New chat"]'
      ];
      if(selectors.some(s=>document.querySelector(s)))return true;
      const t=(document.body?.innerText||"").toLowerCase();
      if(t.includes("carregando suas conversas"))return false;
      if(t.includes("loading your chats"))return false;
      if(t.includes("desconectar")&&selectors.some(s=>document.querySelector(s)))return true;
      // WhatsApp Business pode mostrar a lista de conversas sem o campo "Pesquisar".
      // Exigir sinais combinados da interface real para não confundir com login/QR.
      const plain=t.normalize("NFD").replace(/[\u0300-\u036f]/g,"");
      const businessInbox=(plain.includes("atualizacoes no status")||plain.includes("status updates"))&&
        (plain.includes("arquivadas")||plain.includes("archived"))&&
        (plain.includes("mensagens nao lidas")||plain.includes("unread messages")||plain.includes("atribuidas a voce"));
      // Outra variante do WhatsApp Business exibe a caixa de entrada sem estes rótulos.
      // Conferimos elementos típicos e o título autenticado, nunca o título sozinho.
      const titleInbox=/whatsapp business/i.test(document.title)&&
        (plain.includes("arquivadas")||plain.includes("archived"))&&
        (plain.includes("grupos")||plain.includes("groups"));
      const rows=document.querySelectorAll('[role="row"],[data-testid="cell-frame-container"],[data-testid="chat-list-item"]').length;
      if((businessInbox||titleInbox) && (rows>=2||document.querySelectorAll("img").length>=4))return true;
      return (t.includes("pesquisar")&&t.includes("conversa"))||(t.includes("search")&&t.includes("chat"));
    });
  }catch{return false}
}

async function extractQr(page){
  try{
    return await page.evaluate(()=>{
      for(const el of [...document.querySelectorAll("[data-ref]")]){
        const r=el.getAttribute("data-ref");
        if(r&&r.length>20)return r;
      }
      return null;
    });
  }catch{return null}
}

async function qrElement(page){
  for(const s of ['[data-testid="qrcode"] canvas','canvas[aria-label*="QR"]','canvas[aria-label*="qr"]','canvas']){
    try{
      const el=await page.$(s);
      if(el){
        const b=await el.boundingBox();
        if(b&&b.width>120&&b.height>120)return el;
      }
    }catch{}
  }
  return null;
}

async function probeProfilePicModules(){
  const p=rt.page;
  if(!p)return;
  try{
    const info=await Promise.race([
      p.evaluate(()=>{
        const describe=(mod)=>{
          const safeOwn=x=>{try{return Object.getOwnPropertyNames(x||{}).slice(0,80)}catch{return []}};
          const fnInfo=(obj,key)=>{
            try{
              const fn=obj?.[key];
              return typeof fn==="function"
                ?{type:"function",length:fn.length,source:String(fn).slice(0,700)}
                :{type:typeof fn};
            }catch(e){return {error:String(e?.message||e)}}
          };
          return {
            type:typeof mod,
            own:safeOwn(mod),
            protoOwn:safeOwn(mod?.prototype),
            defaultType:typeof mod?.default,
            defaultOwn:safeOwn(mod?.default),
            defaultProtoOwn:safeOwn(mod?.default?.prototype),
            find:fnInfo(mod,"find"),
            get:fnInfo(mod,"get"),
            findDefault:fnInfo(mod?.default,"find"),
            getDefault:fnInfo(mod?.default,"get")
          };
        };

        const out={hasRequire:typeof window.require==="function",modules:{}};
        if(typeof window.require!=="function")return out;

        for(const name of [
          "WAWebContactProfilePicThumbBridge",
          "WAWebWidFactory",
          "WAWebFindChatAction",
          "WAWebProfilePicThumbStore",
          "WAWebProfilePicThumb",
          "WAWebProfilePicStore",
          "WAWebProfilePicThumbCollection",
          "WAWebGetProfilePicJob",
          "WAWebDBBulkPersistProfilePic",
          "WAWebSchemaProfilePicThumb"
        ]){
          try{
            const mod=window.require(name);
            out.modules[name]=describe(mod);
            if(name==="WAWebContactProfilePicThumbBridge"){
              out.modules[name].profilePicResync={
                type:typeof mod?.profilePicResync,
                length:typeof mod?.profilePicResync==="function"?mod.profilePicResync.length:null,
                source:typeof mod?.profilePicResync==="function"?String(mod.profilePicResync).slice(0,900):null
              };
              out.modules[name].requestProfilePicFromServer={
                type:typeof mod?.requestProfilePicFromServer,
                length:typeof mod?.requestProfilePicFromServer==="function"?mod.requestProfilePicFromServer.length:null,
                source:typeof mod?.requestProfilePicFromServer==="function"?String(mod.requestProfilePicFromServer).slice(0,900):null
              };
            }
          }catch(e){
            out.modules[name]={error:String(e?.message||e)};
          }
        }
        return out;
      }),
      new Promise(resolve=>setTimeout(()=>resolve({timeout:true}),5000))
    ]);
    console.log("[profile-worker-profile-shapes]",JSON.stringify(info));
  }catch(e){
    console.warn("[profile-worker-profile-shapes] falhou",String(e?.message||e));
  }
}

async function updateState(){
  if(!rt.page)return;
  try{
    if(await connected(rt.page)){
      rt.lastInboxAt=Date.now();
      // Uma sessão já conectada não deve reiniciar a janela de estabilidade
      // a cada verificação de status.
      if(rt.state==="CONECTADO"){
        rt.error=null;rt.qrData=null;return;
      }
      // O DOM pode aparecer antes da camada de comunicação interna do
      // WhatsApp Web estar pronta. Exigimos alguns segundos de estabilidade
      // antes de liberar consultas de perfil.
      if(!rt.connectedCandidateSince)rt.connectedCandidateSince=Date.now();
      if(Date.now()-rt.connectedCandidateSince<12000){
        if(rt.state!=="SINCRONIZANDO"||!rt.syncSince)rt.syncSince=Date.now();
        rt.state="SINCRONIZANDO";rt.error=null;rt.qrData=null;markLinked();return;
      }
      rt.state="CONECTADO";rt.syncSince=0;rt.connectedCandidateSince=0;rt.error=null;rt.qrData=null;markLinked();return;
    }
    rt.connectedCandidateSince=0;
    const syncing=await rt.page.evaluate(()=>{
      const t=(document.body?.innerText||"").toLowerCase();
      return t.includes("carregando suas conversas")||t.includes("loading your chats")||t.includes("suas mensagens estão sendo baixadas");
    }).catch(()=>false);
    if(syncing){
      const firstSync=rt.state!=="SINCRONIZANDO";
      if(firstSync||!rt.syncSince)rt.syncSince=Date.now();
      rt.state="SINCRONIZANDO";rt.error=null;rt.qrData=null;markLinked();
      if(firstSync)setTimeout(()=>probeProfilePicModules().catch(()=>{}),1500);
      return;
    }

    const q=await extractQr(rt.page);
    if(q){rt.qrData=q;rt.sawQr=true;rt.state="AGUARDANDO_QR";rt.error=null;return}
    if(await qrElement(rt.page)){
      // O QR do WhatsApp gira/expira periodicamente. Se não conseguimos
      // extrair o conteúdo atual, nunca reutilizamos o QR anterior em cache.
      rt.qrData=null;
      rt.sawQr=true;
      rt.state="AGUARDANDO_QR";
      rt.error=null;
      return;
    }
    // Evita oscilação por perda momentânea dos seletores da caixa de entrada.
    // QR real e telas explícitas de carregamento continuam tendo prioridade.
    if(rt.state==="CONECTADO"&&rt.lastInboxAt&&Date.now()-rt.lastInboxAt<30000){
      return;
    }
    if(rt.sawQr||hasLinked()){if(rt.state!=="SINCRONIZANDO"||!rt.syncSince)rt.syncSince=Date.now();rt.state="SINCRONIZANDO";rt.error=null;return}
    if(rt.state!=="ERRO")rt.state="CARREGANDO";
  }catch(e){rt.state="ERRO";rt.error=String(e?.message||e)}
}

async function ensureBrowser(){
  if(rt.browser&&rt.page)return;
  if(rt.launchPromise)return rt.launchPromise;

  rt.launchPromise=(async()=>{
    rt.starting=true;
    rt.state=hasLinked()?"RECONECTANDO":"INICIALIZANDO";
    rt.error=null;
    try{
      prepareWorkingProfile();
      clearLocks();

      const browser=await puppeteer.launch({
        headless:true,
        executablePath:CHROME,
        userDataDir:PROFILE,
        protocolTimeout:120000,
        args:[
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--no-first-run",
          "--no-default-browser-check",
          "--disable-blink-features=AutomationControlled",
          "--window-size=1365,900"
        ],
        defaultViewport:null
      });

      rt.browser=browser;
      const pages=await browser.pages();
      const page=pages[0]||await browser.newPage();
      rt.page=page;

      await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36");
      await page.setExtraHTTPHeaders({"accept-language":"pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7"});
      await page.evaluateOnNewDocument(()=>{
        try{Object.defineProperty(navigator,"webdriver",{get:()=>undefined})}catch{}
        try{Object.defineProperty(navigator,"platform",{get:()=>"Win32"})}catch{}
        try{Object.defineProperty(navigator,"languages",{get:()=>["pt-BR","pt","en-US","en"]})}catch{}
        try{Object.defineProperty(navigator,"hardwareConcurrency",{get:()=>8})}catch{}
      });
      console.log("[profile-worker] perfil ativo",PROFILE,"persistente",PERSIST_PROFILE);
      console.log("[profile-worker] browser preparado",await page.evaluate(()=>navigator.userAgent).catch(()=>"desconhecido"));

      page.on("requestfailed",req=>{
        const url=String(req.url()||"");
        if(/whatsapp|facebook|fbcdn|meta/i.test(url)){
          console.warn("[profile-worker-requestfailed]",req.failure()?.errorText||"falha",url.slice(0,500));
        }
      });
      page.on("response",res=>{
        const url=String(res.url()||"");
        if(res.status()>=400&&/whatsapp|facebook|fbcdn|meta/i.test(url)){
          console.warn("[profile-worker-http]",res.status(),url.slice(0,500));
        }
      });
      page.on("pageerror",err=>console.warn("[profile-worker-pageerror]",String(err?.message||err)));

      browser.on("disconnected",()=>{
        if(rt.browser===browser){
          rt.browser=null;
          rt.page=null;
          rt.apiPage=null;
          if(rt.state!=="INATIVO")rt.state="RECONECTANDO";
        }
      });

      page.on("close",()=>{
        if(rt.page===page){
          rt.page=null;
          if(rt.state!=="INATIVO")rt.state="RECONECTANDO";
        }
      });

      console.log("[profile-worker] abrindo WhatsApp Web");
      try{
        await Promise.race([
          page.goto("https://web.whatsapp.com/",{waitUntil:"domcontentloaded",timeout:45000}),
          new Promise((_,reject)=>setTimeout(()=>reject(new Error("abertura WhatsApp Web excedeu 45s")),45000))
        ]);
        console.log("[profile-worker] DOM inicial carregado",page.url());
        setTimeout(async()=>{
          try{
            const diag=await debugState();
            console.log("[profile-worker-auto-debug]",JSON.stringify(diag).slice(0,12000));
          }catch(e){
            console.warn("[profile-worker-auto-debug] falhou",String(e?.message||e));
          }
          try{
            const shot=await Promise.race([
              page.screenshot({type:"jpeg",quality:25,fullPage:false}),
              new Promise((_,reject)=>setTimeout(()=>reject(new Error("screenshot timeout")),8000))
            ]);
            if(shot){
              console.log("[profile-worker-auto-shot]",Buffer.from(shot).toString("base64"));
            }
          }catch(e){
            console.warn("[profile-worker-auto-shot] falhou",String(e?.message||e));
          }
        },8000);
      }catch(e){
        console.warn("[profile-worker] abertura parcial",String(e?.message||e),page.url());
        if(!String(page.url()||"").includes("web.whatsapp.com"))throw e;
      }

      for(let i=0;i<20;i++){
        await Promise.race([updateState(),wait(1500)]);
        if(["CONECTADO","AGUARDANDO_QR"].includes(rt.state))break;
        if(rt.state==="SINCRONIZANDO"&&hasLinked()&&i>=3){
          console.log("[profile-worker] sessão pareada; liberando busca interna durante sincronização");
          break;
        }
        await wait(500);
      }

      rt.heartbeatFailures=0;
      console.log("[profile-worker] estado",rt.state);
      // Não compactar perfil com Chromium ativo; o fechamento seguro salva a sessão.

    }catch(e){
      rt.state="ERRO";
      rt.error=String(e?.message||e);
      console.error("[profile-worker]",rt.error);
      await closeBrowser();
      throw e;
    }finally{
      rt.starting=false;
      rt.launchPromise=null;
    }
  })();

  return rt.launchPromise;
}


async function status(){
  if(!rt.browser&&!rt.starting&&hasLinked()){
    ensureBrowser().catch(()=>{});
  }

  return {
    ok:rt.state!=="ERRO",
    state:rt.state,
    ready:rt.state==="CONECTADO",
    restoring:["CARREGANDO","INICIALIZANDO","SINCRONIZANDO","RECONECTANDO"].includes(rt.state)&&hasLinked(),
    savedSession:hasLinked(),
    needsPairing:!hasLinked()||rt.state==="AGUARDANDO_QR",
    hasQr:rt.state==="AGUARDANDO_QR",
    error:rt.error,
    engine:"DEDICATED_CHROMIUM_WEB"
  };
}


async function prepare(){await ensureBrowser();await updateState();return status()}

async function qr(){
  await ensureBrowser();await updateState();
  if(rt.state==="CONECTADO")return null;

  // Sempre busca o QR atual no WhatsApp Web. Não devolve um QR antigo
  // armazenado em memória porque ele pode já ter expirado no celular.
  const q=rt.page?await extractQr(rt.page):null;
  if(q){
    rt.qrData=q;
    rt.state="AGUARDANDO_QR";
    return QRCode.toBuffer(q,{type:"png",width:360,margin:2});
  }

  rt.qrData=null;
  const el=rt.page?await qrElement(rt.page):null;
  return el?await el.screenshot({type:"png"}):null;
}

async function screenshot(){
  await ensureBrowser();
  const page=rt.page;
  if(!page)return null;
  try{await updateState()}catch{}
  if(page!==rt.page)return null;
  return page.screenshot({type:"png",fullPage:false}).catch(()=>null);
}

async function reset(){
  await closeBrowser();
  try{fs.rmSync(PROFILE,{recursive:true,force:true})}catch{}
  try{fs.rmSync(PERSIST_PROFILE,{recursive:true,force:true})}catch{}
  try{fs.rmSync(PERSIST_ARCHIVE,{force:true})}catch{}
  try{fs.rmSync(PERSIST_LINKED_MARKER,{force:true})}catch{}
  rt.state="INATIVO";rt.error=null;rt.qrData=null;rt.sawQr=false;rt.missCache.clear();rt.photoPending.clear();
  return {ok:true};
}

async function fetchProfileViaNetwork(phone){
  await ensureBrowser();
  try{await updateState()}catch{}
  if(rt.state!=="CONECTADO")return null;

  const p=rt.page;
  if(!p)return null;

  return await new Promise(async resolve=>{
    let done=false;
    const finish=(value)=>{
      if(done)return;
      done=true;
      clearTimeout(timer);
      try{p.off("response",onResponse)}catch{}
      resolve(value);
    };

    const onResponse=async res=>{
      const url=String(res.url()||"");
      if(!/^https:\/\/pps\.whatsapp\.net\//i.test(url))return;
      try{
        const type=String(res.headers()?.["content-type"]||"image/jpeg");
        if(!type.startsWith("image/"))return;
        const body=Buffer.from(await res.buffer());
        if(body.length<1000)return;
        console.log("[profile-worker] foto capturada pela rede",phone,body.length,url.slice(0,120));
        finish({body,contentType:type,at:Date.now()});
      }catch(e){
        console.warn("[profile-worker] falha ao ler foto da rede",phone,String(e?.message||e));
      }
    };

    p.on("response",onResponse);
    const timer=setTimeout(()=>finish(null),12000);

    try{
      const target="https://web.whatsapp.com/send/?phone="+encodeURIComponent(phone)+"&type=phone_number&app_absent=0";
      await Promise.race([
        p.goto(target,{waitUntil:"domcontentloaded",timeout:12000}),
        new Promise((_,reject)=>setTimeout(()=>reject(new Error("network photo navigation timeout")),12000))
      ]);
    }catch(e){
      console.warn("[profile-worker] navegacao rede da foto",phone,String(e?.message||e));
    }
  });
}

async function openChat(phone){
  await ensureBrowser();
  try{await updateState()}catch{}
  if(rt.state!=="CONECTADO"){
    console.log("[profile-worker] foto aguardando sincronizacao completa",phone,rt.state);
    return null;
  }
  const p=rt.page;
  if(!p)return null;

  try{
    const target="https://web.whatsapp.com/send/?phone="+encodeURIComponent(phone)+"&type=phone_number&app_absent=0";
    console.log("[profile-worker] abrindo contato",phone);

    await Promise.race([
      p.goto(target,{waitUntil:"domcontentloaded",timeout:18000}),
      new Promise((_,reject)=>setTimeout(()=>reject(new Error("navegacao contato timeout")),18000))
    ]);
    console.log("[profile-worker] contato carregou DOM",phone,p.url());

    for(let i=0;i<20;i++){
      const result=await p.evaluate(()=>{
        const text=(document.body?.innerText||"");
        const lower=text.toLowerCase();
        const invalid=
          lower.includes("número de telefone compartilhado por url é inválido")||
          lower.includes("phone number shared via url is invalid")||
          lower.includes("não está no whatsapp")||
          lower.includes("isn't on whatsapp");

        const allImgs=[...document.querySelectorAll("img")].map(img=>{
          const r=img.getBoundingClientRect();
          const src=img.getAttribute("src")||img.src||"";
          return {src,w:Math.round(r.width),h:Math.round(r.height),alt:img.getAttribute("alt")||"",aria:img.getAttribute("aria-label")||""};
        }).filter(x=>x.w>=20&&x.h>=20);

        const candidates=allImgs.filter(x=>/^https?:|^blob:|^data:image\//i.test(x.src));
        const headerCandidates=[...document.querySelectorAll("header img")].map(img=>{
          const r=img.getBoundingClientRect();
          return {src:img.getAttribute("src")||img.src||"",w:Math.round(r.width),h:Math.round(r.height)};
        }).filter(x=>x.w>=20&&x.h>=20&&/^https?:|^blob:|^data:image\//i.test(x.src));

        const chosen=headerCandidates[0]||candidates.find(x=>x.w>=30&&x.h>=30)||null;

        const bg=[...document.querySelectorAll("header *")].map(el=>{
          const r=el.getBoundingClientRect();
          const bg=getComputedStyle(el).backgroundImage||"";
          return {bg,w:Math.round(r.width),h:Math.round(r.height)};
        }).find(x=>x.w>=24&&x.h>=24&&x.bg&&x.bg!=="none"&&/url\(/i.test(x.bg))||null;

        return {
          invalid,
          chosen,
          bg,
          imgCount:allImgs.length,
          headerImgCount:headerCandidates.length,
          title:document.title||"",
          sample:text.replace(/\s+/g," ").slice(0,220)
        };
      }).catch(()=>null);

      if(result?.chosen?.src){
        console.log("[profile-worker] avatar IMG localizado",phone,result.title,result.chosen.w,result.chosen.h,result.headerImgCount,result.imgCount);
        return {page:p,url:result.chosen.src};
      }

      if(result?.bg?.bg){
        const m=String(result.bg.bg).match(/url\(["']?(.*?)["']?\)/i);
        if(m?.[1]){
          console.log("[profile-worker] avatar BG localizado",phone,result.bg.w,result.bg.h);
          return {page:p,url:m[1]};
        }
      }

      if(result?.invalid){
        console.log("[profile-worker] numero invalido/fora do WhatsApp",phone);
        return null;
      }

      if(i===19){
        console.log("[profile-worker] sem avatar no DOM",phone,"imgs",result?.imgCount||0,"header",result?.headerImgCount||0,"sample",result?.sample||"");
      }
      await wait(400);
    }
  }catch(e){
    console.warn("[profile-worker] falha ao abrir contato",phone,String(e?.message||e));
  }
  return null;
}
async function closeInternalApiPage(){
  const p=rt.apiPage;
  rt.apiPage=null;
  if(p&&!p.isClosed()){
    try{await p.close({runBeforeUnload:false})}catch{}
  }
}

// Runs on the same queue as photo and message lookups; never closes the main tab.
async function releaseIdleApiPage(now=Date.now()){
  if(!rt.apiPage||rt.activePhotoLookups>0||rt.starting||rt.recovering||now-rt.apiLastUsedAt<API_PAGE_IDLE_MS)return false;
  const page=rt.apiPage;
  if(!page.isClosed()){
    try{await page.close({runBeforeUnload:false})}catch{return false;}
  }
  if(rt.apiPage===page)rt.apiPage=null;
  console.log("[profile-worker-memory] aba auxiliar ociosa liberada");
  return true;
}

async function getInternalApiPage(){
  rt.apiLastUsedAt=Date.now();
  await ensureBrowser();
  if(!rt.browser)return null;
  if(rt.apiPage&&!rt.apiPage.isClosed())return rt.apiPage;

  const p=await rt.browser.newPage();
  rt.apiPage=p;
  p.on("close",()=>{if(rt.apiPage===p)rt.apiPage=null});
  await p.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36");
  await p.setExtraHTTPHeaders({"accept-language":"pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7"});
  await p.evaluateOnNewDocument(()=>{
    try{Object.defineProperty(navigator,"webdriver",{get:()=>undefined})}catch{}
    try{Object.defineProperty(navigator,"platform",{get:()=>"Win32"})}catch{}
    try{Object.defineProperty(navigator,"languages",{get:()=>["pt-BR","pt","en-US","en"]})}catch{}
  });

  try{
    await p.goto("https://web.whatsapp.com/",{waitUntil:"domcontentloaded",timeout:15000});
  }catch{}

  try{
    await p.waitForFunction(()=>typeof window.require==="function",{timeout:7000});
  }catch{}

  console.log("[profile-worker] aba API interna pronta",typeof await p.evaluate(()=>typeof window.require).catch(()=>"erro"));
  return p;
}

async function fetchProfileViaResync(phone){
  await ensureBrowser();
  const p=rt.page;
  if(!p)return null;
  const contactId=digits(phone)+"@c.us";

  try{
    const result=await Promise.race([
      p.evaluate(async contactId=>{
        try{
          if(typeof window.require!=="function")return {ok:false,stage:"no-require"};
          const WidFactory=window.require("WAWebWidFactory");
          const Bridge=window.require("WAWebContactProfilePicThumbBridge");
          if(!WidFactory?.createWid||typeof Bridge?.profilePicResync!=="function"){
            return {ok:false,stage:"module-shape"};
          }

          const wid=WidFactory.createWid(contactId);
          const rows=await Bridge.profilePicResync([{id:wid}]);
          const row=Array.isArray(rows)?rows[0]:rows;
          const url=row?.eurl||row?.previewEurl||row?.url||null;
          if(!url){
            return {ok:false,stage:"no-picture",row:row?{
              id:String(row.id||""),
              tag:row.tag||null,
              stale:row.stale,
              eurlStale:row.eurlStale
            }:null};
          }

          let data=null;
          try{
            const response=await fetch(url);
            if(response.ok){
              const blob=await response.blob();
              data=await new Promise(resolve=>{
                const fr=new FileReader();
                fr.onload=()=>resolve(typeof fr.result==="string"?fr.result:null);
                fr.onerror=()=>resolve(null);
                fr.readAsDataURL(blob);
              });
            }
          }catch{}

          return {ok:true,url,data};
        }catch(e){
          return {ok:false,stage:"exception",error:String(e?.message||e),name:String(e?.name||"")};
        }
      },contactId),
      new Promise(resolve=>setTimeout(()=>resolve({ok:false,stage:"timeout"}),10000))
    ]);

    if(!result?.ok){
      const erro=String(result?.error||"");
      console.log("[profile-worker] resync sem foto",phone,result?.stage||"desconhecido",erro,JSON.stringify(result?.row||null));
      if(/sendIq called before startComms/i.test(erro)){
        // Consulta interna indisponível não invalida o estado visual da sessão.
        // A prontidão é determinada por updateState, não por uma foto isolada.
        rt.syncSince=rt.syncSince||Date.now();
        rt.error="WhatsApp Web ainda não concluiu a comunicação interna.";
      }
      return null;
    }

    if(result.data&&String(result.data).startsWith("data:")){
      const m=String(result.data).match(/^data:([^;]+);base64,(.+)$/);
      if(m){
        const body=Buffer.from(m[2],"base64");
        if(body.length){
          console.log("[profile-worker] foto via resync",phone,body.length);
          return {body,contentType:m[1]||"image/jpeg",at:Date.now()};
        }
      }
    }

    if(result.url){
      try{
        const response=await fetch(result.url);
        if(response.ok){
          const body=Buffer.from(await response.arrayBuffer());
          if(body.length){
            console.log("[profile-worker] foto URL resync",phone,body.length);
            return {body,contentType:response.headers.get("content-type")||"image/jpeg",at:Date.now()};
          }
        }
      }catch(e){
        console.warn("[profile-worker] fetch URL resync falhou",phone,String(e?.message||e));
      }
    }
  }catch(e){
    console.warn("[profile-worker] resync falhou",phone,String(e?.message||e));
  }
  return null;
}

async function fetchProfileViaInternalApi(phone){
  const page=await getInternalApiPage();
  if(!page)return null;
  const contactId=digits(phone)+"@c.us";

  try{
    const result=await Promise.race([
      page.evaluate(async contactId=>{
        try{
          if(typeof window.require!=="function"){
            return {ok:false,stage:"no-require"};
          }

          let WidFactory,FindChat,Bridge;
          try{WidFactory=window.require("WAWebWidFactory")}catch(e){return {ok:false,stage:"wid-module",error:String(e?.message||e)}}
          try{FindChat=window.require("WAWebFindChatAction")}catch(e){return {ok:false,stage:"find-module",error:String(e?.message||e)}}
          try{Bridge=window.require("WAWebContactProfilePicThumbBridge")}catch(e){return {ok:false,stage:"bridge-module",error:String(e?.message||e)}}

          if(!WidFactory?.createWid||!FindChat?.findOrCreateLatestChat||!Bridge?.requestProfilePicFromServer){
            return {
              ok:false,
              stage:"module-shape",
              wid:!!WidFactory?.createWid,
              find:!!FindChat?.findOrCreateLatestChat,
              bridge:!!Bridge?.requestProfilePicFromServer
            };
          }

          const wid=WidFactory.createWid(contactId);
          const found=await FindChat.findOrCreateLatestChat(wid);
          const chat=found?.chat||found;
          if(!chat)return {ok:false,stage:"no-chat"};

          const pic=await Bridge.requestProfilePicFromServer(chat);
          const url=pic?.eurl||pic?.url||pic?.img||null;
          if(!url)return {ok:false,stage:"no-picture"};

          let data=null;
          try{
            const response=await fetch(url);
            if(response.ok){
              const blob=await response.blob();
              data=await new Promise(resolve=>{
                const fr=new FileReader();
                fr.onload=()=>resolve(typeof fr.result==="string"?fr.result:null);
                fr.onerror=()=>resolve(null);
                fr.readAsDataURL(blob);
              });
            }
          }catch{}

          return {ok:true,url,data};
        }catch(e){
          return {ok:false,stage:"exception",error:String(e?.message||e),name:String(e?.name||"")};
        }
      },contactId),
      new Promise(resolve=>setTimeout(()=>resolve({ok:false,stage:"timeout"}),8000))
    ]);

    if(!result?.ok){
      console.log("[profile-worker] API interna sem foto",phone,result?.stage||"desconhecido",result?.error||"");
      if(result?.stage==="timeout"||result?.stage==="exception"){
        await closeInternalApiPage();
      }
      return null;
    }

    if(result.data&&String(result.data).startsWith("data:")){
      const m=String(result.data).match(/^data:([^;]+);base64,(.+)$/);
      if(m){
        const body=Buffer.from(m[2],"base64");
        if(body.length){
          console.log("[profile-worker] foto via API interna",phone,body.length);
          return {body,contentType:m[1]||"image/jpeg",at:Date.now()};
        }
      }
    }

    if(result.url){
      try{
        const response=await fetch(result.url);
        if(response.ok){
          const body=Buffer.from(await response.arrayBuffer());
          if(body.length){
            console.log("[profile-worker] foto URL interna",phone,body.length);
            return {body,contentType:response.headers.get("content-type")||"image/jpeg",at:Date.now()};
          }
        }
      }catch{}
    }
  }catch(e){
    console.warn("[profile-worker] API interna falhou",phone,String(e?.message||e));
  }
  return null;
}

async function fetchPhotoDuringSync(waId){
  const raw=digits(waId);
  if(!raw)return null;

  rt.activePhotoLookups++;
  console.log("[profile-worker] busca direta durante sincronizacao",raw);
  try{
    const cached=findCachedPhoto(raw);
    if(cached)return cached;

    for(const phone of phoneCandidates(raw)){
      const item=await fetchProfileViaResync(phone);
      if(item)return rememberPhotoAliases(raw,phone,item);
    }
    return null;
  }finally{
    rt.activePhotoLookups=Math.max(0,rt.activePhotoLookups-1);
  }
}

async function fetchPhotoNow(waId){
  const raw=digits(waId);
  rt.activePhotoLookups++;
  console.log("[profile-worker] iniciando busca de foto",raw);
  try{
  if(!raw)return null;
  // Uma tarefa enfileirada pode iniciar após o estado ter voltado a sincronizar.
  // Não chamar os módulos internos enquanto o WhatsApp Web não estiver pronto.
  if(rt.state!=="CONECTADO")return null;

  const cached=findCachedPhoto(raw);
  if(cached)return cached;

  for(const phone of phoneCandidates(raw)){
    if(rt.state!=="CONECTADO")return null;
    if(photoMissedRecently(phone))continue;

    const resyncPhoto=await fetchProfileViaResync(phone);
    if(resyncPhoto)return rememberPhotoAliases(raw,phone,resyncPhoto);

    const networkPhoto=await fetchProfileViaNetwork(phone);
    if(networkPhoto)return rememberPhotoAliases(raw,phone,networkPhoto);

    const internal=await fetchProfileViaInternalApi(phone);
    if(internal)return rememberPhotoAliases(raw,phone,internal);

    const o=await openChat(phone);
    if(!o){
      rememberPhotoMiss(phone);
      continue;
    }

    try{
      const data=await o.page.evaluate(async url=>{
        try{
          const r=await fetch(url);
          if(!r.ok)return null;
          const b=await r.blob();
          return await new Promise(resolve=>{
            const fr=new FileReader();
            fr.onload=()=>resolve(typeof fr.result==="string"?fr.result:null);
            fr.onerror=()=>resolve(null);
            fr.readAsDataURL(b);
          });
        }catch{return null}
      },o.url).catch(()=>null);

      if(data&&data.startsWith("data:")){
        const m=data.match(/^data:([^;]+);base64,(.+)$/);
        if(m){
          const body=Buffer.from(m[2],"base64");
          if(body.length){
            console.log("[profile-worker] foto encontrada",phone,body.length);
            return rememberPhotoAliases(raw,phone,{body,contentType:m[1]||"image/jpeg",at:Date.now()});
          }
        }
      }

      const img=await o.page.$("header img");
      if(img){
        const body=Buffer.from(await img.screenshot({type:"png"}));
        if(body.length){
          console.log("[profile-worker] foto capturada",phone,body.length);
          return rememberPhotoAliases(raw,phone,{body,contentType:"image/png",at:Date.now()});
        }
      }
    }catch(e){
      console.warn("[profile-worker] falha ao extrair foto",phone,String(e?.message||e));
    }

    console.log("[profile-worker] foto nao localizada",phone);
    if(rt.state==="CONECTADO")rememberPhotoMiss(phone);
  }

  return null;
  }finally{
    rt.activePhotoLookups=Math.max(0,rt.activePhotoLookups-1);
  }
}

async function photo(waId){
  const key=digits(waId);
  rememberAttempt(key);
  if(!key)return null;

  const cached=findCachedPhoto(key);
  if(cached){
    console.log("[profile-worker] foto entregue do cache",key,cached.body.length);
    return cached;
  }

  // Durante sincronização entregamos apenas o cache. Consultar a API interna
  // cedo demais provoca "sendIq called before startComms" e pode manter a
  // sessão presa indefinidamente.
  if(rt.state!=="CONECTADO"){
    return null;
  }

  // Limitar a fila para não sobrecarregar o navegador durante a sincronização.
  if(!rt.photoPending.has(key)&&rt.photoPending.size>=12){
    return null;
  }
  if(!rt.photoPending.has(key)&&!photoMissedRecently(key)){
    const lookup=fetchPhotoNow;
    const pending=rt.photoQueue
      .catch(()=>null)
      .then(()=>rt.messageRecoveryRunning?null:lookup(key))
      .catch(e=>{
        console.warn("[profile-worker] busca de foto falhou",key,String(e?.message||e));
        return null;
      })
      .finally(()=>rt.photoPending.delete(key));

    rt.photoPending.set(key,pending);
    rt.photoQueue=pending.catch(()=>null);
  }

  // Não segura a requisição HTTP enquanto o WhatsApp Web consulta o contato.
  // O frontend tentará novamente e receberá a foto assim que o cache estiver pronto.
  return null;
}

async function recoverBrowser(reason){
  if(rt.recoveryPromise)return rt.recoveryPromise;

  rt.recoveryPromise=(async()=>{
    rt.recovering=true;
    try{
      console.warn("[profile-worker] recuperando navegador",reason||"");
      await closeBrowser();
      rt.state=hasLinked()?"RECONECTANDO":"INATIVO";
      await wait(1500);
      await ensureBrowser();
      await updateState();
      rt.heartbeatFailures=0;
      console.log("[profile-worker] recuperacao concluida",rt.state);
    }catch(e){
      rt.state="ERRO";
      rt.error=String(e?.message||e);
      console.error("[profile-worker] falha na recuperacao",rt.error);
    }finally{
      rt.recovering=false;
      rt.recoveryPromise=null;
    }
  })();

  return rt.recoveryPromise;
}

setInterval(async()=>{
  if(!hasLinked()||rt.starting||rt.recovering||rt.activePhotoLookups>0||["SINCRONIZANDO","INICIALIZANDO","CARREGANDO"].includes(rt.state))return;

  if(!rt.browser||!rt.page){
    rt.heartbeatFailures++;
  }else{
    try{
      await Promise.race([
        rt.page.evaluate(()=>document.readyState),
        new Promise((_,reject)=>setTimeout(()=>reject(new Error("heartbeat timeout")),10000))
      ]);
      rt.heartbeatFailures=0;
      try{await updateState()}catch{}
    }catch{
      rt.heartbeatFailures++;
    }
  }

  if(rt.heartbeatFailures>=3){
    await recoverBrowser("heartbeat falhou "+rt.heartbeatFailures+" vezes");
  }
},60000);


function authorizedRequest(req,url){
  const host=String(req.headers.host||"").toLowerCase();
  if(host.includes(".railway.internal")||host.startsWith("whatsapp-profile-worker:"))return true;
  if(!ACCESS_TOKEN)return true;
  return String(url.searchParams.get("token")||"")===ACCESS_TOKEN||
    String(req.headers["x-worker-token"]||"")===ACCESS_TOKEN;
}

async function debugState(){
  const page=rt.page;
  if(!page)return {state:rt.state,hasPage:false,error:rt.error};
  const dom=await Promise.race([
    page.evaluate(()=>{
      const text=(document.body?.innerText||"").replace(/\s+/g," ").slice(0,1200);
      const imgs=[...document.querySelectorAll("img")].map(img=>{
        const r=img.getBoundingClientRect();
        return {
          src:(img.getAttribute("src")||"").slice(0,240),
          w:Math.round(r.width),
          h:Math.round(r.height),
          alt:img.getAttribute("alt")||"",
          aria:img.getAttribute("aria-label")||""
        };
      }).filter(x=>x.w>=20&&x.h>=20).slice(0,40);
      return {url:location.href,title:document.title,text,imgs};
    }),
    new Promise(resolve=>setTimeout(()=>resolve({timeout:true}),5000))
  ]).catch(e=>({error:String(e?.message||e)}));
  return {state:rt.state,hasPage:true,error:rt.error,activePhotoLookups:rt.activePhotoLookups,pending:[...rt.photoPending.keys()],dom,domInboxReady:await Promise.race([connected(page),new Promise(resolve=>setTimeout(()=>resolve(false),3500))]).catch(()=>false),syncAgeSeconds:rt.syncSince?Math.floor((Date.now()-rt.syncSince)/1000):0};
}

setInterval(async()=>{
  if(!hasLinked()||rt.starting||rt.recovering||!rt.page)return;
  if(rt.state!=="SINCRONIZANDO")return;

  try{
    await Promise.race([
      updateState(),
      new Promise((_,reject)=>setTimeout(()=>reject(new Error("sync state timeout")),5000))
    ]);
  }catch{}

  if(rt.state==="CONECTADO"){
    console.log("[profile-worker] sincronizacao concluida; iniciando fotos");
    // Evitar snapshot de IndexedDB em escrita durante sincronização.
    // Não navegar por vários contatos imediatamente após estabilizar a interface.
    // O carregamento de fotos passa a ser sob demanda.
    rt.warmed=true;
    return;
  }

  // Não reiniciar uma sessão funcional em apenas 3 minutos.
  // Se o DOM responde e há caixa de conversas, deixar a sincronização prosseguir.
  // Reiniciar somente quando a interface realmente não se recupera.
  if(rt.syncSince&&Date.now()-rt.syncSince>10*60*1000){
    let responsive=false;
    try{
      responsive=await Promise.race([
        rt.page.evaluate(()=>document.readyState==="complete"||document.readyState==="interactive"),
        new Promise(resolve=>setTimeout(()=>resolve(false),4500))
      ]);
    }catch{}
    if(responsive){
      const inbox=await Promise.race([
        connected(rt.page),
        new Promise(resolve=>setTimeout(()=>resolve(false),4500))
      ]).catch(()=>false);
      if(inbox){
        rt.syncSince=Date.now();
        console.log("[profile-worker] sessão responde; evitando reinicialização durante sincronização");
        return;
      }
    }
    rt.syncSince=Date.now();
    console.warn("[profile-worker] sincronizacao sem interface pronta por 10 minutos; recuperando navegador");
    await recoverBrowser("sincronizacao sem interface pronta por 10 minutos");
  }
},5000);

setInterval(()=>{
  pruneMemoryCaches();
  rt.photoQueue=rt.photoQueue.catch(()=>null).then(()=>releaseIdleApiPage()).catch(error=>{
    console.warn("[profile-worker-memory] limpeza adiada",String(error?.message||error));
  });
},60000);

// O perfil é salvo após fechar o navegador, não a cada 45 segundos
// com IndexedDB e outros arquivos do Chromium em escrita.

setInterval(()=>{
  if(rt.starting||rt.recovering||rt.activePhotoLookups>0)return;
  try{cleanupPersistentStorage("periodic")}catch(e){console.warn("[profile-worker-storage] limpeza periodica falhou",String(e?.message||e))}
},6*60*60*1000);

async function gracefulShutdown(signal){
  console.log("[profile-worker] encerramento gracioso",signal);
  try{await closeBrowser()}catch{}
  try{persistWorkingProfile()}catch{}
  try{xvfbProcess?.kill("SIGTERM")}catch{}
  process.exit(0);
}

process.once("SIGTERM",()=>{gracefulShutdown("SIGTERM")});
process.once("SIGINT",()=>{gracefulShutdown("SIGINT")});

function send(res,statusCode,body,contentType="application/json"){
  res.writeHead(statusCode,{"content-type":contentType,"cache-control":"no-store"});
  res.end(contentType==="application/json"?JSON.stringify(body):body);
}

// Recuperação pontual: somente leitura, sem enviar mensagens ou iniciar atendimento.
async function recuperarMensagemWeb(phone,timestamp){
  if(!hasLinked())return {ok:false,reason:"SEM_SESSAO"};
  await ensureBrowser();await updateState();
  if(rt.state!=="CONECTADO"||!rt.browser)return {ok:false,reason:"SEM_SESSAO"};
  if(rt.messageRecoveryRunning)return {ok:false,reason:"OCUPADO"};
  rt.messageRecoveryRunning=true;
  const job=rt.photoQueue.catch(()=>null).then(async()=>{
    let p=null;rt.activePhotoLookups++;
    try{
      p=await getInternalApiPage();
      if(!p)return {ok:false,reason:"SEM_SESSAO"};
      await p.goto("https://web.whatsapp.com/send/?phone="+encodeURIComponent(phone)+"&type=phone_number&app_absent=0",{waitUntil:"domcontentloaded",timeout:15000});
      await p.waitForFunction(({phone,timestamp})=>{
        try{
          const phoneOf=m=>{const wid=m.from||m.id?.remote;const pn=String(wid?.server||"")==="lid"?window.require("WAWebApiContact").getPhoneNumber(wid):wid;return String(pn?.user||"");};
          const C=window.require("WAWebCollections");
          const chats=C.Chat.getModelsArray().filter(c=>phoneOf({from:c.id})===phone);
          const messages=[...C.Msg.getModelsArray(),...chats.flatMap(c=>c.msgs?.getModelsArray?.()||[])];
          return messages.some(m=>Number(m.t)===timestamp&&phoneOf(m)===phone);
        }catch{return false;}
      },{timeout:8000},{phone,timestamp}).catch(()=>null);
      const candidates=await Promise.race([p.evaluate(({phone,timestamp})=>{
        const C=window.require("WAWebCollections");
        const phoneOf=m=>{const wid=m.from||m.id?.remote;const pn=String(wid?.server||"")==="lid"?window.require("WAWebApiContact").getPhoneNumber(wid):wid;return String(pn?.user||"");};
        const chats=C.Chat.getModelsArray().filter(c=>phoneOf({from:c.id})===phone);
        const all=[...new Map([...C.Msg.getModelsArray(),...chats.flatMap(c=>c.msgs?.getModelsArray?.()||[])].map(m=>[m.id?._serialized||m.id?.id,m])).values()];
        return all.filter(m=>Number(m.t)===timestamp&&phoneOf(m)===phone).map(m=>({
          id:m.id?._serialized||m.id?.id,from:phoneOf(m),timestamp:Number(m.t),
          body:m.body,type:m.type,fromMe:Boolean(m.id?.fromMe),isStatus:Boolean(m.isStatusV3||m.isStatus)}));
      },{phone,timestamp}),new Promise((_,reject)=>setTimeout(()=>reject(new Error("MESSAGE_READ_TIMEOUT")),8000))]);
      const result=require("./recover-message.cjs").selecionarMensagemOriginal(candidates,phone,timestamp);
      console.info("[message-recovery]",JSON.stringify({ok:result.ok,reason:result.reason||null,candidates:candidates.length}));
      return result;
    }catch(error){if(error?.message==="MESSAGE_READ_TIMEOUT")await closeInternalApiPage();console.warn("[message-recovery]",JSON.stringify({ok:false,stage:"leitura",error:String(error?.message||error).slice(0,240)}));return {ok:false,reason:"INDISPONIVEL"};}
    finally{rt.activePhotoLookups--;}
  });
  rt.photoQueue=job.catch(()=>null);
  try{return await job;}finally{rt.messageRecoveryRunning=false;}
}

// Read-only snapshot of loaded, connected chats. Never open a chat or send a receipt.
async function estadoLeituraWeb(){
  if(rt.state!=="CONECTADO"||!rt.page||rt.starting||rt.recovering)return {ok:false,reason:"SEM_SESSAO"};
  try{
    const chats=await Promise.race([rt.page.evaluate(()=>{
      const C=window.require("WAWebCollections");
      if(!C?.Chat?.getModelsArray)throw Error("CHAT_STORE_UNAVAILABLE");
      return C.Chat.getModelsArray().flatMap(c=>{
        try{
          const wid=c.id;
          if(!wid||!["c.us","s.whatsapp.net","lid"].includes(String(wid.server)))return [];
          const pn=String(wid.server)==="lid"?window.require("WAWebApiContact").getPhoneNumber(wid):wid;
          const phone=String(pn?.user||"");
          const unread=c.unreadCount,lastActivity=Number(c.t);
          if(!/^\d{10,15}$/.test(phone)||!Number.isInteger(unread)||unread<0||!Number.isFinite(lastActivity)||lastActivity<=0)return [];
          return [{phone,unread,lastActivity}];
        }catch{return [];}
      });
    }),new Promise((_,reject)=>setTimeout(()=>reject(Error("READ_STATE_TIMEOUT")),5000))]);
    return {ok:true,observado_em:new Date().toISOString(),chats};
  }catch{return {ok:false,reason:"ESTADO_INDISPONIVEL"};}
}

// A exclusão é serializada com as consultas do perfil e exige confirmação assinada.
async function excluirConversaWeb(phone,confirmation){
  if(rt.state!=="CONECTADO"||!rt.page||rt.starting||rt.recovering)return {ok:false,reason:"SEM_SESSAO"};
  const secret=String(process.env.WHATSAPP_RECOVERY_TOKEN||"");
  const {chatAction,signSnapshot,verifySnapshot}=require("./delete-chat.cjs");
  const expected=confirmation?verifySnapshot(confirmation,phone,secret):null;
  const job=rt.photoQueue.catch(()=>null).then(async()=>{
    rt.activePhotoLookups++;
    try{
      if(rt.state!=="CONECTADO"||!rt.page)return {ok:false,reason:"SEM_SESSAO"};
      const result=await rt.page.evaluate(chatAction,{phone,expected});
      if(!result.ok)console.info("[chat-delete-result]",JSON.stringify({reason:result.reason,diagnostic:result.diagnostic}));
      if(result.ok&&!expected)return {ok:true,account:result.snapshot.account,confirmation:signSnapshot(result.snapshot,secret)};
      return result;
    }finally{rt.activePhotoLookups--;}
  });
  rt.photoQueue=job.catch(()=>null);
  return job;
}

const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,"http://localhost");
    if(url.pathname==="/health")return send(res,200,{ok:true,state:rt.state});
    if((url.pathname==="/chat-delete/preview"||url.pathname==="/chat-delete/confirm")&&req.method==="POST"){
      const secret=String(process.env.WHATSAPP_RECOVERY_TOKEN||""),supplied=String(req.headers["x-recovery-token"]||"");
      const crypto=require("crypto");
      if(secret.length<32||Buffer.byteLength(supplied)!==Buffer.byteLength(secret)||!crypto.timingSafeEqual(Buffer.from(secret),Buffer.from(supplied)))return send(res,401,{ok:false});
      let payload="";
      for await(const chunk of req){payload+=chunk;if(payload.length>4096)return send(res,413,{ok:false});}
      let args;try{args=JSON.parse(payload)}catch{return send(res,400,{ok:false});}
      if(!/^\d{10,15}$/.test(String(args.phone||"")))return send(res,400,{ok:false});
      const confirm=url.pathname==="/chat-delete/confirm";
      if(confirm&&(typeof args.confirmation!=="string"||!args.confirmation))return send(res,400,{ok:false});
      try{
        const result=await excluirConversaWeb(args.phone,confirm?args.confirmation:null);
        return send(res,result.ok?200:409,result);
      }catch(e){console.warn("[chat-delete]",String(e?.message||e).slice(0,160));return send(res,409,{ok:false,reason:"CONFIRMACAO_OU_CONEXAO_INVALIDA"});}
    }
    if(url.pathname==="/read-state"&&req.method==="GET"){
      const secret=String(process.env.WHATSAPP_RECOVERY_TOKEN||""),supplied=String(req.headers["x-recovery-token"]||"");
      const crypto=require("crypto");
      if(secret.length<32||supplied.length!==secret.length||!crypto.timingSafeEqual(Buffer.from(secret),Buffer.from(supplied)))return send(res,401,{ok:false});
      const result=await estadoLeituraWeb();return send(res,result.ok?200:503,result);
    }
    if(url.pathname==="/recover-message"&&req.method==="POST"){
      const secret=String(process.env.WHATSAPP_RECOVERY_TOKEN||"");
      const supplied=String(req.headers["x-recovery-token"]||"");
      const crypto=require("crypto");
      if(secret.length<32||supplied.length!==secret.length||!crypto.timingSafeEqual(Buffer.from(secret),Buffer.from(supplied)))return send(res,401,{ok:false});
      let payload="";
      for await(const chunk of req){payload+=chunk;if(payload.length>1024)return send(res,413,{ok:false});}
      let args;try{args=JSON.parse(payload)}catch{return send(res,400,{ok:false});}
      const phone=String(args.phone||""),timestamp=Number(args.timestamp);
      if(!/^\d{10,15}$/.test(phone)||!Number.isSafeInteger(timestamp)||timestamp<=0)return send(res,400,{ok:false});
      const result=await recuperarMensagemWeb(phone,timestamp);return send(res,result.ok?200:409,result);
    }
    if(!authorizedRequest(req,url))return send(res,401,{ok:false,error:"unauthorized"});
    if(url.pathname==="/storage"&&req.method==="GET"){
      if(!ACCESS_TOKEN||String(req.headers["x-worker-token"]||"")!==ACCESS_TOKEN)return send(res,401,{ok:false});
      const s=fs.statfsSync("/data"),total=s.blocks*s.bsize,free=s.bavail*s.bsize;
      return send(res,200,{volume:{total,free,used:total-free,percent:Math.round((total-free)/total*100)},folders:topLevelUsage("/data"),state:rt.state});
    }
    if(url.pathname==="/debug"&&req.method==="GET")return send(res,200,await debugState());
    if(url.pathname==="/status"&&req.method==="GET")return send(res,200,await status());
    if(url.pathname==="/prepare"&&req.method==="POST"){const x=await prepare();return send(res,x.ok?200:503,x)}
    if(url.pathname==="/reset"&&req.method==="DELETE")return send(res,200,await reset());
    if(url.pathname==="/qr"&&req.method==="GET"){const b=await qr();return b?send(res,200,b,"image/png"):send(res,404,{ok:false})}
    if(url.pathname==="/screenshot"&&req.method==="GET"){const b=await screenshot();return b?send(res,200,b,"image/png"):send(res,404,{ok:false})}
    if(url.pathname.startsWith("/photo/")&&req.method==="GET"){
      const requested=decodeURIComponent(url.pathname.slice(7));
      const p=await photo(requested);
      if(p)return send(res,200,p.body,p.contentType);
      if(rt.state!=="CONECTADO")return send(res,503,{ok:false,error:"PHOTO_SYNC_PENDING",state:rt.state});
      return send(res,404,{ok:false,error:"PHOTO_NOT_AVAILABLE_OR_PENDING"});
    }
    return send(res,404,{ok:false});
  }catch(e){console.error("[profile-worker-request]",e);return send(res,500,{ok:false,error:String(e?.message||e)})}
});

server.listen(PORT,"0.0.0.0",()=>{
  console.log("[profile-worker] listening",PORT);
  try{cleanupPersistentStorage("startup")}catch(e){console.warn("[profile-worker-storage] startup cleanup falhou",String(e?.message||e))}
  if(hasLinked()){
    setTimeout(()=>{
      ensureBrowser()
        .then(()=>updateState())
        .then(async()=>{
          console.log("[profile-worker] inicializacao automatica",rt.state);
          await probeProfilePicModules();
          // Não consultar fotos antes de a camada de comunicação estar pronta.
          if(rt.state==="SINCRONIZANDO")return;
          if(rt.state==="CONECTADO"){
            rt.warmed=true;
            return;
          }
        })
        .catch(e=>console.error("[profile-worker] inicializacao automatica falhou",String(e?.message||e)));
    },1200);
  }
});



