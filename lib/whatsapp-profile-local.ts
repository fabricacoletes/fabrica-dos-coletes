import fs from "fs";
import path from "path";
import puppeteer from "puppeteer-core";
const QRCode:any = require("qrcode");

type Runtime={
  browser:any;
  page:any;
  state:string;
  error:string|null;
  qrData:string|null;
  sawQr:boolean;
  starting:boolean;
  cache:Map<string,{body:Buffer;contentType:string;at:number}>;
};

const globalRef=globalThis as any;
const CACHE_MS=6*60*60*1000;

function remoteBase(){
  return String(process.env.WHATSAPP_PROFILE_SERVICE_URL||"").replace(/\/$/,"");
}

async function remoteJson(pathname:string,init?:RequestInit){
  const base=remoteBase();
  if(!base)return null;
  const r=await fetch(base+pathname,{...init,cache:"no-store"});
  const data=await r.json().catch(()=>({ok:false,error:"Resposta inválida do serviço de fotos."}));
  if(!r.ok)throw new Error(data?.error||data?.erro||"Falha no serviço de fotos do What's App.");
  return data;
}

async function remoteBuffer(pathname:string){
  const base=remoteBase();
  if(!base)return null;
  let r:Response;
  try{
    r=await fetch(base+pathname,{cache:"no-store",signal:AbortSignal.timeout(4500)});
  }catch{
    return null;
  }
  // O worker usa 503 durante sincronização; a UI tentará novamente sem erro fatal.
  if(r.status===404||r.status===503)return null;
  if(!r.ok)return null;
  return {
    body:Buffer.from(await r.arrayBuffer()),
    contentType:r.headers.get("content-type")||"application/octet-stream"
  };
}


export async function getWhatsappProfileDebug(){
  if(!remoteBase())return null;
  try{
    return await remoteJson("/debug");
  }catch(error:any){
    return {ok:false,error:String(error?.message??error)};
  }
}

function runtime():Runtime{
  if(!globalRef.__whatsappWebProfileRuntime){
    globalRef.__whatsappWebProfileRuntime={
      browser:null,
      page:null,
      state:"INATIVO",
      error:null,
      qrData:null,
      sawQr:false,
      starting:false,
      cache:new Map()
    } satisfies Runtime;
  }
  return globalRef.__whatsappWebProfileRuntime as Runtime;
}

function profileDir(){
  return process.env.WHATSAPP_WEB_PROFILE_PATH||"/data/uploads/.waweb_profile";
}

function chromePath(){
  return process.env.CHROME_PATH||"/usr/bin/chromium";
}

function linkedMarker(){
  return path.join(profileDir(),".fabrica-linked");
}

function hasLinkedSession(){
  try{return fs.existsSync(linkedMarker())}catch{return false}
}

function markLinked(){
  try{
    fs.mkdirSync(profileDir(),{recursive:true});
    fs.writeFileSync(linkedMarker(),new Date().toISOString(),"utf8");
  }catch{}
}

function digits(v:string){
  return String(v??"").replace(/\D/g,"");
}

function clearLocks(){
  for(const name of ["SingletonLock","SingletonSocket","SingletonCookie"]){
    try{fs.rmSync(path.join(profileDir(),name),{force:true,recursive:true})}catch{}
  }
}

async function closeBrowser(){
  const rt=runtime();
  const browser=rt.browser;
  rt.browser=null;
  rt.page=null;
  if(browser){
    try{await browser.close()}catch{}
  }
  clearLocks();
}

async function wait(ms:number){
  await new Promise(resolve=>setTimeout(resolve,ms));
}

async function isConnected(page:any){
  try{
    return await page.evaluate(()=>{
      const selectors=[
        '[data-testid="chat-list"]',
        '[data-testid="chat-list-search"]',
        '[data-testid="chat-list-search-container"]',
        '[aria-label="Chat list"]',
        '[aria-label="Lista de conversas"]',
        '[aria-label="Lista de chats"]',
        'div[role="grid"][aria-label]',
        '#side',
        '[data-icon="new-chat-outline"]',
        '[data-icon="new-chat"]',
        'button[aria-label*="Nova conversa"]',
        'button[aria-label*="New chat"]'
      ];
      if(selectors.some(s=>document.querySelector(s)))return true;

      const text=(document.body?.innerText||"").toLowerCase();
      const hasChatUi=
        (text.includes("pesquisar")&&text.includes("conversa"))||
        (text.includes("search")&&text.includes("chat"));
      return hasChatUi;
    });
  }catch{
    return false;
  }
}

async function extractQrData(page:any){
  try{
    return await page.evaluate(()=>{
      const direct=[
        document.querySelector("[data-ref]"),
        document.querySelector('[data-testid="qrcode"]'),
        document.querySelector('canvas[aria-label*="QR"]'),
        document.querySelector('canvas[aria-label*="qr"]')
      ].filter(Boolean) as any[];

      for(const el of direct){
        const ref=el?.getAttribute?.("data-ref");
        if(ref&&ref.length>20)return ref;

        const nested=el?.querySelector?.("[data-ref]");
        const nestedRef=nested?.getAttribute?.("data-ref");
        if(nestedRef&&nestedRef.length>20)return nestedRef;
      }

      const all=[...document.querySelectorAll("[data-ref]")] as HTMLElement[];
      for(const el of all){
        const ref=el.getAttribute("data-ref");
        if(ref&&ref.length>20)return ref;
      }

      return null;
    });
  }catch{
    return null;
  }
}

async function qrElement(page:any){
  const selectors=[
    '[data-testid="qrcode"] canvas',
    'canvas[aria-label*="QR"]',
    'canvas[aria-label*="qr"]',
    'canvas'
  ];
  for(const selector of selectors){
    try{
      const el=await page.$(selector);
      if(el){
        const box=await el.boundingBox();
        if(box&&box.width>120&&box.height>120)return el;
      }
    }catch{}
  }
  return null;
}

async function updateState(){
  const rt=runtime();
  const page=rt.page;
  if(!page)return;

  try{
    if(await isConnected(page)){
      rt.state="CONECTADO";
      rt.error=null;
      rt.qrData=null;
      markLinked();
      return;
    }
    const qrData=await extractQrData(page);
    if(qrData){
      rt.qrData=qrData;
      rt.sawQr=true;
      rt.state="AGUARDANDO_QR";
      rt.error=null;
      return;
    }
    if(await qrElement(page)){
      rt.sawQr=true;
      rt.state="AGUARDANDO_QR";
      rt.error=null;
      return;
    }

    // O QR pode desaparecer por expiração, navegação ou sincronização.
    // Não marque uma sessão como vinculada sem confirmar a interface conectada.
    if(rt.sawQr){
      rt.qrData=null;
      rt.state="SINCRONIZANDO";
      rt.error=null;
      return;
    }

    if(rt.state!=="ERRO"&&rt.state!=="SINCRONIZANDO")rt.state="CARREGANDO";
  }catch(error:any){
    rt.state="ERRO";
    rt.error=String(error?.message??error);
  }
}

async function ensureBrowser(){
  const rt=runtime();
  if(rt.browser&&rt.page)return rt;
  if(rt.starting){
    for(let i=0;i<100;i++){
      await wait(100);
      if(rt.browser&&rt.page)return rt;
      if(!rt.starting)break;
    }
  }
  if(rt.browser&&rt.page)return rt;

  rt.starting=true;
  rt.state="INICIALIZANDO";
  rt.error=null;

  try{
    fs.mkdirSync(profileDir(),{recursive:true});
    clearLocks();

    const browser=await puppeteer.launch({
      headless:true,
      executablePath:chromePath(),
      userDataDir:profileDir(),
      args:[
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-networking",
        "--disable-features=Translate,MediaRouter",
        "--window-size=1365,900"
      ],
      defaultViewport:{width:1365,height:900}
    });

    const pages=await browser.pages();
    const page=pages[0]??await browser.newPage();

    // O WhatsApp Web bloqueia navegadores com identificação antiga/headless.
    // Forçamos um Chrome moderno e escondemos o marcador webdriver antes de
    // qualquer script do WhatsApp executar.
    const modernUa="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36";
    await page.setUserAgent(modernUa);
    await page.setExtraHTTPHeaders({
      "accept-language":"pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7"
    });
    await page.evaluateOnNewDocument(()=>{
      try{
        Object.defineProperty(navigator,"webdriver",{get:()=>undefined});
      }catch{}
      try{
        Object.defineProperty(navigator,"platform",{get:()=>"Win32"});
      }catch{}
      try{
        Object.defineProperty(navigator,"languages",{get:()=>["pt-BR","pt","en-US","en"]});
      }catch{}
    });

    rt.browser=browser;
    rt.page=page;

    page.on("close",()=>{
      if(rt.page===page){
        rt.page=null;
        rt.state="DESCONECTADO";
      }
    });

    await page.goto("https://web.whatsapp.com/",{
      waitUntil:"domcontentloaded",
      timeout:60000
    });

    for(let i=0;i<16;i++){
      await updateState();
      if(["CONECTADO","AGUARDANDO_QR"].includes(rt.state))break;
      await wait(500);
    }

    console.log("[whatsapp-web-profile] estado",rt.state);
  }catch(error:any){
    rt.state="ERRO";
    rt.error=String(error?.message??error);
    console.error("[whatsapp-web-profile]",rt.error);
    await closeBrowser();
  }finally{
    rt.starting=false;
  }

  return rt;
}

export async function prepareWhatsappProfileQr(){
  if(remoteBase())return await remoteJson("/prepare",{method:"POST"});
  const rt=await ensureBrowser();
  await updateState();
  return {
    ok:rt.state!=="ERRO",
    ready:rt.state==="CONECTADO",
    state:rt.state,
    error:rt.error
  };
}

export async function getWhatsappProfileStatus(){
  if(remoteBase())return await remoteJson("/status");
  let rt=runtime();

  // Sem uma sessão que já tenha sido realmente vinculada, consultar o status
  // NÃO deve iniciar o Chromium. Um novo navegador só nasce quando o usuário
  // clica em "Gerar QR Code".
  if(!rt.browser&&!rt.starting&&!hasLinkedSession()){
    return {
      ok:true,
      state:"INATIVO",
      ready:false,
      restoring:false,
      savedSession:false,
      needsPairing:true,
      expired:false,
      hasQr:false,
      pairingCode:null,
      error:null,
      engine:"CHROMIUM_WEB"
    };
  }

  // Depois de um restart/deploy, uma sessão anteriormente conectada pode ser
  // restaurada automaticamente porque existe o marcador .fabrica-linked.
  if(!rt.browser&&!rt.starting&&hasLinkedSession()){
    rt=await ensureBrowser();
  }

  if(rt.page)await updateState();

  return {
    ok:rt.state!=="ERRO",
    state:rt.state,
    ready:rt.state==="CONECTADO",
    restoring:["CARREGANDO","INICIALIZANDO","SINCRONIZANDO"].includes(rt.state)&&hasLinkedSession(),
    savedSession:hasLinkedSession(),
    needsPairing:!hasLinkedSession()||rt.state==="AGUARDANDO_QR",
    expired:false,
    hasQr:rt.state==="AGUARDANDO_QR",
    pairingCode:null,
    error:rt.error,
    engine:"CHROMIUM_WEB"
  };
}

export async function getWhatsappProfileQr(){
  if(remoteBase()){
    const result=await remoteBuffer("/qr");
    return result?.body??null;
  }
  const rt=await ensureBrowser();
  await updateState();
  if(rt.state==="CONECTADO")return null;

  if(rt.qrData){
    return QRCode.toBuffer(rt.qrData,{type:"png",width:360,margin:2});
  }

  const qrData=rt.page?await extractQrData(rt.page):null;
  if(qrData){
    rt.qrData=qrData;
    rt.state="AGUARDANDO_QR";
    return QRCode.toBuffer(qrData,{type:"png",width:360,margin:2});
  }

  const el=rt.page?await qrElement(rt.page):null;
  if(!el)return null;
  return await el.screenshot({type:"png"});
}

export async function resetWhatsappProfileSession(){
  if(remoteBase())return await remoteJson("/reset",{method:"DELETE"});
  const rt=runtime();
  await closeBrowser();

  const legacyPaths=[
    profileDir(),
    "/data/uploads/.waweb_profile",
    "/data/uploads/.wwebjs_auth",
    "/data/uploads/.wwebjs_cache",
    "/data/uploads/.baileys_auth",
    "/data/uploads/.whatsapp_profile",
    "/data/auth",
    process.env.WWEBJS_AUTH_PATH||"",
    process.env.BAILEYS_AUTH_PATH||""
  ].filter(Boolean);

  for(const dir of [...new Set(legacyPaths)]){
    try{
      fs.rmSync(dir,{recursive:true,force:true});
      console.log("[whatsapp-web-profile] removido",dir);
    }catch(error:any){
      console.warn("[whatsapp-web-profile] falha ao remover",dir,String(error?.message??error));
    }
  }

  rt.state="INATIVO";
  rt.error=null;
  rt.qrData=null;
  rt.sawQr=false;
  rt.cache.clear();
  console.log("[whatsapp-web-profile] todas as sessões de fotos foram removidas");
  return {ok:true,cleared:true};
}

async function openChatForPhone(phone:string){
  const rt=await ensureBrowser();
  await updateState();
  if(rt.state!=="CONECTADO"||!rt.browser)return null;

  const page=await rt.browser.newPage();
  try{
    await page.goto(
      "https://web.whatsapp.com/send/?phone="+encodeURIComponent(phone)+"&type=phone_number&app_absent=0",
      {waitUntil:"domcontentloaded",timeout:45000}
    );

    for(let i=0;i<50;i++){
      const url=await page.evaluate(()=>{
        const imgs=[...document.querySelectorAll("header img")].map((x:any)=>x.src).filter(Boolean);
        return imgs.find((x:string)=>/^https?:|^blob:/.test(x))||null;
      }).catch(()=>null);
      if(url)return {page,url};
      await wait(300);
    }
    await page.close();
    return null;
  }catch{
    try{await page.close()}catch{}
    return null;
  }
}

export async function getWhatsappProfilePhoto(waId:string){
  if(remoteBase())return await remoteBuffer("/photo/"+encodeURIComponent(waId));
  const rt=await ensureBrowser();
  await updateState();
  if(rt.state!=="CONECTADO")return null;

  const raw=digits(waId);
  if(!raw)return null;

  const candidates=[raw];
  if(raw.startsWith("55")&&raw.length===12)candidates.push(raw.slice(0,4)+"9"+raw.slice(4));
  if(raw.startsWith("55")&&raw.length===13&&raw.charAt(4)==="9")candidates.push(raw.slice(0,4)+raw.slice(5));

  for(const phone of [...new Set(candidates)]){
    const cached=rt.cache.get(phone);
    if(cached&&Date.now()-cached.at<CACHE_MS){
      return {body:cached.body,contentType:cached.contentType};
    }

    const opened=await openChatForPhone(phone);
    if(!opened)continue;

    try{
      // Fotos do WhatsApp Web frequentemente usam URL blob:, que só existe
      // dentro da própria página. Lemos a imagem no contexto do navegador em
      // vez de tentar navegar diretamente para a URL.
      const dataUrl=await opened.page.evaluate(async (url:string)=>{
        try{
          const response=await fetch(url);
          if(!response.ok)return null;
          const blob=await response.blob();
          return await new Promise<string|null>((resolve)=>{
            const reader=new FileReader();
            reader.onload=()=>resolve(typeof reader.result==="string"?reader.result:null);
            reader.onerror=()=>resolve(null);
            reader.readAsDataURL(blob);
          });
        }catch{
          return null;
        }
      },opened.url).catch(()=>null);

      if(dataUrl&&dataUrl.startsWith("data:")){
        const match=dataUrl.match(/^data:([^;]+);base64,(.+)$/);
        if(match){
          const contentType=match[1]||"image/jpeg";
          const body=Buffer.from(match[2],"base64");
          if(body.length){
            rt.cache.set(phone,{body,contentType,at:Date.now()});
            await opened.page.close();
            return {body,contentType};
          }
        }
      }

      // Fallback: captura diretamente a imagem visível no cabeçalho.
      const img=await opened.page.$("header img");
      if(img){
        const shot=Buffer.from(await img.screenshot({type:"png"}));
        if(shot.length){
          const contentType="image/png";
          rt.cache.set(phone,{body:shot,contentType,at:Date.now()});
          await opened.page.close();
          return {body:shot,contentType};
        }
      }

      await opened.page.close();
    }catch{
      try{await opened.page.close()}catch{}
    }
  }

  return null;
}

// Compatibilidade temporária com a antiga rota por código.
// O novo fluxo usa QR do WhatsApp Web real.
export async function requestWhatsappPairingCode(_phoneNumber:string){
  return prepareWhatsappProfileQr();
}


export async function getWhatsappWebScreenshot(){
  if(remoteBase()){
    const result=await remoteBuffer("/screenshot");
    return result?.body??null;
  }
  const rt=await ensureBrowser();
  if(!rt.page)return null;
  try{
    await updateState();
    return await rt.page.screenshot({
      type:"png",
      fullPage:false
    });
  }catch(error:any){
    rt.error=String(error?.message??error);
    return null;
  }
}
