import assert from 'node:assert/strict';import pg from 'pg';
if(process.env.FDC_VERIFY_COMMERCIAL_FIXTURE==='3005'){
 const env=process.env;
 assert.equal(env.RAILWAY_PROJECT_ID,'0eca9c65-548e-4363-85eb-4cb19edc7d7a');
 assert.equal(env.RAILWAY_ENVIRONMENT_ID,'aa8a3446-da13-45e0-9f38-886743a0308a');
 assert.equal(env.RAILWAY_SERVICE_ID,'fe3c4bb2-863d-4a5b-aedd-e8a3ad14d67c');
 const pool=new pg.Pool({connectionString:env.DATABASE_URL});const c=await pool.connect();
 try{
  await c.query('BEGIN READ ONLY');await c.query("SET LOCAL statement_timeout='10s'");
  const p=(await c.query("SELECT id,numero,status,valor_total,valor_pago,observacoes FROM processos WHERE numero=3005 AND fase='VENDA'")).rows;
  assert.equal(p.length,1,'Pedido ficticio unico');assert.match(p[0].observacoes,/QA_LOTE_UI_20261016/);
  assert.equal(p[0].status,'ENTREGUE');assert.equal(Number(p[0].valor_total),100);assert.equal(Number(p[0].valor_pago),100);
  const items=(await c.query("SELECT pi.produto_id,pi.quantidade,p.codigo,p.nome FROM processo_itens pi JOIN produtos p ON p.id=pi.produto_id WHERE pi.processo_id=$1",[p[0].id])).rows;
  assert.equal(items.length,1);assert.equal(items[0].codigo,'9985');assert.equal(items[0].nome,'QA_LOTE_UI_20261016');assert.equal(Number(items[0].quantidade),1);
  const payments=(await c.query('SELECT valor,observacao FROM pagamentos WHERE processo_id=$1 ORDER BY valor',[p[0].id])).rows;
  assert.deepEqual(payments.map(x=>Number(x.valor)),[40,60]);assert.ok(payments.every(x=>/QA_LOTE_UI_20261016/.test(x.observacao)));
  const stock=(await c.query('SELECT quantidade_atual FROM estoque WHERE produto_id=$1',[items[0].produto_id])).rows;
  assert.equal(stock.length,1);assert.equal(Number(stock[0].quantidade_atual),-1);
  const moves=(await c.query('SELECT tipo,quantidade,observacao FROM movimentacoes_estoque WHERE produto_id=$1',[items[0].produto_id])).rows;
  assert.equal(moves.length,1);assert.equal(moves[0].tipo,'SAIDA_AUTOMATICA');assert.equal(Number(moves[0].quantidade),1);assert.match(moves[0].observacao,/#3005/);
  const history=(await c.query("SELECT tipo_evento,count(*)::int AS n FROM processo_historico WHERE processo_id=$1 GROUP BY tipo_evento",[p[0].id])).rows;
  const counts=Object.fromEntries(history.map(x=>[x.tipo_evento,x.n]));assert.equal(counts.CONVERSAO,1);assert.equal(counts.INICIO_PRODUCAO,1);
  const events=(await c.query("SELECT concluido FROM eventos_calendario WHERE processo_id=$1 AND origem='ENTREGA_AUTOMATICA'",[p[0].id])).rows;
  assert.equal(events.length,1);assert.equal(events[0].concluido,true);
  await c.query('COMMIT');console.log('FDC_QA_3005_VERIFIED',JSON.stringify({status:'ENTREGUE',total:100,pago:100,pagamentos:2,estoque:-1,movimentos:1,conversoes:1,iniciosProducao:1,eventoConcluido:true}));
 }catch(e){await c.query('ROLLBACK').catch(()=>{});console.error('FDC_QA_3005_FAILED',e.message);process.exitCode=1}
 finally{c.release();await pool.end()}
}
