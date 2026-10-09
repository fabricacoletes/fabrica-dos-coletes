import {test} from 'node:test';
import assert from 'node:assert/strict';
import {interpretarRespostaVisualPagamento} from '../lib/whatsapp-payment-vision.ts';
const base={pagamento:true,confianca:95,forma:'PIX',motivo:'Teste'};
test('preserva centavos de JSON e moeda brasileira',()=>{
 for(const [valor,esperado] of [[300.5,300.5],['300.50',300.5],['R$ 1.234,56',1234.56]])assert.equal(interpretarRespostaVisualPagamento({...base,valor}).valor,esperado);
});
test('rejeita booleano textual e confiança inválida',()=>{
 for(const r of [{...base,pagamento:'false'},{...base,confianca:NaN}])assert.throws(()=>interpretarRespostaVisualPagamento(r));
});
test('não extrai valor de documento negativo ou ilegível',()=>{
 assert.equal(interpretarRespostaVisualPagamento({...base,pagamento:false,valor:600}).valor,null);
 for(const valor of [-300,Infinity,'ilegivel','',null,'300abc'])assert.equal(interpretarRespostaVisualPagamento({...base,valor}).valor,null);
});
test('imagem nunca confirma recebimento e exige conferência',()=>{
 const r=interpretarRespostaVisualPagamento({...base,valor:300,recebimentoConfirmado:true,requerConferenciaHumana:false});
 assert.equal(r.recebimentoConfirmado,false);assert.equal(r.requerConferenciaHumana,true);
});
