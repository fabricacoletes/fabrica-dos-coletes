import {getSession} from "@/lib/auth";
import {planejarAtendimentoPublicado} from "@/lib/whatsapp-flow-execution-plan";
import type {FlowRuntimeSnapshot} from "@/lib/whatsapp-flow-runtime";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const fluxo:FlowRuntimeSnapshot={
  disponivel:true,nome:"Teste sem envios",publicado_em:null,problemas:[],
  nodes:[
   {id:"boas-vindas",type:"ai",title:"Boas vindas",text:"Olá!",choices:["Ver produtos","Orçamento"]},
   {id:"escolher-categoria-produtos",type:"ai",title:"Produtos",text:"Escolha:",choices:["Camisas"]},
   {id:"pedir-orcamento",type:"ai",title:"Orçamento",text:"Qual quantidade?",choices:[]}
  ],
  edges:[
   {id:"a",from:"boas-vindas",to:"escolher-categoria-produtos",sourceHandle:"Ver produtos",label:null},
   {id:"b",from:"boas-vindas",to:"pedir-orcamento",sourceHandle:"Orçamento",label:null},
   {id:"c",from:"escolher-categoria-produtos",to:"pedir-orcamento",sourceHandle:"Camisas",label:null}
  ]
 };
 const testes=[
  {nome:"opcao explicita",entrada:"Ver produtos",estado:{bloco_atual:"boas-vindas",aguardando_cliente:true},esperado:"escolher-categoria-produtos"},
  {nome:"opcao numero",entrada:"2",estado:{bloco_atual:"boas-vindas",aguardando_cliente:true},esperado:"pedir-orcamento"},
  {nome:"opcao inexistente",entrada:"9",estado:{bloco_atual:"boas-vindas",aguardando_cliente:true},esperado:null},
  {nome:"texto fora das opcoes",entrada:"abacaxi",estado:{bloco_atual:"boas-vindas",aguardando_cliente:true},esperado:null}
 ].map(t=>{
  const p=planejarAtendimentoPublicado(t.entrada,fluxo,t.estado);
  return {cenario:t.nome,aprovado:(p.inicio===t.esperado)&&
    (t.esperado===null?!p.seguro:p.seguro)&&
    !p.passos.some((x:any)=>x.id==="pedir-orcamento"&&t.esperado==="escolher-categoria-produtos"),
    inicio:p.inicio,seguro:p.seguro,motivo:p.motivo};
 });
 return Response.json({ok:testes.every(t=>t.aprovado),testes,somenteLeitura:true,mensagensEnviadas:0},
 {headers:{"Cache-Control":"no-store"}});
}
