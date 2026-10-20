import { db } from "@/lib/db";

const normalizar=(v:unknown)=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/\s+/g," ");
export function referenciasReposicao(dados:Record<string,any>){
  const bruto=dados.numero_pedido_anterior??dados.pedido_anterior_numero??dados.numero_pedido;
  const texto=String(bruto??"").trim().replace(/^#\s*/,"");
  return {numero:texto,numeroInvalido:Boolean(texto)&&!/^\d+$/.test(texto),equipe:normalizar(dados.equipe_empresa??dados.equipe??dados.time)};
}
export function selecionarPedidoReposicao(vendas:any[],dados:Record<string,any>){
  const ref=referenciasReposicao(dados);
  if(ref.numeroInvalido)return {status:"NAO_ENCONTRADO" as const,venda:null};
  if(!ref.numero&&!ref.equipe)return {status:"IDENTIFICAR" as const,venda:null};
  const candidatos=vendas.filter(v=>(!ref.numero||String(v.numero)===ref.numero)&&(!ref.equipe||normalizar(v.equipe_empresa)===ref.equipe));
  if(candidatos.length!==1)return {status:candidatos.length?"AMBIGUO" as const:"NAO_ENCONTRADO" as const,venda:null};
  return {status:"ENCONTRADO" as const,venda:candidatos[0]};
}
export async function localizarPedidoReposicao(clienteId:string|null,dados:Record<string,any>){
  if(!clienteId)return {status:"NAO_ENCONTRADO" as const,venda:null};
  const ref=referenciasReposicao(dados);
  if(ref.numeroInvalido||(!ref.numero&&!ref.equipe))return selecionarPedidoReposicao([],dados);
  const resultado=await db.query(`SELECT id,numero,equipe_empresa FROM processos
    WHERE cliente_id=$1 AND ativo=true AND fase='VENDA'
      AND ($2::text IS NULL OR numero::text=$2)`,[clienteId,ref.numero||null]);
  return selecionarPedidoReposicao(resultado.rows,dados);
}
