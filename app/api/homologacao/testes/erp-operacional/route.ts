import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {calcularStatusFinanceiro,podeEntrarProducao,podeEntregar} from "@/lib/financeiro";
import {verificarAutorizacaoGeracao} from "@/lib/whatsapp-ai-authorization";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 try{
  await iniciarHomologacao();
  const cfg=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=cfg?.automacao_ativa===false&&cfg?.fluxo_ia_ativo===false&&cfg?.followups_ativos===false;
  testes.push({nome:"Chaves de atendimento desligadas",passou:off});if(!off)throw Error("Chave ligada — teste bloqueado");
  const msg=[{role:"assistant",content:"Resumo: 20 camisas. Posso gerar o orçamento com esses dados?"}];
  testes.push({nome:"Aceite explícito e contextual permite orçamento",passou:verificarAutorizacaoGeracao(msg,"Sim, pode gerar o orçamento.").permitido===true});
  testes.push({nome:"Aceite isolado não permite orçamento",passou:verificarAutorizacaoGeracao([],"Sim, pode gerar o orçamento.").permitido===false});
  testes.push({nome:"Entrada de R$ 590 não libera quando combinado R$ 600",passou:!podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago:590,reposicao:false,valorEntradaAcordado:600})});
  testes.push({nome:"Entrada acordada de R$ 600 libera com R$ 600 pago",passou:podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago:600,reposicao:false,valorEntradaAcordado:600})});
  testes.push({nome:"Entrada acordada de R$ 500 libera produção",passou:podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago:500,reposicao:false,valorEntradaAcordado:500})});
  testes.push({nome:"Sem entrada acordada registrada não libera",passou:!podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago:500,reposicao:false})});
  testes.push({nome:"Cartão parcial não libera produção",passou:!podeEntrarProducao({formaPagamento:"CARTAO",valorTotal:1000,valorPago:600,reposicao:false})});
  testes.push({nome:"Reposição exige quitação para produção",passou:!podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago:600,reposicao:true})});
  testes.push({nome:"Pagamento parcial mantém saldo pendente",passou:calcularStatusFinanceiro(1000,600)==="PARCIAL"&&!podeEntregar(1000,600)});
  testes.push({nome:"Pagamento integral permite entrega",passou:calcularStatusFinanceiro(1000,1000)==="PAGO"&&podeEntregar(1000,1000)});
  const tabelas=await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name=ANY($1::text[])",[["processos","processo_itens","pagamentos","eventos_calendario"]]);
  const encontradas=new Set(tabelas.rows.map((r:{table_name:string})=>r.table_name));
  const tabelasBase=["processos","processo_itens"];
  const faltantes=["pagamentos","eventos_calendario"].filter(nome=>!encontradas.has(nome));
  testes.push({nome:"Estruturas básicas de processos e itens presentes",passou:tabelasBase.every(nome=>encontradas.has(nome))});
  return Response.json({ok:testes.length===12&&testes.every(t=>t.passou),total:12,aprovados:testes.filter(t=>t.passou).length,testes,estruturasAusentesNoBancoIsolado:faltantes,limite:"O banco isolado inicializa processos e processo_itens, mas não provisiona pagamentos e eventos_calendario. A ausência dessas tabelas não representa aprovação do financeiro/calendário completos. Executa regras reais determinísticas de autorização e financeiro e verifica somente estruturas básicas do banco isolado. Não efetua venda, pagamento, movimentação de estoque, produção ou geração de PDF. Essas operações exigem testes de integração específicos."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:12,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,300)},{status:500});}
}
