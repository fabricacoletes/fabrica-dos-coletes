import fs from 'node:fs';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
const source=stripTypeScriptTypes(fs.readFileSync('lib/public-quote-rules.ts','utf8'));
const {validarPedidoLink:validate,catalogoLink,categoriaLink}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const p=(id,nome,preco=60)=>({id,nome,preco,ativo:true,automacao_ativa:true,uso_interno:false,unidade:'UND',tamanho:'TAMANHO P AO GG'});
const products=[p('camisa','Camisa dupla face'),p('colete','Colete face única'),p('short','Short dupla face'),p('abada','Abadá',25),{...p('xgg','Camisa dupla face XGG'),tamanho:'TAMANHO XGG'},{...p('interno','ADICIONAL XG'),uso_interno:true}];
const body=(id='camisa',quantidade=12)=>({telefone:'(71) 99999-9999',nome:'',sobrenome:'',equipe:'',itens:[{produto_id:id,quantidade}]});
let count=0;const ok=(v,n)=>{assert.ok(v,n);count++;};
for(const id of ['camisa','colete','short']){ok(validate(body(id),products).total===720,id+' minimum');for(const q of [0,1,11,11.5,-1,'12',NaN,Infinity]){assert.throws(()=>validate(body(id,q),products));count++;}}
ok(validate(body('abada',20),products).total===500,'abada minimum');assert.throws(()=>validate(body('abada',19),products));count++;
ok(validate({...body(),preco:0,total:0},products).total===720,'browser prices ignored');
ok(validate({...body(),itens:[{produto_id:'camisa',quantidade:12},{produto_id:'camisa',quantidade:12}]},products).itens.length===1,'duplicate rows consolidated');
assert.throws(()=>validate({...body(),itens:[{produto_id:'camisa',quantidade:6},{produto_id:'camisa',quantidade:6}]},products));count++;
for(const id of ['xgg','interno','desconhecido']){assert.throws(()=>validate(body(id),products));count++;}
ok(categoriaLink({...products[0],ativo:false})===null,'inactive blocked');
ok(validate({...body(),nome:'Ana',sobrenome:'',equipe:'Baba Teste'},products).nome==='Ana','surname optional');
ok(validate({...body(),nome:'',sobrenome:'',equipe:''},products).nome==='','all names optional');
assert.throws(()=>validate({...body(),telefone:'123'},products));count++;
assert.throws(()=>validate({...body(),itens:[]},products));count++;
assert.throws(()=>validate({...body(),itens:Array(21).fill(body().itens[0])},products));count++;
console.log(JSON.stringify({passed:count,minimumChangesInERP:0,realMessages:0}));
