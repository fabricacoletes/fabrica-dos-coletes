import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { db } from "@/lib/db";

async function checkMeta(){
  const token=process.env.META_ACCESS_TOKEN;
  const phone=process.env.META_PHONE_NUMBER_ID;
  const version=process.env.META_GRAPH_VERSION;
  if(!token||!phone||!version)return {ok:false,erro:"Credenciais Meta incompletas."};

  const r=await fetch("https://graph.facebook.com/"+version+"/"+phone+"?fields=id,display_phone_number,verified_name",{
    headers:{Authorization:"Bearer "+token},
    cache:"no-store"
  });
  const d=await r.json().catch(()=>({}));
  if(!r.ok)return {ok:false,erro:d?.error?.message||"Falha ao validar Meta."};

  return {
    ok:true,
    display_phone_number:d.display_phone_number??null,
    verified_name:d.verified_name??null
  };
}

async function checkOpenAI(){
  const key=process.env.OPENAI_API_KEY;
  const model=process.env.OPENAI_MODEL;
  if(!key||!model)return {ok:false,erro:"OpenAI não configurada."};

  const r=await fetch("https://api.openai.com/v1/models/"+encodeURIComponent(model),{
    headers:{Authorization:"Bearer "+key},
    cache:"no-store"
  });
  const d=await r.json().catch(()=>({}));
  if(!r.ok)return {ok:false,modelo:model,erro:d?.error?.message||"Falha ao validar modelo OpenAI."};

  return {ok:true,modelo:d.id??model};
}

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await ensureWhatsappInboxSchema();

  const [meta,openai,dbCheck]=await Promise.all([
    checkMeta(),
    checkOpenAI(),
    db.query("SELECT COUNT(*)::int AS total FROM whatsapp_threads").then(r=>({ok:true,total:r.rows[0]?.total??0})).catch((e:any)=>({ok:false,erro:e?.message||"Falha no banco."}))
  ]);

  return Response.json({
    ok:Boolean(meta.ok&&openai.ok&&dbCheck.ok),
    meta,
    openai,
    banco:dbCheck,
    webhook:{
      verify_token:Boolean(process.env.META_WEBHOOK_VERIFY_TOKEN),
      app_secret:Boolean(process.env.META_APP_SECRET)
    }
  });
}
