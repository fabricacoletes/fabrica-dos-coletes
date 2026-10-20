import {getSession} from "@/lib/auth";
import {verificarAutorizacaoGeracao} from "@/lib/whatsapp-ai-authorization";
import {validarOrcamento} from "@/lib/whatsapp-flow-decision-dryrun";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const confirmacao={role:"assistant",content:"Seus dados estão corretos. Posso gerar o orçamento?"};
 const testes=[
  {nome:"sim após confirmação",historico:[{role:"user",content:"Quero 20 coletes dupla face"},confirmacao],resposta:"Sim, pode gerar",autorizado:true},
  {nome:"sim sem confirmação",historico:[{role:"assistant",content:"Qual modelo você prefere?"}],resposta:"sim",autorizado:false},
  {nome:"coleta de dados não é autorização",historico:[{role:"assistant",content:"Pode me informar os dados do orçamento?"}],resposta:"sim",autorizado:false},
  {nome:"pedido de alteração",historico:[confirmacao],resposta:"Não, quero alterar a quantidade",autorizado:false},
  {nome:"conversa genérica",historico:[{role:"assistant",content:"Você prefere camisa ou colete?"}],resposta:"pode seguir",autorizado:false}
 ].map(t=>{
  const r=verificarAutorizacaoGeracao(t.historico,t.resposta);
  return {cenario:t.nome,aprovado:r.permitido===t.autorizado,autorizado:r.permitido};
 });
 const dados=[
  {nome:"sem nome",dados:{itens_orcamento:[{descricao:"Colete dupla face",quantidade:20,modelo:"Dupla face"}]},invalido:true},
  {nome:"sem quantidade",dados:{nome_cliente:"Carlos Oliveira",itens_orcamento:[{descricao:"Colete",modelo:"Dupla face"}]},invalido:true},
  {nome:"dados completos",dados:{nome_cliente:"Carlos Oliveira",itens_orcamento:[{descricao:"Colete",modelo:"Dupla face",quantidade:20}]},invalido:false}
 ].map(x=>{const pendencias=validarOrcamento(x.dados);return {cenario:x.nome,aprovado:(pendencias.length>0)===x.invalido,pendencias};});
 return Response.json({ok:[...testes,...dados].every(x=>x.aprovado),testes,validacaoDados:dados,somenteLeitura:true,pedidosCriados:0,mensagensEnviadas:0},{headers:{"Cache-Control":"no-store"}});
}
