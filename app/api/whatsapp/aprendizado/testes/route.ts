import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureWhatsappAutomationSchema } from "@/lib/ensure-whatsapp-automation-schema";
import { simularAprendizado } from "@/lib/whatsapp-learning-tests";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 await ensureWhatsappAutomationSchema();
 const r=await db.query("SELECT codigo,comando,gatilhos,ativo,automatico FROM whatsapp_respostas_automaticas WHERE comando IS NOT NULL");
 const excluded=await db.query("SELECT codigo FROM whatsapp_respostas_excluidas WHERE codigo IN ('HORARIO','PIX_DADOS','RETIRADA')").catch(()=>({rows:[]}));
 const report=simularAprendizado(r.rows);
 const excludedCodes=new Set(excluded.rows.map((x:any)=>String(x.codigo)));
 const statusComandos=report.statusComandos.map(x=>({
  ...x,
  motivo:x.estado==="AUSENTE"?(excludedCodes.has(x.comando==="/retirada"?"RETIRADA":x.comando==="/pix"?"PIX_DADOS":"HORARIO")
   ?"Comando consta como excluído do cadastro; não será recriado automaticamente."
   :"Comando não está cadastrado com este identificador; confira se foi renomeado ou removido.")
   :x.estado==="SOMENTE_MANUAL"?"Comando cadastrado como resposta manual. Seu status foi preservado.":""
 }));
 return Response.json({ok:true,...report,statusComandos,origem:"Regras atuais e comandos cadastrados (somente leitura)",semPublicacao:true},{headers:{"Cache-Control":"no-store"}});
}
