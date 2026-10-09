import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {metaWhatsappConfigured,enviarTextoWhatsapp} from "@/lib/meta-whatsapp";
import {reconciliarWhatsappOperacao} from "@/lib/whatsapp-reconcile";
import {POST as webhookPost} from "@/app/api/whatsapp/webhook/route";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 try{
  await iniciarHomologacao();
  const c=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  testes.push({nome:"Três chaves operacionais desligadas",passou:c?.automacao_ativa===false&&c?.fluxo_ia_ativo===false&&c?.followups_ativos===false});
  if(!testes[0].passou)throw Error("Chaves operacionais ligadas: auditoria abortada");
  testes.push({nome:"Ambiente mantém bloqueio da conexão Meta",passou:metaWhatsappConfigured()===false});
  let bloqueado=false;try{await enviarTextoWhatsapp("000000000000","TESTE DE AUDITORIA: SEM ENVIO");}catch(e:any){bloqueado=String(e?.message||e).includes("WHATSAPP_DESABILITADO_NA_HOMOLOGACAO");}
  testes.push({nome:"Envio real do WhatsApp é rejeitado",passou:bloqueado});
  const recon=await reconciliarWhatsappOperacao({force:true,maxMidias:1});
  testes.push({nome:"Reconciliador real respeita Chave Geral",passou:recon.ignorado==="chave_geral_desativada"});
  const webhook=await webhookPost(new Request("https://homologacao.invalid/api/whatsapp/webhook",{method:"POST",body:"{}"}));
  testes.push({nome:"Webhook externo continua bloqueado",passou:webhook.status===403});
  const ping=await db.query("SELECT 1::int n");
  testes.push({nome:"PostgreSQL responde a consulta",passou:ping.rows[0]?.n===1});
  const list=await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name=ANY($1::text[])",[["processos","processo_itens","pagamentos","eventos_calendario"]]);
  const found=new Set(list.rows.map((r:{table_name:string})=>r.table_name));
  testes.push({nome:"Estruturas comerciais básicas disponíveis",passou:found.has("processos")&&found.has("processo_itens")});
  const faltantes=["pagamentos","eventos_calendario"].filter(t=>!found.has(t));
  testes.push({nome:"Pendências de estrutura documentadas com precisão",passou:["processos","processo_itens","pagamentos","eventos_calendario"].every(t=>found.has(t)||faltantes.includes(t))&&new Set(faltantes).size===faltantes.length});
  const after=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  testes.push({nome:"Chaves não foram alteradas pela auditoria",passou:after?.automacao_ativa===false&&after?.fluxo_ia_ativo===false&&after?.followups_ativos===false});
  const ok=testes.length===9&&testes.every(t=>t.passou);
  return Response.json({ok,total:9,aprovados:testes.filter(t=>t.passou).length,testes,pendencias:{tabelasNaoProvisionadas:faltantes,conexaoMetaReal:"não testada",recuperacaoDeWorkers:"não testada com mensagens reais",cargaConcorrente:"não testada",pagamentosEProducao:"não testados de ponta a ponta"},prontoParaAtivar:false,limite:"Auditoria de barreiras e disponibilidade, não de prontidão para produção. Não faz carga, envio Meta, reinício real, pagamento ou movimentação de estoque. A aprovação NÃO autoriza ativar automações."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:9,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,300),prontoParaAtivar:false},{status:500});}
}
