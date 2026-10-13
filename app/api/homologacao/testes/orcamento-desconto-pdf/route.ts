import {renderizarOrcamentoHtml} from "@/lib/orcamento-pdf-renderer";
import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const tag="HOMOLOG_API104:"+randomUUID(),testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 let customer:string|undefined,erro:string|undefined;
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 const cleanup=async()=>{
  if(!customer)return;const cx=await db.connect();try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='5s'");
   const c=await cx.query("SELECT id FROM clientes WHERE id=$1 AND observacoes=$2 AND nome='Cliente Ficticio API104' AND ativo=false FOR UPDATE",[customer,tag]);if(c.rowCount!==1)throw Error("Identidade da fixture divergente; preservada");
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
  customer=(await db.query("INSERT INTO clientes(nome,observacoes,ativo,recebe_campanhas) VALUES('Cliente Ficticio API104',$1,false,false) RETURNING id",[tag])).rows[0].id;
  const base={cliente_id:customer,vendedor_id:session.userId,origem:tag,observacoes:tag,equipe_empresa:"TESTE API104",prazo_dias_uteis:7,itens:[{descricao:tag,quantidade:2,valor_unitario:10,desconto:2}],desconto_total:3};
  const count=async()=>Number((await db.query("SELECT count(*)::int AS n FROM processos WHERE cliente_id=$1",[customer])).rows[0].n);
  for(const discount of [-1,0.001,true,19]){
    const r=await call("POST","/api/orcamentos",{...base,desconto_total:discount});evidencias.push({caso:"POST desconto inválido",discount,...r});
    add("POST rejeita desconto "+String(discount),r.status===400&&r.data.ok===false);add("POST inválido sem gravação "+String(discount),await count()===0);
  }
  const created=await call("POST","/api/orcamentos",base);const id=created.data.id;add("POST com desconto cria orçamento",created.status===201&&Boolean(id));if(!id)throw Error("Fixture não criada");
  const versionOf=async()=>{const r=await call("GET","/api/orcamentos/"+id);const v=r.data.orcamento?.versao;if(r.status!==200||typeof v!=="string"||!/^[a-f0-9]{32}$/.test(v))throw Error("Versão atual da fixture indisponível");return v;};
  const saved=async()=>(await db.query("SELECT p.*, (SELECT SUM(subtotal) FROM processo_itens WHERE processo_id=p.id) AS soma FROM processos p WHERE id=$1",[id])).rows[0];
  const original=await saved();add("Total líquido15 e soma18 persistidos",Number(original.valor_total)===15&&Number(original.soma)===18&&Number(original.desconto_total)===3);
  const read=await call("GET","/api/orcamentos/"+id);add("GET retorna total líquido sem repetir desconto",read.status===200&&Number(read.data.orcamento?.valor_total)===15);
  const list=await call("GET","/api/orcamentos");add("Lista retorna total líquido15",list.status===200&&Number(list.data.orcamentos?.find((x:any)=>x.id===id)?.valor_total)===15);
  const render=async()=>{
    const o=await saved(),itens=await db.query("SELECT * FROM processo_itens WHERE processo_id=$1",[id]);
    return renderizarOrcamentoHtml({...o,cliente_nome:"FICTICIO"},itens,{rows:[]},{rows:[]});
  };
  const html=await render();add("HTML do PDF mostra15 sem desconto duplicado",html.includes('<span>TOTAL:</span><span>R$'+String.fromCharCode(160)+'15,00</span>'));
  add("HTML mostra desconto efetivo5 e descrição da fixture",html.includes('5,00')&&html.includes(tag));
  const authPdf=await fetch("http://127.0.0.1:"+port+"/api/orcamentos/"+id+"/pdf",{headers:{Cookie:"fdc_session="+auth},signal:AbortSignal.timeout(30000)});const pdf=Buffer.from(await authPdf.arrayBuffer());
  evidencias.push({caso:"PDF real",status:authPdf.status,contentType:authPdf.headers.get("Content-Type"),bytes:pdf.length});
  add("PDF HTTP real200 com cabeçalho e assinaturaPDF",authPdf.status===200&&authPdf.headers.get("Content-Type")==="application/pdf"&&pdf.subarray(0,5).toString()==="%PDF-");
  const bad=await call("PUT","/api/orcamentos/"+id,{...base,versao:await versionOf(),desconto_total:19});add("PUT rejeita desconto maior que soma",bad.status===400);add("PUT inválido preserva total e desconto",JSON.stringify(await saved())===JSON.stringify(original));
  const full=await call("PUT","/api/orcamentos/"+id,{...base,versao:await versionOf(),desconto_total:18});add("Desconto integral salva totalzero",full.status===200&&Number((await saved()).valor_total)===0);
  const back=await call("PUT","/api/orcamentos/"+id,{...base,versao:await versionOf()});add("PUT válido recupera líquido15",back.status===200&&Number((await saved()).valor_total)===15);
  await db.query("UPDATE processos SET valor_total=18 WHERE id=$1 AND cliente_id=$2",[id,customer]);
  const legacy=await call("GET","/api/orcamentos/"+id);add("GET legado calcula15 sem gravar",legacy.status===200&&legacy.data.orcamento?.total_legado===true&&Number(legacy.data.orcamento?.valor_total)===15&&Number((await saved()).valor_total)===18);
  const legacyList=await call("GET","/api/orcamentos");add("Lista legado calcula líquido15",legacyList.status===200&&Number(legacyList.data.orcamentos?.find((x:any)=>x.id===id)?.valor_total)===15);
  add("HTML legado mantém líquido15",(await render()).includes('<span>TOTAL:</span><span>R$'+String.fromCharCode(160)+'15,00</span>'));
  const approveLegacy=await call("POST","/api/orcamentos/"+id+"/aprovar",{forma_pagamento:"PIX"});evidencias.push({caso:"aprovar legado",...approveLegacy});add("Aprovação legado exige salvar antes",approveLegacy.status===400&&(await saved()).fase==="ORCAMENTO");
  const fix=await call("PUT","/api/orcamentos/"+id,{...base,versao:await versionOf()});add("Salvar legado grava líquido15",fix.status===200&&Number((await saved()).valor_total)===15);
  const approve=await call("POST","/api/orcamentos/"+id+"/aprovar",{forma_pagamento:"PIX"});const sale=await saved();add("Conversão preserva líquido15 e desconto3",approve.status===200&&sale.fase==="VENDA"&&Number(sale.valor_total)===15&&Number(sale.desconto_total)===3);
  add("Uma conversão no histórico",Number((await db.query("SELECT count(*)::int AS n FROM processo_historico WHERE processo_id=$1 AND tipo_evento='CONVERSAO'",[id])).rows[0].n)===1);
  add("Sem pagamentos,produção,estoque ou calendário",Number(sale.valor_pago)===0&&sale.data_inicio_producao==null&&sale.estoque_baixado_em==null&&(await db.query("SELECT id FROM pagamentos WHERE processo_id=$1",[id])).rowCount===0&&(await db.query("SELECT id FROM eventos_calendario WHERE processo_id=$1",[id])).rowCount===0);
 }catch(e){erro=String(e).slice(0,280)}
 finally{try{await cleanup()}catch(e){erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,280)}}
 add("Orçamentos próprios removidos",(await db.query("SELECT id FROM processos WHERE cliente_id=$1",[customer||null])).rowCount===0);add("Cliente próprio removido",(await db.query("SELECT id FROM clientes WHERE observacoes=$1",[tag])).rowCount===0);add("Automações continuam desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"POST/PUT/GET/lista/conversão e PDF HTTP reais; HTML gerador conferido. AssinaturaPDF não certifica conteúdo visual ou texto extraído. Compatibilidade de orçamento legado sem mutação; vendas antigas e corridas de PDF ainda pendentes. Fixtures próprias e automações desligadas."};
 console.info("HOMOLOG_RESULT104 "+JSON.stringify({etapa:104,tag,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:200,headers:{"Cache-Control":"no-store"}});
}
