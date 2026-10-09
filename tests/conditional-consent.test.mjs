import test from 'node:test';
import assert from 'node:assert/strict';
import {verificarAutorizacaoGeracao as check} from '../lib/whatsapp-ai-authorization.ts';
const q=[{role:'assistant',content:'Posso gerar seu orçamento com esses dados?'}];
test('change request denied',()=>assert.equal(check(q,'Sim, pode gerar, mas troque o tamanho').permitido,false));
