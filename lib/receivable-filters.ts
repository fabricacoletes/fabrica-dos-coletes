export type ContaReceberFiltro={origem:string;processo_numero:number|null;cliente_nome:string|null;status:string|null;valor:string|number;valor_pago:string|number;saldo:string|number;vencimento:string|null;criado_em:string|null};
export type FiltrosReceber={busca:string;origem:string;situacao:string;base:"vencimento"|"criado_em";periodo:"TODOS"|"MES"|"ANO"|"INTERVALO";mes:string;ano:string;inicio:string;fim:string};
export function diaReceber(valor:string|null|undefined,base:"vencimento"|"criado_em"="vencimento"):string|null{
 if(!valor)return null;
 if(base==="vencimento"||/^\d{4}-\d{2}-\d{2}$/.test(valor)){
  const m=/^(\d{4}-\d{2}-\d{2})(?:T|$)/.exec(valor);if(!m)return null;
  const d=new Date(m[1]+"T12:00:00Z");return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===m[1]?m[1]:null;
 }
 const date=new Date(valor);if(Number.isNaN(date.getTime()))return null;
 const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Bahia",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
 const part=(tipo:string)=>parts.find(p=>p.type===tipo)?.value;
 return `${part("year")}-${part("month")}-${part("day")}`;
}
const normalizar=(v:unknown)=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
export function filtrarContasReceber<T extends ContaReceberFiltro>(contas:T[],f:FiltrosReceber,hoje:string):T[]{
 const q=normalizar(f.busca.trim());
 if(f.periodo==="INTERVALO"&&f.inicio&&f.fim&&f.inicio>f.fim)return [];
 return contas.filter(c=>{
  if(f.origem&&c.origem!==f.origem)return false;
  const aberto=Number(c.saldo||0)>0,pago=Number(c.valor_pago||0)>0;
  if(f.situacao==="ABERTO"&&!aberto)return false;
  if(f.situacao==="PAGO"&&aberto)return false;
  if(f.situacao==="PARCIAL"&&(!aberto||!pago))return false;
  if(f.situacao==="PENDENTE"&&(!aberto||pago))return false;
  if(f.situacao==="VENCIDO"){const venc=diaReceber(c.vencimento);if(!aberto||!venc||venc>=hoje)return false;}
  const data=diaReceber(c[f.base],f.base);
  if(f.periodo==="MES"&&(!data||data.slice(0,7)!==`${f.ano}-${f.mes}`))return false;
  if(f.periodo==="ANO"&&(!data||data.slice(0,4)!==f.ano))return false;
  if(f.periodo==="INTERVALO"&&(f.inicio||f.fim)&&(!data||f.inicio&&data<f.inicio||f.fim&&data>f.fim))return false;
  return !q||[c.processo_numero,c.cliente_nome,c.status,c.origem].some(v=>normalizar(v).includes(q));
 });
}
export function totaisContasReceber(contas:ContaReceberFiltro[]){
 return contas.reduce((t,c)=>({total:t.total+Number(c.valor||0),pago:t.pago+Number(c.valor_pago||0),saldo:t.saldo+Number(c.saldo||0)}),{total:0,pago:0,saldo:0});
}
