export function dataPagamentoHoje(){return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Bahia",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());}
export function dataPagamentoInput(value:unknown){
 if(!value)return dataPagamentoHoje();
 const d=new Date(String(value));if(!Number.isFinite(d.getTime()))return "";
 return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Bahia",year:"numeric",month:"2-digit",day:"2-digit"}).format(d);
}
export function validarDataPagamento(value:unknown){
 const s=String(value??"").trim();
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||new Date(s+"T12:00:00Z").toISOString().slice(0,10)!==s||s>dataPagamentoHoje())throw Error("Informe uma data de pagamento válida, até hoje.");
 return s+"T12:00:00-03:00";
}
