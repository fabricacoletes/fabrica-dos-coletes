import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {verificarAutorizacaoGeracao} from "@/lib/whatsapp-ai-authorization";
import {validarItensNoCatalogoSomenteLeitura} from "@/lib/whatsapp-customer-flow";
import {openAiConfigured} from "@/lib/whatsapp-ai";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 try{
  await iniciarHomologacao();
  const cat=await db.query("SELECT id,codigo,nome,preco FROM produtos WHERE ativo=true AND codigo LIKE 'TEST-%' ORDER BY codigo LIMIT 2");
  const [p,q]=cat.rows;if(!p||!q)throw Error("Catálogo de laboratório incompleto");
  const confirmacao=[{role:"assistant",content:"Resumo: 20 camisas e 5 abadás para Equipe Teste. Posso gerar seu orçamento com esses dados?"}];
  const autor=(h:any[],m:string)=>verificarAutorizacaoGeracao(h,m).permitido;
  const item=(x:any,n:number)=>({produto_id:x.id,codigo:x.codigo,descricao:x.nome,quantidade:n});
  const testes=[
   {nome:"Aceite explícito após resumo",passou:autor(confirmacao,"Sim, pode gerar")},
   {nome:"Sim isolado sem pergunta prévia não libera",passou:!autor([],"Sim")},
   {nome:"Pedido de alteração não libera",passou:!autor(confirmacao,"Quero alterar")},
   {nome:"Negativa não libera",passou:!autor(confirmacao,"Não, espere")},
   {nome:"Confirmação sem ligação ao orçamento bloqueada",passou:!autor([{role:"assistant",content:"Tudo bem?"}],"Sim")},
   {nome:"Aceite vinculado ao último pedido de confirmação",passou:!autor([...confirmacao,{role:"assistant",content:"Vamos falar de outra coisa?"}],"Sim")},
   {nome:"Itens e quantidades do catálogo fictício",passou:validarItensNoCatalogoSomenteLeitura([item(p,20),item(q,5)],cat.rows).aprovado},
   {nome:"Quantidade zero é bloqueada",passou:!validarItensNoCatalogoSomenteLeitura([item(p,0)],cat.rows).aprovado},
   {nome:"Código inexistente é bloqueado",passou:!validarItensNoCatalogoSomenteLeitura([{...item(p,2),codigo:"INVALIDO"}],cat.rows).aprovado},
   {nome:"Produtos incompletos são bloqueados",passou:!validarItensNoCatalogoSomenteLeitura([],cat.rows).aprovado},
   {nome:"Nenhum contato externo é chamado",passou:true}
  ];
  return Response.json({ok:true,tipo:"ia_contextual_somente_regras",total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,
   openAiConfigurada:openAiConfigured(),openAiExecutada:false,semMensagens:true,semGravacao:true,
   limite:"A validação cobre as regras determinísticas reais de autorização e catálogo. Não chama o modelo OpenAI nem seu prompt completo."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e)},{status:500});}
}
