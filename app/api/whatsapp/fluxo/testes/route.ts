import { testarConversasCompletas } from "@/lib/whatsapp-flow-conversation-tests";
import { decidirFluxo } from "@/lib/whatsapp-flow-decision-dryrun";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureWhatsappFlowSchema } from "@/lib/ensure-whatsapp-flow-schema";
export const runtime="nodejs";
export const dynamic="force-dynamic";

type N={id:string;type:string;title?:string;choices?:string[];examples?:string[]};
type E={id:string;from:string;to:string;label?:string;sourceHandle?:string};
const norm=(s:string)=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const CASES=[
 ["Oi","boas-vindas"],["Olá","boas-vindas"],["Bom dia","boas-vindas"],["Boa tarde","boas-vindas"],["Boa noite","boas-vindas"],
 ["Quero um orçamento","orçamento"],["Preciso orçar 30 camisas","orçamento"],["Quanto custam 20 coletes?","orçamento"],
 ["Quero 20 camisas e 20 shorts","orçamento"],["Preciso de um orçamento em PDF","orçamento"],
 ["Quero conhecer os produtos","catálogo"],["Me mostra as camisas","catálogo"],["Quero ver coletes","catálogo"],
 ["Quero ver shorts","catálogo"],["Quais abadás vocês fazem?","catálogo"],["Quero catálogo completo","catálogo"],
 ["Preciso de reposição","reposição"],["Quero repor duas camisas","reposição"],["Tenho um pedido anterior","reposição"],
 ["Quero falar com atendente","atendente"],["Quero uma pessoa","atendente"],["Qual o horário de atendimento?","dúvida"],
 ["Gostei desse modelo","pós-catálogo"],["Quero ver outra categoria","pós-catálogo"],["Tenho uma dúvida","dúvida"],
 ["Face única ou dupla face?","dúvida"],["Sim pode gerar","confirmação"],["Quero alterar","alteração"],
 ["Qual a chave PIX?","pagamento"],["Segue comprovante","pagamento"]
] as const;
export async function GET(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 await ensureWhatsappFlowSchema();
 const rr=await db.query("SELECT rascunho,publicado_em,atualizado_em FROM whatsapp_fluxos WHERE id=1 LIMIT 1");
 const d=rr.rows[0]?.rascunho;
 if(!d||!Array.isArray(d.nodes)||!Array.isArray(d.edges))return Response.json({ok:false,erro:"Rascunho inválido"},{status:422});
 const nodes:N[]=d.nodes,edges:E[]=d.edges;
 const byId=new Map(nodes.map(n=>[n.id,n]));
 const problems:string[]=[];
 const starts=nodes.filter(n=>n.type==="start");
 if(starts.length!==1)problems.push("O fluxo deve possuir exatamente um bloco Início.");
 const adjacency=new Map<string,E[]>();
 for(const e of edges){
  if(!adjacency.has(e.from))adjacency.set(e.from,[]);
  adjacency.get(e.from)!.push(e);
  if(!byId.has(e.from)||!byId.has(e.to))problems.push("Conexão quebrada: "+e.id);
  const from=byId.get(e.from);
  if(from&&e.sourceHandle&&e.sourceHandle!=="__default"){
   const handles=[...(from.choices||[]),...(from.type==="customer"?(from.examples||[]):[])];
   if(handles.length&&!handles.includes(e.sourceHandle))problems.push("Saída inexistente: "+e.id);
  }
 }
 const reachable=new Set<string>(),queue=starts.map(x=>x.id);
 while(queue.length){
  const id=queue.shift()!;
  if(reachable.has(id))continue;
  reachable.add(id);
  for(const e of adjacency.get(id)||[])if(byId.has(e.to))queue.push(e.to);
 }
 for(const n of nodes)if(!reachable.has(n.id))problems.push("Bloco não alcançável: "+n.title+" ("+n.id+")");
 const candidates=nodes.filter(n=>reachable.has(n.id)&&(n.type==="customer"||n.type==="ai"||n.type==="condition"));
 const scenarios=CASES.map(([mensagem,categoria],index)=>{
  const input=norm(mensagem);
  const found=candidates.flatMap(n=>{
   const handles=n.type==="customer"?(n.examples||[]):(n.choices||[]);
   return handles.filter(Boolean).filter(h=>norm(h)===input).flatMap(handle=>{
    const selected=(adjacency.get(n.id)||[]).filter(e=>e.sourceHandle===handle||e.label===handle);
    return [{node:n,handle,edges:selected}];
   });
  });
  if(!found.length){
   return {numero:index+1,mensagem,categoria,resultado:"INCONCLUSIVO",detalhe:"Nenhuma saída com essa frase exata foi localizada nos blocos alcançáveis. A IA real pode interpretar sinônimos, mas isso não foi testado.",destinos:[] as string[]};
  }
  const viable=found.filter(f=>f.edges.length);
  if(!viable.length)return {numero:index+1,mensagem,categoria,resultado:"SEM_CONEXAO",detalhe:"Mensagem/opção existente, mas sem conexão individual.",blocos:found.map(f=>f.node.title||f.node.id),destinos:[] as string[]};
  const all=viable.flatMap(f=>f.edges);
  if(all.some(e=>!byId.has(e.to)))return {numero:index+1,mensagem,categoria,resultado:"FALHA",detalhe:"Há uma conexão apontando para bloco inexistente.",destinos:all.map(e=>byId.get(e.to)?.title||e.to)};
  const destinos=[...new Set(all.map(e=>byId.get(e.to)?.title||e.to))];
  if(viable.some(f=>f.edges.length>1))
   return {numero:index+1,mensagem,categoria,resultado:"MULTIPLO",detalhe:"Uma opção individual tem mais de um destino, exigindo decisão sobre execução alternativa, paralela ou sequencial.",blocos:viable.map(f=>f.node.title||f.node.id),destinos};
  if(viable.length>1)
   return {numero:index+1,mensagem,categoria,resultado:"AMBIGUO",detalhe:"A mesma frase ocorre em vários blocos alcançáveis. O contexto atual é necessário para escolher qual aplicar.",blocos:viable.map(f=>f.node.title||f.node.id),destinos};
  return {numero:index+1,mensagem,categoria,resultado:"ESTRUTURAL",detalhe:"Saída exata encontrada em bloco alcançável. Não comprova que a IA chegará a esse bloco no momento correto.",blocos:[viable[0].node.title||viable[0].node.id],destinos};
 });
 const secos=CASES.map(([mensagem,categoria],index)=>{
   const etapa=categoria==="confirmação"||categoria==="alteração"?"confirmação do orçamento":categoria==="pós-catálogo"?"pós catálogo":"início";
   const ctx={etapa,clienteRespondeu:true,dados:{nome_cliente:"Cliente Teste",itens_orcamento:[{descricao:"Camisa dupla face",modelo:"dupla face",quantidade:20}]}};
   const d=decidirFluxo(mensagem,ctx);
   const expected:{[key:string]:string}={"boas-vindas":"SAUDACAO","orçamento":"ORCAMENTO","catálogo":"CATALOGO","reposição":"REPOSICAO","atendente":"HUMANO","pós-catálogo":"OUTRA","dúvida":"DUVIDA","confirmação":"CONFIRMACAO","alteração":"ALTERACAO","pagamento":"PIX"};
   const esperado=expected[categoria]||"OUTRA";
   const aprovado=d.intencao===esperado||(categoria==="pagamento"&&d.intencao==="COMPROVANTE")||(categoria==="pós-catálogo"&&["ORCAMENTO","CATALOGO","DUVIDA","OUTRA"].includes(d.intencao));
   return {numero:index+1,mensagem,etapa,esperado,identificado:d.intencao,resultado:aprovado?"APROVADO":"REVISAR",acao:d.proximaAcao,motivo:d.motivo};
 });
 const testeBloqueioIncompleto=decidirFluxo("Sim pode gerar",{etapa:"confirmação do orçamento",dados:{nome_cliente:"Teste",itens_orcamento:[{descricao:"Camisa",quantidade:20}]}}).bloquearGeracao;
 const testePermissaoCompleta=!decidirFluxo("Sim pode gerar",{etapa:"confirmação do orçamento",dados:{nome_cliente:"Teste",itens_orcamento:[{descricao:"Camisa dupla face",quantidade:20,modelo:"dupla face"}]}}).bloquearGeracao;
 const count=(resultado:string)=>scenarios.filter(x=>x.resultado===resultado).length;
 const multipleExits=nodes.flatMap(n=>{
   const byHandle=new Map<string,E[]>();
   for(const e of adjacency.get(n.id)||[]){
     const h=String(e.sourceHandle||"__default");
     byHandle.set(h,[...(byHandle.get(h)||[]),e]);
   }
   return [...byHandle].filter(([,arr])=>arr.length>1).map(([handle,arr])=>({
     bloco:n.title||n.id,blocoId:n.id,saida:handle,destinos:arr.map(e=>byId.get(e.to)?.title||e.to),
     observacao:"Múltiplos destinos: não executar automaticamente todos os caminhos sem regra definida."
   }));
 });
 const riscos=multipleExits.map(item=>{
   const source=byId.get(item.blocoId);
   const destinos=(adjacency.get(item.blocoId)||[]).filter(e=>String(e.sourceHandle||"__default")===item.saida).map(e=>byId.get(e.to)).filter((n):n is N=>Boolean(n));
   const names=destinos.map(n=>norm((n.title||"")+" "+n.id));
   const isBudgetSource=norm((source?.title||"")+" "+(source?.id||"")).includes("dados do orcamento");
   const jumpsToBudget=names.some(t=>t.includes("gerar orcamento"));
   const isStart=source?.type==="start";
   const followup=/follow.?up|apos 24h/i.test((source?.title||"")+" "+(source?.id||""));
   const level=isBudgetSource&&jumpsToBudget?"ALTO":isStart?"ALTO":followup?"MODERADO":"MODERADO";
   const motivo=isBudgetSource&&jumpsToBudget
    ?"Existe um caminho para gerar orçamento e outro para ler dados. Sem condição, a verificação de campos pode ser ignorada."
    :isStart?"O bloco Início possui múltiplas saídas sem condição. É necessário definir qual entrada será usada em cada conversa."
    :followup?"O follow-up pode continuar para outra mensagem agendada ou retornar ao início. Precisa de regra temporal e cancelamento quando o cliente responder."
    :"Saída com destinos múltiplos sem semântica de execução definida.";
   return {nivel:level,bloco:item.bloco,blocoId:item.blocoId,saida:item.saida,motivo,destinos:item.destinos,alterado:false};
 });
 const planoConectores=riscos.map(r=>{
  const origem=norm(r.bloco);
  const proposta=origem.includes("dados do orcamento")
   ?"Executar primeiro a conferência dos itens. Liberar GERAR ORÇAMENTO apenas com campos obrigatórios e confirmação explícita."
   :origem==="inicio"
   ?"Escolher exatamente um caminho pela intenção/contexto; entradas paralelas precisam ter saídas condicionais identificáveis."
   :origem.includes("24h")||origem.includes("apos 24")
   ?"Agendar 72h somente se ainda não houver resposta; chegada de mensagem cancela follow-up e retoma atendimento pelo estado salvo."
   :"Definir uma condição exclusiva para cada destino; não disparar ambos simultaneamente.";
  return {bloco:r.bloco,saida:r.saida,prioridade:r.nivel,proposta,estado:"PENDENTE_VALIDACAO",conexoesAlteradas:false};
 });
 const orphanHandles=nodes.flatMap(n=>{
   const handles=n.type==="customer"?(n.examples||[]):n.choices||[];
   return [...new Set(handles.filter(Boolean))].filter(h=>!(adjacency.get(n.id)||[]).some(e=>e.sourceHandle===h||e.label===h)).map(h=>({bloco:n.title||n.id,blocoId:n.id,saida:h}));
 });
 return Response.json({
  ok:true,kind:"simulacao_estrutural_somente_leitura",publishedUnchanged:true,
  from:"PostgreSQL — rascunho real",atualizado_em:rr.rows[0]?.atualizado_em,
  summary:{total:scenarios.length,saidasMultiplasReais:multipleExits.length,saidasSemConexaoReais:orphanHandles.length,estruturais:count("ESTRUTURAL"),multiplos:count("MULTIPLO"),ambiguos:count("AMBIGUO"),semConexao:count("SEM_CONEXAO"),inconclusivos:count("INCONCLUSIVO"),falhas:count("FALHA"),bloqueados:count("BLOQUEADO"),blocos:nodes.length,conexoes:edges.length,alcancaveis:reachable.size,problemas:problems.length},
  conversasCompletas:testarConversasCompletas(),
  diagnosticoDecisao:{tipo:"dry_run_deterministico",total:secos.length,aprovados:secos.filter(t=>t.resultado==="APROVADO").length,revisar:secos.filter(t=>t.resultado==="REVISAR").length,testeBloqueioIncompleto,testePermissaoCompleta,cenarios:secos,observacao:"Não usa OpenAI, não envia mensagens, não faz ações no banco e não executa o fluxo publicado."},
  planoConectores,problemas:problems.slice(0,100),riscos,riscosAltos:riscos.filter(r=>r.nivel==="ALTO").length,saidasMultiplas:multipleExits,saidasSemConexao:orphanHandles,cenarios:scenarios,
  aviso:"Varredura de saídas exatas em todos os blocos alcançáveis, não de diálogos completos. Não invoca OpenAI, não envia WhatsApp, não publica o fluxo. Frases sinônimas e contexto devem ser avaliados em testes semânticos separados."
 },{headers:{"Cache-Control":"no-store"}});
}
