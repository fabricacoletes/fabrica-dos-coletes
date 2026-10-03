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

function authPath(){
  return process.env.WWEBJS_AUTH_PATH||"/data/uploads/.wwebjs_auth";
}

function sessionDir(){
  return path.join(authPath(),"session-fabrica-dos-coletes");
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
