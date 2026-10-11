import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {ensureProcessLifecycleSchema} from "@/lib/ensure-process-lifecycle-schema";
import {ensureProducaoUI91} from "@/lib/homologacao-producao-leitura";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:'Não autorizado.'},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:'Ambiente isolado obrigatório.'},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!['preparar','verificar'].includes(acao))return Response.json({ok:false,erro:'Ação inválida.'},{status:400});
 await ensureProcessLifecycleSchema();await ensureProducaoUI91();const c=await db.connect(),tag='HOMOLOG_UI91:'+session.userId;let tx=false;
 try{
  await c.query('BEGIN');tx=true;await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[tag]);
  const off=async()=>Boolean((await c.query('SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false')).rowCount);
  if(!await off())throw Error('Automações devem permanecer desligadas.');
  const rows=(await c.query('SELECT * FROM processos WHERE origem=$1 AND vendedor_id=$2',[tag,session.userId])).rows;
  if(acao==='preparar'){
   if(rows.length||(await c.query('SELECT usuario_id FROM homolog_producao_ui91 WHERE usuario_id=$1',[session.userId])).rowCount)throw Error('Fixture já preparada. Confira e limpe antes de repetir.');
   const cliente=(await c.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('CLIENTE FICTICIO UI91','TESTE UI91',true) RETURNING id")).rows[0].id;
   const p=(await c.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,ativo,valor_total,valor_pago,status_financeiro,data_prevista_entrega) VALUES($1,$2,'TESTE UI91',$3,$3,'VENDA','LAYOUT_APROVACAO',true,1,0,'PENDENTE','2028-02-29') RETURNING id",[cliente,session.userId,tag])).rows[0];
   await c.query('INSERT INTO homolog_producao_ui91(usuario_id,processo_id) VALUES($1,$2)',[session.userId,p.id]);await c.query('COMMIT');tx=false;
   return Response.json({ok:true,limite:'Abra ou recarregue Produção. O primeiro GET retorna 503 controlado: confira erro, ausência de pedidos/KPIs e Atualizar disponível. Clique Atualizar uma vez, confirme TESTE UI91 em Layout Aprovação, data 29/02/2028, pago zero. Não salve status. Volte para verificar e limpar.'});
  }
  if(rows.length!==1)throw Error('Prepare primeiro a fixture própria.');const p=rows[0],f=(await c.query('SELECT * FROM homolog_producao_ui91 WHERE usuario_id=$1',[session.userId])).rows[0];
  const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  add('Automações desligadas antes da conferência',await off());add('Fixture de leitura pertence ao operador',f?.processo_id===p.id&&p.observacoes===tag);add('Primeira leitura provocou falha controlada',f?.falhou===true);add('Leitura seguinte recuperou resposta saudável',f?.recuperou===true);
  add('Pedido preserva status, data e valores',p.status==='LAYOUT_APROVACAO'&&p.status_financeiro==='PENDENTE'&&Number(p.valor_total)===1&&Number(p.valor_pago)===0&&new Date(p.data_prevista_entrega).toISOString().slice(0,10)==='2028-02-29');
  const pagos=(await c.query('SELECT id FROM pagamentos WHERE processo_id=$1',[p.id])).rowCount;
  const h=(await c.query('SELECT id FROM processo_historico WHERE processo_id=$1',[p.id])).rowCount,events=(await c.query('SELECT id FROM eventos_calendario WHERE processo_id=$1',[p.id])).rowCount;
  add('Leituras não registraram pagamentos',pagos===0);add('Leituras não criaram histórico, calendário ou produção',h===0&&events===0&&p.data_inicio_producao==null&&p.estoque_baixado_em==null);
  if(!testes.every(x=>x.passou)){await c.query('ROLLBACK');tx=false;return Response.json({ok:false,total:9,aprovados:testes.filter(x=>x.passou).length,testes,limite:'Fixture preservada para investigação.'});}
  await c.query('DELETE FROM homolog_producao_ui91 WHERE usuario_id=$1 AND processo_id=$2',[session.userId,p.id]);await c.query('DELETE FROM processos WHERE id=$1 AND origem=$2',[p.id,tag]);await c.query("DELETE FROM clientes WHERE id=$1 AND nome='CLIENTE FICTICIO UI91' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[p.cliente_id]);
  add('Limpeza exclusiva de pedido, marcador e cliente fictício',(await c.query('SELECT id FROM processos WHERE id=$1',[p.id])).rowCount===0&&(await c.query('SELECT usuario_id FROM homolog_producao_ui91 WHERE usuario_id=$1',[session.userId])).rowCount===0&&(await c.query('SELECT id FROM clientes WHERE id=$1',[p.cliente_id])).rowCount===0);add('Automações permanecem desligadas',await off());await c.query('COMMIT');tx=false;
  return Response.json({ok:testes.every(x=>x.passou),total:testes.length,aprovados:testes.filter(x=>x.passou).length,testes,limite:'503 HTTP controlado somente na primeira leitura da fixture própria em homologação. Os estados de tela devem ser observados no navegador. Não comprova perda real de rede; sem pagamentos, produção ou mensagens. Limpeza própria.'});
 }catch(e){if(tx)await c.query('ROLLBACK');return Response.json({ok:false,erro:(e as Error).message},{status:500})}finally{c.release()}
}
