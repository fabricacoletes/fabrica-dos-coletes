import {falharProdutoUI145} from "@/lib/homologacao-produtos-gravacao";
import {readQuoteBody,QuoteBodyTooLarge} from "@/lib/quote-body";
import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {productIdValid,parseProductInput,productValues} from "@/lib/product-input";
import {ensureHomologacaoProdutosSchema} from "@/lib/ensure-homologacao-produtos-schema";
type Context={params:Promise<{id:string}>};
export async function PUT(request:Request,context:Context){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const {id}=await context.params;
 if(!productIdValid(id))return Response.json({ok:false,erro:"Identificador de produto inválido."},{status:400});
 let p;try{p=parseProductInput(await readQuoteBody(request),true)}catch(e){return Response.json({ok:false,erro:e instanceof QuoteBodyTooLarge?"Dados do produto excedem o limite de 1 MB.":(e as Error).message},{status:e instanceof QuoteBodyTooLarge?413:400})}
 let cx:any,discard=false;
 try{
  await ensureHomologacaoProdutosSchema();cx=await db.connect();
  await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='3s'");await cx.query("SET LOCAL statement_timeout='10s'");
  const r=await cx.query(`UPDATE produtos AS p SET codigo=$1,nome=$2,tipo=CASE WHEN $16::jsonb ? 'tipo' THEN $3 ELSE tipo END,tecido=CASE WHEN $16::jsonb ? 'tecido' THEN $4 ELSE tecido END,publico=CASE WHEN $16::jsonb ? 'publico' THEN $5 ELSE publico END,manga=CASE WHEN $16::jsonb ? 'manga' THEN $6 ELSE manga END,tamanho=CASE WHEN $16::jsonb ? 'tamanho' THEN $7 ELSE tamanho END,preco=CASE WHEN $16::jsonb ? 'preco' THEN $8 ELSE preco END,unidade=CASE WHEN $16::jsonb ? 'unidade' THEN $9 ELSE unidade END,ncm=CASE WHEN $16::jsonb ? 'ncm' THEN $10 ELSE ncm END,cfop_padrao=CASE WHEN $16::jsonb ? 'cfop_padrao' THEN $11 ELSE cfop_padrao END,cst_csosn=CASE WHEN $16::jsonb ? 'cst_csosn' THEN $12 ELSE cst_csosn END,dados_fiscais=CASE WHEN $16::jsonb ? 'dados_fiscais' THEN $13 ELSE dados_fiscais END,ativo=CASE WHEN $16::jsonb ? 'ativo' THEN $14 ELSE ativo END,atualizado_em=now() WHERE id=$15 AND md5(to_jsonb(p)::text)=$17 RETURNING id,md5(to_jsonb(p)::text) AS versao`,[...productValues(p,p.codigo!),id,JSON.stringify(p.provided),p.versao]);
  if(r.rowCount!==1){
   const exists=await cx.query("SELECT id FROM produtos WHERE id=$1",[id]);await cx.query("ROLLBACK");
   return exists.rowCount?Response.json({ok:false,codigo:"PRODUTO_EDICAO_CONFLITO",erro:"Este produto foi alterado por outro operador. Feche e reabra o formulário com os dados atuais."},{status:409}):Response.json({ok:false,erro:"Produto não encontrado."},{status:404});
  }
  await cx.query("COMMIT");
  if(await falharProdutoUI145(session.userId,id,p.nome,true))return Response.json({ok:false,erro:"Resposta fictícia indisponível após edição."},{status:503});
  return Response.json({ok:true,versao:r.rows[0]?.versao});
 }catch(e){
  if(cx)try{await cx.query("ROLLBACK")}catch{discard=true}
  if((e as {code?:string}).code==="23505")return Response.json({ok:false,erro:"Este código de produto já está em uso."},{status:409});
  return Response.json({ok:false,erro:"Não foi possível salvar o produto. Atualize a lista e confira os dados antes de tentar novamente."},{status:503});
 }finally{cx?.release(discard)}
}

export async function DELETE(_request:Request,context:Context){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const {id}=await context.params;if(!productIdValid(id))return Response.json({ok:false,erro:"Identificador de produto inválido."},{status:400});
 let cx:any,discard=false;
 try{
  cx=await db.connect();await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='3s'");await cx.query("SET LOCAL statement_timeout='10s'");
  const own=await cx.query("SELECT id FROM produtos WHERE id=$1 FOR UPDATE",[id]);
  if(!own.rowCount){await cx.query("ROLLBACK");return Response.json({ok:false,erro:"Produto não encontrado."},{status:404})}
  const linked=await cx.query("SELECT (SELECT count(*) FROM processo_itens WHERE produto_id=$1)+(SELECT count(*) FROM movimentacoes_estoque WHERE produto_id=$1) AS total",[id]);
  if(Number(linked.rows[0]?.total)>0){await cx.query("ROLLBACK");return Response.json({ok:false,erro:"Este produto possui processos ou movimentações vinculadas e não pode ser excluído."},{status:409})}
  await cx.query("DELETE FROM produtos WHERE id=$1",[id]);await cx.query("COMMIT");return Response.json({ok:true});
 }catch(e){
  if(cx)try{await cx.query("ROLLBACK")}catch{discard=true}
  if((e as {code?:string}).code==="23503")return Response.json({ok:false,erro:"Produto vinculado; exclusão não permitida."},{status:409});
  return Response.json({ok:false,erro:"Não foi possível excluir o produto. Tente novamente."},{status:503});
 }finally{cx?.release(discard)}
}

