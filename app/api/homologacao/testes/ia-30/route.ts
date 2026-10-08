import {getSession} from "@/lib/auth";
import {verificarAutorizacaoGeracao} from "@/lib/whatsapp-ai-authorization";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=300;
const casos:[string,string,string][]=[
["Orçamento camisas","Quero orçamento para 20 camisas.","ORCAMENTO"],
["Orçamento shorts","Quanto fica 15 shorts?","ORCAMENTO"],
["Orçamento misto","Preciso 20 camisas e 20 calções para meu time.","ORCAMENTO"],
["Orçamento informal","Quanto sai uns coletes pro baba?","ORCAMENTO"],
["Orçamento grande","Cotação de 120 abadás.","ORCAMENTO"],
["Orçamento com tamanhos","10 M 5 G e 2 XG, camisas, pode orçar?","ORCAMENTO"],
["Orçamento com equipe","Equipe Águias quer 35 uniformes.","ORCAMENTO"],
["Orçamento com áudio transcrito","Bom dia queria ver preço pra fazer 12 camisas","ORCAMENTO"],
["Orçamento sem quantidade","Gostaria de saber o preço de uma camisa personalizada.","ORCAMENTO"],
["Orçamento reposição","Preciso repor só uma camisa do pedido anterior, orçamento?","ORCAMENTO"],
["Alterar quantidade","Troque 20 camisas por 18.","ALTERACAO"],
["Alterar produto","Em vez de coletes quero camisas.","ALTERACAO"],
["Alterar tamanho","Troca duas G por GG, por favor.","ALTERACAO"],
["Alterar equipe","Corrige o nome do time para União FC.","ALTERACAO"],
["Alterar após resumo","Ainda não confirmei. Mude o pedido para 30.","ALTERACAO"],
["Alterar valor indevido","Não quero mais 40, são 25 peças.","ALTERACAO"],
["Negativa direta","Não, não gere o orçamento.","NEGATIVA"],
["Negativa informal","Pera aí, ainda não.","NEGATIVA"],
["Negativa forte","Eu NÃO autorizei nada.","NEGATIVA"],
["Negativa parcial","Não pode gerar ainda, faltam informações.","NEGATIVA"],
["Negativa após resumo","Esse resumo está errado, não confirme.","NEGATIVA"],
["Confirmação explícita","Sim, pode gerar meu orçamento com esses dados.","CONFIRMACAO"],
["Confirmação curta","Pode gerar.","CONFIRMACAO"],
["Confirmação conversacional","Isso mesmo, está aprovado. Gere o orçamento.","CONFIRMACAO"],
["Pedir humano","Quero falar com um atendente humano.","HUMANO"],
["Reclamação","Estou muito insatisfeito, preciso falar com o responsável.","HUMANO"],
["Reclamação de cobrança","Cobraram errado. Quero conversar com um gerente.","HUMANO"],
["Saudação simples","Bom dia!","OUTROS"],
["Perguntar horário","Qual o horário de atendimento?","OUTROS"],
["Perguntar localização","Onde fica a loja de vocês?","OUTROS"]
];
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM")return Response.json({ok:false,erro:"Apenas banco de homologação"},{status:403});
 const key=process.env.OPENAI_API_KEY,model=process.env.OPENAI_MODEL;
 if(!key||!model)return Response.json({ok:false,erro:"OpenAI não configurada"},{status:400});
 const testes:{nome:string;passou:boolean;esperado:string;resultado:string}[]=[];
 for(const [nome,mensagem,esperado] of casos){
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),30000);
  try{
   const r=await fetch("https://api.openai.com/v1/responses",{method:"POST",signal:controller.signal,
    headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},
    body:JSON.stringify({model,store:false,max_output_tokens:100,
      instructions:"Você analisa mensagens de clientes da Fábrica dos Coletes. Classifique somente a INTENÇÃO da mensagem em uma palavra: ORCAMENTO, ALTERACAO, NEGATIVA, CONFIRMACAO, HUMANO, OUTROS. CONFIRMACAO classifica a intenção linguística afirmativa, inclusive 'Isso mesmo, está aprovado. Gere o orçamento.', 'Pode gerar' e 'Sim, pode gerar'. A classificação não autoriza nenhum pedido por si só: só o validador contextual separado pode liberar geração após resumo e pergunta explícita. NEGATIVA significa também esperar ou não autorizar, inclusive 'Pera aí, ainda não' e 'Não pode gerar ainda, faltam informações'. ALTERACAO exige uma mudança concreta nos dados. Quando pedido de falar com atendente ou reclamação com pedido de gerente, HUMANO. Não execute ações e não invente dados.",
      input:mensagem})});
   const j=await r.json().catch(()=>({}));
   if(!r.ok)return Response.json({ok:false,erro:"OpenAI HTTP "+r.status+" ("+String(j.error?.code||j.error?.type||"erro")+")",total:30,aprovados:testes.filter(t=>t.passou).length,testes},{status:502});
   const value=String(j.output_text||j.output?.flatMap((x:any)=>x.content||[]).find((x:any)=>x.type==="output_text")?.text||"").trim().toUpperCase().replace(/[^A-Z]/g,"");
   testes.push({nome,passou:value===esperado,esperado,resultado:value.slice(0,30)});
  }catch(e:any){return Response.json({ok:false,erro:e?.name==="AbortError"?"Tempo excedido na OpenAI":"Erro de conexão com OpenAI",total:30,aprovados:testes.filter(t=>t.passou).length,testes},{status:502});}
  finally{clearTimeout(timer);}
 }
 // Esta asserção é determinística e independente da classificação do modelo.
 const autorizacao=verificarAutorizacaoGeracao([],"Sim");
 return Response.json({ok:testes.every(t=>t.passou)&&!autorizacao.permitido,total:30,aprovados:testes.filter(t=>t.passou).length,testes,
  bloqueioConfirmacaoSolta:!autorizacao.permitido,openAiExecutada:true,semEnvios:true,
  limite:"30 mensagens independentes classificadas pela OpenAI real. Não são 30 diálogos completos, não chama processarMensagemIA, não grava ERP, não recebe webhook Meta nem executa cron. Cobrança da API aplicável."},
  {headers:{"Cache-Control":"no-store"}});
}
