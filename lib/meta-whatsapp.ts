import {montarBotoesWhatsapp} from "@/lib/whatsapp-interactive-buttons";
import { db } from "@/lib/db";
import {metaGraphFetch} from "@/lib/meta-whatsapp-http";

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

export async function enviarTextoWhatsapp(
  waId:string,
  texto:string,
  phoneNumberIdOverride?:string|null,
  options?:{automatico?:boolean;origem?:string;opcoes?:string[];replyTo?:string}
){
  const automatico=options?.automatico!==false;
  if(automatico){
    const cfg=await db.query(
      "SELECT automacao_ativa,ia_24h FROM whatsapp_configuracao WHERE id=1 LIMIT 1"
    ).catch(()=>({rows:[]} as any));
    const c=cfg.rows[0]??{};
    if(c.automacao_ativa===false || c.ia_24h===false){
      console.info("[whatsapp-send-blocked]",JSON.stringify({
        motivo:"IA_DESATIVADA",
        origem:options?.origem??"AUTOMATICO",
        recipientSuffix:String(waId).replace(/\D/g,"").slice(-4)
      }));
      return {messages:[],blocked:true,reason:"IA_DESATIVADA"};
    }
  }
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

  const interactive=montarBotoesWhatsapp(texto,options?.opcoes);
  const r=await metaGraphFetch(
    "https://graph.facebook.com/"+version+"/"+phoneNumberId+"/messages",
    {
      method:"POST",
      headers:{
        "Authorization":"Bearer "+token,
        "Content-Type":"application/json"
      },
      body:JSON.stringify({
        messaging_product:"whatsapp",
        ...(options?.replyTo?{context:{message_id:options.replyTo}}:{}),
        recipient_type:"individual",
        to:recipient,
        ...(interactive?{type:"interactive",interactive}:{type:"text",text:{body:texto}})
      })
    }
  );

  const d=await r.json().catch(()=>({}));
  if(!r.ok){
    throw Object.assign(new Error(d?.error?.message || "Falha ao enviar mensagem pelo WhatsApp."),{codigo:Number(d?.error?.code)||null,status:Number(d?.error?.code)===131047?409:400});
  }

  return d;
}


function metaCredenciais(phoneNumberIdOverride?:string|null){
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
  return {phoneNumberId,isTestNumber,token,version};
}

/** Confirma leitura de uma entrada real; não envia texto nem depende da IA ON. */
export async function marcarMensagemLidaWhatsapp(messageId:string,phoneNumberIdOverride?:string|null){
  if(!messageId?.startsWith("wamid."))throw new Error("Mensagem sem identificador de recebimento da Meta.");
  const {phoneNumberId,token,version}=metaCredenciais(phoneNumberIdOverride);
  if(!token||!phoneNumberId||!version)throw new Error("Confirmação de leitura indisponível: Meta não configurada.");
  const response=await metaGraphFetch("https://graph.facebook.com/"+version+"/"+phoneNumberId+"/messages",{
    method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify({messaging_product:"whatsapp",status:"read",message_id:messageId}),
    signal:AbortSignal.timeout(5000)
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result.success!==true)throw new Error("Meta não confirmou a leitura da mensagem.");
  return {ok:true};
}

export async function enviarDocumentoWhatsapp(args:{
  waId:string;
  bytes:Uint8Array|Buffer;
  filename:string;
  mimeType?:string;
  caption?:string|null;
  phoneNumberIdOverride?:string|null;
  options?:{automatico?:boolean;origem?:string};
  validarAntesEnvio?:()=>Promise<void>;
}){
  const automatico=args.options?.automatico===true;
  if(automatico){
    const cfg=await db.query(
      "SELECT automacao_ativa,ia_24h FROM whatsapp_configuracao WHERE id=1 LIMIT 1"
    ).catch(()=>({rows:[]} as any));
    const conf=cfg.rows[0]??{};
    if(conf.automacao_ativa===false||conf.ia_24h===false){
      console.info("[whatsapp-send-blocked]",JSON.stringify({
        motivo:"IA_DESATIVADA",
        origem:args.options?.origem??"DOCUMENTO_AUTOMATICO",
        recipientSuffix:String(args.waId).replace(/\D/g,"").slice(-4)
      }));
      return {messages:[],blocked:true,reason:"IA_DESATIVADA"};
    }
  }

  const {phoneNumberId,isTestNumber,token,version}=metaCredenciais(args.phoneNumberIdOverride);
  if(!token||!phoneNumberId||!version){
    throw new Error("Credenciais da Meta WhatsApp Cloud API ainda não configuradas.");
  }

  const recipient=isTestNumber
    ?normalizeRecipientForTest(args.waId)
    :String(args.waId).replace(/\D/g,"");

  const form=new FormData();
  form.set("messaging_product","whatsapp");
  form.set("type",args.mimeType||"application/pdf");
  form.set(
    "file",
    new Blob([new Uint8Array(args.bytes)],{type:args.mimeType||"application/pdf"}),
    args.filename
  );

  await args.validarAntesEnvio?.();
  const upload=await metaGraphFetch(
    "https://graph.facebook.com/"+version+"/"+phoneNumberId+"/media",
    {
      method:"POST",
      headers:{Authorization:"Bearer "+token},
      body:form
    }
  );
  const uploaded=await upload.json().catch(()=>({}));
  if(!upload.ok||!uploaded?.id){
    throw new Error(uploaded?.error?.message||"Não foi possível enviar o PDF para o WhatsApp.");
  }

  await args.validarAntesEnvio?.();
  const payload:any={
    messaging_product:"whatsapp",
    recipient_type:"individual",
    to:recipient,
    type:"document",
    document:{
      id:uploaded.id,
      filename:args.filename
    }
  };
  if(args.caption)payload.document.caption=args.caption;

  const envio=await metaGraphFetch(
    "https://graph.facebook.com/"+version+"/"+phoneNumberId+"/messages",
    {
      method:"POST",
      headers:{
        Authorization:"Bearer "+token,
        "Content-Type":"application/json"
      },
      body:JSON.stringify(payload)
    }
  );
  const enviado=await envio.json().catch(()=>({}));
  if(!envio.ok){
    throw new Error(enviado?.error?.message||"Não foi possível compartilhar o orçamento no WhatsApp.");
  }

  return {...enviado,media_id:uploaded.id};
}


export async function enviarMidiaWhatsapp(args:{
  waId:string;
  bytes:Uint8Array|Buffer;
  filename:string;
  mimeType:string;
  tipo:"image"|"video"|"audio";
  caption?:string|null;
  phoneNumberIdOverride?:string|null;
  options?:{automatico?:boolean;origem?:string};
}){
  const automatico=args.options?.automatico!==false;
  if(automatico){
    const cfg=await db.query(
      "SELECT automacao_ativa,ia_24h FROM whatsapp_configuracao WHERE id=1 LIMIT 1"
    ).catch(()=>({rows:[]} as any));
    const c=cfg.rows[0]??{};
    if(c.automacao_ativa===false || c.ia_24h===false){
      console.info("[whatsapp-send-blocked]",JSON.stringify({
        motivo:"IA_DESATIVADA",
        origem:args.options?.origem??"CATALOGO",
        recipientSuffix:String(args.waId).replace(/\D/g,"").slice(-4)
      }));
      return {messages:[],blocked:true,reason:"IA_DESATIVADA"};
    }
  }

  const {phoneNumberId,isTestNumber,token,version}=metaCredenciais(args.phoneNumberIdOverride);
  if(!token||!phoneNumberId||!version){
    throw new Error("Credenciais da Meta WhatsApp Cloud API ainda não configuradas.");
  }

  const recipient=isTestNumber
    ?normalizeRecipientForTest(args.waId)
    :String(args.waId).replace(/\D/g,"");

  const form=new FormData();
  form.set("messaging_product","whatsapp");
  form.set("type",args.mimeType);
  form.set(
    "file",
    new Blob([new Uint8Array(args.bytes)],{type:args.mimeType}),
    args.filename
  );

  const upload=await metaGraphFetch(
    "https://graph.facebook.com/"+version+"/"+phoneNumberId+"/media",
    {
      method:"POST",
      headers:{Authorization:"Bearer "+token},
      body:form
    }
  );
  const uploaded=await upload.json().catch(()=>({}));
  if(!upload.ok||!uploaded?.id){
    throw new Error(uploaded?.error?.message||"Não foi possível enviar a mídia para o WhatsApp.");
  }

  const payload:any={
    messaging_product:"whatsapp",
    recipient_type:"individual",
    to:recipient,
    type:args.tipo,
    [args.tipo]:{id:uploaded.id}
  };
  if(args.caption&&args.tipo!=="audio")payload[args.tipo].caption=args.caption;

  const envio=await metaGraphFetch(
    "https://graph.facebook.com/"+version+"/"+phoneNumberId+"/messages",
    {
      method:"POST",
      headers:{
        Authorization:"Bearer "+token,
        "Content-Type":"application/json"
      },
      body:JSON.stringify(payload)
    }
  );
  const enviado=await envio.json().catch(()=>({}));
  if(!envio.ok){
    throw new Error(enviado?.error?.message||"Não foi possível enviar a mídia do catálogo.");
  }

  return {...enviado,media_id:uploaded.id};
}
