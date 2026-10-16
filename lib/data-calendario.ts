// Datas de previsão representam um dia do calendário, sem conversão de fuso.
export function dataCalendario(valor:string|null|undefined):string|null{
 if(!valor)return null;
 const match=/^(\d{4}-\d{2}-\d{2})(?:T|$)/.exec(valor);
 if(!match)return null;
 const dia=match[1],date=new Date(dia+"T12:00:00Z");
 return Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==dia?null:dia;
}
export function formatarDataCalendario(valor:string|null|undefined):string|null{
 const dia=dataCalendario(valor);
 return dia?dia.split("-").reverse().join("/"):null;
}
