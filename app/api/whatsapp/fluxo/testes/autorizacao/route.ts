import { getSession } from "@/lib/auth";
import { verificarAutorizacaoGeracao } from "@/lib/whatsapp-ai-authorization";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const pergunta="Perfeito! São 20 camisas dupla face. Posso gerar seu orçamento com esses dados?";
 const casos=[
  {nome:"Confirmação com pergunta anterior",historico:[{role:"assistant",content:pergunta}],fala:"Sim, pode gerar",esperado:true},
  {nome:"Confirmação sem pergunta",historico:[],fala:"Sim, pode gerar",esperado:false},
  {nome:"Alteração fora de contexto",historico:[],fala:"Quero alterar",esperado:false},
  {nome:"Apenas saudação antes de sim",historico:[{role:"assistant",content:"Olá, como posso ajudar?"}],fala:"Sim",esperado:false},
  {nome:"Resposta negativa",historico:[{role:"assistant",content:pergunta}],fala:"Não, ainda não",esperado:false},
  {nome:"Alteração solicitada",historico:[{role:"assistant",content:pergunta}],fala:"Quero alterar a quantidade",esperado:false},
  {nome:"Aceite com ressalva",historico:[{role:"assistant",content:pergunta}],fala:"Sim, mas quero alterar",esperado:false},
  {nome:"Pedido de orçamento não é aceite",historico:[{role:"assistant",content:pergunta}],fala:"Quero um orçamento",esperado:false},
  {nome:"Aceite com mensagem no histórico",historico:[{role:"assistant",content:pergunta},{role:"user",content:"Pode gerar"}],fala:"Pode gerar",esperado:true},
  {nome:"Aceite depois de recusa",historico:[{role:"assistant",content:pergunta},{role:"user",content:"Não"},{role:"user",content:"Sim pode gerar"}],fala:"Sim pode gerar",esperado:true},
  {nome:"Resposta anterior da assistente sem confirmação",historico:[{role:"assistant",content:pergunta},{role:"assistant",content:"Estamos aqui para ajudar."}],fala:"Sim",esperado:false},
  {nome:"Autoriza após resumo",historico:[{role:"assistant",content:pergunta}],fala:"Está correto, pode seguir",esperado:true}
 ];
 const resultados=casos.map((c,i)=>{
  const r=verificarAutorizacaoGeracao(c.historico,c.fala);
  return {numero:i+1,nome:c.nome,esperado:c.esperado,obtido:r.permitido,aprovado:r.permitido===c.esperado};
 });
 return Response.json({ok:true,total:resultados.length,aprovados:resultados.filter(c=>c.aprovado).length,casos:resultados,
  somenteLeitura:true,modeloOpenAIChamado:false,whatsappEnviado:false,orçamentoCriado:false
 },{headers:{"Cache-Control":"no-store"}});
}
