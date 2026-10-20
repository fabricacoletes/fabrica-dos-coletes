import {getSession} from "@/lib/auth";
import {resolverCaminhoReposicaoPublicado} from "@/lib/whatsapp-reposicao-published-path";
import type {FlowRuntimeSnapshot} from "@/lib/whatsapp-flow-runtime";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const base:FlowRuntimeSnapshot={disponivel:true,nome:"Simulação",publicado_em:null,problemas:[],
  nodes:[
   {id:"localizar-pedido-reposicao",type:"decision",title:"Localizar venda"},
   {id:"continuar-reposicao",type:"ai",title:"Continuar reposição"},
   {id:"conferencia-humana",type:"human",title:"Conferência humana"}
  ],edges:[
   {id:"venda-sim",from:"localizar-pedido-reposicao",to:"continuar-reposicao",label:"Encontrado",sourceHandle:"Encontrado"},
   {id:"venda-nao",from:"localizar-pedido-reposicao",to:"conferencia-humana",label:"Não encontrado",sourceHandle:"Não encontrado"}
  ]};
 const casos=[
  {nome:"venda anterior encontrada",fluxo:base,temVenda:true,esperado:"continuar-reposicao"},
  {nome:"venda anterior inexistente",fluxo:base,temVenda:false,esperado:"conferencia-humana"},
  {nome:"somente default",fluxo:{...base,edges:[{id:"d",from:"localizar-pedido-reposicao",to:"continuar-reposicao",sourceHandle:"__default",label:null}]},temVenda:true,esperado:null},
  {nome:"destinos iguais",fluxo:{...base,edges:base.edges.map(e=>({...e,to:"continuar-reposicao"}))},temVenda:false,esperado:null},
  {nome:"saida duplicada",fluxo:{...base,edges:[...base.edges,{...base.edges[0],id:"duplicada"}]},temVenda:true,esperado:null},
  {nome:"terceira saida ambigua",fluxo:{...base,edges:[...base.edges,{id:"terceira",from:"localizar-pedido-reposicao",to:"conferencia-humana",label:"__default",sourceHandle:"__default"}]},temVenda:false,esperado:null},
  {nome:"mesma conexao para duas opcoes",fluxo:{...base,edges:[{id:"mista",from:"localizar-pedido-reposicao",to:"continuar-reposicao",label:"Encontrado",sourceHandle:"Não encontrado"}]},temVenda:true,esperado:null}
 ];
 const resultados=casos.map(c=>{
  const resultado=resolverCaminhoReposicaoPublicado(c.fluxo as FlowRuntimeSnapshot,c.temVenda);
  return {cenario:c.nome,aprovado:c.esperado===null?!resultado.seguro:resultado.seguro&&resultado.destino===c.esperado,
   seguro:resultado.seguro,destino:resultado.destino,motivo:resultado.motivo};
 });
 return Response.json({ok:resultados.every(r=>r.aprovado),testes:resultados,somenteLeitura:true,mensagensEnviadas:0,pedidosAlterados:0},
  {headers:{"Cache-Control":"no-store"}});
}
