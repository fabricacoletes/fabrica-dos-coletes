import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
const code=stripTypeScriptTypes(fs.readFileSync('lib/whatsapp-label-flow.ts','utf8')).replace(/import[^;]+;/g,'').replace(/export /g,'');
const ctx={db:{}};vm.createContext(ctx);vm.runInContext(code,ctx);
const decide=ctx.permitirEtiquetaAutomatica;
const base={manual:false,atuais:[],nome:'GERAR ORÇAMENTO',pdf:false};
const cases=[
 [{},true],
 [{atuais:['EM NEGOCIAÇÃO'],status:'EM_ABERTO',reconciliacao:true},false],
 [{pdf:true,status:'EM_ABERTO'},false],
 [{status:'EM_NEGOCIACAO'},false],
 [{manual:true,atuais:['EM NEGOCIAÇÃO'],nome:'LAYOUT EM DESENVOLVIMENTO'},false],
 [{manual:true,atuais:[],nome:'GERAR ORÇAMENTO'},false],
 [{manual:true,atuais:['GERAR ORÇAMENTO'],nome:'EM NEGOCIAÇÃO',pdf:true,pdfConfirmado:true},true],
 [{manual:true,atuais:['CANCELADO'],nome:'EM NEGOCIAÇÃO',pdf:true,pdfConfirmado:true},false],
 [{atuais:['EM PRODUÇÃO'],nome:'EM NEGOCIAÇÃO',pdf:true},false],
 [{atuais:['GERAR ORÇAMENTO'],nome:'EM NEGOCIAÇÃO',pdf:true,reconciliacao:true},true],
 [{atuais:['EM NEGOCIAÇÃO'],nome:'GERAR ORÇAMENTO',reconciliacao:true},false],
 [{atuais:['CANCELADO'],nome:'GERAR ORÇAMENTO',pdf:true,reconciliacao:true},false],
 [{manual:true,atuais:['EM NEGOCIAÇÃO'],nome:'EM NEGOCIAÇÃO',pdf:true,reconciliacao:true},false],
 [{atuais:[],nome:'EM NEGOCIAÇÃO',pdf:true},true]
];
for(const [input,expected] of cases)assert.equal(decide({...base,...input}),expected,JSON.stringify(input));
console.log(cases.length+' casos aprovados: edição manual, PDF confirmado, reconciliação e bloqueio de regressões. Sem envios reais.');
