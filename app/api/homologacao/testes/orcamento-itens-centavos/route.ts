import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const tag="HOMOLOG_API103:"+randomUUID(),testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 let customer:string|undefined,erro:string|undefined;
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 const cleanup=async()=>{
  if(!customer)return;const cx=await db.connect();try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='5s'");
   const c=await cx.query("SELECT id FROM clientes WHERE id=$1 AND observacoes=$2 AND nome='Cliente Ficticio API103' AND ativo=false FOR UPDATE",[customer,tag]);if(c.rowCount!==1)throw Error("Identidade da fixture divergente; preservada");
   const own=await cx.query("SELECT id,valor_pago,data_inicio_producao,estoque_baixado_em,fase FROM processos WHERE cliente_id=$1 AND vendedor_id=$2 FOR UPDATE",[customer,session.userId]);
   if(own.rows.some(p=>Number(p.valor_pago)!==0||p.data_inicio_producao!=null||p.estoque_baixado_em!=null||p.fase!=="ORCAMENTO"))throw Error("Efeitos inesperados; fixtures preservadas");const ids=own.rows.map(p=>p.id);
   if((await cx.query("SELECT id FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount||(await cx.query("SELECT id FROM eventos_calendario WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount)throw Error("Lançamentos inesperados; fixtures preservadas");
   await cx.query("DELETE FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[ids]);await cx.query("DELETE FROM processo_itens WHERE processo_id=ANY($1::uuid[])",[ids]);await cx.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND cliente_id=$2",[ids,customer]);
   await cx.query("DELETE FROM clientes WHERE id=$1 AND observacoes=$2 AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[customer,tag]);await cx.query("COMMIT");
  }catch(e){await cx.query("ROLLBACK");throw e}finally{cx.release()}
 };
 try{
  if(!await off())return Response.json({ok:false,erro:"Automações ligadas"},{status:409});add("Automações desligadas no início",true);
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível");const port=Number(process.env.PORT||8080);
  const call=async(method:string,path:string,body?:unknown)=>{const r=await fetch("http://127.0.0.1:"+port+path,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});return {status:r.status,data:await r.json().catch(()=>({}))}};
  customer=(await db.query("INSERT INTO clientes(nome,observacoes,ativo,recebe_campanhas) VALUES('Cliente Ficticio API103',$1,false,false) RETURNING id",[tag])).rows[0].id;
  const line={descricao:tag,quantidade:1.25,valor_unitario:0.01,desconto:0};
  const base={cliente_id:customer,vendedor_id:session.userId,origem:tag,observacoes:tag,equipe_empresa:"TESTE API103",prazo_dias_uteis:7,itens:[line,line]};
  const cases:[string,unknown][]=[
   ["corpo nulo",null],["corpo array",[]],["cliente objeto",{...base,cliente_id:{}}],["vendedor malformado",{...base,vendedor_id:"invalido"}],
   ["lista vazia",{...base,itens:[]}],["item nulo",{...base,itens:[null]}],["item array",{...base,itens:[[]]}],
   ...[["quantidade booleana",{quantidade:true}],["quantidade nula",{quantidade:null}],["quantidade zero",{quantidade:0}],["preço booleano",{valor_unitario:true}],["preço nulo",{valor_unitario:null}],["preço array",{valor_unitario:[]}],["preço subcentavo",{valor_unitario:0.001}],["preço subcentavo textual",{valor_unitario:"0.001"}],["desconto booleano",{desconto:true}],["desconto subcentavo",{desconto:0.001}],["descrição objeto",{descricao:{}}],["produto malformado",{produto_id:"bad"}]].map(([name,patch])=>[String(name),{...base,itens:[{...line,...patch as object}]}] as [string,unknown]),
   ["equipe objeto",{...base,equipe_empresa:{}}],["observação objeto",{...base,observacoes:{}}],["origem booleana",{...base,origem:false}],["prazo booleano",{...base,prazo_dias_uteis:true}],["prazo fracionário",{...base,prazo_dias_uteis:1.5}],["desconto total booleano",{...base,desconto_total:true}],
   ["vendedor inexistente",{...base,vendedor_id:randomUUID()}],["produto inexistente",{...base,itens:[{...line,produto_id:randomUUID()}]}],
  ];
  const count=async()=>Number((await db.query("SELECT count(*)::int AS n FROM processos WHERE cliente_id=$1",[customer])).rows[0].n);
  for(const [name,body] of cases){const r=await call("POST","/api/orcamentos",body);evidencias.push({method:"POST",caso:name,...r});add("POST rejeita "+name,r.status===400&&r.data.ok===false);add("POST "+name+" não grava orçamento",await count()===0);}
  const created=await call("POST","/api/orcamentos",base);const id=created.data.id;add("POST válido cria somente um orçamento próprio",created.status===201&&typeof id==="string"&&await count()===1);if(!id)throw Error("Orçamento válido não criado");
  const versionOf=async()=>{const r=await call("GET","/api/orcamentos/"+id);const v=r.data.orcamento?.versao;if(r.status!==200||typeof v!=="string"||!/^[a-f0-9]{32}$/.test(v))throw Error("Versão atual da fixture indisponível");return v;};
  const money=async()=>(await db.query("SELECT p.valor_total,(SELECT SUM(subtotal) FROM processo_itens WHERE processo_id=p.id) AS soma,(SELECT count(*)::int FROM processo_itens WHERE processo_id=p.id) AS itens FROM processos p WHERE id=$1",[id])).rows[0];
  const first=await money();add("POST soma centavos arredondados por item",Number(first.valor_total)===0.02&&Number(first.soma)===0.02&&first.itens===2);
  const snapshot=async()=>JSON.stringify((await db.query("SELECT to_jsonb(p) AS dados,(SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM processo_itens i WHERE processo_id=p.id) AS itens,(SELECT count(*)::int FROM processo_historico WHERE processo_id=p.id) AS historico FROM processos p WHERE id=$1",[id])).rows[0]);const original=await snapshot();
  const editCases=cases.filter(([name])=>!["vendedor inexistente","produto inexistente","origem booleana"].includes(name));
  for(const [name,body] of editCases){const r=await call("PUT","/api/orcamentos/"+id,body&&typeof body==="object"&&!Array.isArray(body)?{...(body as Record<string,unknown>),versao:await versionOf()}:body);evidencias.push({method:"PUT",caso:name,...r});add("PUT rejeita "+name,r.status===400&&r.data.ok===false);add("PUT "+name+" preserva pedido, itens e histórico",await snapshot()===original);}
  const edited=await call("PUT","/api/orcamentos/"+id,{...base,versao:await versionOf(),itens:[{...line,valor_unitario:"0.30"},{...line,valor_unitario:"0.30"}]});const last=await money();
  add("PUT válido mantém quantidade fracionária e strings monetárias",edited.status===200&&last.itens===2);
  add("PUT mantém total igual à soma dos subtotais em centavos",Number(last.valor_total)===0.76&&Number(last.soma)===0.76);
  const get=await call("GET","/api/orcamentos/"+id);add("GET real devolve total e itens reconciliados",get.status===200&&Number(get.data.orcamento?.valor_total)===0.76&&get.data.orcamento?.itens?.length===2);
  add("Nenhum pagamento ou início de produção",(await db.query("SELECT id FROM pagamentos WHERE processo_id=$1",[id])).rowCount===0&&(await db.query("SELECT id FROM processos WHERE id=$1 AND (valor_pago<>0 OR data_inicio_producao IS NOT NULL OR estoque_baixado_em IS NOT NULL)",[id])).rowCount===0);
 }catch(e){erro=String(e).slice(0,280)}
 finally{try{await cleanup()}catch(e){erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,280)}}
 add("Orçamentos próprios removidos",(await db.query("SELECT id FROM processos WHERE cliente_id=$1",[customer||null])).rowCount===0);add("Cliente próprio removido",(await db.query("SELECT id FROM clientes WHERE observacoes=$1",[tag])).rowCount===0);add("Automações continuam desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"POST/PUT/GET reais, entradas inválidas e referências inexistentes sem gravação, quantidades fracionárias e totais reconciliados por item. Desconto por item mantém piso zero. Desconto global/PDF, limites de payload, semântica de catálogo e toda concorrência ficam pendentes. Fixtures próprias; sem mensagens ou pagamentos."};
 console.info("HOMOLOG_RESULT103 "+JSON.stringify({etapa:103,tag,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:200,headers:{"Cache-Control":"no-store"}});
}
