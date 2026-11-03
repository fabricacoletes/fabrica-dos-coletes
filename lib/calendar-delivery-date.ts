// A delivery deadline is a civil date, not UTC midnight (21h of the prior day in Bahia).
export function horarioEntregaCalendario(value:Date|string){
  const dia=typeof value==="string"?value.slice(0,10):value.toISOString().slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(dia))throw new Error("Data de entrega inválida.");
  return new Date(dia+"T12:00:00-03:00").toISOString();
}
