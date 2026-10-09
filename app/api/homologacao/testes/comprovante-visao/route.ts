import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {classificarImagemPagamentoWhatsapp,interpretarRespostaVisualPagamento} from "@/lib/whatsapp-payment-vision";
import {registrarPagamentoWhatsappAutomatico} from "@/lib/whatsapp-payment-register";
import {calcularStatusFinanceiro,podeEntrarProducao,podeEntregar} from "@/lib/financeiro";
import {join} from "node:path";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=240;

export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean;detalhe?:string}[]=[];
 let chamadas=0,concluidas=0;
 const add=(nome:string,passou:boolean,detalhe?:string)=>testes.push({nome,passou,detalhe});
 const total=18;
 const report=()=>({ok:testes.length===total&&testes.every(t=>t.passou),total,aprovados:testes.filter(t=>t.passou).length,testes,openAiConfigurada:Boolean(process.env.OPENAI_API_KEY),openAiExecutada:chamadas>0,chamadasVisuais:chamadas,respostasVisuaisConcluidas:concluidas,limite:"Cinco PNGs fictícios enviados à OpenAI real pela função visual usada no sistema. Banco apenas consultado para confirmar chaves desligadas. Não chama Meta, webhook, conversão, etiquetas ou gravação financeira; não comprova autenticidade nem crédito bancário. A API pode gerar cobrança."});
 try{
  const flags=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=flags?.automacao_ativa===false&&flags?.fluxo_ia_ativo===false&&flags?.followups_ativos===false;
  add("Chave Geral, Fluxo de IA e Follow-ups desligados",off);
  if(!off)throw Error("AUTOMACOES_ATIVAS");
  if(!process.env.OPENAI_API_KEY)throw Error("OpenAI não configurada");
  for(const [id,valor] of [["pix-30",300],["pix-40",400],["pix-50",500]] as const){
   chamadas++;
   const r=await classificarImagemPagamentoWhatsapp({arquivoPath:join(process.cwd(),"public/homologacao/visao",id+".png"),mimeType:"image/png"});concluidas++;
   add("Visão real identifica aparência de comprovante "+id,r.pagamento===true,JSON.stringify(r));
   add("Extrai R$ "+valor+" sem confundir saldo ou pedido",r.valor===valor&&r.forma==="PIX");
   add("Imagem "+id+" exige conferência e não confirma recebimento",r.recebimentoConfirmado===false&&r.requerConferenciaHumana===true);
  }
  for(const id of ["agendado","orcamento"]){
   chamadas++;
   const r=await classificarImagemPagamentoWhatsapp({arquivoPath:join(process.cwd(),"public/homologacao/visao",id+".png"),mimeType:"image/png"});concluidas++;
   add("Visão real rejeita "+id+" como pagamento concluído",r.pagamento===false&&r.valor===null,JSON.stringify(r));
  }
  const base={pagamento:true,confianca:95,forma:"PIX",motivo:"Teste de parser"};
  add("Parser preserva decimais JSON e moeda brasileira",interpretarRespostaVisualPagamento({...base,valor:"300.50"}).valor===300.5&&interpretarRespostaVisualPagamento({...base,valor:"R$ 1.234,56"}).valor===1234.56);
  let rejeitou=false;try{interpretarRespostaVisualPagamento({...base,pagamento:"false",valor:300});}catch{rejeitou=true;}
  add("Parser rejeita booleano em texto e não inventa valor ilegível",rejeitou&&interpretarRespostaVisualPagamento({...base,valor:"ilegivel"}).valor===null);
  const bloqueio=await registrarPagamentoWhatsappAutomatico({processoId:"00000000-0000-4000-8000-000000000034",valor:300,confianca:100,arquivoPath:"ficticio.png"});
  add("Rotina legada de registro automático permanece bloqueada",bloqueio.registrado===false&&bloqueio.requerConferenciaHumana===true);
  add("Sem confirmação financeira, produção e entrega bloqueadas",calcularStatusFinanceiro(1000,0)==="PENDENTE"&&![300,400,500].some(valorEntradaAcordado=>podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago:0,valorEntradaAcordado,reposicao:false}))&&!podeEntregar(1000,0));
  add("Entradas negociadas de 30%, 40% e 50% liberam somente após registro",[300,400,500].every(valorEntradaAcordado=>podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago:valorEntradaAcordado,valorEntradaAcordado,reposicao:false})&&!podeEntregar(1000,valorEntradaAcordado)));
  add("Cinco respostas visuais reais concluídas",concluidas===5);
  return Response.json(report(),{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({...report(),ok:false,erro:e?.name==="TimeoutError"?"Tempo excedido na análise visual":String(e?.message||e).slice(0,300)},{status:502,headers:{"Cache-Control":"no-store"}});}
}
