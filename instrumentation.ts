export async function register(){
  if(process.env.NEXT_RUNTIME!=="nodejs")return;
  const { startWhatsappFollowupScheduler }=await import("./lib/whatsapp-followup-scheduler");
  startWhatsappFollowupScheduler();
}
