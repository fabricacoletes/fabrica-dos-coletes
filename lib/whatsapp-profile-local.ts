import fs from "fs";
import path from "path";

const { Client, LocalAuth } = require("whatsapp-web.js");
const QRCode = require("qrcode");

type ProfileRuntime = {
  client:any;
  state:string;
  qr:string|null;
  error:string|null;
  pairingCode:string|null;
  initializing:boolean;
  initPromise:Promise<void>|null;
  cache:Map<string,{url:string;at:number}>;
};

const globalRef=globalThis as any;
const CACHE_MS=6*60*60*1000;

function runtime():ProfileRuntime{
  if(!globalRef.__whatsappProfileRuntime){
    globalRef.__whatsappProfileRuntime={
      client:null,
      state:"INATIVO",
      qr:null,
      error:null,
      pairingCode:null,
      initializing:false,
      initPromise:null,
      cache:new Map()
    } satisfies ProfileRuntime;
  }
  return globalRef.__whatsappProfileRuntime as ProfileRuntime;
}

function digits(v:string){
  return String(v??"").replace(/\D/g,"");
}

function phoneCandidates(waId:string){
  const d=digits(waId);
  if(!d)return [] as string[];
  const out=[d];

  // A Cloud API pode entregar alguns números móveis brasileiros sem o nono
  // dígito, enquanto o WhatsApp Web usa o identificador completo.
  if(d.startsWith("55")&&d.length===12){
    out.push(d.slice(0,4)+"9"+d.slice(4));
  }

  // Também tentamos o inverso para cadastros antigos já gravados com o 9.
  if(d.startsWith("55")&&d.length===13&&d.charAt(4)==="9"){
    out.push(d.slice(0,4)+d.slice(5));
  }

  return [...new Set(out)];
}

async function resolveContactId(client:any,waId:string){
  for(const phone of phoneCandidates(waId)){
    try{
      const numberId=await client.getNumberId(phone);
      const serialized=numberId?._serialized||numberId?.id?._serialized||null;
      if(serialized)return serialized;
    }catch{}
  }

  // Fallback compatível com versões antigas do whatsapp-web.js.
  const first=phoneCandidates(waId)[0];
  return first?first+"@c.us":"";
}

function authPath(){
  return process.env.WWEBJS_AUTH_PATH||"/data/uploads/.wwebjs_auth";
}

function sessionDir(){
  return path.join(authPath(),"session-fabrica-dos-coletes");
}

function hasSavedSession(){
  try{
    return fs.existsSync(sessionDir()) && fs.readdirSync(sessionDir()).length>0;
  }catch{
    return false;
  }
}

function clearChromiumLocks(){
  for(const name of ["SingletonLock","SingletonSocket","SingletonCookie"]){
    try{fs.rmSync(path.join(sessionDir(),name),{force:true,recursive:true})}catch{}
  }
}

async function destroyCurrentClient(){
  const rt=runtime();
  const client=rt.client;
  rt.client=null;
  rt.initPromise=null;
  rt.initializing=false;
  if(client){
    try{await client.destroy()}catch{}
  }
  clearChromiumLocks();
}

function buildClient(pairPhone?:string){
  const rt=runtime();
  const options:any={
    authStrategy:new LocalAuth({
      clientId:"fabrica-dos-coletes",
      dataPath:authPath()
    }),
    puppeteer:{
      headless:true,
      executablePath:process.env.CHROME_PATH||"/usr/bin/chromium",
      args:[
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--no-first-run",
        "--no-zygote"
      ]
    },
    authTimeoutMs:60000,
    takeoverOnConflict:true,
    takeoverTimeoutMs:0
  };

  if(pairPhone){
    options.pairWithPhoneNumber={
      phoneNumber:pairPhone,
      showNotification:true,
      intervalMs:180000
    };
  }

  const client=new Client(options);

  client.on("qr",(qr:string)=>{
    rt.qr=qr;
    rt.state="AGUARDANDO_QR";
    rt.error=null;
    console.log("[whatsapp-profile] QR recebido");
  });

  client.on("code",(code:string)=>{
    rt.pairingCode=String(code||"").trim()||null;
    rt.state="AGUARDANDO_PAREAMENTO";
    rt.error=null;
    console.log("[whatsapp-profile] código de pareamento recebido");
  });

  client.on("authenticated",()=>{
    rt.state="AUTENTICADO";
    rt.qr=null;
    rt.pairingCode=null;
    rt.error=null;
    console.log("[whatsapp-profile] autenticado");
  });

  client.on("ready",()=>{
    rt.state="CONECTADO";
    rt.qr=null;
    rt.pairingCode=null;
    rt.error=null;
    console.log("[whatsapp-profile] conectado");
  });

  client.on("auth_failure",(msg:any)=>{
    rt.state="ERRO_AUTENTICACAO";
    rt.error=String(msg||"Falha de autenticação");
    console.error("[whatsapp-profile] falha de autenticação",rt.error);
  });

  client.on("disconnected",(reason:any)=>{
    rt.state="DESCONECTADO";
    rt.qr=null;
    rt.pairingCode=null;
    rt.error=String(reason||"");
    console.warn("[whatsapp-profile] desconectado",reason);
  });

  return client;
}

export async function ensureWhatsappProfileClient(){
  const rt=runtime();
  if(rt.client||rt.initializing)return rt;

  rt.initializing=true;
  rt.state="INICIALIZANDO";
  rt.error=null;

  try{
    clearChromiumLocks();
    const client=buildClient();
    rt.client=client;
    rt.initPromise=client.initialize()
      .then(()=>undefined)
      .catch((error:any)=>{
        rt.state="ERRO";
        rt.error=String(error?.message??error);
        rt.client=null;
        console.error("[whatsapp-profile] inicialização",error);
        throw error;
      });
  }catch(error:any){
    rt.state="ERRO";
    rt.error=String(error?.message??error);
    rt.client=null;
  }finally{
    rt.initializing=false;
  }

  return rt;
}

async function refreshConnectionState(rt:ProfileRuntime){
  if(!rt.client)return;
  try{
    const current=await rt.client.getState();
    if(current==="CONNECTED"){
      if(rt.state!=="CONECTADO")console.log("[whatsapp-profile] conexão confirmada por getState()");
      rt.state="CONECTADO";
      rt.qr=null;
      rt.pairingCode=null;
      rt.error=null;
      return;
    }
    if(current&&rt.state==="CONECTADO"){
      rt.state=String(current);
    }
  }catch{
    // Durante a inicialização getState pode não estar disponível ainda.
  }
}

export async function getWhatsappProfileStatus(){
  let rt=runtime();
  const sessionBefore=hasSavedSession();

  // Sem sessão real salva, o endpoint de status não deve iniciar o Chromium.
  // O navegador só será iniciado quando o usuário solicitar um novo pareamento.
  if(!rt.client && !rt.initializing && !sessionBefore){
    return {
      ok:true,
      state:"INATIVO",
      ready:false,
      restoring:false,
      savedSession:false,
      needsPairing:true,
      hasQr:false,
      pairingCode:null,
      error:null
    };
  }

  if(!rt.client && !rt.initializing && sessionBefore){
    rt=await ensureWhatsappProfileClient();
  }

  await refreshConnectionState(rt);

  const savedSession=hasSavedSession();
  const pairingState=["AGUARDANDO_QR","AGUARDANDO_PAREAMENTO","INICIALIZANDO_PAREAMENTO"].includes(rt.state);
  const expiredState=["DESCONECTADO","ERRO_PAREAMENTO","ERRO_AUTENTICACAO"].includes(rt.state);
  const needsPairing=!savedSession || pairingState || expiredState || Boolean(rt.qr);
  const restoring=
    savedSession &&
    !needsPairing &&
    ["INICIALIZANDO","AUTENTICADO"].includes(rt.state);

  return {
    ok:!["ERRO","ERRO_PAREAMENTO","ERRO_AUTENTICACAO"].includes(rt.state),
    state:rt.state,
    ready:rt.state==="CONECTADO",
    restoring,
    savedSession,
    needsPairing,
    expired:expiredState || rt.state==="AGUARDANDO_QR",
    hasQr:Boolean(rt.qr),
    pairingCode:rt.pairingCode,
    error:rt.error
  };
}

export async function resetWhatsappProfileSession(){
  const rt=runtime();
  await destroyCurrentClient();

  try{
    fs.rmSync(sessionDir(),{recursive:true,force:true});
  }catch{}

  rt.state="INATIVO";
  rt.qr=null;
  rt.pairingCode=null;
  rt.error=null;
  rt.cache.clear();
  rt.client=null;
  rt.initPromise=null;
  rt.initializing=false;

  console.log("[whatsapp-profile] sessão local removida");
  return {ok:true};
}

export async function requestWhatsappPairingCode(phoneNumber:string){
  const numero=digits(phoneNumber);
  if(!numero||numero.length<10){
    throw new Error("Informe o número completo com DDI e DDD.");
  }

  const rt=runtime();
  if(rt.state==="CONECTADO"){
    return {code:null,ready:true};
  }

  // Reinicia o cliente diretamente no modo de pareamento por telefone.
  // Esse é o fluxo nativo do whatsapp-web.js e evita chamar requestPairingCode
  // antes de o Chromium/WhatsApp Web terminarem de injetar os módulos internos.
  await destroyCurrentClient();

  rt.state="INICIALIZANDO_PAREAMENTO";
  rt.error=null;
  rt.pairingCode=null;
  rt.qr=null;
  rt.initializing=true;

  clearChromiumLocks();
  const client=buildClient(numero);
  rt.client=client;

  const codePromise=new Promise<string>((resolve,reject)=>{
    let finished=false;

    const cleanup=()=>{
      clearTimeout(timer);
      client.off("code",onCode);
      client.off("auth_failure",onFailure);
    };

    const onCode=(code:string)=>{
      if(finished)return;
      finished=true;
      cleanup();
      resolve(String(code));
    };

    const onFailure=(msg:any)=>{
      if(finished)return;
      finished=true;
      cleanup();
      reject(new Error(String(msg||"Falha de autenticação.")));
    };

    const timer=setTimeout(()=>{
      if(finished)return;
      finished=true;
      cleanup();
      reject(new Error("O What's App demorou para gerar o código. Aguarde alguns segundos e tente novamente."));
    },45000);

    client.on("code",onCode);
    client.on("auth_failure",onFailure);
  });

  rt.initPromise=client.initialize()
    .then(()=>undefined)
    .catch((error:any)=>{
      rt.state="ERRO";
      rt.error=String(error?.message??error);
      console.error("[whatsapp-profile] pareamento initialize",error);
      throw error;
    })
    .finally(()=>{
      rt.initializing=false;
    });

  try{
    const code=await codePromise;
    rt.pairingCode=code;
    rt.state="AGUARDANDO_PAREAMENTO";

    // O celular pode concluir o vínculo antes de o evento "ready" chegar.
    // Fazemos uma confirmação ativa por alguns instantes para refletir o estado real.
    void (async()=>{
      for(let i=0;i<60;i++){
        await new Promise(resolve=>setTimeout(resolve,1000));
        await refreshConnectionState(rt);
        if(rt.state==="CONECTADO")break;
      }
    })();

    return {code,ready:false};
  }catch(error:any){
    let friendly=String(error?.message??error);
    if(friendly.includes("profile appears to be in use")){
      friendly="A sessão do navegador ficou bloqueada. O serviço foi reiniciado; tente gerar o código novamente em alguns segundos.";
    }else if(friendly.includes("reading 'evaluate'")||friendly.includes('reading "evaluate"')){
      friendly="O What's App Web ainda não terminou de carregar. Aguarde alguns segundos e tente novamente.";
    }
    rt.state="ERRO_PAREAMENTO";
    rt.error=friendly;
    throw new Error(friendly);
  }
}

export async function getWhatsappProfileQr(){
  const rt=await ensureWhatsappProfileClient();
  if(!rt.qr)return null;
  return QRCode.toBuffer(rt.qr,{type:"png",width:360,margin:2});
}

export async function getWhatsappProfilePhoto(waId:string){
  const rt=await ensureWhatsappProfileClient();
  await refreshConnectionState(rt);
  if(rt.state!=="CONECTADO"||!rt.client)return null;

  const id=await resolveContactId(rt.client,waId);
  if(!id){
    console.warn("[whatsapp-profile] contato não resolvido para foto",digits(waId));
    return null;
  }

  const cached=rt.cache.get(id);
  let url=cached&&Date.now()-cached.at<CACHE_MS?cached.url:null;

  if(!url){
    try{
      url=await rt.client.getProfilePicUrl(id);
      if(url)rt.cache.set(id,{url,at:Date.now()});
      else console.info("[whatsapp-profile] contato sem foto pública",id);
    }catch(error:any){
      console.warn("[whatsapp-profile] falha ao consultar foto",id,String(error?.message??error));
      return null;
    }
  }
  if(!url)return null;

  try{
    const remote=await fetch(url);
    if(!remote.ok){
      rt.cache.delete(id);
      return null;
    }
    return {
      contentType:remote.headers.get("content-type")||"image/jpeg",
      body:Buffer.from(await remote.arrayBuffer())
    };
  }catch{
    rt.cache.delete(id);
    return null;
  }
}
