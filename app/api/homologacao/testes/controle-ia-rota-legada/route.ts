import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {randomUUID} from "crypto";
import {PUT} from "@/app/api/whatsapp/conversas/[id]/route";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const f=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
 const off=f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;
 if(!off)return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const testes:{nome:string;passou:boolean}[]=[{nome:"Chave Geral, IA e follow-ups desligados",passou:off}];
 const id=randomUUID();if((await db.query("SELECT id FROM whatsapp_threads WHERE id=$1",[id])).rowCount)throw Error("Identificador fictício já existente.");
 for(const valor of ["IA","HUMANO","INVALIDO",null,false]){
  const r=await PUT(new Request("http://localhost/api/whatsapp/conversas/"+id,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({modo_atendimento:valor})}),{params:Promise.resolve({id})});
  const d=await r.json();
  testes.push({nome:"PUT legado rejeita modo "+JSON.stringify(valor)+" antes de qualquer alteração",passou:r.status===409&&d.ok===false&&String(d.erro).includes("controle de IA")});
 }
 return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Handler real com sessão autenticada e identificador aleatório inexistente. Nenhuma gravação, OpenAI ou Meta. Não substitui os testes de pausa e retomada do botão."});
}
