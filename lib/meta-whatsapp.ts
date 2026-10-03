export function metaWhatsappConfigured(){
  return Boolean(
    process.env.META_ACCESS_TOKEN &&
    process.env.META_PHONE_NUMBER_ID &&
    process.env.META_GRAPH_VERSION
  );
}

function normalizeRecipientForTest(waId:string){
  const digits=String(waId).replace(/\D/g,"");
  // Em testes da Meta, números móveis brasileiros podem chegar no webhook
  // sem o nono dígito, enquanto a allowlist usa o formato E.164 com o 9.
  if(digits.startsWith("55") && digits.length===12){
    return digits.slice(0,4)+"9"+digits.slice(4);
  }
  return digits;
}

export async function enviarTextoWhatsapp(waId:string,texto:string,phoneNumberIdOverride?:string|null){
  const phoneNumberId=phoneNumberIdOverride || process.env.META_PHONE_NUMBER_ID;
  const isTestNumber=Boolean(
    phoneNumberId &&
    process.env.META_TEST_PHONE_NUMBER_ID &&
    phoneNumberId===process.env.META_TEST_PHONE_NUMBER_ID
  );
  const token=isTestNumber && process.env.META_TEST_ACCESS_TOKEN
    ? process.env.META_TEST_ACCESS_TOKEN
    : process.env.META_ACCESS_TOKEN;
  const version=process.env.META_GRAPH_VERSION;
  const recipient=isTestNumber?normalizeRecipientForTest(waId):String(waId).replace(/\D/g,"");

  console.info("[whatsapp-send]",JSON.stringify({
    phoneNumberId,
    isTestNumber,
    originalLength:String(waId).replace(/\D/g,"").length,
    recipientLength:recipient.length,
    recipientSuffix:recipient.slice(-4),
    tokenSource:isTestNumber&&process.env.META_TEST_ACCESS_TOKEN?"TEST":"PRODUCTION"
  }));

  if(!token || !phoneNumberId || !version){
    throw new Error("Credenciais da Meta WhatsApp Cloud API ainda não configuradas.");
  }

  const r=await fetch(
    "https://graph.facebook.com/"+version+"/"+phoneNumberId+"/messages",
    {
      method:"POST",
      headers:{
        "Authorization":"Bearer "+token,
        "Content-Type":"application/json"
      },
      body:JSON.stringify({
        messaging_product:"whatsapp",
        recipient_type:"individual",
        to:recipient,
        type:"text",
        text:{body:texto}
      })
    }
  );

  const d=await r.json().catch(()=>({}));
  if(!r.ok){
    throw new Error(d?.error?.message || "Falha ao enviar mensagem pelo WhatsApp.");
  }

  return d;
}
