import { getSession } from "@/lib/auth";

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const status={
    meta_app_id:Boolean(process.env.META_APP_ID),
    meta_phone_number_id:Boolean(process.env.META_PHONE_NUMBER_ID),
    meta_waba_id:Boolean(process.env.META_WABA_ID),
    meta_access_token:Boolean(process.env.META_ACCESS_TOKEN),
    meta_webhook_verify_token:Boolean(process.env.META_WEBHOOK_VERIFY_TOKEN),
    meta_app_secret:Boolean(process.env.META_APP_SECRET),
    meta_graph_version:Boolean(process.env.META_GRAPH_VERSION),
    openai_api_key:Boolean(process.env.OPENAI_API_KEY),
    openai_model:Boolean(process.env.OPENAI_MODEL),
  };

  return Response.json({ok:true,status});
}
