import {queryReportFiscal} from "@/lib/report-fiscal-query";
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
 const publicSnapshot=async(client:any)=>JSON.stringify((await client.query("SELECT md5(COALESCE(jsonb_agg(to_jsonb(f) ORDER BY f.id)::text,'[]')) AS hash FROM public.fiscal_documentos f")).rows[0]);
 let cx:any,before:string|undefined,erro:string|undefined,discard=false;
 try{
  cx=await db.connect();before=await publicSnapshot(cx);
  await cx.query("BEGIN");await cx.query("SET LOCAL statement_timeout='10s'");
  await cx.query("CREATE TEMP TABLE fiscal_documentos(id uuid DEFAULT gen_random_uuid(),status text,criado_em timestamptz) ON COMMIT DROP");
  const scoped=await cx.query("SELECT relnamespace=pg_my_temp_schema() AS privado FROM pg_class WHERE oid=to_regclass('fiscal_documentos')");
  if(scoped.rows[0]?.privado!==true)throw Error("Tabela não é temporária; nenhum dado foi inserido.");
  add("Tabela fiscal privada temporária confirmada",true);
  const seed=async(day:string,states:string[])=>{for(const status of states)await cx.query("INSERT INTO fiscal_documentos(status,criado_em) VALUES($1,$2)",[status,day+"T00:00:00-03:00"]);};
  await seed("2025-12-31",["RASCUNHO","RASCUNHO","AUTORIZADA","AUTORIZADA","AUTORIZADA","REJEITADA"]);
  await seed("2026-01-01",["RASCUNHO","AUTORIZADA","ERRO","REJEITADA","TRANSMITINDO"]);
  await seed("2026-01-02",["RASCUNHO","ERRO","ERRO"]);
  const cases=[
   {name:"dia selecionado",inicio:"2026-01-01T00:00:00-03:00",fim:"2026-01-02T00:00:00-03:00",expected:{total:5,rascunhos:1,autorizadas:1,erros:2}},
   {name:"dia anterior",inicio:"2025-12-31T00:00:00-03:00",fim:"2026-01-01T00:00:00-03:00",expected:{total:6,rascunhos:2,autorizadas:3,erros:1}},
   {name:"dia posterior",inicio:"2026-01-02T00:00:00-03:00",fim:"2026-01-03T00:00:00-03:00",expected:{total:3,rascunhos:1,autorizadas:0,erros:2}},
   {name:"período vazio",inicio:"2027-01-01T00:00:00-03:00",fim:"2027-01-02T00:00:00-03:00",expected:{total:0,rascunhos:0,autorizadas:0,erros:0}},
   {name:"sem filtros",inicio:undefined,fim:undefined,expected:{total:14,rascunhos:4,autorizadas:4,erros:5}},
   {name:"somente início",inicio:"2026-01-02T00:00:00-03:00",fim:undefined,expected:{total:3,rascunhos:1,autorizadas:0,erros:2}},
   {name:"somente fim",inicio:undefined,fim:"2026-01-01T00:00:00-03:00",expected:{total:6,rascunhos:2,autorizadas:3,erros:1}}
  ];
  for(const c of cases){
   const params=new URLSearchParams();if(c.inicio)params.set("inicio",c.inicio);if(c.fim)params.set("fim",c.fim);
   const r=await queryReportFiscal(cx,parseReportBounds(params)),row=r.rows[0];
   for(const key of ["total","rascunhos","autorizadas","erros"] as const)add(key+" correto "+c.name,Number(row?.[key])===c.expected[key]);
   evidencias.push({caso:c.name,resultado:row,esperado:c.expected});
  }
 }catch(e){erro=String(e).slice(0,280)}
 finally{
  if(cx){
   try{
    await cx.query("ROLLBACK");
    const clean=await cx.query("SELECT to_regclass('pg_temp.fiscal_documentos') AS tabela"),cleared=clean.rows[0]?.tabela===null;
    add("Rollback remove tabela e documentos temporários",cleared);
    if(!cleared){discard=true;erro=(erro?erro+"; ":"")+"Tabela temporária remanescente; conexão descartada.";}
    add("Documentos fiscais públicos intactos",before!==undefined&&await publicSnapshot(cx)===before);
   }catch(e){discard=true;erro=(erro?erro+"; ":"")+"Rollback/limpeza: "+String(e).slice(0,180)}
   cx.release(discard);
  }
 }
 add("Automações permanecem desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"SQL real da função usada pela API em tabela TEMP. Estados fiscais são fictícios, sem número,chave,protocolo,XML ou transmissão. Limites e contagens; rollback e hash público. Não certifica emissão/autorização fiscal real, oGET HTTP com estas fixtures nem provedor externo."};
 console.info("HOMOLOG_RESULT138 "+JSON.stringify({etapa:138,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:payload.ok?200:409,headers:{"Cache-Control":"no-store"}});
}
