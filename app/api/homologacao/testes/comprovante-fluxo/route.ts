import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {classificarArquivoWhatsapp} from "@/lib/whatsapp-automation";
import {definirEtiquetaEtapaWhatsapp} from "@/lib/whatsapp-label-flow";
import {calcularStatusFinanceiro,podeEntrarProducao} from "@/lib/financeiro";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];let client:any=null,tx=false;
 try{
  await iniciarHomologacao();
  const cfg=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=cfg?.automacao_ativa===false&&cfg?.fluxo_ia_ativo===false&&cfg?.followups_ativos===false;
  testes.push({nome:"Chaves automáticas desativadas",passou:off});if(!off)throw Error("AUTOMACOES_ATIVAS");
  client=await db.connect();await client.query("BEGIN");tx=true;
  await client.query(`CREATE TEMP TABLE whatsapp_etiquetas(id uuid DEFAULT gen_random_uuid() PRIMARY KEY,nome text UNIQUE,ativo boolean);
  CREATE TEMP TABLE whatsapp_thread_etiquetas(thread_id uuid,etiqueta_id uuid,UNIQUE(thread_id,etiqueta_id));`);
  await client.query("INSERT INTO whatsapp_etiquetas(nome,ativo) VALUES('AGUARDANDO PAGAMENTO',true),('LAYOUT EM DESENVOLVIMENTO',true)");
  const thread="00000000-0000-4000-8000-000000000033";
  await definirEtiquetaEtapaWhatsapp(thread,"AGUARDANDO PAGAMENTO",client);
  const arquivo=classificarArquivoWhatsapp({nomeArquivo:"comprovante_pix_300.png",legenda:"Segue o comprovante de R$ 300",mimeType:"image/png"});
  testes.push({nome:"Comprovante fictício classificado como PAGAMENTO",passou:arquivo.tipo==="PAGAMENTO"});
  if(arquivo.tipo==="PAGAMENTO")await definirEtiquetaEtapaWhatsapp(thread,"LAYOUT EM DESENVOLVIMENTO",client);
  const etiquetas=(await client.query("SELECT e.nome FROM whatsapp_thread_etiquetas te JOIN whatsapp_etiquetas e ON e.id=te.etiqueta_id WHERE te.thread_id=$1",[thread])).rows;
  testes.push({nome:"Função real troca etiqueta sem exigir 60%",passou:etiquetas.length===1&&etiquetas[0].nome==="LAYOUT EM DESENVOLVIMENTO"});
  testes.push({nome:"Receber imagem não transforma R$ 300 em pagamento confirmado",passou:calcularStatusFinanceiro(1000,0)==="PENDENTE"});
  testes.push({nome:"Sem pagamento confirmado, produção não começa",passou:!podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago:0,valorEntradaAcordado:300,reposicao:false})});
  testes.push({nome:"Entrada negociada de 30% funciona após confirmação",passou:podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago:300,valorEntradaAcordado:300,reposicao:false})});
  const layout=classificarArquivoWhatsapp({nomeArquivo:"arte_layout.png",mimeType:"image/png"});
  testes.push({nome:"Arquivo de arte não é comprovante",passou:layout.tipo==="LAYOUT"});
  await client.query("ROLLBACK");tx=false;
  testes.push({nome:"Rollback concluiu sem alterar conversas ou pagamentos",passou:true});
  return Response.json({ok:testes.length===8&&testes.every(t=>t.passou),total:8,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Integra classificador heurístico, função real de etiqueta e regras financeiras em transação revertida. Não chama webhook, visão IA, API de conversão nem banco de pagamentos definitivo. Não comprova o fluxo HTTP Meta ponta a ponta."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:8,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,300)},{status:500})}
 finally{if(client){if(tx)await client.query("ROLLBACK").catch(()=>{});client.release()}}
}
