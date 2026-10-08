import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureWhatsappLearningSchema, sugerirAjusteFluxo } from "@/lib/whatsapp-learning";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 await ensureWhatsappLearningSchema();
 const r=await db.query("SELECT id,tipo,frase,comando,ocorrencias,estado,motivo,confianca,criado_em,atualizado_em FROM whatsapp_aprendizados ORDER BY atualizado_em DESC LIMIT 200");
 return Response.json({ok:true,aprendizados:r.rows,fluxoAlterado:false},{headers:{"Cache-Control":"no-store"}});
}
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const body=await request.json().catch(()=>({}));
 if(body.acao==="SUGERIR_FLUXO"){
  const r=await sugerirAjusteFluxo(String(body.frase||""),String(body.motivo||"Sugestão para revisão"));
  return Response.json({ok:true,...r});
 }
 if(!["APROVAR","DESCARTAR"].includes(body.acao))return Response.json({ok:false,erro:"Ação inválida"},{status:400});
 if(!/^[a-f0-9-]{36}$/i.test(String(body.id||"")))return Response.json({ok:false,erro:"ID inválido"},{status:400});
 await ensureWhatsappLearningSchema();
 const estado=body.acao==="APROVAR"?"APROVADO_PARA_EDICAO":"DESCARTADO";
 const r=await db.query(`
 UPDATE whatsapp_aprendizados SET estado=$1,atualizado_em=now(),aprovado_em=CASE WHEN $1='APROVADO_PARA_EDICAO' THEN now() ELSE aprovado_em END
 WHERE id=$2 AND tipo='FLUXO' AND estado='PENDENTE_APROVACAO'
 RETURNING id,estado
 `,[estado,body.id]);
 if(!r.rowCount)return Response.json({ok:false,erro:"Sugestão não está pendente"},{status:409});
 return Response.json({ok:true,...r.rows[0],aviso:"Aprovação registrada; o rascunho do fluxo não foi alterado nem publicado."});
}
