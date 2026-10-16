const PRIMEIRA_EXECUCAO_MS=15*1000;
const INTERVALO_MS=10*60*1000;

declare global {
  // eslint-disable-next-line no-var
  var __whatsappFollowupSchedulerStarted:boolean|undefined;
}

async function executar(){
  const token=String(process.env.WHATSAPP_FOLLOWUP_TOKEN||"").trim();
  const segredoInterno=String(process.env.AUTH_SECRET||"").trim();
  if(!segredoInterno){
    console.warn("[whatsapp-followups-scheduler] AUTH_SECRET ausente; execução ignorada");
    return;
  }

  const porta=String(process.env.PORT||"8080");
  const url="http://127.0.0.1:"+porta+"/api/whatsapp/followups/run";

  try{
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),25000);
    const resposta=await fetch(url,{
      method:"POST",
      headers:{
        ...(token?{Authorization:"Bearer "+token}:{}),
        "x-internal-followup":"web-scheduler",
        "x-internal-followup-secret":segredoInterno
      },
      signal:controller.signal
    }).finally(()=>clearTimeout(timeout));

    const body=await resposta.text();
    if(!resposta.ok){
      console.warn("[whatsapp-followups-scheduler] falhou",resposta.status,body.slice(0,500));
      return;
    }
    console.info("[whatsapp-followups-scheduler] ok",resposta.status,body.slice(0,500));
  }catch(error:any){
    console.warn("[whatsapp-followups-scheduler] erro",String(error?.message??error));
  }
}

export function startWhatsappFollowupScheduler(){
  if(process.env.FOLLOWUPS_ENABLED!=="true"){
    console.info("[whatsapp-followups-scheduler] desativado por FOLLOWUPS_ENABLED");
    return;
  }
  if(globalThis.__whatsappFollowupSchedulerStarted)return;
  globalThis.__whatsappFollowupSchedulerStarted=true;

  console.info("[whatsapp-followups-scheduler] iniciado intervalo=10m");
  const inicial=setTimeout(()=>{executar().catch(()=>{})},PRIMEIRA_EXECUCAO_MS);
  const recorrente=setInterval(()=>{executar().catch(()=>{})},INTERVALO_MS);

  if(typeof (inicial as any).unref==="function")(inicial as any).unref();
  if(typeof (recorrente as any).unref==="function")(recorrente as any).unref();
}
