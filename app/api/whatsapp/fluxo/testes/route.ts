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
 ["Quero falar com atendente","atendente"],["Quero uma pessoa","atendente"],["Qual o horário de atendimento?","atendente"],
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
 const customer=nodes.find(n=>n.type==="customer"&&reachable.has(n.id));
 const scenarios=CASES.map(([mensagem,categoria],index)=>{
  if(!customer)return {numero:index+1,mensagem,categoria,resultado:"BLOQUEADO",detalhe:"Nenhum bloco de mensagem de cliente alcançável."};
  const list=adjacency.get(customer.id)||[];
  const input=norm(mensagem);
  const matched=(customer.examples||[]).find(ex=>norm(ex)===input)||(customer.examples||[]).find(ex=>norm(ex).length>3&&input.includes(norm(ex)));
  const matching=matched?list.filter(e=>e.sourceHandle===matched||e.label===matched):[];
  const defaultConnections=list.filter(e=>!e.sourceHandle||e.sourceHandle==="__default");
  const selected=matching.length?matching:defaultConnections;
  if(!selected.length)return {numero:index+1,mensagem,categoria,resultado:"INCONCLUSIVO",detalhe:"Sem correspondência com saída vinculada. A interpretação pela IA não foi executada."};
  if(selected.some(e=>!byId.has(e.to)))return {numero:index+1,mensagem,categoria,resultado:"FALHA",detalhe:"Saída direcionada a um bloco inexistente."};
  const destinos=selected.map(e=>byId.get(e.to)?.title||e.to);
  if(!matched)return {numero:index+1,mensagem,categoria,resultado:"INCONCLUSIVO",detalhe:"O bloco tem saída padrão, mas a frase não correspondeu a um exemplo específico. Não é um teste de intenção aprovado.",destinos};
  if(!matching.length)return {numero:index+1,mensagem,categoria,resultado:"INCONCLUSIVO",detalhe:"Mensagem reconhecida entre os exemplos, mas seu conector individual não está ligado. Há apenas saída padrão.",destinos};
  if(selected.length>1)return {numero:index+1,mensagem,categoria,resultado:"MULTIPLO",detalhe:"Mensagem reconhecida, porém há "+selected.length+" destinos. Necessário definir se são etapas sequenciais, paralelas ou alternativas.",destinos};
  return {numero:index+1,mensagem,categoria,resultado:"ESTRUTURAL",detalhe:"Mensagem e conexão individual verificadas. A compreensão semântica real da IA não foi testada.",destinos};
 });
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
 const orphanHandles=nodes.flatMap(n=>{
   const handles=n.type==="customer"?(n.examples||[]):n.choices||[];
   return [...new Set(handles.filter(Boolean))].filter(h=>!(adjacency.get(n.id)||[]).some(e=>e.sourceHandle===h||e.label===h)).map(h=>({bloco:n.title||n.id,blocoId:n.id,saida:h}));
 });
 return Response.json({
  ok:true,kind:"simulacao_estrutural_somente_leitura",publishedUnchanged:true,
  from:"PostgreSQL — rascunho real",atualizado_em:rr.rows[0]?.atualizado_em,
  summary:{total:scenarios.length,estruturais:count("ESTRUTURAL"),multiplos:count("MULTIPLO"),inconclusivos:count("INCONCLUSIVO"),falhas:count("FALHA"),bloqueados:count("BLOQUEADO"),blocos:nodes.length,conexoes:edges.length,alcancaveis:reachable.size,problemas:problems.length},
  problemas:problems.slice(0,100),saidasMultiplas:multipleExits,saidasSemConexao:orphanHandles,cenarios:scenarios,
  aviso:"Estes cenários validam o grafo e a associação das mensagens, não invocam a OpenAI e não enviam WhatsApp. Múltiplos destinos precisam de interpretação para execução real."
 },{headers:{"Cache-Control":"no-store"}});
}
