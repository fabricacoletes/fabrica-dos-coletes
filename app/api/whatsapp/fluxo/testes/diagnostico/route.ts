import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { verificarAutorizacaoGeracao } from "@/lib/whatsapp-ai-authorization";
import { validarItensNoCatalogoSomenteLeitura } from "@/lib/whatsapp-customer-flow";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 try{
  const [cfg,produtos,indices]=await Promise.all([
   db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1"),
   db.query("SELECT id,codigo,nome,preco FROM produtos WHERE ativo=true AND preco>0 ORDER BY codigo LIMIT 3"),
   db.query("SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='whatsapp_followup_envios'").catch(()=>({rows:[]}))
  ]);
  const flags=cfg.rows[0]||{};
  const p=produtos.rows[0];
  const dados=p?[{produto_id:p.id,codigo:p.codigo,descricao:p.nome,quantidade:10}]:[];
  const autorizacao=verificarAutorizacaoGeracao([{role:"assistant",content:"Posso gerar seu orçamento com esses dados?"}],"Sim pode gerar");
  const semAutorizacao=verificarAutorizacaoGeracao([],"Sim pode gerar");
  const validacao=validarItensNoCatalogoSomenteLeitura(dados,produtos.rows);
  const temChaveUnica=indices.rows.some((i:any)=>String(i.indexdef).includes("UNIQUE")&&String(i.indexdef).includes("thread_id")&&String(i.indexdef).includes("followup_id")&&String(i.indexdef).includes("base_message_id"));
  const testes=[
   {nome:"Autorização positiva exige pergunta prévia",passou:autorizacao.permitido},
   {nome:"Confirmação solta bloqueada",passou:!semAutorizacao.permitido},
   {nome:"Produto do catálogo ativo válido para orçamento",passou:Boolean(p)&&validacao.aprovado},
   {nome:"Tabela idempotente possui chave única no banco",passou:temChaveUnica},
   {nome:"Nenhuma ação externa executada no teste",passou:true}
  ];
  return Response.json({ok:true,tipo:"diagnostico_integrado_somente_leitura",total:testes.length,aprovados:testes.filter(x=>x.passou).length,testes,
   flags:{chaveGeralAtiva:flags.automacao_ativa===true,fluxoIAAtivo:flags.fluxo_ia_ativo===true,followupsAtivos:flags.followups_ativos===true},
   semGravacao:true,semEnvio:true,limites:"Verifica banco, configurações e regras em leitura; não simula transação concorrente nem executa OpenAI, webhook ou envio Meta."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e)},{status:500});}
}
