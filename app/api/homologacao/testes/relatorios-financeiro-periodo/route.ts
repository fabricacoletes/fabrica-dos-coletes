import {queryReportFinance} from "@/lib/report-finance-query";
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
 const publicSnapshot=async(client:any)=>JSON.stringify((await client.query(`SELECT
  (SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]')) FROM public.pagamentos p) AS pagamentos,
  (SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]')) FROM public.recebimentos_manuais p) AS recebimentos,
  (SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]')) FROM public.pagamentos_contas_pagar p) AS saidas,
  (SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]')) FROM public.repasses_cartao p) AS cartao`)).rows[0]);
 let cx:any,before:string|undefined,erro:string|undefined,discard=false;
 try{
  cx=await db.connect();before=await publicSnapshot(cx);
  await cx.query("BEGIN");await cx.query("SET LOCAL statement_timeout='10s'");await cx.query("SET LOCAL lock_timeout='3s'");
  await cx.query(`CREATE TEMP TABLE pagamentos(id uuid DEFAULT gen_random_uuid(),forma text,valor numeric(12,2),criado_em timestamptz) ON COMMIT DROP;
   CREATE TEMP TABLE recebimentos_manuais(id uuid DEFAULT gen_random_uuid(),valor numeric(12,2),criado_em timestamptz) ON COMMIT DROP;
   CREATE TEMP TABLE pagamentos_contas_pagar(id uuid DEFAULT gen_random_uuid(),valor numeric(12,2),criado_em timestamptz) ON COMMIT DROP;
   CREATE TEMP TABLE repasses_cartao(id uuid DEFAULT gen_random_uuid(),valor numeric(12,2),valor_bruto numeric(12,2),valor_liquido numeric(12,2),taxa numeric(12,2),modo_taxa text,data_repasse date) ON COMMIT DROP;`);
  const scoped=await cx.query("SELECT count(*)::int AS n FROM pg_class WHERE oid=ANY(ARRAY[to_regclass('pagamentos'),to_regclass('recebimentos_manuais'),to_regclass('pagamentos_contas_pagar'),to_regclass('repasses_cartao')]) AND relnamespace=pg_my_temp_schema()");
  if(scoped.rows[0].n!==4)throw Error("Tabelas não estão na sessão temporária; nenhum dado foi inserido.");
  add("Quatro tabelas privadas temporárias confirmadas",true);
  const seed=async(day:string,m:number)=>{
   const instant=day+"T00:00:00-03:00";
   await cx.query("INSERT INTO pagamentos(forma,valor,criado_em) VALUES('PIX',0.01*$1,$2),('CARTAO',999*$1,$2)",[m,instant]);
   await cx.query("INSERT INTO recebimentos_manuais(valor,criado_em) VALUES(0.02*$1,$2)",[m,instant]);
   await cx.query("INSERT INTO pagamentos_contas_pagar(valor,criado_em) VALUES(0.03*$1,$2)",[m,instant]);
   await cx.query("INSERT INTO repasses_cartao(valor,valor_bruto,valor_liquido,taxa,modo_taxa,data_repasse) VALUES(0.04*$1,0.05*$1,0.04*$1,0.01*$1,'LIQUIDO',$2),(0.06*$1,0.07*$1,0.06*$1,0.01*$1,'SEPARAR',$2)",[m,day]);
  };
  await seed("2025-12-31",100);await seed("2026-01-01",1);await seed("2026-01-02",1000);
  await cx.query("INSERT INTO repasses_cartao(valor,data_repasse) VALUES(3,'2026-01-01')");
  const cases=[
   {name:"dia selecionado e centavos",inicio:"2026-01-01T00:00:00-03:00",fim:"2026-01-02T00:00:00-03:00",entrada:3.14,saida:0.04},
   {name:"dia anterior",inicio:"2025-12-31T00:00:00-03:00",fim:"2026-01-01T00:00:00-03:00",entrada:14,saida:4},
   {name:"dia posterior",inicio:"2026-01-02T00:00:00-03:00",fim:"2026-01-03T00:00:00-03:00",entrada:140,saida:40},
   {name:"período vazio",inicio:"2027-01-01T00:00:00-03:00",fim:"2027-01-02T00:00:00-03:00",entrada:0,saida:0},
   {name:"sem filtros",inicio:undefined,fim:undefined,entrada:157.14,saida:44.04},
   {name:"somente início",inicio:"2026-01-02T00:00:00-03:00",fim:undefined,entrada:140,saida:40},
   {name:"somente fim",inicio:undefined,fim:"2026-01-01T00:00:00-03:00",entrada:14,saida:4}
  ];
  for(const c of cases){
   const params=new URLSearchParams();if(c.inicio)params.set("inicio",c.inicio);if(c.fim)params.set("fim",c.fim);
   const r=await queryReportFinance(cx,parseReportBounds(params)),row=r.rows[0];
   add("Entradas exatas "+c.name,Number(row?.entradas)===c.entrada);
   add("Saídas exatas "+c.name,Number(row?.saidas)===c.saida);
   evidencias.push({caso:c.name,resultado:row,esperado:{entradas:c.entrada,saidas:c.saida}});
  }
 }catch(e){erro=String(e).slice(0,280)}
 finally{
  if(cx){
   try{
    await cx.query("ROLLBACK");
    const clean=await cx.query("SELECT to_regclass('pg_temp.pagamentos') AS a,to_regclass('pg_temp.recebimentos_manuais') AS b,to_regclass('pg_temp.pagamentos_contas_pagar') AS c,to_regclass('pg_temp.repasses_cartao') AS d");
    const cleared=Object.values(clean.rows[0]).every(v=>v===null);
    add("Rollback remove tabelas e lançamentos temporários",cleared);
    if(!cleared){discard=true;erro=(erro?erro+"; ":"")+"Tabelas temporárias remanescentes; conexão descartada.";}
    add("Quatro razões financeiras compartilhadas intactas",before!==undefined&&await publicSnapshot(cx)===before);
   }catch(e){discard=true;erro=(erro?erro+"; ":"")+"Rollback/limpeza: "+String(e).slice(0,180)}
   cx.release(discard);
  }
 }
 add("Automações permanecem desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"SQL real da função usada pelaAPI em tabelas TEMP de uma conexão. PIX e recebimentos, cartão líquido/separado e legado, períodos e centavos; rollback integral e hashes públicos. Não chama endpoints de pagamento, bancos, provedores ou mensagens. Não certifica oGET HTTP com esses dados temporários nem a interface do caixa."};
 console.info("HOMOLOG_RESULT137 "+JSON.stringify({etapa:137,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:payload.ok?200:409,headers:{"Cache-Control":"no-store"}});
}
