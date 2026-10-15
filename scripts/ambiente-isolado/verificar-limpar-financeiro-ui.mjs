import {SQL} from "bun";
if(Bun.env.RAILWAY_PROJECT_ID!=="0eca9c65-548e-4363-85eb-4cb19edc7d7a"||Bun.env.RAILWAY_ENVIRONMENT_ID!=="aa8a3446-da13-45e0-9f38-886743a0308a")throw Error("Ambiente não autorizado");
const sql=new SQL(Bun.env.DATABASE_URL);
try{await sql.begin(async tx=>{
await tx.unsafe("SET LOCAL lock_timeout='3s'");await tx.unsafe("SET LOCAL statement_timeout='15s'");await tx.unsafe("SELECT pg_advisory_xact_lock(20261015,132)");
if(!(await tx.unsafe("SELECT to_regclass('public.qa_financeiro_ui_20261015') AS t"))[0].t){console.log("LIMPEZA_FINANCEIRO_JA_EXECUTADA");return;}
const raw=(await tx.unsafe("SELECT baseline FROM public.qa_financeiro_ui_20261015"))[0].baseline;
const baseline=typeof raw==="string"?JSON.parse(raw):raw;
if(!baseline||!(/^[a-f0-9]{32}$/).test(baseline.processos)||!(/^[a-f0-9]{32}$/).test(baseline.pagamentos))throw Error("Manifesto inválido");
const sale=await tx.unsafe("SELECT id,numero,fase,status,valor_total,valor_pago,status_financeiro,forma_pagamento,parcelas_cartao,observacoes FROM processos WHERE cliente_id='c1320000-0000-4000-8000-000000000001' ORDER BY numero FOR UPDATE");
if(sale.length!==2||sale[0].numero!==3002||sale[1].numero!==3003||sale.some(p=>p.fase!=="VENDA"||p.status!=="LAYOUT_APROVACAO"||Number(p.valor_total)!==100||Number(p.valor_pago)!==100||p.status_financeiro!=="PAGO"||!p.observacoes.startsWith("QA_FIN_20261015")))throw Error("Vendas divergentes");
if(sale[0].forma_pagamento!=="PIX"||sale[1].forma_pagamento!=="CARTAO"||sale[1].parcelas_cartao!==3)throw Error("Forma ou parcelas divergentes");
console.log("FIN_UI_CONVERSAO_NUMEROS_SALDOS_OK");
const pay=await tx.unsafe("SELECT p.numero,g.valor,g.forma,g.parcelas,g.registrado_por,g.solicitacao_id,g.solicitacao_hash,g.comprovante_path FROM pagamentos g JOIN processos p ON p.id=g.processo_id WHERE p.cliente_id='c1320000-0000-4000-8000-000000000001' ORDER BY p.numero,g.valor DESC");
const actor=(await tx.unsafe("SELECT id FROM vendedores WHERE usuario='teste-isolado'"))[0].id;
if(pay.length!==3||pay.some(g=>g.registrado_por!==actor||!g.solicitacao_id||!g.solicitacao_hash||g.comprovante_path)||new Set(pay.map(g=>g.solicitacao_id)).size!==3)throw Error("Ledger, responsável ou arquivos divergentes");
const pix=pay.filter(g=>g.numero===3002),card=pay.filter(g=>g.numero===3003);
if(pix.length!==2||Number(pix[0].valor)!==60||Number(pix[1].valor)!==40||pix.some(g=>g.forma!=="PIX")||card.length!==1||Number(card[0].valor)!==100||card[0].forma!=="CARTAO"||card[0].parcelas!==3)throw Error("Recebimentos divergentes");
console.log("FIN_UI_LEDGER_60_40_CARTAO_3X_RESPONSAVEL_OK");
const history=await tx.unsafe("SELECT h.tipo_evento,h.usuario_id FROM processo_historico h JOIN processos p ON p.id=h.processo_id WHERE p.cliente_id='c1320000-0000-4000-8000-000000000001'");
if(history.length!==4||history.filter(h=>h.tipo_evento==="CONVERSAO").length!==2||history.filter(h=>h.tipo_evento==="CRIACAO").length!==2||history.some(h=>h.usuario_id!==actor))throw Error("Histórico comercial divergente");
const items=await tx.unsafe("SELECT i.* FROM processo_itens i JOIN processos p ON p.id=i.processo_id WHERE p.cliente_id='c1320000-0000-4000-8000-000000000001'");
if(items.length!==2||items.some(i=>i.produto_id!=="c1320000-0000-4000-8000-000000000002"||Number(i.quantidade)!==1||Number(i.subtotal)!==100))throw Error("Itens divergentes");
console.log("FIN_UI_HISTORICO_E_ITENS_PRESERVADOS_OK");
await tx.unsafe("DELETE FROM pagamentos WHERE processo_id IN(SELECT id FROM processos WHERE cliente_id='c1320000-0000-4000-8000-000000000001')");
await tx.unsafe("DELETE FROM processo_historico WHERE processo_id IN(SELECT id FROM processos WHERE cliente_id='c1320000-0000-4000-8000-000000000001')");
await tx.unsafe("DELETE FROM processo_itens WHERE processo_id IN(SELECT id FROM processos WHERE cliente_id='c1320000-0000-4000-8000-000000000001')");
await tx.unsafe("DELETE FROM processos WHERE cliente_id='c1320000-0000-4000-8000-000000000001'");
await tx.unsafe("DELETE FROM clientes WHERE id='c1320000-0000-4000-8000-000000000001' AND nome IN('QA_FIN_20261015 CLIENTE FICTICIO','Qa Fin Cliente Ficticio')");
await tx.unsafe("DELETE FROM produtos WHERE id='c1320000-0000-4000-8000-000000000002' AND codigo='9987' AND nome='QA_FIN_20261015 PRODUTO FICTICIO'");
const after=(await tx.unsafe("SELECT md5((SELECT jsonb_agg(to_jsonb(p) ORDER BY id)::text FROM processos p)) AS processos,md5((SELECT jsonb_agg(to_jsonb(g) ORDER BY id)::text FROM pagamentos g)) AS pagamentos"))[0];
if(after.processos!==baseline.processos||after.pagamentos!==baseline.pagamentos)throw Error("Dados anteriores alterados; rollback da limpeza");
const counts=(await tx.unsafe("SELECT (SELECT count(*)::int FROM clientes WHERE id='c1320000-0000-4000-8000-000000000001')+(SELECT count(*)::int FROM produtos WHERE id='c1320000-0000-4000-8000-000000000002') AS restantes"))[0];
if(counts.restantes!==0)throw Error("Fixtures restantes");
const flags=await tx.unsafe("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao");
if(flags.some(f=>f.automacao_ativa||f.fluxo_ia_ativo||f.followups_ativos))throw Error("Automações ativas");
await tx.unsafe("DROP TABLE public.qa_financeiro_ui_20261015");
console.log("FIN_UI_LIMPEZA_COMPLETA_DADOS_PREVIOS_IDENTICOS_AUTOMACOES_OFF");
});}finally{await sql.close();}
