import {readQuoteSnapshot} from "@/lib/quote-snapshot";
import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const tag="HOMOLOG_API106:"+randomUUID(),testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 let customer:string|undefined,erro:string|undefined;
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 const cleanup=async()=>{
  if(!customer)return;const cx=await db.connect();try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='5s'");
   const c=await cx.query("SELECT id FROM clientes WHERE id=$1 AND observacoes=$2 AND nome='Cliente Ficticio API106' AND ativo=false FOR UPDATE",[customer,tag]);if(c.rowCount!==1)throw Error("Identidade da fixture divergente; preservada");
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
  customer=(await db.query("INSERT INTO clientes(nome,observacoes,ativo,recebe_campanhas) VALUES('Cliente Ficticio API106',$1,false,false) RETURNING id",[tag])).rows[0].id;
  const base={cliente_id:customer,vendedor_id:session.userId,origem:tag,observacoes:tag,equipe_empresa:"TESTE API106",prazo_dias_uteis:7,itens:[{descricao:tag,quantidade:1,valor_unitario:10,desconto:0}],desconto_total:1};
  const created=await call("POST","/api/orcamentos",base),id=created.data.id;add("Fixture própria criada",created.status===201&&Boolean(id));if(!id)throw Error("Fixture não criada");
  const versionOf=async()=>{const r=await call("GET","/api/orcamentos/"+id);const v=r.data.orcamento?.versao;if(r.status!==200||typeof v!=="string"||!/^[a-f0-9]{32}$/.test(v))throw Error("Versão atual da fixture indisponível");return v;};
  const snapshot=await readQuoteSnapshot(db,async cx=>{
    const first=(await cx.query("SELECT valor_total FROM processos WHERE id=$1",[id])).rows[0];
    const isolation=(await cx.query("SHOW transaction_isolation")).rows[0].transaction_isolation;
    add("Conexão real usaREPEATABLE READ",isolation==="repeatable read");
    const update=await call("PUT","/api/orcamentos/"+id,{...base,versao:await versionOf(),itens:[{...base.itens[0],valor_unitario:20}]});add("PUT real confirma durante snapshot aberto",update.status===200);
    const items=(await cx.query("SELECT subtotal FROM processo_itens WHERE processo_id=$1",[id])).rows;
    return {total:Number(first.valor_total),soma:items.reduce((s:number,i:any)=>s+Number(i.subtotal),0)};
  });
  evidencias.push({caso:"snapshot real apósPUT",...snapshot});add("Snapshot preserva cabeçalho9 e itens10 antigos",snapshot.total===9&&snapshot.soma===10);
  const after=await call("GET","/api/orcamentos/"+id);add("GET posterior devolve líquido19 e itens20",after.status===200&&Number(after.data.orcamento?.valor_total)===19&&Number(after.data.orcamento?.itens?.[0]?.subtotal)===20);
  for(let round=0;round<5;round++){
    const editing=call("PUT","/api/orcamentos/"+id,{...base,versao:await versionOf(),itens:[{...base.itens[0],valor_unitario:30+round}]});
    const reads=await Promise.all(Array.from({length:4},()=>call("GET","/api/orcamentos/"+id)));const edited=await editing;
    add("Rodada "+round+" edição confirma",edited.status===200);
    for(let i=0;i<reads.length;i++){const r=reads[i],o=r.data.orcamento;add("Rodada "+round+" GET"+i+" mantém cabeçalho/itens/versão coerentes",r.status===200&&o.itens.length===1&&Math.round(Number(o.valor_total)*100)===o.itens.reduce((s:number,x:any)=>s+Math.round(Number(x.subtotal)*100),0)-100&&/^[a-f0-9]{32}$/.test(o.versao));}
  }
  let rolled=false;try{await readQuoteSnapshot(db,async cx=>{await cx.query("SELECT id FROM processos WHERE id=$1",[id]);throw Error("FALHA FICTICIA106")})}catch{rolled=true}
  add("Falha da leitura é propagada após rollback",rolled);add("LeituraHTTP recupera após falha",(await call("GET","/api/orcamentos/"+id)).status===200);
  const pdfResponse=await fetch("http://127.0.0.1:"+port+"/api/orcamentos/"+id+"/pdf",{headers:{Cookie:"fdc_session="+auth},signal:AbortSignal.timeout(30000)}),pdf=Buffer.from(await pdfResponse.arrayBuffer());evidencias.push({caso:"PDFHTTP snapshot",status:pdfResponse.status,bytes:pdf.length});add("PDF real funciona após leituras concorrentes",pdfResponse.status===200&&pdf.subarray(0,5).toString()==="%PDF-");
  add("Nenhum pagamento/produção/estoque/calendário",(await db.query("SELECT id FROM processos WHERE id=$1 AND (valor_pago<>0 OR data_inicio_producao IS NOT NULL OR estoque_baixado_em IS NOT NULL)",[id])).rowCount===0&&(await db.query("SELECT id FROM pagamentos WHERE processo_id=$1",[id])).rowCount===0&&(await db.query("SELECT id FROM eventos_calendario WHERE processo_id=$1",[id])).rowCount===0);
 }catch(e){erro=String(e).slice(0,280)}
 finally{try{await cleanup()}catch(e){erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,280)}}
 add("Orçamentos próprios removidos",(await db.query("SELECT id FROM processos WHERE cliente_id=$1",[customer||null])).rowCount===0);add("Cliente próprio removido",(await db.query("SELECT id FROM clientes WHERE observacoes=$1",[tag])).rowCount===0);add("Automações continuam desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"SnapshotPostgreSQL real do helper usado pelos handlers, comPUT HTTP confirmado entre as duas consultas. GET HTTP concorrente20leituras em5rodadas; intercalamento dessesGETs não determinístico. PDF real gerado após corridas, sem extração/QA visual ou barreira dentro dohandlerPDF. Rollback/recuperação testados. Fixtures próprias e flags desligadas."};
 console.info("HOMOLOG_RESULT106 "+JSON.stringify({etapa:106,tag,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:200,headers:{"Cache-Control":"no-store"}});
}
