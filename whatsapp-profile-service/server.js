const http=require("http");
const fs=require("fs");
const path=require("path");
const puppeteer=require("puppeteer-core");
const QRCode=require("qrcode");

const PORT=Number(process.env.PORT||8080);
const PROFILE=process.env.WHATSAPP_WEB_PROFILE_PATH||"/data/profile";
const CHROME=process.env.CHROME_PATH||"/usr/bin/chromium";
const CACHE_MS=6*60*60*1000;

const rt={browser:null,page:null,state:"INATIVO",error:null,qrData:null,sawQr:false,starting:false,recovering:false,cache:new Map()};

function marker(){return path.join(PROFILE,".fabrica-linked")}
function hasLinked(){try{return fs.existsSync(marker())}catch{return false}}
function markLinked(){try{fs.mkdirSync(PROFILE,{recursive:true});fs.writeFileSync(marker(),new Date().toISOString())}catch{}}
function clearLocks(){for(const n of ["SingletonLock","SingletonSocket","SingletonCookie"]){try{fs.rmSync(path.join(PROFILE,n),{force:true,recursive:true})}catch{}}}
function wait(ms){return new Promise(r=>setTimeout(r,ms))}
function digits(v){return String(v||"").replace(/\D/g,"")}

async function closeBrowser(){
  const b=rt.browser; rt.browser=null; rt.page=null;
  if(b)try{await b.close()}catch{}
  clearLocks();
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
      if(t.includes("desconectar"))return true;
      if(t.includes("carregando suas conversas"))return true;
      if(t.includes("loading your chats"))return true;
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

async function updateState(){
  if(!rt.page)return;
  try{
    if(await connected(rt.page)){
      rt.state="CONECTADO";rt.error=null;rt.qrData=null;markLinked();return;
    }
    const q=await extractQr(rt.page);
    if(q){rt.qrData=q;rt.sawQr=true;rt.state="AGUARDANDO_QR";rt.error=null;return}
    if(await qrElement(rt.page)){rt.sawQr=true;rt.state="AGUARDANDO_QR";rt.error=null;return}
    if(rt.sawQr||hasLinked()){rt.state="SINCRONIZANDO";rt.error=null;return}
    if(rt.state!=="ERRO")rt.state="CARREGANDO";
  }catch(e){rt.state="ERRO";rt.error=String(e?.message||e)}
}

async function ensureBrowser(){
  if(rt.browser&&rt.page)return;
  if(rt.starting){
    for(let i=0;i<150;i++){await wait(100);if(rt.browser&&rt.page)return;if(!rt.starting)break}
  }
  if(rt.browser&&rt.page)return;
  rt.starting=true;rt.state="INICIALIZANDO";rt.error=null;
  try{
    fs.mkdirSync(PROFILE,{recursive:true});clearLocks();
    rt.browser=await puppeteer.launch({
      headless:true,
      executablePath:CHROME,
      userDataDir:PROFILE,
      protocolTimeout:120000,
      args:["--no-sandbox","--disable-setuid-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-first-run","--no-default-browser-check","--disable-background-networking","--disable-features=Translate,MediaRouter","--window-size=1365,900"],
      defaultViewport:null
    });
    const pages=await rt.browser.pages();
    rt.page=pages[0]||await rt.browser.newPage();
    await rt.page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36");
    await rt.page.setExtraHTTPHeaders({"accept-language":"pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7"});
    await rt.page.evaluateOnNewDocument(()=>{
      try{Object.defineProperty(navigator,"webdriver",{get:()=>undefined})}catch{}
      try{Object.defineProperty(navigator,"platform",{get:()=>"Win32"})}catch{}
      try{Object.defineProperty(navigator,"languages",{get:()=>["pt-BR","pt","en-US","en"]})}catch{}
    });
    rt.browser.on("disconnected",()=>{
      rt.browser=null;
      rt.page=null;
      if(rt.state!=="INATIVO")rt.state="RECONECTANDO";
    });
    rt.page.on("close",()=>{rt.page=null;if(rt.state!=="INATIVO")rt.state="RECONECTANDO"});
    await rt.page.goto("https://web.whatsapp.com/",{waitUntil:"domcontentloaded",timeout:90000});
    for(let i=0;i<60;i++){await updateState();if(["CONECTADO","AGUARDANDO_QR"].includes(rt.state))break;await wait(500)}
    console.log("[profile-worker] estado",rt.state);
  }catch(e){
    rt.state="ERRO";rt.error=String(e?.message||e);console.error("[profile-worker]",rt.error);await closeBrowser();
  }finally{rt.starting=false}
}

async function status(){
  if(!rt.browser&&!rt.starting&&hasLinked())await ensureBrowser();
  if(rt.page){
    try{
      await Promise.race([
        updateState(),
        new Promise((_,reject)=>setTimeout(()=>reject(new Error("status timeout")),30000))
      ]);
    }catch(e){
      await recoverBrowser(String(e?.message||e));
    }
  }
  return {ok:rt.state!=="ERRO",state:rt.state,ready:rt.state==="CONECTADO",restoring:["CARREGANDO","INICIALIZANDO","SINCRONIZANDO","RECONECTANDO"].includes(rt.state)&&hasLinked(),savedSession:hasLinked(),needsPairing:!hasLinked()||rt.state==="AGUARDANDO_QR",hasQr:rt.state==="AGUARDANDO_QR",error:rt.error,engine:"DEDICATED_CHROMIUM_WEB"};
}

async function prepare(){await ensureBrowser();await updateState();return status()}

async function qr(){
  await ensureBrowser();await updateState();
  if(rt.state==="CONECTADO")return null;
  if(rt.qrData)return QRCode.toBuffer(rt.qrData,{type:"png",width:360,margin:2});
  const q=rt.page?await extractQr(rt.page):null;
  if(q){rt.qrData=q;rt.state="AGUARDANDO_QR";return QRCode.toBuffer(q,{type:"png",width:360,margin:2})}
  const el=rt.page?await qrElement(rt.page):null;
  return el?await el.screenshot({type:"png"}):null;
}

async function screenshot(){await ensureBrowser();if(!rt.page)return null;await updateState();return rt.page.screenshot({type:"png",fullPage:false})}

async function reset(){
  await closeBrowser();
  try{fs.rmSync(PROFILE,{recursive:true,force:true})}catch{}
  rt.state="INATIVO";rt.error=null;rt.qrData=null;rt.sawQr=false;rt.cache.clear();
  return {ok:true};
}

async function openChat(phone){
  await ensureBrowser();await updateState();
  if(!["CONECTADO","SINCRONIZANDO"].includes(rt.state)||!rt.browser)return null;
  const p=await rt.browser.newPage();
  try{
    await p.goto("https://web.whatsapp.com/send/?phone="+encodeURIComponent(phone)+"&type=phone_number&app_absent=0",{waitUntil:"domcontentloaded",timeout:60000});
    for(let i=0;i<80;i++){
      const url=await p.evaluate(()=>[...document.querySelectorAll("header img")].map(x=>x.src).find(x=>/^https?:|^blob:/.test(x))||null).catch(()=>null);
      if(url)return {page:p,url};
      await wait(300);
    }
  }catch{}
  try{await p.close()}catch{}
  return null;
}

async function photo(waId){
  const raw=digits(waId);if(!raw)return null;
  const candidates=[raw];
  if(raw.startsWith("55")&&raw.length===12)candidates.push(raw.slice(0,4)+"9"+raw.slice(4));
  if(raw.startsWith("55")&&raw.length===13&&raw.charAt(4)==="9")candidates.push(raw.slice(0,4)+raw.slice(5));
  for(const phone of [...new Set(candidates)]){
    const cached=rt.cache.get(phone);
    if(cached&&Date.now()-cached.at<CACHE_MS)return cached;
    const o=await openChat(phone);if(!o)continue;
    try{
      const data=await o.page.evaluate(async url=>{
        try{
          const r=await fetch(url);if(!r.ok)return null;const b=await r.blob();
          return await new Promise(resolve=>{const fr=new FileReader();fr.onload=()=>resolve(typeof fr.result==="string"?fr.result:null);fr.onerror=()=>resolve(null);fr.readAsDataURL(b)});
        }catch{return null}
      },o.url).catch(()=>null);
      if(data&&data.startsWith("data:")){
        const m=data.match(/^data:([^;]+);base64,(.+)$/);
        if(m){const body=Buffer.from(m[2],"base64");if(body.length){const x={body,contentType:m[1]||"image/jpeg",at:Date.now()};rt.cache.set(phone,x);await o.page.close();return x}}
      }
      const img=await o.page.$("header img");
      if(img){const body=Buffer.from(await img.screenshot({type:"png"}));if(body.length){const x={body,contentType:"image/png",at:Date.now()};rt.cache.set(phone,x);await o.page.close();return x}}
    }catch{}
    try{await o.page.close()}catch{}
  }
  return null;
}

async function recoverBrowser(reason){
  if(rt.recovering||rt.starting)return;
  rt.recovering=true;
  try{
    console.warn("[profile-worker] recuperando navegador",reason||"");
    await closeBrowser();
    rt.state=hasLinked()?"RECONECTANDO":"INATIVO";
    await wait(1000);
    await ensureBrowser();
    await updateState();
    console.log("[profile-worker] recuperacao concluida",rt.state);
  }catch(e){
    rt.state="ERRO";
    rt.error=String(e?.message||e);
    console.error("[profile-worker] falha na recuperacao",rt.error);
  }finally{
    rt.recovering=false;
  }
}

setInterval(async()=>{
  try{
    if(!hasLinked())return;
    if(!rt.browser||!rt.page){
      await recoverBrowser("browser ausente");
      return;
    }
    await Promise.race([
      updateState(),
      new Promise((_,reject)=>setTimeout(()=>reject(new Error("heartbeat timeout")),30000))
    ]);
    if(rt.state==="ERRO")await recoverBrowser("estado ERRO");
  }catch(e){
    await recoverBrowser(String(e?.message||e));
  }
},60000);

function send(res,statusCode,body,contentType="application/json"){
  res.writeHead(statusCode,{"content-type":contentType,"cache-control":"no-store"});
  res.end(contentType==="application/json"?JSON.stringify(body):body);
}

const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,"http://localhost");
    if(url.pathname==="/health")return send(res,200,{ok:true,state:rt.state});
    if(url.pathname==="/status"&&req.method==="GET")return send(res,200,await status());
    if(url.pathname==="/prepare"&&req.method==="POST"){const x=await prepare();return send(res,x.ok?200:503,x)}
    if(url.pathname==="/reset"&&req.method==="DELETE")return send(res,200,await reset());
    if(url.pathname==="/qr"&&req.method==="GET"){const b=await qr();return b?send(res,200,b,"image/png"):send(res,404,{ok:false})}
    if(url.pathname==="/screenshot"&&req.method==="GET"){const b=await screenshot();return b?send(res,200,b,"image/png"):send(res,404,{ok:false})}
    if(url.pathname.startsWith("/photo/")&&req.method==="GET"){
      const p=await photo(decodeURIComponent(url.pathname.slice(7)));
      return p?send(res,200,p.body,p.contentType):send(res,404,{ok:false});
    }
    return send(res,404,{ok:false});
  }catch(e){console.error("[profile-worker-request]",e);return send(res,500,{ok:false,error:String(e?.message||e)})}
});

server.listen(PORT,"0.0.0.0",()=>console.log("[profile-worker] listening",PORT));
