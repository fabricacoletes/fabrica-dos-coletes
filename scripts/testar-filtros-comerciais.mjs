import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
function load(path,deps={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Date,Intl,require(name){assert.ok(Object.hasOwn(deps,name),name);return deps[name]}});return exports;}
const lib=load('lib/commercial-filters.ts',{'./financeiro':load('lib/financeiro.ts'),'./data-calendario':load('lib/data-calendario.ts')});
let checks=0;
const eq=(actual,expected,message)=>{assert.deepEqual(JSON.parse(JSON.stringify(actual)),expected,message);checks++;};
const now=new Date('2026-12-02T18:00:00Z');
eq(lib.intervaloComercial('MES_ATUAL',now),{inicio:'2026-12-01',fim:'2026-12-31'},'mês atual completo');
eq(lib.intervaloComercial('MES_PASSADO',now),{inicio:'2026-11-01',fim:'2026-11-30'},'mês passado');
eq(lib.intervaloComercial('MES_PASSADO',new Date('2027-01-02T18:00:00Z')),{inicio:'2026-12-01',fim:'2026-12-31'},'virada do ano');
eq(lib.intervaloComercial('MES_PASSADO',new Date('2024-03-02T18:00:00Z')),{inicio:'2024-02-01',fim:'2024-02-29'},'ano bissexto');
eq(lib.intervaloComercial('ESTE_ANO',now),{inicio:'2026-01-01',fim:'2026-12-31'});
eq(lib.intervaloComercial('ANO_PASSADO',now),{inicio:'2025-01-01',fim:'2025-12-31'});
eq(lib.intervaloComercial('ULTIMOS_7',now),{inicio:'2026-11-26',fim:'2026-12-02'});
eq(lib.intervaloComercial('HOJE',new Date('2026-12-02T02:59:59Z')),{inicio:'2026-12-01',fim:'2026-12-01'},'dia da Bahia antes da meia-noite');
eq(lib.diaComercial('2026-12-01T02:59:59Z'),'2026-11-30');
eq(lib.diaComercial('2026-12-01T03:00:00Z'),'2026-12-01');
eq(lib.diaComercial('2026-02-30'),null);
eq(lib.formatarDiaComercial('2026-12-01T02:59:59Z'),'30/11/2026');

const rows=[
 {numero:10,data_criacao:'2026-12-01T03:00:00Z',data_fechamento:'2026-11-30T18:00:00Z',data_prevista_entrega:'2026-12-01',status:'PRENSA',cliente_nome:'João Ávila',cliente_whatsapp:'5571988313337',cliente_cpf_cnpj:'123.456.789-00',vendedor_id:'v1',vendedor_nome:'Tainá',valor_total:'100',valor_pago:'50',reposicao:true},
 {numero:11,data_criacao:'2026-12-02T02:59:59Z',data_prevista_entrega:'2026-12-02',status:'COSTURA',cliente_nome:'Maria',vendedor_id:null,valor_total:200,valor_pago:200},
 {numero:12,data_criacao:'2026-12-01T02:59:59Z',data_entrega:'2026-12-01',data_prevista_entrega:'2026-11-20',status:'ENTREGUE',vendedor_id:'v1',valor_total:300,valor_pago:0},
 {numero:13,data_criacao:null,status:'CANCELADA',valor_total:0,valor_pago:0},
];
const initial=lib.FILTROS_COMERCIAIS_INICIAIS;
const filter=patch=>lib.filtrarRegistrosComerciais(rows,{...initial,...patch},{PRENSA:'EM PRODUÇÃO'},now).map(r=>r.numero);
eq(filter({}),[13,12,11,10]);
eq(filter({periodo:'MES_ATUAL'}),[11,10],'limites de mês com fuso');
eq(filter({periodo:'MES_PASSADO'}),[12]);
eq(filter({periodo:'PERSONALIZADO',dataInicio:'2026-12-01',dataFim:'2026-12-01'}),[11,10],'dia final inclusivo');
eq(filter({periodo:'PERSONALIZADO',dataInicio:'2026-12-01'}),[11,10],'apenas início');
eq(filter({periodo:'PERSONALIZADO',dataFim:'2026-11-30'}),[12],'apenas fim');
eq(filter({periodo:'PERSONALIZADO',dataInicio:'2026-12-02',dataFim:'2026-12-01'}),[],'intervalo inválido não inclui registros');
eq(filter({periodo:'MES_PASSADO',dataReferencia:'data_fechamento'}),[10]);
eq(filter({periodo:'MES_ATUAL',dataReferencia:'data_entrega'}),[12]);
eq(filter({periodo:'HOJE',dataReferencia:'data_prevista_entrega'}),[11],'previsão sem deslocamento de fuso');
eq(filter({status:'PRENSA'}),[11,10],'costura legada participa de produção');
eq(filter({status:'ATRASADOS'}),[10],'atrasados excluem concluídos e hoje');
eq(filter({vendedor:'v1'}),[12,10]);
eq(filter({vendedor:'SEM_VENDEDOR'}),[13,11]);
eq(filter({reposicao:'SIM'}),[10]);
eq(filter({reposicao:'NAO'}),[13,12,11]);
eq(filter({financeiro:'PAGO'}),[11]);
eq(filter({financeiro:'PARCIAL'}),[10]);
eq(filter({financeiro:'PENDENTE'}),[13,12]);
eq(filter({financeiro:'EM_ABERTO'}),[12,10],'saldo zero não é valor em aberto');
eq(filter({valorMinimo:'100',valorMaximo:'200'}),[11,10]);
eq(filter({valorMinimo:'200',valorMaximo:'100'}),[]);
eq(filter({busca:'joao avila'}),[10],'busca sem acentos');
eq(filter({busca:'(71) 98831-3337'}),[10],'telefone formatado');
eq(filter({busca:'12345678900'}),[10],'documento sem máscara');
eq(filter({busca:'#11'}),[11]);
eq(filter({busca:'producao'}),[11,10]);
eq(filter({periodo:'MES_ATUAL',vendedor:'v1',financeiro:'PARCIAL',reposicao:'SIM',valorMaximo:'100'}),[10],'interseção dos filtros');
eq(filter({ordem:'NUMERO_ASC'}),[10,11,12,13]);
eq(filter({ordem:'VALOR_DESC'}),[12,11,10,13]);
eq(filter({ordem:'DATA_ASC'}),[12,11,10,13],'datas ausentes ao final');
eq(rows.map(r=>r.numero),[10,11,12,13],'não altera a coleção original');
assert.match(lib.erroFiltrosComerciais({...initial,periodo:'PERSONALIZADO'}),/Informe/);checks++;
assert.match(lib.erroFiltrosComerciais({...initial,valorMinimo:'-1'}),/válidos/);checks++;
console.log(`${checks} verificações de filtros comerciais aprovadas, incluindo fuso, datas-limite, busca e filtros combinados.`);
