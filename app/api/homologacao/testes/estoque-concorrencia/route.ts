import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {movimentarEstoque} from "@/lib/estoque";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações ligadas."},{status:409});
 const tag="HOMOLOG_ESTOQUE147:"+randomUUID(),testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 let id:string|undefined,erro:string|undefined,before:string|undefined;
 const snapshot=async()=>String((await db.query("SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]')) AS hash FROM produtos p WHERE dados_fiscais->>'fixture' IS DISTINCT FROM $1",[tag])).rows[0].hash);
 const state=async()=>{const res=await db.query("SELECT (SELECT quantidade_atual::text FROM estoque WHERE produto_id=$1) AS saldo,(SELECT count(*)::int FROM movimentacoes_estoque WHERE produto_id=$1) AS movimentos,(SELECT COALESCE(sum(quantidade),0)::text FROM movimentacoes_estoque WHERE produto_id=$1 AND tipo='ENTRADA') AS entradas",[id]);return res.rows[0]};
 const cleanup=async()=>{if(!id)return;const cx=await db.connect();let discard=false;try{
  await cx.query("BEGIN");await cx.query("SELECT set_config($1,$2,true)",["lock_timeout","3000ms"]);
  const own=await cx.query("SELECT id FROM produtos WHERE id=$1 AND nome=$2 AND ativo=false AND dados_fiscais->>'fixture'=$3 FOR UPDATE",[id,tag,tag]);
  if(own.rowCount!==1)throw Error("Identidade da fixture divergente; preservada.");
  const links=await cx.query("SELECT (SELECT count(*) FROM processo_itens WHERE produto_id=$1)+(SELECT count(*) FROM produto_automacoes WHERE produto_id=$1) AS n",[id]);
  if(Number(links.rows[0].n)!==0)throw Error("Produto possui vínculos inesperados; preservado.");
  const movements=await cx.query("SELECT id FROM movimentacoes_estoque WHERE produto_id=$1 AND observacao=$2 FOR UPDATE",[id,tag]);
  const total=await cx.query("SELECT count(*)::int AS n FROM movimentacoes_estoque WHERE produto_id=$1",[id]);
  if(Number(total.rows[0].n)!==movements.rowCount)throw Error("Movimentações alheias à fixture; preservadas.");
  await cx.query("DELETE FROM movimentacoes_estoque WHERE produto_id=$1 AND observacao=$2",[id,tag]);
  await cx.query("DELETE FROM estoque WHERE produto_id=$1",[id]);
  await cx.query("DELETE FROM produtos WHERE id=$1 AND nome=$2 AND dados_fiscais->>'fixture'=$3",[id,tag,tag]);
  await cx.query("COMMIT");
 }catch(e){try{await cx.query("ROLLBACK")}catch{discard=true}throw e}finally{cx.release(discard)}};
 try{
  before=await snapshot();add("Automações OFF no início",true);
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(path:string,body:unknown)=>{const r=await fetch("http://127.0.0.1:"+port+path,{method:"POST",headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});return {status:r.status,data:await r.json().catch(()=>({}))}};
  const available=(await db.query("SELECT n::text AS codigo FROM generate_series(1000,9998) n WHERE NOT EXISTS(SELECT 1 FROM produtos p WHERE p.codigo=n::text) ORDER BY n LIMIT 1")).rows[0]?.codigo;
  if(!available)throw Error("Código de fixture indisponível.");
  const created=await call("/api/produtos",{codigo:available,nome:tag,unidade:"UND",tamanho:"TAM. XG",preco:"0.01",ativo:false,dados_fiscais:{fixture:tag}});
  id=created.data.id;add("Produto de teste criado via API",created.status===201&&typeof id==="string");
  if(!id)throw Error("Fixture não criada: "+created.status);
  const first=await state();add("Primeira entrada começa sem linha de saldo",first.saldo===null&&first.movimentos===0);
  const body=(quantidade:string)=>({produto_id:id,tipo:"ENTRADA",quantidade,observacao:tag});
  for(let round=1;round<=3;round++){
   const [a,b]=await Promise.all([call("/api/estoque/movimentar",body("0.10")),call("/api/estoque/movimentar",body("0.20"))]);
   evidencias.push({round,status:[a.status,b.status],respostas:[a.data,b.data]});
   add("Rodada "+round+" duas entradas aprovadas",a.status===200&&b.status===200);
   const st=await state();add("Rodada "+round+" saldo decimal sem perda",Number(st.saldo)===(round*30)/100);
   add("Rodada "+round+" duas movimentações únicas",st.movimentos===round*2&&Number(st.entradas)===(round*30)/100);
  }
  const invalid=await call("/api/estoque/movimentar",body("-0.01"));add("Entrada negativa rejeitada",invalid.status===400);
  const badValue=await call("/api/estoque/movimentar",{...body("1"),valor:"invalido"});add("Valor inválido rejeitado",badValue.status===400);
  const after=await state();add("Rejeições preservam saldo e histórico",after.movimentos===6&&Number(after.saldo)===0.9);
  const cx=await db.connect();try{
   await cx.query("BEGIN");await cx.query("SELECT set_config($1,$2,true)",["lock_timeout","3000ms"]);
   await movimentarEstoque(cx,{produtoId:id,tipo:"SAIDA_AUTOMATICA",quantidade:0.15,observacao:tag,usuarioId:session.userId});
   await cx.query("COMMIT");add("Saída automática decimal aprovada",true);
  }catch(ex){await cx.query("ROLLBACK");add("Saída automática decimal aprovada",false);evidencias.push(String(ex))}finally{cx.release()}
  add("Saldo após saída de 0,15", Number((await state()).saldo)===0.75);
  const insufficient=await db.connect();try{
   await insufficient.query("BEGIN");
   let blocked=false;try{await movimentarEstoque(insufficient,{produtoId:id,tipo:"SAIDA_AUTOMATICA",quantidade:999,observacao:tag,usuarioId:session.userId})}catch{blocked=true}
   await insufficient.query("ROLLBACK");add("Saída sem saldo bloqueada",blocked);
  }finally{insufficient.release()}
  add("Saldo preservado após saída negada",Number((await state()).saldo)===0.75);
 }catch(ex){erro=String(ex).slice(0,300)}
 finally{
  try{await cleanup();add("Fixture e movimentos removidos",!id||(await db.query("SELECT id FROM produtos WHERE id=$1",[id])).rowCount===0&&(await db.query("SELECT produto_id FROM estoque WHERE produto_id=$1",[id])).rowCount===0&&(await db.query("SELECT id FROM movimentacoes_estoque WHERE produto_id=$1",[id])).rowCount===0)}catch(ex){erro=(erro?erro+"; ":"")+"Limpeza: "+String(ex).slice(0,240);add("Fixture e movimentos removidos",false)}
  if(before!==undefined)add("Catálogo preexistente preservado",await snapshot()===before);
 }
 add("Automações OFF ao final",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"API real: três pares de entradas concorrentes, primeira linha, saldo decimal, rejeições, saídas automáticas, isolamento e limpeza. Não testa corrida entre serviços separados nem carga distribuída."};
 console.info("HOMOLOG_RESULT147 "+JSON.stringify({etapa:147,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:payload.ok?200:409,headers:{"Cache-Control":"no-store"}});
}