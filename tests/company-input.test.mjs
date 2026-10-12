import test from 'node:test';
import assert from 'node:assert/strict';
import {companyFields,validateCompanyInput} from '../lib/company-input.ts';
test('corpos inválidos não representam edição da empresa',()=>{
 for(const body of [null,undefined,[],[{}],true,12,'texto',{}, {desconhecido:'x'}])assert.throws(()=>validateCompanyInput(body));
});
test('campos da empresa rejeitam coerções de tipos',()=>{
 for(const field of companyFields)for(const value of [true,false,1,{},[]])assert.throws(()=>validateCompanyInput({[field]:value}));
});
test('texto e limpeza explícita permanecem válidos',()=>{
 const body=Object.fromEntries(companyFields.map(field=>[field,'FICTICIO']));assert.equal(validateCompanyInput(body),body);
 assert.deepEqual(validateCompanyInput({nome_fantasia:null}),{nome_fantasia:null});
 assert.deepEqual(validateCompanyInput({nome_fantasia:''}),{nome_fantasia:''});
});
