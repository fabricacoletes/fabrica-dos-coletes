import { calcularStatusFinanceiro } from "./financeiro";
import { dataCalendario } from "./data-calendario";

export type PeriodoComercial = "TODOS"|"HOJE"|"ULTIMOS_7"|"MES_ATUAL"|"MES_PASSADO"|"ESTE_ANO"|"ANO_PASSADO"|"PERSONALIZADO";
export type DataComercial = "data_criacao"|"data_fechamento"|"data_prevista_entrega"|"data_entrega";
export type FiltrosComerciais = {
  busca:string; periodo:PeriodoComercial; dataInicio:string; dataFim:string; dataReferencia:DataComercial;
  status:string; vendedor:string; reposicao:string; financeiro:string; valorMinimo:string; valorMaximo:string; ordem:string;
};
export type RegistroComercial = {
  numero:number; data_criacao?:string|null; data_fechamento?:string|null; data_prevista_entrega?:string|null; data_entrega?:string|null;
  status?:string|null; vendedor_id?:string|null; vendedor_nome?:string|null; cliente_nome?:string|null;
  cliente_whatsapp?:string|null; cliente_cpf_cnpj?:string|null; equipe_empresa?:string|null;
  reposicao?:boolean; valor_total:string|number; valor_pago?:string|number;
};
export const FILTROS_COMERCIAIS_INICIAIS:FiltrosComerciais = {
  busca:"",periodo:"TODOS",dataInicio:"",dataFim:"",dataReferencia:"data_criacao",status:"",vendedor:"",reposicao:"",financeiro:"",valorMinimo:"",valorMaximo:"",ordem:"NUMERO_DESC",
};
export const PERIODOS_COMERCIAIS:{value:PeriodoComercial;label:string}[] = [
  {value:"TODOS",label:"Todo o período"},{value:"HOJE",label:"Hoje"},{value:"ULTIMOS_7",label:"Últimos 7 dias"},
  {value:"MES_ATUAL",label:"Mês atual"},{value:"MES_PASSADO",label:"Mês passado"},{value:"ESTE_ANO",label:"Este ano"},
  {value:"ANO_PASSADO",label:"Ano passado"},{value:"PERSONALIZADO",label:"Período personalizado"},
];

export function diaComercial(valor:string|Date|null|undefined):string|null {
  if(!valor)return null;
  if(typeof valor==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(valor))return dataCalendario(valor);
  const date=valor instanceof Date?valor:new Date(valor);
  if(Number.isNaN(date.getTime()))return null;
  const partes=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Bahia",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
  return ["year","month","day"].map(tipo=>partes.find(p=>p.type===tipo)?.value).join("-");
}

export function formatarDiaComercial(valor:string|null|undefined):string {
  return diaComercial(valor)?.split("-").reverse().join("/")||"-";
}

export function intervaloComercial(periodo:PeriodoComercial,agora=new Date()):{inicio:string;fim:string} {
  const hoje=diaComercial(agora)!;
  const [ano,mes]=hoje.split("-").map(Number);
  const formatar=(data:Date)=>data.toISOString().slice(0,10);
  switch(periodo){
    case "HOJE":return {inicio:hoje,fim:hoje};
    case "ULTIMOS_7":{const data=new Date(hoje+"T12:00:00Z");data.setUTCDate(data.getUTCDate()-6);return {inicio:formatar(data),fim:hoje};}
    case "MES_ATUAL":return {inicio:formatar(new Date(Date.UTC(ano,mes-1,1))),fim:formatar(new Date(Date.UTC(ano,mes,0)))};
    case "MES_PASSADO":return {inicio:formatar(new Date(Date.UTC(ano,mes-2,1))),fim:formatar(new Date(Date.UTC(ano,mes-1,0)))};
    case "ESTE_ANO":return {inicio:`${ano}-01-01`,fim:`${ano}-12-31`};
    case "ANO_PASSADO":return {inicio:`${ano-1}-01-01`,fim:`${ano-1}-12-31`};
    default:return {inicio:"",fim:""};
  }
}

export function erroFiltrosComerciais(f:FiltrosComerciais):string {
  if(f.periodo==="PERSONALIZADO"){
    if(!f.dataInicio&&!f.dataFim)return "Informe a data inicial ou a data final do período.";
    if((f.dataInicio&&!dataCalendario(f.dataInicio))||(f.dataFim&&!dataCalendario(f.dataFim)))return "Informe datas válidas.";
    if(f.dataInicio&&f.dataFim&&f.dataInicio>f.dataFim)return "A data inicial deve ser anterior ou igual à data final.";
  }
  if([f.valorMinimo,f.valorMaximo].some(v=>v!==""&&(!Number.isFinite(Number(v))||Number(v)<0)))return "Informe valores válidos, maiores ou iguais a zero.";
  if(f.valorMinimo!==""&&f.valorMaximo!==""&&Number(f.valorMinimo)>Number(f.valorMaximo))return "O valor mínimo deve ser menor ou igual ao valor máximo.";
  return "";
}

function normalizar(v:unknown){return String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();}
export function filtrarRegistrosComerciais<T extends RegistroComercial>(registros:T[],f:FiltrosComerciais,labels:Record<string,string>={},agora=new Date()):T[] {
  if(erroFiltrosComerciais(f))return [];
  const intervalo=f.periodo==="PERSONALIZADO"?{inicio:f.dataInicio,fim:f.dataFim}:intervaloComercial(f.periodo,agora);
  const hoje=diaComercial(agora)!;
  const q=normalizar(f.busca),digitos=q.replace(/\D/g,"");
  const data=(r:T)=>f.dataReferencia==="data_prevista_entrega"||f.dataReferencia==="data_entrega"?dataCalendario(r[f.dataReferencia]):diaComercial(r[f.dataReferencia]);
  const resultado=registros.filter(r=>{
    const status=r.status==="COSTURA"?"PRENSA":r.status||"";
    if(f.status==="ATRASADOS"){
      const prevista=dataCalendario(r.data_prevista_entrega);
      if(!prevista||prevista>=hoje||["MATERIAL_EM_LOJA","ENTREGUE","CANCELADA"].includes(status))return false;
    }else if(f.status&&status!==f.status)return false;
    if(f.vendedor==="SEM_VENDEDOR"?Boolean(r.vendedor_id):f.vendedor&&r.vendedor_id!==f.vendedor)return false;
    if(f.reposicao==="SIM"&&r.reposicao!==true)return false;
    if(f.reposicao==="NAO"&&r.reposicao===true)return false;
    const financeiro=calcularStatusFinanceiro(Number(r.valor_total||0),Number(r.valor_pago||0));
    if(f.financeiro==="EM_ABERTO"?Number(r.valor_total||0)-Number(r.valor_pago||0)<=0.005:f.financeiro&&financeiro!==f.financeiro)return false;
    const total=Number(r.valor_total||0);
    if(f.valorMinimo!==""&&total<Number(f.valorMinimo))return false;
    if(f.valorMaximo!==""&&total>Number(f.valorMaximo))return false;
    if(intervalo.inicio||intervalo.fim){const dia=data(r);if(!dia||(intervalo.inicio&&dia<intervalo.inicio)||(intervalo.fim&&dia>intervalo.fim))return false;}
    if(!q)return true;
    const texto=[r.numero,"#"+r.numero,r.cliente_nome,r.equipe_empresa,r.vendedor_nome,labels[status],status,financeiro,r.cliente_whatsapp,r.cliente_cpf_cnpj];
    return texto.some(v=>normalizar(v).includes(q))||(/^\+?[\d\s()./-]+$/.test(q)&&digitos.length>=3&&[r.cliente_whatsapp,r.cliente_cpf_cnpj].some(v=>String(v??"").replace(/\D/g,"").includes(digitos)));
  });
  return resultado.sort((a,b)=>{
    let diferenca=0;
    switch(f.ordem){
      case "NUMERO_ASC":diferenca=a.numero-b.numero;break;
      case "VALOR_ASC":diferenca=Number(a.valor_total)-Number(b.valor_total);break;
      case "VALOR_DESC":diferenca=Number(b.valor_total)-Number(a.valor_total);break;
      case "DATA_ASC":case "DATA_DESC":{const da=data(a),db=data(b);if(!da||!db)return da?-1:db?1:b.numero-a.numero;diferenca=da.localeCompare(db)*(f.ordem==="DATA_DESC"?-1:1);break;}
      default:diferenca=b.numero-a.numero;
    }
    return diferenca||b.numero-a.numero;
  });
}
