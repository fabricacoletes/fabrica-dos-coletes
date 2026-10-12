import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const tag="HOMOLOG_API107:"+randomUUID(),testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 let customer:string|undefined,erro:string|undefined;
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 const cleanup=async()=>{
  if(!customer)return;const cx=await db.connect();try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='5s'");
   const c=await cx.query("SELECT id FROM clientes WHERE id=$1 AND observacoes=$2 AND nome='Cliente Ficticio API107' AND ativo=false FOR UPDATE",[customer,tag]);if(c.rowCount!==1)throw Error("Identidade da fixture divergente; preservada");
   const own=await cx.query("SELECT id,valor_pago,data_inicio_producao,estoque_baixado_em,fase FROM processos WHERE cliente_id=$1 AND vendedor_id=$2 FOR UPDATE",[customer,session.userId]);
   if(own.rows.some(p=>Number(p.valor_pago)!==0||p.data_inicio_producao!=null||p.estoque_baixado_em!=null||!["ORCAMENTO","VENDA"].includes(p.fase)))throw Error("Efeitos inesperados; fixtures preservadas");const ids=own.rows.map(p=>p.id);
   if((await cx.query("SELECT id FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount||(await cx.query("SELECT id FROM eventos_calendario WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount)throw Error("Lançamentos inesperados; fixtures preservadas");
   await cx.query("DELETE FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[ids]);await cx.query("DELETE FROM processo_itens WHERE processo_id=ANY($1::uuid[])",[ids]);await cx.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND cliente_id=$2",[ids,customer]);
   await cx.query("DELETE FROM clientes WHERE id=$1 AND observacoes=$2 AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[customer,tag]);await cx.query("COMMIT");
  }catch(e){await cx.query("ROLLBACK");throw e}finally{cx.release()}
 };
 try{
  if(!await off())return Response.json({ok:false,erro:"Automações ligadas"},{status:409});add("Automações desligadas no início",true);
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível");const port=Number(process.env.PORT||8080);
  const call=async(method:string,path:string,body?:unknown)=>{const r=await fetch("http://127.0.0.1:"+port+path,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});return {status:r.status,data:await r.json().catch(()=>({}))}};
  customer=(await db.query("INSERT INTO clientes(nome,observacoes,ativo,recebe_campanhas) VALUES('Cliente Ficticio API107',$1,false,false) RETURNING id",[tag])).rows[0].id;
  const item={descricao:tag,quantidade:1,valor_unitario:0.01,desconto:0};
  const base={cliente_id:customer,vendedor_id:session.userId,origem:tag,observacoes:tag,equipe_empresa:"TESTE API107",prazo_dias_uteis:7,itens:[item],desconto_total:0};
  const cases:[string,unknown][]=[["501itens",{...base,itens:Array(501).fill(item)}],["descrição2001",{...base,itens:[{...item,descricao:"a".repeat(2001)}]}],["observações20001",{...base,observacoes:"a".repeat(20001)}],["equipe201",{...base,equipe_empresa:"a".repeat(201)}],["origem201",{...base,origem:"a".repeat(201)}]];
  const count=async()=>Number((await db.query("SELECT count(*)::int AS n FROM processos WHERE cliente_id=$1",[customer])).rows[0].n);
  for(const [name,body] of cases){const r=await call("POST","/api/orcamentos",body);evidencias.push({method:"POST",caso:name,...r});add("POST rejeita "+name,r.status===400);add("POST sem gravação "+name,await count()===0);}
  const big=await call("POST","/api/orcamentos",{...base,observacoes:"á".repeat(600000)});evidencias.push({method:"POST",caso:"UTF8maior1MB",...big});add("POST maior1MB retorna413 dohandler",big.status===413&&big.data.erro==="Dados do orçamento excedem o limite de 1 MB.");add("POST maior1MB sem gravação",await count()===0);
  const created=await call("POST","/api/orcamentos",{...base,itens:Array(500).fill(item)}),id=created.data.id;add("POST aceita exatamente500itens",created.status===201&&Boolean(id));if(!id)throw Error("Fixture não criada");
  const read=await call("GET","/api/orcamentos/"+id);add("GET confirma500itens e total5",read.status===200&&read.data.orcamento?.itens?.length===500&&Number(read.data.orcamento?.valor_total)===5);
  const version=read.data.orcamento?.versao;
  const snapshot=async()=>JSON.stringify((await db.query("SELECT to_jsonb(p) AS dados,(SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM processo_itens i WHERE processo_id=p.id) AS itens,(SELECT count(*)::int FROM processo_historico WHERE processo_id=p.id) AS historico FROM processos p WHERE id=$1",[id])).rows[0]);const original=await snapshot();
  for(const [name,body] of cases){const r=await call("PUT","/api/orcamentos/"+id,{...(body as Record<string,unknown>),versao:version});evidencias.push({method:"PUT",caso:name,...r});add("PUT rejeita "+name,r.status===400);add("PUT preserva processo/itens/histórico "+name,await snapshot()===original);}
  const largeEdit=await call("PUT","/api/orcamentos/"+id,{...base,versao:version,observacoes:"á".repeat(600000)});evidencias.push({method:"PUT",caso:"UTF8maior1MB",...largeEdit});add("PUT maior1MB retorna413 dohandler",largeEdit.status===413&&largeEdit.data.erro==="Dados do orçamento excedem o limite de 1 MB.");add("PUT maior1MB preserva processo/itens/histórico",await snapshot()===original);
  const largePatch=await call("PATCH","/api/orcamentos/"+id,{versao:version,status:"EM_NEGOCIACAO",extra:"á".repeat(600000)});
  evidencias.push({method:"PATCH",caso:"UTF8maior1MB",...largePatch});
  add("PATCH maior1MB retorna413",largePatch.status===413&&largePatch.data.erro==="Dados do orçamento excedem o limite de 1 MB.");
  add("PATCH maior1MB preserva processo/itens/histórico",await snapshot()===original);
  const valid=await call("PUT","/api/orcamentos/"+id,{...base,versao:version,observacoes:"a".repeat(20000),equipe_empresa:"a".repeat(200)});const final=await call("GET","/api/orcamentos/"+id);add("PUT no limite textual funciona após rejeições",valid.status===200&&final.data.orcamento?.observacoes?.length===20000&&final.data.orcamento?.equipe_empresa?.length===200&&final.data.orcamento?.itens?.length===1);
  add("Nenhum pagamento/produção/estoque/calendário",(await db.query("SELECT id FROM processos WHERE id=$1 AND (valor_pago<>0 OR data_inicio_producao IS NOT NULL OR estoque_baixado_em IS NOT NULL)",[id])).rowCount===0&&(await db.query("SELECT id FROM pagamentos WHERE processo_id=$1",[id])).rowCount===0&&(await db.query("SELECT id FROM eventos_calendario WHERE processo_id=$1",[id])).rowCount===0);
 }catch(e){erro=String(e).slice(0,280)}
 finally{try{await cleanup()}catch(e){erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,280)}}
 add("Orçamentos próprios removidos",(await db.query("SELECT id FROM processos WHERE cliente_id=$1",[customer||null])).rowCount===0);add("Cliente próprio removido",(await db.query("SELECT id FROM clientes WHERE observacoes=$1",[tag])).rowCount===0);add("Automações continuam desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"POST/PUT/GETHTTP local reais:500itens aceitos,501rejeitados, limites de texto,UTF8maior1MB retorna413 e preserva estado. Contagem real debytes não depende doContent-Length. Não certifica limites doproxyRailway ou outrasrotas, DoS distribuído/ratelimit e PDF com500itens. Fixtures próprias,sem pagamentos/mensagens."};
 console.info("HOMOLOG_RESULT107 "+JSON.stringify({etapa:107,tag,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:payload.ok?200:409,headers:{"Cache-Control":"no-store"}});
}
