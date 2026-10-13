import {queryReportSales} from "@/lib/report-sales-query";
import {parseReportBounds} from "@/lib/report-period";
import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 add("Automações desligadas no início",true);
 const publicSnapshot=async(client:any)=>JSON.stringify((await client.query("SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]')) AS hash FROM public.processos p")).rows[0]);
 let cx:any,before:string|undefined,erro:string|undefined,discard=false;
 try{
  cx=await db.connect();before=await publicSnapshot(cx);
  await cx.query("BEGIN");await cx.query("SET LOCAL statement_timeout='10s'");
  await cx.query("CREATE TEMP TABLE processos(id uuid DEFAULT gen_random_uuid(),numero bigint,fase text,status text,status_financeiro text,valor_total numeric(12,2),valor_pago numeric(12,2),data_criacao timestamptz,data_fechamento timestamptz,data_prevista_entrega date,cliente_id uuid,vendedor_id uuid,equipe_empresa text,ativo boolean) ON COMMIT DROP");
  await cx.query("CREATE TEMP TABLE clientes(id uuid,nome text) ON COMMIT DROP");
  await cx.query("CREATE TEMP TABLE vendedores(id uuid,nome text) ON COMMIT DROP");
  const scoped=await cx.query("SELECT count(*)::int AS n FROM pg_class WHERE oid=ANY(ARRAY[to_regclass('processos'),to_regclass('clientes'),to_regclass('vendedores')]) AND relnamespace=pg_my_temp_schema()");
  if(scoped.rows[0]?.n!==3)throw Error("Tabelas não são temporárias; nenhum dado foi inserido.");
  add("Três tabelas privadas temporárias confirmadas",true);
  await cx.query("INSERT INTO processos(numero,fase,status,valor_total,valor_pago,data_criacao,ativo) SELECT n,'VENDA','LAYOUT_APROVACAO',0.01,0.01,'2026-01-01T00:00:00-03:00'::timestamptz,true FROM generate_series(1,1005) n");
  await cx.query("INSERT INTO processos(numero,fase,status,valor_total,valor_pago,data_criacao,ativo) VALUES (1006,'VENDA','LAYOUT_APROVACAO',100.01,50.03,'2026-01-01T00:00:00-03:00',true),(1007,'VENDA','LAYOUT_APROVACAO',null,null,'2026-01-01T00:00:00-03:00',true),(1008,'ORCAMENTO','AGUARDANDO',20,10,'2026-01-01T00:00:00-03:00',true),(1009,'VENDA','CANCELADA',50,25,'2026-01-01T00:00:00-03:00',true),(1010,'VENDA','LAYOUT_APROVACAO',100,50,'2026-01-01T00:00:00-03:00',false),(1011,'VENDA','LAYOUT_APROVACAO',200,100,'2026-01-02T00:00:00-03:00',true)");
  // Fechamento prevalece sobre criação: venda criada antes entra ao fechar no dia selecionado.
  await cx.query("INSERT INTO processos(numero,fase,status,valor_total,valor_pago,data_criacao,data_fechamento,ativo) VALUES (1012,'VENDA','LAYOUT_APROVACAO',1,0.50,'2025-12-31T00:00:00-03:00','2026-01-01T00:00:00-03:00',true)");
  const cases=[
   {name:"mais de mil processos",inicio:"2026-01-01T00:00:00-03:00",fim:"2026-01-02T00:00:00-03:00",expected:{processos:1010,vendas:1008,faturamento:111.06,recebido:60.58},list:1000},
   {name:"limite final exclusivo",inicio:"2026-01-02T00:00:00-03:00",fim:"2026-01-03T00:00:00-03:00",expected:{processos:1,vendas:1,faturamento:200,recebido:100},list:1},
   {name:"período vazio",inicio:"2027-01-01T00:00:00-03:00",fim:"2027-01-02T00:00:00-03:00",expected:{processos:0,vendas:0,faturamento:0,recebido:0},list:0},
   {name:"sem filtros",inicio:undefined,fim:undefined,expected:{processos:1011,vendas:1009,faturamento:311.06,recebido:160.58},list:1000}
  ];
  for(const c of cases){
   const params=new URLSearchParams();if(c.inicio)params.set("inicio",c.inicio);if(c.fim)params.set("fim",c.fim);
   const r=await queryReportSales(cx,parseReportBounds(params)),row=r.resumo;
   for(const key of ["processos","vendas","faturamento","recebido"] as const)add(key+" completo "+c.name,Number(row?.[key])===c.expected[key]);
   add("Lista limitada e ordenada "+c.name,r.rows.length===c.list&&r.limite===1000&&r.rows.every((p:any,i:number)=>i===0||Number(r.rows[i-1].numero)>Number(p.numero)));
   evidencias.push({caso:c.name,resultado:row,esperado:c.expected,listagem:r.rows.length,limite:r.limite,primeiro:r.rows[0]?.numero,ultimo:r.rows.at(-1)?.numero});
  }
 }catch(e){erro=String(e).slice(0,280)}
 finally{
  if(cx){
   try{
    await cx.query("ROLLBACK");
    const clean=await cx.query("SELECT to_regclass('pg_temp.processos') AS processos,to_regclass('pg_temp.clientes') AS clientes,to_regclass('pg_temp.vendedores') AS vendedores"),cleared=["processos","clientes","vendedores"].every(key=>clean.rows[0]?.[key]===null);
    add("Rollback remove três tabelas e processos temporários",cleared);
    if(!cleared){discard=true;erro=(erro?erro+"; ":"")+"Tabela temporária remanescente; conexão descartada.";}
    add("Processos compartilhados intactos",before!==undefined&&await publicSnapshot(cx)===before);
   }catch(e){discard=true;erro=(erro?erro+"; ":"")+"Rollback/limpeza: "+String(e).slice(0,180)}
   cx.release(discard);
  }
 }
 add("Automações permanecem desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"SQL real da consulta usada pela API em tabelas TEMP próprias. Mais de mil processos, centavos, orçamento/cancelado/inativo, limite de período, fechamento e lista limitada. Sem pagamentos, produção, estoque ou transmissão. Rollback integral e hash público; não certifica snapshot entre consultas, GET HTTP com estas fixtures ou exportação completa."};
 console.info("HOMOLOG_RESULT139 "+JSON.stringify({etapa:139,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:payload.ok?200:409,headers:{"Cache-Control":"no-store"}});
}
