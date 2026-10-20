import {getSession} from "@/lib/auth";
import {obterFluxoPublicadoParaIA} from "@/lib/whatsapp-flow-runtime";
import {personalizarTextoDoFluxo} from "@/lib/whatsapp-customer-name";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const f=await obterFluxoPublicadoParaIA();
 const teste="Perfeito, {primeiro_nome}! Vamos continuar.";
 const amostras=[
  {cenario:"nome confirmado",resultado:personalizarTextoDoFluxo(teste,"Carlos Oliveira")},
  {cenario:"nome ausente",resultado:personalizarTextoDoFluxo(teste,null)}
 ];
 const blocos=f.nodes.filter(n=>n.type==="ai"&&String(n.text||"").trim());
 const nomeNosBlocos=blocos.filter(n=>/\{(?:primeiro_nome|nome_cliente)\}/i.test(String(n.text||"")));
 const candidatos=blocos.filter(n=>!nomeNosBlocos.some(a=>a.id===n.id)&&/^(perfeito|obrigad[oa]|entendi|ótimo|otimo|certo|excelente)[,!. ]/i.test(String(n.text||"").trim())).map(n=>({id:n.id,titulo:n.title,textoAtual:n.text})).slice(0,40);
 return Response.json({ok:f.disponivel,publicado_em:f.publicado_em,totalBlocos:blocos.length,comVariavel:nomeNosBlocos.map(n=>({id:n.id,titulo:n.title})),candidatosRevisao:candidatos,amostras,somenteLeitura:true,mensagensEnviadas:0,blocosAlterados:0},{headers:{"Cache-Control":"no-store"}});
}
