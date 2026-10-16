import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import vm from 'node:vm';import ts from 'typescript';
const exports={};vm.runInNewContext(ts.transpileModule(readFileSync('lib/data-calendario.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Date});
let passed=0;
for(const [value,day,label] of [
 ['2026-10-26','2026-10-26','26/10/2026'],
 ['2026-10-26T03:00:00.000Z','2026-10-26','26/10/2026'],
 ['2026-10-26T23:00:00-03:00','2026-10-26','26/10/2026'],
 ['2028-02-29','2028-02-29','29/02/2028'],
 ['2026-02-29',null,null],['invalid',null,null],[null,null,null],['',null,null],['2026-13-01',null,null]
]){
 assert.equal(exports.dataCalendario(value),day);assert.equal(exports.formatarDataCalendario(value),label);passed++;
}
console.log('DATA_CALENDARIO:',passed,'cenarios aprovados');
