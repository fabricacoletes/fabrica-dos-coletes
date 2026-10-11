import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {ensureProcessLifecycleSchema} from "@/lib/ensure-process-lifecycle-schema";
import {ensureProducaoUI92} from "@/lib/homologacao-producao-status";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:'Não autorizado.'},{status:401});if(!financeiroUI71Isolado())return Response.json({ok:false,erro:'Ambiente isolado obrigatório.'},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!['preparar','verificar','limpar-cliente-normalizado'].includes(acao))return Response.json({ok:false,erro:'Ação inválida.'},{status:400});
 await ensureProcessLifecycleSchema();await ensureProducaoUI92();const c=await db.connect(),tag='HOMOLOG_UI92:'+session.userId;let tx=false;
 try{
  await c.query('BEGIN');tx=true;await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[tag]);const off=async()=>Boolean((await c.query('SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false')).rowCount);if(!await off())throw Error('Automações devem permanecer desligadas.');
  const rows=(await c.query('SELECT * FROM processos WHERE origem=$1 AND vendedor_id=$2 FOR UPDATE',[tag,session.userId])).rows;

  if(acao==='limpar-cliente-normalizado'){
   if(rows.length || (await c.query('SELECT usuario_id FROM homolog_producao_ui92')).rowCount)throw Error('Recuperação exige ausência de fixtures UI92 ativas.');
   const candidatos=(await c.query(`SELECT id FROM clientes WHERE upper(nome)='CLIENTE FICTICIO UI92' AND upper(equipe_empresa)='TESTE UI92' AND coalesce(to_jsonb(clientes)->>'observacoes','')='' AND coalesce(to_jsonb(clientes)->>'telefone','')='' AND coalesce(to_jsonb(clientes)->>'whatsapp','')='' AND coalesce(to_jsonb(clientes)->>'cpf_cnpj','')='' AND coalesce(to_jsonb(clientes)->>'email','')='' AND criado_em BETWEEN '2026-10-11T23:36:04Z'::timestamptz AND '2026-10-11T23:41:00Z'::timestamptz AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=clientes.id) FOR UPDATE`)).rows;
   if(candidatos.length!==1)throw Error('Esperado somente o cliente fictício órfão desta execução. Nenhum registro foi removido.');
   const id=candidatos[0].id;
   const removido=await c.query('DELETE FROM clientes WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)',[id]);
   if(removido.rowCount!==1)throw Error('Cliente fictício preservado por vínculo.');
   await c.query('COMMIT');tx=false;
   return Response.json({ok:true,total:0,aprovados:0,limite:'Cliente fictício UI92 desta execução removido após normalização; faixa de criação fixa, sem contatos nem vínculos. Recuperação auxiliar, não soma testes.'});
  }
  if(acao==='preparar'){
   if(rows.length||(await c.query('SELECT usuario_id FROM homolog_producao_ui92 WHERE usuario_id=$1',[session.userId])).rowCount)throw Error('Fixture já preparada. Confira e limpe antes de repetir.');
   const customer=(await c.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('CLIENTE FICTICIO UI92','TESTE UI92',true) RETURNING id")).rows[0].id;
   const p=(await c.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,ativo,valor_total,valor_pago,status_financeiro,data_prevista_entrega) VALUES($1,$2,'TESTE UI92',$3,$3,'VENDA','COSTURA',true,1,0,'PENDENTE','2028-02-29') RETURNING id",[customer,session.userId,tag])).rows[0];await c.query('INSERT INTO homolog_producao_ui92(usuario_id,processo_id,cliente_id) VALUES($1,$2,$3)',[session.userId,p.id,customer]);await c.query('COMMIT');tx=false;
   return Response.json({ok:true,limite:'Fixture inicia artificialmente em Costura, apenas para teste de resposta; nenhuma produção foi executada. Em Produção altere somente TESTE UI92 para Layout Aprovação e Salvar status uma vez. Após 503 pós-commit, confira alerta e controles de status bloqueados. Clique Atualizar, confira Layout Aprovação sem repetir POST e volte para verificar/limpar. Sem pagamentos ou estoque.'});
  }
  if(rows.length!==1)throw Error('Prepare primeiro a fixture própria.');const p=rows[0],f=(await c.query('SELECT * FROM homolog_producao_ui92 WHERE usuario_id=$1',[session.userId])).rows[0],h=(await c.query('SELECT tipo_evento,dados_anteriores,dados_novos FROM processo_historico WHERE processo_id=$1',[p.id])).rows;
  const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});add('Automações desligadas antes da conferência',await off());add('Fixture de status pertence ao operador',f?.processo_id===p.id&&f?.cliente_id===p.cliente_id&&p.observacoes===tag);add('503 controlado ocorreu após gravação',f?.falhou===true);add('Atualização recuperou o estado gravado',f?.recuperou===true);add('Status recuperado é Layout Aprovação',p.status==='LAYOUT_APROVACAO');add('Somente um POST de status foi registrado',h.length===1&&h[0].tipo_evento==='STATUS'&&h[0].dados_anteriores?.status==='COSTURA'&&h[0].dados_novos?.status==='LAYOUT_APROVACAO');
  const payments=(await c.query('SELECT id FROM pagamentos WHERE processo_id=$1',[p.id])).rowCount,events=(await c.query('SELECT id FROM eventos_calendario WHERE processo_id=$1',[p.id])).rowCount;
  add('Valores preservados sem pagamentos',Number(p.valor_total)===1&&Number(p.valor_pago)===0&&p.status_financeiro==='PENDENTE'&&payments===0);add('Retorno de status não iniciou produção ou calendário',events===0&&p.data_inicio_producao==null&&p.estoque_baixado_em==null);
  if(!testes.every(x=>x.passou)){await c.query('ROLLBACK');tx=false;return Response.json({ok:false,total:10,aprovados:testes.filter(x=>x.passou).length,testes,limite:'Fixture preservada para investigação.'});}
  await c.query('DELETE FROM homolog_producao_ui92 WHERE usuario_id=$1 AND processo_id=$2',[session.userId,p.id]);await c.query('DELETE FROM processo_historico WHERE processo_id=$1',[p.id]);await c.query('DELETE FROM processos WHERE id=$1 AND origem=$2',[p.id,tag]);await c.query("DELETE FROM clientes WHERE id=$1 AND upper(nome)='CLIENTE FICTICIO UI92' AND upper(equipe_empresa)='TESTE UI92' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[p.cliente_id]);add('Limpeza exclusiva de pedido, histórico, marcador e cliente',(await c.query('SELECT id FROM processos WHERE id=$1',[p.id])).rowCount===0&&(await c.query('SELECT usuario_id FROM homolog_producao_ui92 WHERE usuario_id=$1',[session.userId])).rowCount===0&&(await c.query('SELECT id FROM clientes WHERE id=$1',[p.cliente_id])).rowCount===0);add('Automações permanecem desligadas',await off());if(!testes.every(x=>x.passou))throw Error('Limpeza incompleta: transação revertida e fixture preservada.');await c.query('COMMIT');tx=false;
  return Response.json({ok:testes.every(x=>x.passou),total:testes.length,aprovados:testes.filter(x=>x.passou).length,testes,limite:'503 controlado após commit do status fictício, seguido de GET sem repetir POST. Não comprova perda real de rede; não executa produção, pagamento, estoque ou mensagem. Limpeza própria.'});
 }catch(e){if(tx)await c.query('ROLLBACK');return Response.json({ok:false,erro:(e as Error).message},{status:500})}finally{c.release()}
}
