import { getSession } from "@/lib/auth";
import { camposPendentesOrcamento } from "@/lib/whatsapp-orcamento-pendencias";
import { mensagemColetaDoFluxo } from "@/lib/whatsapp-orcamento-mensagem";
import { obterFluxoPublicadoParaIA } from "@/lib/whatsapp-flow-runtime";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 if(!await getSession())return Response.json({ok:false},{status:401});
 const fluxo=await obterFluxoPublicadoParaIA();
 const texto=String(fluxo.nodes.find(n=>n.id==="solicitar-dados-orcamento-pos-catalogo")?.text||"");
 const casos=[
   {nome:"nenhum dado",dados:{}},
   {nome:"nome e produto",dados:{nome_cliente:"Carlos",itens_orcamento:[{descricao:"Coletes"}]}},
   {nome:"todos obrigatorios",dados:{nome_cliente:"Carlos",itens_orcamento:[{descricao:"Coletes",modelo:"Dupla face",quantidade:30}]}}
 ];
 const parcial=mensagemColetaDoFluxo(texto,casos[1].dados);
 const regressoes={
   quantidade_preservada:parcial.texto.includes("Quantidade de cada produto"),
   modelo_preservado:parcial.texto.includes("Modelo (face única ou dupla face)"),
   saudacao_sem_repeticao:!parcial.texto.includes("Perfeito, Carlos! 😊\\n\\nPerfeito!")
 };
 return Response.json({ok:Boolean(texto)&&Object.values(regressoes).every(Boolean),regressoes,publicado_em:fluxo.publicado_em,
  casos:casos.map(c=>({cenario:c.nome,pendencias:camposPendentesOrcamento(c.dados),
   resposta:mensagemColetaDoFluxo(texto,c.dados)})),
  nota:"Simulacao sem mensagens e sem gravacao"});
}
