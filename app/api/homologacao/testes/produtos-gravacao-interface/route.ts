import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {ensureProdutosUI145} from "@/lib/homologacao-produtos-gravacao";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!["preparar","verificar"].includes(acao))return Response.json({ok:false,erro:"Ação inválida."},{status:400});
 await ensureProdutosUI145();const c=await db.connect();let tx=false,discard=false;
 try{
  await c.query("BEGIN");tx=true;await c.query("SET LOCAL lock_timeout='3s'");await c.query("SET LOCAL statement_timeout='10s'");await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",["HOMOLOG_UI145:"+session.userId]);
  const off=async()=>Boolean((await c.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
  const snapshot=async(ids:string[])=>String((await c.query("SELECT md5(jsonb_build_object('produtos',(SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id),'[]') FROM produtos p WHERE NOT(p.id=ANY($1::uuid[]))),'automacoes',(SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.produto_id),'[]') FROM produto_automacoes a WHERE NOT(a.produto_id=ANY($1::uuid[]))))::text) AS hash",[ids])).rows[0]?.hash);
  if(!await off())throw Error("Automações devem permanecer desligadas.");
  const marker=(await c.query("SELECT * FROM homolog_produtos_ui145 WHERE usuario_id=$1 FOR UPDATE",[session.userId])).rows[0];
  if(acao==="preparar"){
   if(marker)throw Error("Conclua a fixture anterior antes de repetir.");
   const hash=await snapshot([]),tag="TESTE HOMOLOG_UI145:"+randomUUID(),nomeNovo=tag+" NOVO",nomeEdicao=tag+" EDICAO";
   const n=Number((await c.query("SELECT COALESCE(MAX(codigo::int),999)+1 AS n FROM produtos WHERE codigo~'^[0-9]{4}$'")).rows[0]?.n);if(!Number.isInteger(n)||n>9999)throw Error("Código fictício indisponível.");
   const p=(await c.query("INSERT INTO produtos(codigo,nome,preco,ativo,unidade,dados_fiscais) VALUES($1,$2,0.01,true,'UN',$3) RETURNING id",[String(n).padStart(4,"0"),nomeEdicao,{fixture:tag}])).rows[0];
   await c.query("INSERT INTO homolog_produtos_ui145(usuario_id,tag,nome_novo,nome_edicao,produto_edicao,hash_antes) VALUES($1,$2,$3,$4,$5,$6)",[session.userId,tag,nomeNovo,nomeEdicao,p.id,hash]);await c.query("COMMIT");tx=false;
   return Response.json({ok:true,nomeNovo,nomeEdicao,limite:"Em Produtos, cadastre exatamente nomeNovo com preço0.01 e ativo. Após503 pós-commit, confira erro/Salvar bloqueado, cancele e confira cadastro único na lista. Edite nomeEdicao para nomeEdicao+' EDITADO', mantenha preço0.01/ativo; após503 confira erro/bloqueio, cancele e reabra com nome salvo. Não configure automações. Volte para conferir e limpar as duas fixtures próprias."});
  }
  if(!marker||!/^TESTE HOMOLOG_UI145:[0-9a-f-]{36}$/.test(marker.tag))throw Error("Prepare primeiro a fixture própria.");
  const ids=[marker.produto_novo,marker.produto_edicao].filter(Boolean) as string[];
  const rows=(await c.query("SELECT * FROM produtos WHERE id=ANY($1::uuid[]) FOR UPDATE",[ids])).rows;
  const novo=rows.find(p=>p.id===marker.produto_novo),edicao=rows.find(p=>p.id===marker.produto_edicao);
  const testes:{nome:string;passou:boolean}[]=[],add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  add("Marcador exclusivo do operador",marker.usuario_id===session.userId&&marker.nome_novo===marker.tag+" NOVO"&&marker.nome_edicao===marker.tag+" EDICAO");
  add("CadastroHTTP gravado antes da resposta503",marker.falhou_novo===true&&novo?.nome===marker.nome_novo);
  add("EdiçãoHTTP gravada antes da resposta503",marker.falhou_edicao===true&&edicao?.nome===marker.nome_edicao+" EDITADO");
  add("Cadastro próprio permanece único",Number((await c.query("SELECT count(*) AS n FROM produtos WHERE nome=$1",[marker.nome_novo])).rows[0]?.n)===1);
  add("Duas fixtures preservam preço/ativo/unidade",rows.length===2&&rows.every(p=>Number(p.preco)===0.01&&p.ativo===true&&p.unidade==="UN"));
  add("Fixture da edição preserva metadado próprio",edicao?.dados_fiscais?.fixture===marker.tag);
  const links=await c.query("SELECT (SELECT count(*) FROM processo_itens WHERE produto_id=ANY($1::uuid[]))+(SELECT count(*) FROM estoque WHERE produto_id=ANY($1::uuid[]))+(SELECT count(*) FROM movimentacoes_estoque WHERE produto_id=ANY($1::uuid[]))+(SELECT count(*) FROM produto_automacoes WHERE produto_id=ANY($1::uuid[])) AS n",[ids]);
  add("Fixtures não criaram vínculos/estoque/automação",Number(links.rows[0]?.n)===0);
  add("Catálogo e configurações anteriores intactos",marker.hash_antes===await snapshot(ids));add("Automações permanecem OFF",await off());
  if(!testes.every(t=>t.passou)){await c.query("ROLLBACK");tx=false;return Response.json({ok:false,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixtures preservadas para investigação. Não eliminar registros com identidade ou vínculos divergentes."},{status:409})}
  const removed=await c.query("DELETE FROM produtos WHERE id=ANY($1::uuid[]) AND nome=ANY($2::text[])",[ids,[marker.nome_novo,marker.nome_edicao+" EDITADO"]]);
  const deletedMarker=await c.query("DELETE FROM homolog_produtos_ui145 WHERE usuario_id=$1 AND tag=$2",[session.userId,marker.tag]);
  add("Duas fixtures e somente marcador próprio removidos",removed.rowCount===2&&deletedMarker.rowCount===1);
  add("Nenhuma fixture ou marcador próprio remanescente",(await c.query("SELECT id FROM produtos WHERE id=ANY($1::uuid[])",[ids])).rows.length===0&&(await c.query("SELECT usuario_id FROM homolog_produtos_ui145 WHERE usuario_id=$1",[session.userId])).rows.length===0);
  await c.query("COMMIT");tx=false;
  const payload={ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,tag:marker.tag,limite:"POST/PUT da interface recebem503 controlado depois da gravação real de produtos próprios. Bloqueio/erro/reabertura observados no navegador; não repete envio. Hash público e limpeza exclusiva; sem estoque, produção, pagamentos, mensagens ou automações. Não certifica perda real de rede, retomada do rascunho após fechar aba ou configuração de automações."};console.info("HOMOLOG_RESULT145 "+JSON.stringify({etapa:145,executado_em:new Date().toISOString(),resultado:payload}));return Response.json(payload);
 }catch(e){if(tx)try{await c.query("ROLLBACK")}catch{discard=true}return Response.json({ok:false,erro:(e as Error).message},{status:500})}finally{c.release(discard)}
}
