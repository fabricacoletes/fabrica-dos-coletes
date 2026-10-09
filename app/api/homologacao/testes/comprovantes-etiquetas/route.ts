import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {classificarArquivoWhatsapp} from "@/lib/whatsapp-automation";
import {calcularStatusFinanceiro,podeEntrarProducao} from "@/lib/financeiro";
export const runtime="nodejs";
export const dynamic="force-dynamic";
// Execucao somente em ambiente isolado e com autorizacao.
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 try{
  await iniciarHomologacao();
  const c=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=c?.automacao_ativa===false&&c?.fluxo_ia_ativo===false&&c?.followups_ativos===false;
  testes.push({nome:"Chave Geral, IA e follow-ups desligados",passou:off});if(!off)throw Error("AUTOMACOES_ATIVAS");
  const pix=classificarArquivoWhatsapp({nomeArquivo:"comprovante_pix.png",mimeType:"image/png"});
  testes.push({nome:"Arquivo de comprovante é classificado como PAGAMENTO",passou:pix.tipo==="PAGAMENTO"});
  const layout=classificarArquivoWhatsapp({nomeArquivo:"layout_camisa.png",mimeType:"image/png"});
  testes.push({nome:"Arquivo de layout não é classificado como pagamento",passou:layout.tipo==="LAYOUT"});
  const desconhecido=classificarArquivoWhatsapp({nomeArquivo:"arquivo.png",mimeType:"image/png"});
  testes.push({nome:"Arquivo sem contexto não vira comprovante automaticamente",passou:desconhecido.tipo==="OUTRO"});
  testes.push({nome:"Comprovante identificado não altera status financeiro",passou:calcularStatusFinanceiro(1000,0)==="PENDENTE"});
  testes.push({nome:"Pagamento confirmado de 30% mantém status PARCIAL",passou:calcularStatusFinanceiro(1000,300)==="PARCIAL"});
  testes.push({nome:"Entrada acordada R$ 300 permite produção se recebida e registrada",passou:podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago:300,valorEntradaAcordado:300,reposicao:false})});
  testes.push({nome:"Sem entrada acordada, imagem de comprovante não libera produção",passou:!podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago:0,valorEntradaAcordado:null,reposicao:false})});
  return Response.json({ok:testes.length===8&&testes.every(t=>t.passou),total:8,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Testa classificador determinístico de arquivos e regras de finanças. Não processa imagem/OCR real, não altera etiquetas, não converte orçamento pela rota HTTP, não confere recebimento bancário e não chama a Meta."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:8,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,250)},{status:500})}
}
