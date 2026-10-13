export function validReportDate(value:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const [year,month,day]=value.split("-").map(Number);
 if(year<1||month<1||month>12||day<1)return false;
 const days=[31,year%4===0&&(year%100!==0||year%400===0)?29:28,31,30,31,30,31,31,30,31,30,31];
 return day<=days[month-1];
}
function validInstant(value:string){
 const match=/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(value);
 return Boolean(match&&validReportDate(match[1])&&Number(match[2])<24&&Number(match[3])<60&&Number(match[4])<60&&(match[5]===undefined||Number(match[5])<24)&&Number(match[6]||0)<60&&Number.isFinite(Date.parse(value)));
}
export function parseReportBounds(params:URLSearchParams){
 for(const name of ["inicio","fim"])if(params.getAll(name).length>1)throw Error("Informe um único início e fim para o período.");
 const inicio=params.get("inicio"),fim=params.get("fim");
 if(inicio!==null&&!validInstant(inicio))throw Error("Início do período inválido.");
 if(fim!==null&&!validInstant(fim))throw Error("Fim do período inválido.");
 if(inicio!==null&&fim!==null&&Date.parse(inicio)>=Date.parse(fim))throw Error("O fim do período deve ser posterior ao início.");
 return {inicio,fim};
}
export function reportPeriodFromDates(inicio:string,fim:string){
 if(!validReportDate(inicio)||!validReportDate(fim))throw Error("Informe as duas datas válidas do período.");
 if(inicio>fim)throw Error("A data final deve ser igual ou posterior à inicial.");
 const next=new Date(fim+"T12:00:00Z");next.setUTCDate(next.getUTCDate()+1);
 if(next.getUTCFullYear()>9999)throw Error("Data final fora do intervalo permitido.");
 return {inicio:inicio+"T00:00:00-03:00",fim:next.toISOString().slice(0,10)+"T00:00:00-03:00"};
}
export function commercialReportToday(){
 const parts=new Intl.DateTimeFormat("en",{timeZone:"America/Bahia",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const get=(type:string)=>parts.find(p=>p.type===type)!.value;
 return get("year")+"-"+get("month")+"-"+get("day");
}
