const { Client, LocalAuth } = require("whatsapp-web.js");
const QRCode = require("qrcode");

type ProfileRuntime = {
  client:any;
  state:string;
  qr:string|null;
  error:string|null;
  pairingCode:string|null;
  initializing:boolean;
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

export async function ensureWhatsappProfileClient(){
  const rt=runtime();
  if(rt.client||rt.initializing)return rt;
  rt.initializing=true;
  rt.state="INICIALIZANDO";
  rt.error=null;

  try{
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
    client.initialize().catch((error:any)=>{
      rt.state="ERRO";
      rt.error=String(error?.message??error);
      rt.client=null;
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

  for(let i=0;i<20&&!rt.client;i++){
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  if(!rt.client)throw new Error("O serviço do WhatsApp ainda está inicializando.");

  try{
    const code=await rt.client.requestPairingCode(numero);
    rt.pairingCode=String(code||"").trim()||null;
    rt.state="AGUARDANDO_PAREAMENTO";
    rt.error=null;
    return {code:rt.pairingCode,ready:false};
  }catch(error:any){
    rt.error=String(error?.message??error);
    throw error;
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
