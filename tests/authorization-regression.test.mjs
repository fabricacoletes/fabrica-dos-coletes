import test from 'node:test';
import assert from 'node:assert/strict';
import {verificarAutorizacaoGeracao as check} from '../lib/whatsapp-ai-authorization.ts';
test('contextual yes allows quote',()=>assert.equal(check([{role:'assistant',content:'Posso gerar seu orçamento com esses dados?'}],'Sim, pode gerar').permitido,true));
test('isolated yes denies quote',()=>assert.equal(check([],'Sim').permitido,false));
test('product confirmation denies quote',()=>assert.equal(check([{role:'assistant',content:'Confirma 20 camisas?'}],'Sim').permitido,false));
test('negative denies quote',()=>assert.equal(check([{role:'assistant',content:'Posso gerar seu orçamento com esses dados?'}],'Não, quero alterar').permitido,false));