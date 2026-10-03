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

function contactId(waId:string){
  const d=digits(waId);
  return d?d+"@c.us":"";
}

function clearChromiumLocks(){
  const dataPath=process.env.WWEBJS_AUTH_PATH||"/data/uploads/.wwebjs_auth";
  const sessionDir=path.join(dataPath,"session-fabrica-dos-coletes");
  for(const name of ["SingletonLock","SingletonSocket","SingletonCookie"]){
    try{
      fs.rmSync(path.join(sessionDir,name),{force:true,recursive:true});
    }catch{}
  }
}

export async function ensureWhatsappProfileClient(){
  const rt=runtime();
  if(rt.client||rt.initializing)return rt;
  rt.initializing=true;
  rt.state="INICIALIZANDO";
  rt.error=null;

  try{
    clearChromiumLocks();
    const client=new Client({
      authStrategy:new LocalAuth({
        clientId:"fabrica-dos-coletes",
        dataPath:process.env.WWEBJS_AUTH_PATH||"/data/uploads/.wwebjs_auth"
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
      }
    });

    client.on("qr",(qr:string)=>{
      rt.qr=qr;
      rt.state="AGUARDANDO_QR";
      rt.error=null;
    });

    client.on("authenticated",()=>{
      rt.state="AUTENTICADO";
      rt.pairingCode=null;
      rt.error=null;
    });

    client.on("ready",()=>{
      rt.state="CONECTADO";
      rt.qr=null;
      rt.pairingCode=null;
      rt.error=null;
    });

    client.on("auth_failure",(msg:any)=>{
      rt.state="ERRO_AUTENTICACAO";
      rt.error=String(msg||"Falha de autenticação");
    });

    client.on("disconnected",(reason:any)=>{
      rt.state="DESCONECTADO";
      rt.qr=null;
      rt.error=String(reason||"");
    });

    rt.client=client;
    rt.initPromise=client.initialize()
      .then(()=>undefined)
      .catch((error:any)=>{
        rt.state="ERRO";
        rt.error=String(error?.message??error);
        rt.client=null;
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

export async function getWhatsappProfileStatus(){
  const rt=await ensureWhatsappProfileClient();
  return {
    ok:rt.state!=="ERRO",
    state:rt.state,
    ready:rt.state==="CONECTADO",
    hasQr:Boolean(rt.qr),
    pairingCode:rt.pairingCode,
    error:rt.error
  };
}


export async function requestWhatsappPairingCode(phoneNumber:string){
  const rt=await ensureWhatsappProfileClient();
  const numero=digits(phoneNumber);
  if(!numero||numero.length<10)throw new Error("Informe o número completo com DDI e DDD.");
  if(rt.state==="CONECTADO")return {code:null,ready:true};

  for(let i=0;i<120;i++){
    if(rt.state==="ERRO"||rt.state==="ERRO_AUTENTICACAO"){
      throw new Error(rt.error||"Não foi possível inicializar o What's App Web.");
    }
    if(rt.client?.pupPage && !rt.client.pupPage.isClosed?.())break;
    await new Promise(resolve=>setTimeout(resolve,250));
  }

  if(!rt.client?.pupPage || rt.client.pupPage.isClosed?.()){
    throw new Error("O What's App Web ainda não terminou de inicializar. Aguarde alguns segundos e tente novamente.");
  }

  // Garante que a página já carregou o runtime básico do What's App antes do pareamento.
  let pageReady=false;
  for(let i=0;i<80;i++){
    try{
      pageReady=await rt.client.pupPage.evaluate(()=>Boolean((window as any).Debug?.VERSION));
    }catch{
      pageReady=false;
    }
    if(pageReady)break;
    await new Promise(resolve=>setTimeout(resolve,250));
  }

  if(!pageReady){
    throw new Error("O What's App Web ainda está carregando. Aguarde alguns segundos e tente novamente.");
  }

  try{
    const code=await rt.client.requestPairingCode(numero);
    rt.pairingCode=String(code||"").trim()||null;
    rt.state="AGUARDANDO_PAREAMENTO";
    rt.error=null;
    return {code:rt.pairingCode,ready:false};
  }catch(error:any){
    const raw=String(error?.message??error);
    let friendly=raw;
    if(raw.includes("reading 'evaluate'")||raw.includes('reading "evaluate"')){
      friendly="O What's App Web ainda não terminou de carregar. Aguarde alguns segundos e tente novamente.";
    }else if(raw.toLowerCase().includes("rate-overlimit")||raw.includes("429")){
      friendly="O What's App limitou temporariamente novas tentativas de pareamento. Aguarde alguns minutos antes de gerar outro código.";
    }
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
  if(rt.state!=="CONECTADO"||!rt.client)return null;

  const id=contactId(waId);
  if(!id)return null;

  const cached=rt.cache.get(id);
  let url=cached&&Date.now()-cached.at<CACHE_MS?cached.url:null;

  if(!url){
    try{
      url=await rt.client.getProfilePicUrl(id);
      if(url)rt.cache.set(id,{url,at:Date.now()});
    }catch{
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
