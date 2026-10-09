import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {reconciliarWhatsappOperacao} from "@/lib/whatsapp-reconcile";
import {POST as webhookPost} from "@/app/api/whatsapp/webhook/route";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente de homologação isolada obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 let client:any=null,open=false;
 try{
 await iniciarHomologacao();
 const cfg=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
 const off=cfg?.automacao_ativa===false&&cfg?.fluxo_ia_ativo===false&&cfg?.followups_ativos===false;
 testes.push({nome:"Chave Geral, IA e follow-ups desligados",passou:off});
 if(!off)throw Error("Chave operacional ligada: teste abortado");

 const ping=await db.query("SELECT 1::int n");
 testes.push({nome:"PostgreSQL isolado responde",passou:ping.rows[0]?.n===1});
 const rec=await reconciliarWhatsappOperacao({force:true,maxMidias:1});
 testes.push({nome:"Reconciliação real respeita Chave Geral",passou:rec.ignorado==="chave_geral_desativada"});
 const blocked=await webhookPost(new Request("https://isolamento.invalid/api/whatsapp/webhook",{method:"POST",body:"{}"}));
 testes.push({nome:"Webhook externo permanece bloqueado",passou:blocked.status===403});
 const vars=Boolean(process.env.HOMOLOGACAO_ISOLADA==="SIM"&&process.env.RAILWAY_PROJECT_ID==="0576e009-73a6-4963-8890-5be4b3d86885");
 testes.push({nome:"Identificação do ambiente validada",passou:vars});
 const cfgAgain=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
 testes.push({nome:"Chaves seguem desligadas após auditoria",passou:cfgAgain?.automacao_ativa===false&&cfgAgain?.fluxo_ia_ativo===false&&cfgAgain?.followups_ativos===false}); 
 return Response.json({ok:testes.length===6&&testes.every(t=>t.passou),total:6,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Auditoria de isolamento, bloqueios e disponibilidade de banco apenas. Não é certificado de produção, não comprova retomada após reinício, comunicação Meta ou testes de carga; exige validação operacional antes da ativação."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:6,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,350)},{status:500});}
 finally{if(open&&client)await client.query("ROLLBACK").catch(()=>{});if(client)client.release();}
}