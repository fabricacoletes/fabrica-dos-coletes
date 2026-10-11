import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!["preparar","verificar"].includes(acao))return Response.json({ok:false,erro:"Ação inválida"},{status:400});
 const tag="HOMOLOG_UI40:"+session.userId;const client=await db.connect();let tx=false;
 try{
  await client.query("BEGIN");tx=true;await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tag]);
  const flags=(await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=flags?.automacao_ativa===false&&flags?.fluxo_ia_ativo===false&&flags?.followups_ativos===false;if(!off)throw Error("Automações devem permanecer desligadas");
  // Estruturas de teste ausentes no bootstrap; somente DDL no ambiente isolado.
  await client.query(`CREATE TABLE IF NOT EXISTS processo_historico(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),processo_id uuid NOT NULL REFERENCES processos(id) ON DELETE CASCADE,tipo_evento text NOT NULL,descricao text,usuario_id uuid REFERENCES vendedores(id),dados_anteriores jsonb,dados_novos jsonb,criado_em timestamptz NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS pagamentos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),processo_id uuid NOT NULL REFERENCES processos(id),forma text NOT NULL,valor numeric(12,2) NOT NULL,parcelas integer,comprovante_nome text,comprovante_path text,observacao text,registrado_por uuid REFERENCES vendedores(id),criado_em timestamptz NOT NULL DEFAULT now());`);
  await client.query(`CREATE TABLE IF NOT EXISTS eventos_calendario(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),titulo text,tipo text,data_inicio timestamptz,data_fim timestamptz,descricao text,cliente_id uuid,processo_id uuid,origem text,concluido boolean,ativo boolean,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now());`);
  let p=(await client.query("SELECT * FROM processos WHERE origem=$1 AND vendedor_id=$2 FOR UPDATE",[tag,session.userId])).rows;
  if(p.length>1)throw Error("Mais de uma fixture encontrada");
  if(acao==="preparar"){
   if(!p.length){
    const produto=(await client.query("SELECT id FROM produtos WHERE codigo='TEST-9001'")).rows[0];if(!produto)throw Error("Produto fictício ausente");
    const c=(await client.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('CLIENTE FICTICIO UI40','TESTE UI40',true) RETURNING id")).rows[0];
    const novo=(await client.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,status_financeiro,valor_entrada_acordado,ativo) VALUES($1,$2,'TESTE UI40',$3,$3,'VENDA','LAYOUT_APROVACAO',1200,0,'PENDENTE',400,true) RETURNING *",[c.id,session.userId,tag])).rows[0];p=[novo];
    await client.query("INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,subtotal) VALUES($1,$2,'CAMISA FICTICIA UI40',20,60,1200)",[novo.id,produto.id]);
    await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_UI40','Fixture fictícia para teste de interface',$2,$3)",[novo.id,session.userId,{numeroOriginal:novo.numero}]);
   }
   if(p[0].status_financeiro!=="PENDENTE"||Number(p[0].valor_pago)!==0)throw Error("Fixture deve iniciar sem pagamento e com status PENDENTE.");
   await client.query("COMMIT");tx=false;return Response.json({ok:true,preparado:true,id:p[0].id,numero:p[0].numero,limite:"Venda fictícia sem pagamentos. Abra TESTE UI40 em Vendas; tente salvar Prensa e depois Entregue. Confira as duas rejeições na tela. Reabra: Layout Aprovação e pagamento zero devem permanecer; volte para verificar e limpar."});
  }
  if(!p.length)throw Error("Prepare primeiro o orçamento fictício");const row=p[0];
  const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  const h=(await client.query("SELECT tipo_evento,dados_novos FROM processo_historico WHERE processo_id=$1",[row.id])).rows;
  const pagos=Number((await client.query("SELECT count(*) n FROM pagamentos WHERE processo_id=$1",[row.id])).rows[0].n);
  const itens=(await client.query("SELECT * FROM processo_itens WHERE processo_id=$1",[row.id])).rows;
  const eventos=Number((await client.query("SELECT count(*) n FROM eventos_calendario WHERE processo_id=$1",[row.id])).rows[0].n);
  add("Venda sem entrada confirmada permanece em Layout Aprovação",row.fase==="VENDA"&&row.status==="LAYOUT_APROVACAO");
  add("Total, entrada negociada e itens preservados",Number(row.valor_total)===1200&&Number(row.valor_entrada_acordado)===400&&itens.length===1&&Number(itens[0].quantidade)===20);
  add("Rejeições não criam pagamentos ou quitação",pagos===0&&Number(row.valor_pago)===0&&row.status_financeiro==="PENDENTE");
  add("Rejeições não registram edições bem-sucedidas",h.filter(x=>x.tipo_evento==="EDICAO").length===0);
  add("Nenhuma data ou evento de produção e entrega criado",row.data_prevista_entrega===null&&row.data_inicio_producao==null&&eventos===0);
  add("Chave Geral, IA e follow-ups permanecem desligados",off);
  if(pagos)throw Error("Fixture tem pagamentos inesperados; preservada para investigação");
  await client.query("DELETE FROM processo_historico WHERE processo_id=$1",[row.id]);
  await client.query("DELETE FROM processo_itens WHERE processo_id=$1",[row.id]);
  await client.query("DELETE FROM processos WHERE id=$1 AND origem=$2",[row.id,tag]);
  await client.query("DELETE FROM clientes WHERE id=$1 AND lower(nome) LIKE 'cliente ficticio ui%' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[row.cliente_id]);
  add("Fixture, itens e cliente fictício removidos",Number((await client.query("SELECT (SELECT count(*) FROM processos WHERE id=$1)+(SELECT count(*) FROM clientes WHERE id=$2) n",[row.id,row.cliente_id])).rows[0].n)===0);
  await client.query("COMMIT");tx=false;
  return Response.json({ok:testes.length===7&&testes.every(x=>x.passou),total:7,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Confere ausência de alterações após tentativas rejeitadas pelo formulário real. As mensagens de rejeição precisam ser verificadas no navegador; o relatório sozinho não comprova os cliques. Limpa exclusivamente a fixture do usuário no ambiente isolado. Não registra pagamentos, envia mensagens ou movimenta produção."});
 }catch(e){if(tx){await client.query("ROLLBACK");tx=false}return Response.json({ok:false,erro:String(e).slice(0,300)},{status:500})}
 finally{client.release()}
}
