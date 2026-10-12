export type HomologReport={ok?:boolean;erro?:string;total?:number;aprovados?:number;testes?:Array<{nome:string;passou:boolean;[key:string]:any}>;etapas?:Array<{nome:string;passou:boolean;[key:string]:any}>;[key:string]:any};
export type HomologHistoryEntry={suiteId:string;report:HomologReport};
const key="fdc_homologacao_relatorios_v1";
export function normalizeHomologReport(status:number,body:unknown,raw:string,contentType:string,receivedAt=new Date().toISOString()):HomologReport{
 const valid=Boolean(body&&typeof body==="object"&&!Array.isArray(body)),data=valid?body as HomologReport:{};
 const result:HomologReport={...data,ok:status>=200&&status<300&&data.ok===true,httpStatus:status,recebido_em:receivedAt,contentType,respostaBruta:raw};
 if(!valid||typeof data.ok!=="boolean")result.erro=`HTTP ${status}: resposta sem relatório válido de execução.`;
 else if(!result.ok)result.erro=typeof data.erro==="string"&&data.erro?data.erro:`HTTP ${status}: a execução não confirmou aprovação. Consulte o relatório completo.`;
 if((data.total!==undefined&&(!Number.isSafeInteger(data.total)||data.total!<0))||(data.aprovados!==undefined&&(!Number.isSafeInteger(data.aprovados)||data.aprovados!<0||(typeof data.total==="number"&&data.aprovados!>data.total)))){
  result.ok=false;result.erro=`HTTP ${status}: contagem inválida no relatório.`;result.contagemOriginal={total:data.total,aprovados:data.aprovados};delete result.total;delete result.aprovados;
 }
 for(const field of ["testes","etapas"] as const){const items=data[field];if(items!==undefined&&(!Array.isArray(items)||items.some(t=>!t||typeof t.nome!=="string"||typeof t.passou!=="boolean"))){result.ok=false;result.erro=`HTTP ${status}: lista de verificações inválida.`;result.listaOriginal=items;delete result[field]}}
 if(result.ok&&(result.testes?.some(t=>!t.passou)||result.etapas?.some(t=>!t.passou)||(typeof result.total==="number"&&typeof result.aprovados==="number"&&result.aprovados!==result.total))){result.ok=false;result.erro=`HTTP ${status}: o relatório contém verificações não aprovadas.`}
 for(const field of ["erro","limite"]){if(result[field]!==undefined&&result[field]!==null&&typeof result[field]!=="string")result[field]=JSON.stringify(result[field])}
 return result;
}
type Store=Pick<Storage,"getItem"|"setItem">;
export function readHomologHistory(storage:Store):HomologHistoryEntry[]{
 const raw=storage.getItem(key);if(raw===null)return[];
 const data=JSON.parse(raw);if(!Array.isArray(data)||data.some(e=>!e||typeof e.suiteId!=="string"||!e.report||typeof e.report!=="object"||Array.isArray(e.report)||["testes","etapas"].some(field=>e.report[field]!==undefined&&(!Array.isArray(e.report[field])||e.report[field].some((t:any)=>!t||typeof t.nome!=="string"||typeof t.passou!=="boolean")))||["erro","limite"].some(field=>e.report[field]!==undefined&&e.report[field]!==null&&typeof e.report[field]!=="string")))throw Error("Histórico de homologação inválido; conteúdo anterior preservado.");
 return data;
}
export function appendHomologHistory(storage:Store,entry:HomologHistoryEntry){
 const history=readHomologHistory(storage);storage.setItem(key,JSON.stringify([...history,entry]));
}
