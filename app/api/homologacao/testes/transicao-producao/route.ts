import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {ensureProcessLifecycleSchema} from "@/lib/ensure-process-lifecycle-schema";
import {validarAvancoStatus,entrouEmProducao} from "@/lib/processo";
export const runtime="nodejs";export const dynamic="force-dynamic";
const base={statusAtual:"LAYOUT_APROVACAO",novoStatus:"PRENSA",formaPagamento:"PIX" as const,valorTotal:1000,valorPago:0,reposicao:false,valorEntradaAcordado:500};
function permitido(a:Parameters<typeof validarAvancoStatus>[0]){try{validarAvancoStatus(a);return true}catch{return false}}
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente não isolado"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 try{
  await iniciarHomologacao();await ensureProcessLifecycleSchema();
  const cfg=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const seguro=cfg?.automacao_ativa===false&&cfg?.fluxo_ia_ativo===false&&cfg?.followups_ativos===false;
  testes.push({nome:"Todas as automações permanecem desligadas",passou:seguro});if(!seguro)throw Error("Automação ligada");
  testes.push({nome:"Entrada R$ 499 bloqueia passagem para Prensa",passou:!permitido({...base,valorPago:499})});
  testes.push({nome:"Entrada negociada R$ 500 permite passagem para Prensa",passou:permitido({...base,valorPago:500})});
  testes.push({nome:"Negociação alterada para R$ 400 respeitada",passou:permitido({...base,valorEntradaAcordado:400,valorPago:400})});
  testes.push({nome:"Sem valor negociado a produção não é liberada",passou:!permitido({...base,valorEntradaAcordado:null,valorPago:600})});
  testes.push({nome:"Sinalização manual antiga não ignora pagamento",passou:!permitido({...base,valorPago:100,liberacaoFinanceiraManual:true} as Parameters<typeof validarAvancoStatus>[0])});
  testes.push({nome:"Transição de Layout para Prensa reconhecida",passou:entrouEmProducao("LAYOUT_APROVACAO","PRENSA")});
  testes.push({nome:"Transição Prensa para Costura não repete início",passou:!entrouEmProducao("PRENSA","COSTURA")});
  testes.push({nome:"Entrega com saldo pendente é bloqueada",passou:!permitido({...base,statusAtual:"MATERIAL_EM_LOJA",novoStatus:"ENTREGUE",valorPago:500})});
  testes.push({nome:"Entrega quitada é permitida",passou:permitido({...base,statusAtual:"MATERIAL_EM_LOJA",novoStatus:"ENTREGUE",valorPago:1000})});
  return Response.json({ok:testes.length===10&&testes.every(t=>t.passou),total:10,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Testes da função real de validação de transição e conexão isolada. Não executa a rota HTTP de status nem movimenta estoque/calendário; estas integrações seguem pendentes."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:10,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,250)},{status:500})}
}
