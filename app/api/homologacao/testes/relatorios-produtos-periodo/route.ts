import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const tag="HOMOLOG_API136:"+randomUUID(),codigo="QA136_"+randomUUID(),testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 let customer:string|undefined,product:string|undefined,erro:string|undefined;
 const own:{id:string;numero:string}[]=[];
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 const noEffects=async(cx:any)=>{
  const ids=own.map(p=>p.id);
  for(const table of ["pagamentos","eventos_calendario","fiscal_documentos","contas_receber","whatsapp_threads"]){
   if((await cx.query("SELECT id FROM "+table+" WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount)return false;
  }
  return (await cx.query("SELECT id FROM processos WHERE id=ANY($1::uuid[]) AND (valor_pago<>0 OR data_inicio_producao IS NOT NULL OR estoque_baixado_em IS NOT NULL)",[ids])).rowCount===0;
 };
 const cleanup=async()=>{
  if(!customer&&!product)return;
  const cx=await db.connect();try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='5s'");
   const ids=own.map(p=>p.id);
   const rows=await cx.query("SELECT id FROM processos WHERE id=ANY($1::uuid[]) AND cliente_id=$2 AND vendedor_id=$3 AND origem=$4 AND observacoes=$4 FOR UPDATE",[ids,customer,session.userId,tag]);
   if(rows.rowCount!==own.length||!await noEffects(cx))throw Error("Identidade ou efeitos inesperados; fixtures preservadas.");
   if((await cx.query("SELECT id FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount)throw Error("Histórico inesperado; fixtures preservadas.");
   const items=await cx.query("SELECT id FROM processo_itens WHERE processo_id=ANY($1::uuid[]) AND (descricao IS DISTINCT FROM $2 OR produto_id IS DISTINCT FROM $3)",[ids,tag,product]);
   if(items.rowCount)throw Error("Itens divergentes; fixtures preservadas.");
   await cx.query("DELETE FROM processo_itens WHERE processo_id=ANY($1::uuid[]) AND descricao=$2 AND produto_id=$3",[ids,tag,product]);
   await cx.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2",[ids,tag]);
   if(customer)await cx.query("DELETE FROM clientes WHERE id=$1 AND nome='Cliente Ficticio API136' AND observacoes=$2 AND ativo=false AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[customer,tag]);
   if(product)await cx.query("DELETE FROM produtos WHERE id=$1 AND codigo=$2 AND nome=$3 AND ativo=false AND NOT EXISTS(SELECT 1 FROM processo_itens WHERE produto_id=$1)",[product,codigo,tag]);
   await cx.query("COMMIT");
  }catch(e){await cx.query("ROLLBACK");throw e}finally{cx.release()}
 };
 try{
  if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
  add("Automações desligadas no início",true);
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  customer=(await db.query("INSERT INTO clientes(nome,observacoes,ativo,recebe_campanhas) VALUES('Cliente Ficticio API136',$1,false,false) RETURNING id",[tag])).rows[0].id;
  product=(await db.query("INSERT INTO produtos(codigo,nome,preco,unidade,ativo) VALUES($1,$2,10,'UND',false) RETURNING id",[codigo,tag])).rows[0].id;
  const cases=[
   {fase:"VENDA",status:"LAYOUT_APROVACAO",ativo:true,date:"2000-01-01T03:00:00Z",q:2,value:20},
   {fase:"VENDA",status:"LAYOUT_APROVACAO",ativo:true,date:"2000-01-01T02:59:59Z",q:1,value:7},
   {fase:"VENDA",status:"LAYOUT_APROVACAO",ativo:true,date:"2000-01-02T03:00:00Z",q:3,value:30},
   {fase:"VENDA",status:"CANCELADA",ativo:true,date:"2000-01-01T15:00:00Z",q:100,value:1000},
   {fase:"ORCAMENTO",status:"EM_ABERTO",ativo:true,date:"2000-01-01T15:00:00Z",q:100,value:1000},
   {fase:"VENDA",status:"LAYOUT_APROVACAO",ativo:false,date:"2000-01-01T15:00:00Z",q:100,value:1000}
  ];
  for(const f of cases){
   const p=(await db.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,ativo,valor_total,valor_pago,data_criacao,data_fechamento) VALUES($1,$2,'TESTE API136',$3,$3,$4,$5,$6,$7,0,$8,$8) RETURNING id,numero",[customer,session.userId,tag,f.fase,f.status,f.ativo,f.value,f.date])).rows[0];own.push(p);
   await db.query("INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,subtotal,desconto) VALUES($1,$2,$3,$4,$5,$6,0)",[p.id,product,tag,f.q,f.value/f.q,f.value]);
  }
  add("Seis processos próprios criados",own.length===6);
  const snapshot=async()=>JSON.stringify((await db.query("SELECT to_jsonb(p) AS dados,(SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM processo_itens i WHERE processo_id=p.id) AS itens FROM processos p WHERE id=ANY($1::uuid[]) ORDER BY p.id",[own.map(p=>p.id)])).rows);
  const before=await snapshot();
  const read=async(inicio?:string,fim?:string)=>{
   const params=new URLSearchParams();if(inicio)params.set("inicio",inicio);if(fim)params.set("fim",fim);
   const r=await fetch("http://127.0.0.1:"+port+"/api/relatorios?"+params.toString(),{headers:{Cookie:"fdc_session="+auth},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
   return {status:r.status,data:await r.json().catch(()=>({}))};
  };
  const periods=[
   {name:"dia selecionado",inicio:"2000-01-01T00:00:00-03:00",fim:"2000-01-02T00:00:00-03:00",q:2,value:20},
   {name:"dia anterior",inicio:"1999-12-31T00:00:00-03:00",fim:"2000-01-01T00:00:00-03:00",q:1,value:7},
   {name:"dia posterior",inicio:"2000-01-02T00:00:00-03:00",fim:"2000-01-03T00:00:00-03:00",q:3,value:30},
   {name:"sem vendas próprias",inicio:"2001-01-01T00:00:00-03:00",fim:"2001-01-02T00:00:00-03:00",q:0,value:0},
   {name:"sem filtros",inicio:undefined,fim:undefined,q:6,value:57}
  ];
  for(const period of periods){
   const r=await read(period.inicio,period.fim),row=r.data.produtos?.find((p:any)=>p.codigo===codigo);
   add("HTTP200 "+period.name,r.status===200&&Array.isArray(r.data.produtos));
   add("Produto respeita quantidade/valor "+period.name,period.q===0?row===undefined:Boolean(row)&&Number(row.quantidade_vendida)===period.q&&Number(row.valor_vendido)===period.value);
   evidencias.push({caso:period.name,status:r.status,produto:row||null});
   if(period.name==="dia selecionado"){
    const numbers=(r.data.vendas||[]).map((p:any)=>String(p.numero));
    add("Cabeçalho inclui limite inicial e exclui anterior/fim/inativo",numbers.includes(String(own[0].numero))&&!numbers.includes(String(own[1].numero))&&!numbers.includes(String(own[2].numero))&&!numbers.includes(String(own[5].numero)));
   }
  }
  add("Leituras preservam fixture e itens",await snapshot()===before);
  add("Nenhum pagamento/produção/estoque/evento/fiscal/conversa",await noEffects(db));
 }catch(e){erro=String(e).slice(0,280)}
 finally{try{await cleanup()}catch(e){erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,280)}}
 add("Processos/itens próprios removidos",(await db.query("SELECT id FROM processos WHERE origem=$1",[tag])).rowCount===0&&(await db.query("SELECT id FROM processo_itens WHERE descricao=$1",[tag])).rowCount===0);
 add("Cliente/produto próprios removidos",(await db.query("SELECT id FROM clientes WHERE id=$1",[customer||null])).rowCount===0&&(await db.query("SELECT id FROM produtos WHERE id=$1",[product||null])).rowCount===0);
 add("Automações permanecem desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"Produto próprio em seis processos fictícios: limites inicial/final, antes/depois, orçamento,cancelado,inativo e sem filtros. Leituras HTTP reais e limpeza exclusiva. Não certifica agregados financeiro/fiscal, snapshot entre todas as consultas, descontos gerais no agregado ou interface com dados de produção."};
 console.info("HOMOLOG_RESULT136 "+JSON.stringify({etapa:136,tag,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:payload.ok?200:409,headers:{"Cache-Control":"no-store"}});
}
