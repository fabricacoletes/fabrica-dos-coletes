import fs from "node:fs";import vm from "node:vm";import assert from "node:assert/strict";import {stripTypeScriptTypes} from "node:module";
const source=fs.readFileSync("lib/whatsapp-test-contacts.ts","utf8");
const ctx={process:{env:{}}};vm.createContext(ctx);vm.runInContext(stripTypeScriptTypes(source).replace("export function","function"),ctx);
const check=ctx.contatoAutorizadoTesteIA;let checks=0;
const env={WHATSAPP_IA_TEST_WA_ID:"557182729156",WHATSAPP_IA_TEST_WA_IDS:"557193243540"};
for(const number of ["557182729156","5571982729156","557193243540","5571993243540"]){assert.equal(check(number,env),true);checks++;}
for(const number of ["557182729157","557193243541","3540","","*"]){assert.equal(check(number,env),false);checks++;}
for(const extra of ["","*","all","557193243540garbage"]){assert.equal(check("557193243540",{WHATSAPP_IA_TEST_WA_IDS:extra}),false);checks++;}
assert.equal(check("557182729156",{}),false);checks++;
for(const file of ["lib/whatsapp-resume.ts","app/api/whatsapp/webhook/route.ts"]){const s=fs.readFileSync(file,"utf8");assert.ok(s.includes("contatoAutorizadoTesteIA"));assert.ok(!s.includes("process.env.WHATSAPP_IA_TEST_WA_ID"));checks++;}
console.log(JSON.stringify({checks,externalMessages:0,productionWrites:0}));
