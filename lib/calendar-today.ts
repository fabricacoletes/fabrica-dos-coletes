export function hojeCalendario(agora=new Date()){
  const p=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Bahia",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(agora);
  const part=(tipo:string)=>p.find(x=>x.type===tipo)!.value;
  return part("year")+"-"+part("month")+"-"+part("day");
}
export function referenciaHojeCalendario(agora=new Date()){
  const [ano,mes,dia]=hojeCalendario(agora).split("-").map(Number);
  return new Date(ano,mes-1,dia,12);
}
