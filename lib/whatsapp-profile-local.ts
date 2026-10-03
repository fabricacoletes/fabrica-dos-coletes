import fs from "fs";
import path from "path";

type BaileysRuntime={
  sock:any;
  state:string;
  error:string|null;
  pairingCode:string|null;
  starting:boolean;
  reconnectTimer:any;
  pairingReady:boolean;
  cache:Map<string,{url:string;at:number}>;
};

const globalRef=globalThis as any;
const CACHE_MS=6*60*60*1000;

function runtime():BaileysRuntime{
  if(!globalRef.__whatsappPhotoRuntime){
    globalRef.__whatsappPhotoRuntime={
      sock:null,
      state:"INATIVO",
      error:null,
      pairingCode:null,
      starting:false,
      reconnectTimer:null,
      pairingReady:false,
      cache:new Map()
    } satisfies BaileysRuntime;
  }
  return globalRef.__whatsappPhotoRuntime as BaileysRuntime;
}

function digits(v:string){
  return String(v??"").replace(/\D/g,"");
}

function authDir(){
  return process.env.BAILEYS_AUTH_PATH||"/data/uploads/.baileys_auth/fabrica-dos-coletes";
}

function hasSavedSession(){
  try{
    const credsPath=path.join(authDir(),"creds.json");
    if(!fs.existsSync(credsPath))return false;
    const raw=JSON.parse(fs.readFileSync(credsPath,"utf8"));
    return raw?.registered===true;
  }catch{
    return false;
  }
}

function phoneCandidates(waId:string){
  const d=digits(waId);
  if(!d)return [] as string[];
  const out=[d];

  if(d.startsWith("55")&&d.length===12){
    out.push(d.slice(0,4)+"9"+d.slice(4));
  }
  if(d.startsWith("55")&&d.length===13&&d.charAt(4)==="9"){
    out.push(d.slice(0,4)+d.slice(5));
  }

  return [...new Set(out)];
}

async function loadBaileys(){
  const mod:any=await import("@whiskeysockets/baileys");
  const pinoMod:any=await import("pino");
  return {
    makeWASocket:mod.default,
    useMultiFileAuthState:mod.useMultiFileAuthState,
    makeCacheableSignalKeyStore:mod.makeCacheableSignalKeyStore,
    fetchLatestBaileysVersion:mod.fetchLatestBaileysVersion,
    Browsers:mod.Browsers,
    DisconnectReason:mod.DisconnectReason,
    delay:mod.delay,
    pino:pinoMod.default
  };
}

async function closeSocket(){
  const rt=runtime();
  if(rt.reconnectTimer){
    clearTimeout(rt.reconnectTimer);
    rt.reconnectTimer=null;
  }
  const sock=rt.sock;
  rt.sock=null;
  if(sock){
    try{sock.end?.(undefined)}catch{}
  }
}

async function startSocket(){
  const rt=runtime();
  if(rt.sock||rt.starting)return rt;

  rt.starting=true;
  rt.state="INICIALIZANDO";
  rt.error=null;
  rt.pairingReady=false;

  try{
    fs.mkdirSync(authDir(),{recursive:true});
    const {makeWASocket,useMultiFileAuthState,makeCacheableSignalKeyStore,fetchLatestBaileysVersion,Browsers,DisconnectReason,pino}=await loadBaileys();
    const {state,saveCreds}=await useMultiFileAuthState(authDir());
    const {version}=await fetchLatestBaileysVersion();
    const logger=pino({level:"silent"});

    const sock=makeWASocket({
      auth:{
        creds:state.creds,
        keys:makeCacheableSignalKeyStore(state.keys,logger)
      },
      version,
      logger,
      browser:Browsers.windows("Desktop"),
      markOnlineOnConnect:false,
      syncFullHistory:false,
      generateHighQualityLinkPreview:false,
      connectTimeoutMs:60000,
      defaultQueryTimeoutMs:30000,
      keepAliveIntervalMs:25000
    });

    rt.sock=sock;

    sock.ev.on("creds.update",saveCreds);

    sock.ev.on("connection.update",(update:any)=>{
      const connection=update?.connection;
      const qr=update?.qr;

      if(connection==="connecting"||qr){
        rt.pairingReady=true;
        if(rt.state!=="AGUARDANDO_PAREAMENTO")rt.state="INICIALIZANDO";
        console.log("[whatsapp-photo] transporte pronto para pareamento");
      }

      if(connection==="open"){
        rt.pairingReady=false;
        rt.state="CONECTADO";
        rt.error=null;
        rt.pairingCode=null;
        console.log("[whatsapp-photo] Baileys conectado");
      }

      if(connection==="close"){
        rt.pairingReady=false;
        const statusCode=update?.lastDisconnect?.error?.output?.statusCode
          ?? update?.lastDisconnect?.error?.statusCode
          ?? null;
        const loggedOut=statusCode===DisconnectReason.loggedOut;
        const registered=Boolean(sock?.authState?.creds?.registered);

        // Durante um pareamento novo, o Baileys pode fechar/reabrir o transporte
        // antes de as credenciais estarem registradas. Não descartamos o socket
        // enquanto o código de pareamento está sendo solicitado.
        if(!registered && ["INICIALIZANDO","AGUARDANDO_PAREAMENTO"].includes(rt.state)){
          console.log("[whatsapp-photo] transporte fechou durante pareamento; mantendo contexto",statusCode);
          return;
        }

        rt.sock=null;
        if(loggedOut){
          rt.state="DESCONECTADO";
          rt.error="A sessão foi desconectada pelo What's App.";
          console.warn("[whatsapp-photo] sessão encerrada pelo What's App",statusCode);
          return;
        }

        rt.state=hasSavedSession()?"RECONECTANDO":"DESCONECTADO";
        console.warn("[whatsapp-photo] conexão fechada, tentando restaurar",statusCode);

        if(hasSavedSession()&&!rt.reconnectTimer){
          rt.reconnectTimer=setTimeout(async()=>{
            rt.reconnectTimer=null;
            try{await startSocket()}catch{}
          },3000);
        }
      }
    });

    rt.state=state?.creds?.registered?"RECONECTANDO":"INICIALIZANDO";
  }catch(error:any){
    rt.state="ERRO";
    rt.error=String(error?.message??error);
    rt.sock=null;
    console.error("[whatsapp-photo] erro ao iniciar Baileys",rt.error);
  }finally{
    rt.starting=false;
  }

  return rt;
}

export async function getWhatsappProfileStatus(){
  const rt=runtime();

  if(!rt.sock&&!rt.starting&&hasSavedSession()){
    await startSocket();
  }

  return {
    ok:rt.state!=="ERRO",
    state:rt.state,
    ready:rt.state==="CONECTADO",
    restoring:["INICIALIZANDO","RECONECTANDO"].includes(rt.state)&&hasSavedSession(),
    savedSession:hasSavedSession(),
    needsPairing:!hasSavedSession()||["DESCONECTADO","ERRO"].includes(rt.state),
    expired:rt.state==="DESCONECTADO",
    hasQr:false,
    pairingCode:rt.pairingCode,
    error:rt.error,
    engine:"BAILEYS"
  };
}

export async function requestWhatsappPairingCode(phoneNumber:string){
  const numero=digits(phoneNumber);
  if(!numero||numero.length<10){
    throw new Error("Informe o número completo com DDI e DDD.");
  }

  const rt=runtime();

  if(rt.state==="CONECTADO"&&rt.sock){
    return {code:null,ready:true};
  }

  if(!hasSavedSession()){
    await closeSocket();
    try{fs.rmSync(authDir(),{recursive:true,force:true})}catch{}
  }

  if(!rt.sock){
    await startSocket();
  }

  if(!rt.sock){
    throw new Error(rt.error||"Não foi possível iniciar a conexão com o What's App.");
  }

  try{
    if(rt.state==="CONECTADO"){
      return {code:null,ready:true};
    }

    const sock=rt.sock;
    if(!sock||typeof sock.requestPairingCode!=="function"){
      throw new Error("O mecanismo de pareamento ainda não está disponível.");
    }

    // No Baileys 6.x, requestPairingCode precisa aguardar o transporte entrar
    // em "connecting" (ou receber QR). Chamá-lo cedo demais resulta em
    // "Connection Closed".
    const startedAt=Date.now();
    while(!rt.pairingReady && Date.now()-startedAt<15000){
      if(rt.state==="CONECTADO")return {code:null,ready:true};
      if(rt.sock!==sock)throw new Error("A conexão foi reiniciada antes do pareamento.");
      await new Promise(resolve=>setTimeout(resolve,150));
    }

    if(!rt.pairingReady){
      throw new Error("A conexão com o What's App não ficou pronta para gerar o código.");
    }

    await new Promise(resolve=>setTimeout(resolve,800));
    const code=await sock.requestPairingCode(numero);
    rt.pairingCode=String(code||"").trim()||null;
    rt.state="AGUARDANDO_PAREAMENTO";
    rt.error=null;
    console.log("[whatsapp-photo] código de pareamento gerado");
    return {code:rt.pairingCode,ready:false};
  }catch(error:any){
    const raw=String(error?.message??error);
    rt.state="ERRO";
    rt.error=raw;
    console.error("[whatsapp-photo] falha no pareamento",raw);
    throw new Error(raw.includes("429")
      ?"O What's App limitou temporariamente novas tentativas. Aguarde alguns minutos e tente novamente."
      :"Não foi possível gerar o código de pareamento: "+raw);
  }
}

export async function resetWhatsappProfileSession(){
  const rt=runtime();
  await closeSocket();

  try{
    fs.rmSync(authDir(),{recursive:true,force:true});
  }catch{}

  rt.state="INATIVO";
  rt.error=null;
  rt.pairingCode=null;
  rt.pairingReady=false;
  rt.cache.clear();
  console.log("[whatsapp-photo] sessão Baileys removida");
  return {ok:true};
}

export async function getWhatsappProfileQr(){
  return null;
}

async function resolveJid(sock:any,waId:string){
  for(const phone of phoneCandidates(waId)){
    try{
      const found=await sock.onWhatsApp(phone);
      const jid=found?.[0]?.jid;
      if(jid)return jid;
    }catch{}

    const fallback=phone+"@s.whatsapp.net";
    try{
      const url=await sock.profilePictureUrl(fallback,"preview");
      if(url)return fallback;
    }catch{}
  }
  return null;
}

export async function getWhatsappProfilePhoto(waId:string){
  const rt=runtime();
  if(!rt.sock||rt.state!=="CONECTADO"){
    if(hasSavedSession())await startSocket();
  }
  if(!rt.sock||rt.state!=="CONECTADO")return null;

  const jid=await resolveJid(rt.sock,waId);
  if(!jid){
    console.info("[whatsapp-photo] contato não localizado",digits(waId));
    return null;
  }

  const cached=rt.cache.get(jid);
  let url=cached&&Date.now()-cached.at<CACHE_MS?cached.url:null;

  if(!url){
    try{
      url=await rt.sock.profilePictureUrl(jid,"image");
      if(!url)url=await rt.sock.profilePictureUrl(jid,"preview");
      if(url)rt.cache.set(jid,{url,at:Date.now()});
    }catch(error:any){
      console.info("[whatsapp-photo] foto indisponível",jid,String(error?.message??error));
      return null;
    }
  }

  if(!url)return null;

  try{
    const remote=await fetch(url,{cache:"no-store"});
    if(!remote.ok){
      rt.cache.delete(jid);
      return null;
    }
    return {
      contentType:remote.headers.get("content-type")||"image/jpeg",
      body:Buffer.from(await remote.arrayBuffer())
    };
  }catch{
    rt.cache.delete(jid);
    return null;
  }
}
