import {diaReceber} from "@/lib/receivable-filters";
export type MovimentoCaixa={id:string;data:string;natureza:"ENTRADA"|"SAIDA";origem:string;valor:string|number;forma:string|null;processo_numero:number|null;nome:string|null;observacao:string|null};
export type FiltrosCaixa={periodo:"TODOS"|"MES"|"ANO"|"INTERVALO";mes:string;ano:string;inicio:string;fim:string;natureza:string;origem:string;forma:string;busca:string};
export const ORIGENS_CAIXA:Record<string,string>={VENDA:"Venda",MANUAL:"Recebimento manual",CARTAO:"Repasse do cartão",TAXA_CARTAO:"Taxa do cartão",CONTA_PAGAR:"Conta a pagar"};
export function diaMovimentoCaixa(data:string){return diaReceber(data,"criado_em");}
const normalizar=(v:unknown)=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
export function filtrarMovimentosCaixa<T extends MovimentoCaixa>(movimentos:T[],f:FiltrosCaixa):T[]{
 if(f.periodo==="INTERVALO"&&f.inicio&&f.fim&&f.inicio>f.fim)return [];
 const q=normalizar(f.busca.trim());
 return movimentos.filter(m=>{
  if(f.natureza&&m.natureza!==f.natureza)return false;
  if(f.origem&&m.origem!==f.origem)return false;
  if(f.forma&&(f.forma==="SEM_FORMA"?Boolean(m.forma):m.forma!==f.forma))return false;
  const dia=diaMovimentoCaixa(m.data);
  if(f.periodo==="MES"&&(!dia||dia.slice(0,7)!==`${f.ano}-${f.mes}`))return false;
  if(f.periodo==="ANO"&&(!dia||dia.slice(0,4)!==f.ano))return false;
  if(f.periodo==="INTERVALO"&&(f.inicio||f.fim)&&(!dia||f.inicio&&dia<f.inicio||f.fim&&dia>f.fim))return false;
  return !q||[m.processo_numero,m.nome,m.observacao,m.forma,m.natureza,ORIGENS_CAIXA[m.origem]||m.origem].some(v=>normalizar(v).includes(q));
 });
}
export function totaisMovimentosCaixa(movimentos:MovimentoCaixa[]){
 let entradas=0,saidas=0;
 for(const m of movimentos){const centavos=Math.round(Number(m.valor||0)*100);if(m.natureza==="ENTRADA")entradas+=centavos;else saidas+=centavos;}
 return {entradas:entradas/100,saidas:saidas/100,saldo:(entradas-saidas)/100};
}
