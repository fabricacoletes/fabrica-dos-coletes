import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {stripTypeScriptTypes} from 'node:module';
function load(file,mocks,names){const js=stripTypeScriptTypes(fs.readFileSync(file,'utf8')).replace(/^import .*;$/gm,'').replace(/export /g,'');const ctx={...mocks,process:{env:{}}};vm.createContext(ctx);vm.runInContext(js,ctx);return Object.fromEntries(names.map(n=>[n,ctx[n]]));}
const budget=load('lib/whatsapp-published-budget-data.ts',{},['resumirDadosPublicados','validarColetaPublicada','aplicarAlteracaoPublicada','alterarQuantidadeExplicita','alterarDistribuicaoExplicita']);
const extract=load('lib/whatsapp-published-budget-extract.ts',{...budget,coletaSimplesExplicita:()=>null,consultarOpenAiMedido:()=>{throw Error('Não deveria consultar IA neste formato explícito');}},['extrairDadosOrcamentoPublicado']).extrairDadosOrcamentoPublicado;
const resolver=load('lib/whatsapp-published-budget-products.ts',{},['resolverItensPdfPublicado']).resolverItensPdfPublicado;
const before={nome_cliente:'Tainá Lopes',equipe_empresa:'',__coleta_publicada:{versao:'test'},itens_orcamento:[{categoria:'COLETE',descricao:'Coletes',modelo:'DUPLA_FACE',quantidade:20,tamanhos:'M'}]};
let coleta;
for(const prefix of ['Quero alterar para','Quero alterar a para']){
 const mensagem=prefix+' 25 coletes dupla face: 10 tamanho M, 10 tamanho G e 5 tamanho XGG. Mantenha os demais dados.';
 coleta=await extract([],{anteriores:before,mensagem});assert.ok(coleta.completo);assert.equal(coleta.dados.nome_cliente,'Tainá Lopes');assert.equal(coleta.dados.itens_orcamento[0].quantidade,25);assert.equal(coleta.dados.itens_orcamento[0].tamanhos,'10 M, 10 G, 5 XGG');
}
const catalog=[{id:'colete',codigo:'1060',nome:'COLETE DUPLA FACE SUBLIMAÇÃO TOTAL',tamanho:'TAM. P AO GG',preco:'65.00',ativo:true,uso_interno:false,automacao_ativa:true,adicional_xg_xgg:true,unidade:'UN'},{id:'adicional',codigo:'1840',nome:'ADICIONAL XGG',tamanho:'TAMANHO XGG',preco:'16.00',ativo:true,uso_interno:true,automacao_ativa:true,unidade:'UN'}];
const priced=resolver(coleta.dados,catalog);assert.equal(priced.total,1705);assert.equal(priced.itens.length,2);assert.equal(priced.itens[0].quantidade,25);assert.equal(priced.itens[0].subtotal,1625);assert.equal(priced.itens[1].quantidade,5);assert.equal(priced.itens[1].subtotal,80);
const bad=budget.alterarDistribuicaoExplicita(before,'Quero alterar para 25 coletes dupla face: 10 M, 5 XGG. Mantenha os demais dados.');assert.equal(bad.completo,false);assert.throws(()=>resolver(bad.dados,catalog));
assert.throws(()=>resolver(coleta.dados,catalog.slice(0,1)));assert.throws(()=>resolver(coleta.dados,[catalog[0],catalog[1],{...catalog[1],id:'duplicate'}]));assert.throws(()=>resolver(coleta.dados,[{...catalog[0],adicional_xg_xgg:false},catalog[1]]));
assert.equal(before.itens_orcamento[0].quantidade,20);
console.log('PASS: texto literal sem OpenAI, 25 peças preservando nome/modelo, base R$1625 + adicional cadastrado R$80 = R$1705. Soma divergente, adicional ausente/duplicado e produto sem regra bloqueados. Sem alteração no ERP ou envio.');
