import { executarFollowupsWhatsapp } from "@/lib/whatsapp-followups";

const INTERVALO_MS=10*60*1000;

declare global {
  // eslint-disable-next-line no-var
  var __whatsappFollowupSchedulerStarted:boolean|undefined;
}

async function executar(){
  try{
    const resultado=await executarFollowupsWhatsapp();
    console.info("[whatsapp-followups-scheduler]",JSON.stringify(resultado));
  }catch(error:any){
    console.warn("[whatsapp-followups-scheduler] erro",String(error?.message??error));
  }
}

export function startWhatsappFollowupScheduler(){
  if(globalThis.__whatsappFollowupSchedulerStarted)return;
  globalThis.__whatsappFollowupSchedulerStarted=true;

  console.info("[whatsapp-followups-scheduler] iniciado intervalo=10m");
  const inicial=setTimeout(()=>{executar().catch(()=>{})},15000);
  const recorrente=setInterval(()=>{executar().catch(()=>{})},INTERVALO_MS);

  if(typeof (inicial as any).unref==="function")(inicial as any).unref();
  if(typeof (recorrente as any).unref==="function")(recorrente as any).unref();
}
