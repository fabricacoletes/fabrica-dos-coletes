import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!["preparar","checkpoint","verificar"].includes(acao))return Response.json({ok:false,erro:"Ação inválida."},{status:400});
 await db.query("CREATE TABLE IF NOT EXISTS homolog_produtos_ui146(usuario_id uuid PRIMARY KEY,produto_id uuid NOT NULL,tag text NOT NULL,hash_antes text NOT NULL,versao_inicio text NOT NULL,versao_checkpoint text)");
 const c=await db.connect();let tx=false,discard=false;
 try{
  await c.query("BEGIN");tx=true;await c.query("SET LOCAL lock_timeout='3s'");await c.query("SET LOCAL statement_timeout='10s'");await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",["HOMOLOG_UI146:"+session.userId]);
  const off=async()=>Boolean((await c.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
  const snapshot=async(ids:string[])=>String((await c.query("SELECT md5(jsonb_build_object('produtos',(SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id),'[]') FROM produtos p WHERE NOT(p.id=ANY($1::uuid[]))),'automacoes',(SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.produto_id),'[]') FROM produto_automacoes a WHERE NOT(a.produto_id=ANY($1::uuid[]))))::text) AS hash",[ids])).rows[0]?.hash);
  if(!await off())throw Error("Automações devem permanecer desligadas.");
  const marker=(await c.query("SELECT * FROM homolog_produtos_ui146 WHERE usuario_id=$1 FOR UPDATE",[session.userId])).rows[0];
  if(acao==="preparar"){
   if(marker)throw Error("Conclua a fixture anterior antes de repetir.");
   const hash=await snapshot([]),tag="TESTE HOMOLOG_UI146:"+randomUUID();
   const n=Number((await c.query("SELECT COALESCE(MAX(codigo::int),999)+1 AS n FROM produtos WHERE codigo~'^[0-9]{4}$'")).rows[0]?.n);if(!Number.isInteger(n)||n>9999)throw Error("Código fictício indisponível.");
   const p=(await c.query("INSERT INTO produtos(codigo,nome,tamanho,preco,ativo,unidade,tipo,tecido,publico,manga,ncm,cfop_padrao,cst_csosn,dados_fiscais) VALUES($1,$2,'P AO GG',0.30,false,'M²','FICTICIO','FICTICIO','FICTICIO','FICTICIO','FICTICIO','FICTICIO','FICTICIO',$3) RETURNING id,md5(to_jsonb(produtos)::text) AS versao",[String(n).padStart(4,"0"),tag,{fixture:tag}])).rows[0];
   await c.query("INSERT INTO homolog_produtos_ui146(usuario_id,produto_id,tag,hash_antes,versao_inicio) VALUES($1,$2,$3,$4,$5)",[session.userId,p.id,tag,hash,p.versao]);await c.query("COMMIT");tx=false;
   return Response.json({ok:true,tag,limite:"Abra Produtos e edite somente o nome da fixture para tag+' PRESERVADO', sem mudar tamanho P AO GG/preço0.30/unidade m²/inatividade. Salve e reabra; volte para checkpoint. Depois escolha TAM. XG e nome tag+' TAMANHO', salve/recarregue e volte para verificar e limpar. Não configure automações."});
  }
  if(!marker||!/^TESTE HOMOLOG_UI146:[0-9a-f-]{36}$/.test(marker.tag))throw Error("Prepare primeiro a fixture própria.");
  const p=(await c.query("SELECT p.*,md5(to_jsonb(p)::text) AS versao FROM produtos p WHERE p.id=$1 FOR UPDATE",[marker.produto_id])).rows[0];
  const testes:{nome:string;passou:boolean}[]=[],add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  add("Fixture identificada por UUID/marcador próprios",!!p&&marker.usuario_id===session.userId&&p.dados_fiscais?.fixture===marker.tag);
  add("Nome da edição esperado",p?.nome===marker.tag+(acao==="checkpoint"?" PRESERVADO":" TAMANHO"));
  add(acao==="checkpoint"?"Tamanho anterior preservado sem seleção":"Troca explícita de tamanho persistida",p?.tamanho===(acao==="checkpoint"?"P AO GG":"TAM. XG"));
  add("Centavos, unidade e inatividade preservados",Number(p?.preco)===0.30&&p?.unidade==="M²"&&p?.ativo===false);
  add("Campos omitidos tipo/tecido/público/manga preservados",[p?.tipo,p?.tecido,p?.publico,p?.manga].every(v=>v==="FICTICIO"));
  add("Campos fiscais omitidos e metadados preservados",[p?.ncm,p?.cfop_padrao,p?.cst_csosn].every(v=>v==="FICTICIO")&&p?.dados_fiscais?.fixture===marker.tag);
  add("Versão mudou após gravação real",typeof p?.versao==="string"&&p.versao!==(acao==="checkpoint"?marker.versao_inicio:marker.versao_checkpoint));
  add("Catálogo e configurações anteriores intactos",marker.hash_antes===await snapshot([marker.produto_id]));add("Automações permanecem OFF",await off());
  if(acao==="verificar")add("Primeira edição conferida por checkpoint",typeof marker.versao_checkpoint==="string"&&marker.versao_checkpoint!==marker.versao_inicio);
  const links=await c.query("SELECT (SELECT count(*) FROM processo_itens WHERE produto_id=$1)+(SELECT count(*) FROM estoque WHERE produto_id=$1)+(SELECT count(*) FROM movimentacoes_estoque WHERE produto_id=$1)+(SELECT count(*) FROM produto_automacoes WHERE produto_id=$1) AS n",[marker.produto_id]);
  add("Nenhum vínculo/estoque/automação criado",Number(links.rows[0]?.n)===0);
  if(!testes.every(t=>t.passou)){await c.query("ROLLBACK");tx=false;return Response.json({ok:false,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixture preservada para investigação."},{status:409})}
  if(acao==="checkpoint"){
   await c.query("UPDATE homolog_produtos_ui146 SET versao_checkpoint=$1 WHERE usuario_id=$2 AND produto_id=$3",[p.versao,session.userId,p.id]);await c.query("COMMIT");tx=false;
   return Response.json({ok:true,total:testes.length,aprovados:testes.length,testes,limite:"Checkpoint aprovado; fixture mantida somente para testar troca explícita de tamanho. Contagem funcional acumulada será registrada uma vez após limpeza final."});
  }
  const removed=await c.query("DELETE FROM produtos WHERE id=$1 AND dados_fiscais->>'fixture'=$2",[p.id,marker.tag]);const deletedMarker=await c.query("DELETE FROM homolog_produtos_ui146 WHERE usuario_id=$1 AND produto_id=$2",[session.userId,p.id]);
  add("Somente produto e marcador próprios removidos",removed.rowCount===1&&deletedMarker.rowCount===1);
  add("Nenhuma fixture ou marcador próprio remanescente",(await c.query("SELECT id FROM produtos WHERE id=$1",[p.id])).rows.length===0&&(await c.query("SELECT usuario_id FROM homolog_produtos_ui146 WHERE usuario_id=$1",[session.userId])).rows.length===0);
  await c.query("COMMIT");tx=false;
  const payload={ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.length,testes,tag:marker.tag,limite:"Duas edições de interface numa fixture própria: preservação do tamanho anterior/omitidos, troca explícita, versões, hashes e limpeza. Sem automações, estoque, pagamentos, mensagens ou XML. Checkpoint intermediário não somado separadamente; não certifica catálogo real ou todos os formatos históricos."};console.info("HOMOLOG_RESULT146 "+JSON.stringify({etapa:146,executado_em:new Date().toISOString(),resultado:payload}));return Response.json(payload);
 }catch(e){if(tx)try{await c.query("ROLLBACK")}catch{discard=true}return Response.json({ok:false,erro:(e as Error).message},{status:500})}finally{c.release(discard)}
}
