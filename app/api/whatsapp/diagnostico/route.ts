import {aplicativosWhatsappInscritos} from "@/lib/whatsapp-meta-subscriptions";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { db } from "@/lib/db";

async function graph(path:string,init?:RequestInit){
  const token=process.env.META_ACCESS_TOKEN;
  const version=process.env.META_GRAPH_VERSION;
  if(!token||!version)throw new Error("Credenciais Meta incompletas.");
  const sep=path.includes("?")?"&":"?";
  const r=await fetch("https://graph.facebook.com/"+version+"/"+path+sep+"access_token="+encodeURIComponent(token),{
    ...init,
    cache:"no-store"
  });
  const d=await r.json().catch(()=>({}));
  return {r,d};
}

async function checkMeta(ensureSubscription=false){
  const token=process.env.META_ACCESS_TOKEN;
  const phone=process.env.META_PHONE_NUMBER_ID;
  const waba=process.env.META_WABA_ID;
  const appId=process.env.META_APP_ID;
  const version=process.env.META_GRAPH_VERSION;

  if(!token||!phone||!waba||!version){
    return {ok:false,erro:"Credenciais Meta incompletas."};
  }

  const phoneRes=await fetch("https://graph.facebook.com/"+version+"/"+phone+"?fields=id,display_phone_number,verified_name,is_on_biz_app,platform_type&access_token="+encodeURIComponent(token),{
    cache:"no-store"
  });
  const phoneData=await phoneRes.json().catch(()=>({}));
  if(!phoneRes.ok){
    return {
      ok:false,
      erro:phoneData?.error?.message||"Falha ao validar o número real na Meta.",
      etapa:"validar_numero"
    };
  }

  let subscribed=false;
  let subscribedApps:any[]=[];
  let subscriptionError:string|null=null;

  try{
    const {r,d}=await graph(waba+"/subscribed_apps");
    if(r.ok){
      subscribedApps=aplicativosWhatsappInscritos(d);
      subscribed=appId
        ?subscribedApps.some((x:any)=>String(x?.id)===String(appId))
        :subscribedApps.length>0;
    }else{
      subscriptionError=d?.error?.message||"Não foi possível consultar os webhooks inscritos.";
    }
  }catch(error:any){
    subscriptionError=String(error?.message??error);
  }

  if(ensureSubscription&&!subscribed){
    try{
      const {r,d}=await graph(waba+"/subscribed_apps?subscribed_fields=messages,smb_message_echoes",{method:"POST"});
      if(r.ok&&d?.success!==false){
        subscribed=true;
        subscriptionError=null;
      }else{
        subscriptionError=d?.error?.message||"Não foi possível inscrever o aplicativo na conta do What's App.";
      }
    }catch(error:any){
      subscriptionError=String(error?.message??error);
    }
  }

  return {
    ok:Boolean(phoneRes.ok&&subscribed),
    display_phone_number:phoneData.display_phone_number??null,
    verified_name:phoneData.verified_name??null,
    phone_number_id:phoneData.id??phone,
    is_on_biz_app:phoneData.is_on_biz_app??null,
    platform_type:phoneData.platform_type??null,
    coexistencia_ativa:phoneData.is_on_biz_app===true && String(phoneData.platform_type||"").toUpperCase()==="CLOUD_API",
    waba_id:waba,
    app_id:appId??null,
    webhook_subscribed:subscribed,
    subscribed_apps:subscribedApps.map((x:any)=>({id:x?.id,name:x?.name??null})),
    erro:subscribed?null:(subscriptionError||"O aplicativo ainda não está inscrito nos webhooks da conta real.")
  };
}

async function checkOpenAI(){
  const key=process.env.OPENAI_API_KEY;
  const model=process.env.OPENAI_MODEL;
  if(!key||!model)return {ok:false,erro:"OpenAI não configurada."};

  const r=await fetch("https://api.openai.com/v1/responses",{
    method:"POST",
    headers:{
      Authorization:"Bearer "+key,
      "Content-Type":"application/json"
    },
    body:JSON.stringify({
      model,
      input:"Responda apenas com OK.",
      max_output_tokens:20
    }),
    cache:"no-store"
  });
  const d=await r.json().catch(()=>({}));
  if(!r.ok)return {ok:false,modelo:model,erro:d?.error?.message||"Falha ao validar uso real da OpenAI."};

  return {ok:true,modelo:model,resposta_real:true};
}

async function runDiagnostic(ensureSubscription:boolean){
  await ensureWhatsappInboxSchema();

  const [meta,openai,dbCheck]=await Promise.all([
    checkMeta(ensureSubscription),
    checkOpenAI(),
    db.query("SELECT COUNT(*)::int AS total FROM whatsapp_threads")
      .then(r=>({ok:true,total:r.rows[0]?.total??0}))
      .catch((e:any)=>({ok:false,erro:e?.message||"Falha no banco."}))
  ]);

  return {
    ok:Boolean(meta.ok&&openai.ok&&dbCheck.ok),
    meta,
    openai,
    banco:dbCheck,
    webhook:{
      verify_token:Boolean(process.env.META_WEBHOOK_VERIFY_TOKEN),
      app_secret:Boolean(process.env.META_APP_SECRET)
    }
  };
}

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  return Response.json(await runDiagnostic(false));
}

export async function POST(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const diagnostico=await runDiagnostic(true);
  if(diagnostico.openai?.ok){
    await db.query(`
      UPDATE whatsapp_threads
         SET erro_ia=NULL,
             atualizado_em=now()
       WHERE erro_ia ILIKE '%rate limit%'
          OR erro_ia='Unexpected end of JSON input'
          OR erro_ia ILIKE '%resposta vazia%'
          OR erro_ia ILIKE '%formato inválido%'
    `).catch(()=>{});
  }
  return Response.json(diagnostico);
}

