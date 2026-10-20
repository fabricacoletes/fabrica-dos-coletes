import {getSession} from "@/lib/auth";
import {estadoCompativelComPublicado} from "@/lib/whatsapp-flow-experimental-state";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const atual="2026-10-20T18:00:00.000Z";
 const testes=[
  {nome:"novo atendimento",estado:{},esperado:true},
  {nome:"mesma publicacao",estado:{bloco_atual:"boas-vindas",versao_publicada_em:atual},esperado:true},
  {nome:"publicacao antiga",estado:{bloco_atual:"boas-vindas",versao_publicada_em:"2026-10-19T18:00:00.000Z"},esperado:false},
  {nome:"versao ausente",estado:{bloco_atual:"boas-vindas"},esperado:false},
  {nome:"versao invalida",estado:{bloco_atual:"boas-vindas",versao_publicada_em:"invalida"},esperado:false}
 ].map(t=>({...t,obtido:estadoCompativelComPublicado(t.estado,atual)}));
 return Response.json({ok:testes.every(t=>t.esperado===t.obtido),testes,somenteLeitura:true,mensagensEnviadas:0});
}
