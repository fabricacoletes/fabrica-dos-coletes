import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {ensureProcessLifecycleSchema} from "@/lib/ensure-process-lifecycle-schema";
import {aprovarLayoutEIniciarProducao,iniciarProducaoProcesso} from "@/lib/production-start";
import {validarAvancoStatus} from "@/lib/processo";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente não isolado"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];let client:any=null,tx=false,processoId:string="";
 try{
  await iniciarHomologacao();await ensureProcessLifecycleSchema();
  const chaves=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const desligadas=chaves?.automacao_ativa===false&&chaves?.fluxo_ia_ativo===false&&chaves?.followups_ativos===false;
  testes.push({nome:"Chaves operacionais desligadas",passou:desligadas});
  if(!desligadas)throw Error("AUTOMACOES_LIGADAS");
  client=await db.connect();await client.query("BEGIN");tx=true;
  // Apenas esta conexão usa as tabelas temporárias; nenhuma tabela de produção é alterada.
  await client.query(`
   CREATE TEMP TABLE pagamentos(processo_id uuid,forma text,valor numeric(12,2));
   CREATE TEMP TABLE estoque(produto_id uuid PRIMARY KEY,quantidade_atual numeric NOT NULL,atualizado_em timestamptz);
   CREATE TEMP TABLE movimentacoes_estoque(id uuid DEFAULT gen_random_uuid(),produto_id uuid,tipo text,quantidade numeric,fornecedor_id uuid,valor numeric,usuario_id uuid,observacao text);
   CREATE TEMP TABLE eventos_calendario(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),titulo text,tipo text,data_inicio timestamptz,data_fim timestamptz,descricao text,cliente_id uuid,processo_id uuid,origem text,concluido boolean,ativo boolean,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now());
   CREATE TEMP TABLE processo_historico(processo_id uuid,tipo_evento text,descricao text,usuario_id uuid,dados_novos jsonb);
  `);
  testes.push({nome:"Estoque, calendário e histórico temporários criados",passou:true});
  const produto=(await client.query("SELECT id FROM produtos WHERE codigo='TEST-9001' LIMIT 1")).rows[0];
  if(!produto)throw Error("Produto de teste indisponível");
  const cliente=(await client.query("INSERT INTO clientes(nome,ativo) VALUES('CLIENTE TESTE INTEGRACAO 26',true) RETURNING id")).rows[0];
  const processo=(await client.query("INSERT INTO processos(cliente_id,equipe_empresa,fase,status,valor_total,valor_pago,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,'TIME TESTE 26','VENDA','LAYOUT_APROVACAO',1000,499,500,'PIX',true) RETURNING id",[cliente.id])).rows[0];
  processoId=processo.id;
  await client.query("INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,subtotal) VALUES($1,$2,'CAMISA TESTE',2,60,120)",[processoId,produto.id]);
  await client.query("INSERT INTO estoque(produto_id,quantidade_atual) VALUES($1,10)",[produto.id]);
  await client.query("INSERT INTO pagamentos(processo_id,forma,valor) VALUES($1,'PIX',499)",[processoId]);

  let semLayout=false;
  try{await iniciarProducaoProcesso(client,processoId)}catch(e:any){semLayout=/Aprove o layout/.test(String(e?.message))}
  testes.push({nome:"Rotina real exige aprovação de layout antes de iniciar produção",passou:semLayout});
  let bloqueado=false;
  try{await aprovarLayoutEIniciarProducao(client,processoId)}catch(e:any){bloqueado=/Pagamento insuficiente/.test(String(e?.message))}
  const aprovado=(await client.query("SELECT data_aprovacao_layout,status,data_inicio_producao FROM processos WHERE id=$1",[processoId])).rows[0];
  testes.push({nome:"Layout aprovado não dispensa entrada PIX de 60%",passou:bloqueado&&Boolean(aprovado.data_aprovacao_layout)&&aprovado.status==="LAYOUT_APROVACAO"&&!aprovado.data_inicio_producao});
  const movAnterior=(await client.query("SELECT count(*)::int n FROM movimentacoes_estoque")).rows[0].n;
  testes.push({nome:"Falha financeira não movimenta estoque",passou:movAnterior===0});
  await client.query("INSERT INTO pagamentos(processo_id,forma,valor) VALUES($1,'PIX',1)",[processoId]);
  await client.query("UPDATE processos SET valor_pago=500 WHERE id=$1",[processoId]);
  let bloqueadoAos50=false;
  try{validarAvancoStatus({statusAtual:"LAYOUT_APROVACAO",novoStatus:"PRENSA",formaPagamento:"PIX",valorTotal:1000,valorPago:500,reposicao:false,valorEntradaAcordado:500})}catch{bloqueadoAos50=true}
  testes.push({nome:"Entrada PIX de 50% continua insuficiente mesmo quando negociada",passou:bloqueadoAos50});
  await client.query("INSERT INTO pagamentos(processo_id,forma,valor) VALUES($1,'PIX',100)",[processoId]);
  await client.query("UPDATE processos SET valor_pago=600 WHERE id=$1",[processoId]);
  let liberadoAos60=true;
  try{validarAvancoStatus({statusAtual:"LAYOUT_APROVACAO",novoStatus:"PRENSA",formaPagamento:"PIX",valorTotal:1000,valorPago:600,reposicao:false,valorEntradaAcordado:500})}catch{liberadoAos60=false}
  testes.push({nome:"Entrada PIX de 60% permite avanço após aprovação",passou:liberadoAos60});
  // Fixture temporária: preservar entrega ajustada sem duplicar evento.
  const dataAjustada="2030-01-10";
  await client.query("UPDATE processos SET data_prevista_entrega=$1 WHERE id=$2",[dataAjustada,processoId]);
  await client.query("INSERT INTO eventos_calendario(titulo,tipo,data_inicio,processo_id,origem,concluido,ativo) VALUES('Entrega ajustada','ENTREGA',$1,$2,'ENTREGA_AJUSTADA',false,true)",["2030-01-10T15:00:00.000Z",processoId]);
  const inicio=await aprovarLayoutEIniciarProducao(client,processoId);
  testes.push({nome:"Rotina real inicia produção após entrada mínima e aprovação",passou:inicio.ok===true});
  const atual=(await client.query("SELECT status,estoque_baixado_em,data_inicio_producao,data_prevista_entrega FROM processos WHERE id=$1",[processoId])).rows[0];
  testes.push({nome:"Pedido passou para Prensa com datas preenchidas",passou:atual.status==="PRENSA"&&Boolean(atual.estoque_baixado_em)&&Boolean(atual.data_inicio_producao)&&Boolean(atual.data_prevista_entrega)});
  const saldo=(await client.query("SELECT quantidade_atual FROM estoque WHERE produto_id=$1",[produto.id])).rows[0];
  testes.push({nome:"Estoque baixado exatamente duas unidades",passou:Number(saldo.quantidade_atual)===8});
  const calendario=(await client.query("SELECT titulo,tipo,origem,data_inicio FROM eventos_calendario WHERE processo_id=$1 AND ativo=true",[processoId])).rows;
  testes.push({nome:"Calendário mantém uma entrega ajustada e preserva a data",passou:calendario.length===1&&calendario[0].tipo==="ENTREGA"&&calendario[0].origem==="ENTREGA_AJUSTADA"&&new Date(calendario[0].data_inicio).toISOString().slice(0,10)===dataAjustada&&new Date(atual.data_prevista_entrega).toISOString().slice(0,10)===dataAjustada});
  const segundo=await iniciarProducaoProcesso(client,processoId);
  const contagem=(await client.query("SELECT count(*)::int n FROM movimentacoes_estoque")).rows[0].n;
  testes.push({nome:"Segundo início é idempotente, sem baixa duplicada",passou:segundo.ja_iniciado===true&&contagem===1});
  // Teste de regressão: uma nova data manual deve substituir a data de um evento já ajustado.
  const processoOverride=(await client.query("INSERT INTO processos(cliente_id,equipe_empresa,fase,status,valor_total,valor_pago,valor_entrada_acordado,forma_pagamento,ativo,data_aprovacao_layout) VALUES($1,'TIME TESTE OVERRIDE','VENDA','LAYOUT_APROVACAO',1000,600,500,'PIX',true,now()) RETURNING id",[cliente.id])).rows[0];
  await client.query("INSERT INTO pagamentos(processo_id,forma,valor) VALUES($1,'PIX',600)",[processoOverride.id]);
  await client.query("INSERT INTO eventos_calendario(titulo,tipo,data_inicio,processo_id,origem,concluido,ativo) VALUES('Entrega ajustada override','ENTREGA',$1,$2,'ENTREGA_AJUSTADA',false,true)",["2030-01-10T15:00:00.000Z",processoOverride.id]);
  const novaData="2030-01-11";
  await iniciarProducaoProcesso(client,processoOverride.id,undefined,{dataPrevistaOverride:novaData});
  const eventoOverride=(await client.query("SELECT p.data_prevista_entrega,e.data_inicio FROM processos p JOIN eventos_calendario e ON e.processo_id=p.id AND e.ativo=true WHERE p.id=$1",[processoOverride.id])).rows[0];
  testes.push({nome:"Nova previsão substitui a data de entrega anteriormente ajustada",passou:Boolean(eventoOverride)&&new Date(eventoOverride.data_prevista_entrega).toISOString().slice(0,10)===novaData&&new Date(eventoOverride.data_inicio).toISOString().slice(0,10)===novaData});
  // Regressão: evento automático existente precisa virar ajustado ao receber nova data manual.
  const processoAutoManual=(await client.query("INSERT INTO processos(cliente_id,equipe_empresa,fase,status,valor_total,valor_pago,valor_entrada_acordado,forma_pagamento,ativo,data_aprovacao_layout) VALUES($1,'TIME TESTE AUTO MANUAL','VENDA','LAYOUT_APROVACAO',1000,600,600,'PIX',true,now()) RETURNING id",[cliente.id])).rows[0];
  await client.query("INSERT INTO pagamentos(processo_id,forma,valor) VALUES($1,'PIX',600)",[processoAutoManual.id]);
  await client.query("INSERT INTO eventos_calendario(titulo,tipo,data_inicio,processo_id,origem,concluido,ativo) VALUES('Entrega automática anterior','ENTREGA',$1,$2,'ENTREGA_AUTOMATICA',false,true)",["2030-03-10T15:00:00.000Z",processoAutoManual.id]);
  await iniciarProducaoProcesso(client,processoAutoManual.id,undefined,{dataPrevistaOverride:"2030-03-18"});
  const manualSobreAuto=(await client.query("SELECT to_char(p.data_prevista_entrega,'YYYY-MM-DD') AS data_prevista,e.origem,to_char(e.data_inicio AT TIME ZONE 'America/Bahia','YYYY-MM-DD') AS dia_bahia FROM processos p JOIN eventos_calendario e ON e.processo_id=p.id AND e.ativo=true WHERE p.id=$1",[processoAutoManual.id])).rows;
  testes.push({nome:"Nova previsão manual transforma evento automático em entrega ajustada",passou:manualSobreAuto.length===1&&manualSobreAuto[0].origem==="ENTREGA_AJUSTADA"&&manualSobreAuto[0].data_prevista==="2030-03-18"&&manualSobreAuto[0].dia_bahia==="2030-03-18"});
  // Regressão: limpar uma previsão manual ao iniciar produção deve recalcular e sincronizar a entrega.
  const processoLimpeza=(await client.query("INSERT INTO processos(cliente_id,equipe_empresa,fase,status,valor_total,valor_pago,valor_entrada_acordado,forma_pagamento,ativo,data_aprovacao_layout,data_prevista_entrega) VALUES($1,'TIME TESTE LIMPEZA','VENDA','LAYOUT_APROVACAO',1000,600,600,'PIX',true,now(),'2030-01-10') RETURNING id",[cliente.id])).rows[0];
  await client.query("INSERT INTO pagamentos(processo_id,forma,valor) VALUES($1,'PIX',600)",[processoLimpeza.id]);
  await client.query("INSERT INTO eventos_calendario(titulo,tipo,data_inicio,processo_id,origem,concluido,ativo) VALUES('Entrega manual anterior','ENTREGA',$1,$2,'ENTREGA_AJUSTADA',false,true)",["2030-01-10T15:00:00.000Z",processoLimpeza.id]);
  await client.query("UPDATE processos SET data_prevista_entrega=NULL WHERE id=$1",[processoLimpeza.id]);
  await iniciarProducaoProcesso(client,processoLimpeza.id,undefined,{dataPrevistaOverride:null});
  const entregaRecalculada=(await client.query("SELECT to_char(p.data_prevista_entrega,'YYYY-MM-DD') AS data_prevista,e.origem,to_char(e.data_inicio AT TIME ZONE 'America/Bahia','YYYY-MM-DD') AS data_evento FROM processos p JOIN eventos_calendario e ON e.processo_id=p.id AND e.ativo=true WHERE p.id=$1",[processoLimpeza.id])).rows;
  testes.push({nome:"Limpar previsão manual ao iniciar produção recalcula evento sem manter data antiga",passou:entregaRecalculada.length===1&&entregaRecalculada[0].origem==="ENTREGA_AUTOMATICA"&&entregaRecalculada[0].data_prevista===entregaRecalculada[0].data_evento&&entregaRecalculada[0].data_evento!=="2030-01-10"});
  // Regressão: previsão manual gravada antes da produção não pode ser perdida quando ainda não existe evento.
  const processoPreDefinido=(await client.query("INSERT INTO processos(cliente_id,equipe_empresa,fase,status,valor_total,valor_pago,valor_entrada_acordado,forma_pagamento,ativo,data_aprovacao_layout,data_prevista_entrega) VALUES($1,'TIME TESTE PREVISAO ANTERIOR','VENDA','LAYOUT_APROVACAO',1000,600,600,'PIX',true,now(),'2030-02-12') RETURNING id",[cliente.id])).rows[0];
  await client.query("INSERT INTO pagamentos(processo_id,forma,valor) VALUES($1,'PIX',600)",[processoPreDefinido.id]);
  await iniciarProducaoProcesso(client,processoPreDefinido.id);
  const entregaPreDefinida=(await client.query("SELECT to_char(p.data_prevista_entrega,'YYYY-MM-DD') AS data_prevista,e.origem,to_char(e.data_inicio AT TIME ZONE 'America/Bahia','YYYY-MM-DD') AS dia_bahia FROM processos p JOIN eventos_calendario e ON e.processo_id=p.id AND e.ativo=true WHERE p.id=$1",[processoPreDefinido.id])).rows;
  testes.push({nome:"Previsão manual anterior à produção é preservada no Calendário",passou:entregaPreDefinida.length===1&&entregaPreDefinida[0].origem==="ENTREGA_AJUSTADA"&&entregaPreDefinida[0].data_prevista==="2030-02-12"&&entregaPreDefinida[0].dia_bahia==="2030-02-12"});
  // Regressão: eventos automáticos devem ter a mesma data local da venda, ao meio-dia na Bahia.
  const processoAutomatico=(await client.query("INSERT INTO processos(cliente_id,equipe_empresa,fase,status,valor_total,valor_pago,valor_entrada_acordado,forma_pagamento,ativo,data_aprovacao_layout) VALUES($1,'TIME TESTE FUSO','VENDA','LAYOUT_APROVACAO',1000,600,600,'PIX',true,now()) RETURNING id",[cliente.id])).rows[0];
  await client.query("INSERT INTO pagamentos(processo_id,forma,valor) VALUES($1,'PIX',600)",[processoAutomatico.id]);
  await iniciarProducaoProcesso(client,processoAutomatico.id);
  const eventoAutomatico=(await client.query("SELECT to_char(p.data_prevista_entrega,'YYYY-MM-DD') AS data_prevista_entrega,e.origem,to_char(e.data_inicio AT TIME ZONE 'America/Bahia','YYYY-MM-DD') AS dia_bahia,to_char(e.data_inicio AT TIME ZONE 'America/Bahia','HH24:MI') AS hora_bahia FROM processos p JOIN eventos_calendario e ON e.processo_id=p.id AND e.ativo=true WHERE p.id=$1",[processoAutomatico.id])).rows;
  testes.push({nome:"Entrega automática respeita a data local da venda e o meio-dia da Bahia",passou:eventoAutomatico.length===1&&eventoAutomatico[0].origem==="ENTREGA_AUTOMATICA"&&eventoAutomatico[0].dia_bahia===eventoAutomatico[0].data_prevista_entrega&&String(eventoAutomatico[0].hora_bahia).startsWith("12:00")});
  await client.query("ROLLBACK");tx=false;
  const res=(await db.query("SELECT count(*)::int n FROM processos WHERE id=ANY($1::uuid[])",[[processoId,processoOverride.id,processoAutoManual.id,processoLimpeza.id,processoPreDefinido.id,processoAutomatico.id]])).rows[0].n;
  testes.push({nome:"Rollback apaga pedido fictício e alterações",passou:res===0});
  return Response.json({ok:testes.length===18&&testes.every(t=>t.passou),total:18,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Executa iniciarProducaoProcesso real em transação revertida. Estoque/calendário/histórico são tabelas temporárias da sessão, não as estruturas definitivas. Não chama API HTTP de status nem testa pagamentos reais ou mensagens."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:18,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,300)},{status:500})}
 finally{if(client){if(tx)await client.query("ROLLBACK").catch(()=>{});client.release()}}
}

