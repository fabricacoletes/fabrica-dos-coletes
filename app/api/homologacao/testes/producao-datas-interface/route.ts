import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {ensureProcessLifecycleSchema} from "@/lib/ensure-process-lifecycle-schema";
import {productionTodaySql} from "@/lib/production-date";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!['preparar','verificar'].includes(acao))return Response.json({ok:false,erro:"Ação inválida."},{status:400});
 await ensureProcessLifecycleSchema();const tag="HOMOLOG_UI90:"+session.userId,c=await db.connect();let tx=false;
 try{
  await c.query('BEGIN');tx=true;await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[tag]);
  const off=async()=>Boolean((await c.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
  if(!await off())throw Error('Automações devem permanecer desligadas.');
  const own=(await c.query('SELECT id,cliente_id,equipe_empresa,data_prevista_entrega,valor_pago FROM processos WHERE origem=$1 AND vendedor_id=$2',[tag,session.userId])).rows;
  if(acao==='preparar'){
   if(own.length)throw Error('Fixture já preparada; confira e limpe antes de preparar novamente.');
   const cliente=(await c.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('CLIENTE FICTICIO UI90','TESTE UI90',true) RETURNING id")).rows[0].id;
   for(const [name,offset,status,ativo,fase] of [['ATRASADO',-1,'LAYOUT_APROVACAO',true,'VENDA'],['HOJE',0,'LAYOUT_APROVACAO',true,'VENDA'],['AMANHA',1,'LAYOUT_APROVACAO',true,'VENDA'],['SEM_DATA',null,'LAYOUT_APROVACAO',true,'VENDA'],['ENTREGUE',-1,'ENTREGUE',true,'VENDA'],['CANCELADA',-1,'CANCELADA',true,'VENDA'],['INATIVO',-1,'LAYOUT_APROVACAO',false,'VENDA'],['ORCAMENTO',-1,'LAYOUT_APROVACAO',true,'ORCAMENTO']] as const){
    await c.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,ativo,valor_total,valor_pago,status_financeiro,data_prevista_entrega) VALUES($1,$2,$3,$4,$4,$5,$6,$7,1,0,'PENDENTE',CASE WHEN $8::int IS NULL THEN NULL ELSE "+productionTodaySql()+"+$8::int END)",[cliente,session.userId,'TESTE UI90 '+name,tag,fase,status,ativo,offset]);
   }
   await c.query('COMMIT');tx=false;return Response.json({ok:true,limite:'Fixtures apenas de leitura: Todas mostra ATRASADO, HOJE, AMANHA, SEM_DATA e ENTREGUE. Somente atrasados mostra apenas ATRASADO. Cancelada, inativo e orçamento ficam fora. Não altere status. Confira na tela e volte para verificar e limpar.'});
  }
  if(own.length!==8)throw Error('Prepare oito fixtures antes da conferência.');
  const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});add('Automações desligadas antes da conferência',await off());
  for(const [clock,expected] of [['2026-10-12T02:59:59Z','2026-10-11'],['2026-10-12T03:00:00Z','2026-10-12'],['2027-01-01T01:00:00Z','2026-12-31'],['2028-03-01T01:00:00Z','2028-02-29']]){
   const d=(await c.query("SELECT to_char("+productionTodaySql('$1::timestamptz')+",'YYYY-MM-DD') AS dia",[clock])).rows[0].dia;add('Data comercial correta em '+clock,d===expected);
  }
  const auth=(await cookies()).get('fdc_session')?.value;if(!auth)throw Error('Sessão indisponível.');const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error('Porta inválida.');
  const read=async(query='')=>{const r=await fetch('http://127.0.0.1:'+port+'/api/producao'+query,{headers:{Cookie:'fdc_session='+auth},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});const d=await r.json();if(r.status!==200||!Array.isArray(d.producao))throw Error('Leitura HTTP indisponível.');return d};
  const all=await read(),late=await read('?atrasados=1'),layout=await read('?status=LAYOUT_APROVACAO'),delivered=await read('?status=ENTREGUE&atrasados=1');
  const ids=new Set(own.map(x=>x.id)),names=(d:any)=>d.producao.filter((x:any)=>ids.has(x.id)).map((x:any)=>x.equipe_empresa).sort(),same=(d:any,expected:string[])=>JSON.stringify(names(d))===JSON.stringify(expected.map(x=>'TESTE UI90 '+x).sort());
  for(const name of ['ATRASADO','HOJE','AMANHA','SEM_DATA','ENTREGUE','CANCELADA','INATIVO','ORCAMENTO'])add(name+' presença ou exclusão na lista HTTP',names(all).includes('TESTE UI90 '+name)===['ATRASADO','HOJE','AMANHA','SEM_DATA','ENTREGUE'].includes(name));
  add('Filtro atrasados inclui somente ontem não entregue',same(late,['ATRASADO']));add('Filtro de etapa preserva quatro pedidos em Layout',same(layout,['ATRASADO','HOJE','AMANHA','SEM_DATA']));add('Entregue não aparece como atrasado',same(delivered,[]));
  const dates=(await c.query("SELECT equipe_empresa,to_char(data_prevista_entrega,'YYYY-MM-DD') AS dia FROM processos WHERE origem=$1 AND vendedor_id=$2",[tag,session.userId])).rows;
  for(const name of ['ATRASADO','HOJE'])add(name+' HTTP retorna data civil sem horário',all.producao.find((x:any)=>x.equipe_empresa==='TESTE UI90 '+name&&ids.has(x.id))?.data_prevista_entrega===dates.find(x=>x.equipe_empresa==='TESTE UI90 '+name)?.dia);
  const base=(await c.query("SELECT count(*) FILTER(WHERE status='LAYOUT_APROVACAO')::int AS layout,count(*) FILTER(WHERE status='ENTREGUE')::int AS entregue,count(*) FILTER(WHERE data_prevista_entrega < "+productionTodaySql()+" AND status<>'ENTREGUE')::int AS atrasados FROM processos WHERE fase='VENDA' AND ativo=true AND status<>'CANCELADA' AND origem IS DISTINCT FROM $1",[tag])).rows[0];
  add('KPI Layout soma quatro fixtures elegíveis',all.contadores.layout_aprovacao===base.layout+4);add('KPI Entregue soma somente sua fixture',all.contadores.entregue===base.entregue+1);add('KPI Atrasados soma apenas ontem elegível',all.contadores.atrasados===base.atrasados+1);
  const payments=(await c.query('SELECT id FROM pagamentos WHERE processo_id=ANY($1::uuid[])',[own.map(x=>x.id)])).rowCount;
  const events=(await c.query('SELECT id FROM eventos_calendario WHERE processo_id=ANY($1::uuid[])',[own.map(x=>x.id)])).rowCount;
  add('Fixtures de leitura não têm pagamentos',payments===0&&own.every(x=>Number(x.valor_pago)===0));add('Fixtures de leitura não criam calendário',events===0);
  if(!testes.every(x=>x.passou)){await c.query('ROLLBACK');tx=false;return Response.json({ok:false,total:25,aprovados:testes.filter(x=>x.passou).length,testes,limite:'Fixtures preservadas para investigação.'});}
  await c.query('DELETE FROM processos WHERE origem=$1 AND vendedor_id=$2',[tag,session.userId]);const customers=[...new Set(own.map(x=>x.cliente_id))];await c.query("DELETE FROM clientes WHERE id=ANY($1::uuid[]) AND nome='CLIENTE FICTICIO UI90' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=clientes.id)",[customers]);
  add('Limpeza exclusiva dos oito pedidos e cliente fictício',(await c.query('SELECT id FROM processos WHERE origem=$1',[tag])).rowCount===0&&(await c.query('SELECT id FROM clientes WHERE id=ANY($1::uuid[])',[customers])).rowCount===0);add('Automações permanecem desligadas',await off());await c.query('COMMIT');tx=false;
  return Response.json({ok:testes.every(x=>x.passou),total:testes.length,aprovados:testes.filter(x=>x.passou).length,testes,limite:'GET HTTP real e relógios SQL fictícios. Fixtures apenas de leitura; status Entregue não certifica execução financeira. Não inicia produção, não registra pagamentos ou mensagens. Limpeza própria.'});
 }catch(e){if(tx)await c.query('ROLLBACK');return Response.json({ok:false,erro:(e as Error).message},{status:500})}finally{c.release()}
}
