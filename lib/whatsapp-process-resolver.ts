import { obterRespostaSistema } from "@/lib/whatsapp-auto-reply";
import { db } from "@/lib/db";

export async function resolverProcessoParaMensagem(clienteId:string){
  const result=await db.query(`
    SELECT id,numero,equipe_empresa,status,fase,data_fechamento,data_criacao
    FROM processos
    WHERE cliente_id=$1
      AND ativo=true
      AND fase IN ('ORCAMENTO','VENDA')
      AND status <> 'CANCELADA'
      AND status <> 'ENTREGUE'
    ORDER BY CASE WHEN fase='ORCAMENTO' THEN 0 ELSE 1 END, COALESCE(data_fechamento,data_criacao) DESC
  `,[clienteId]);

  if(result.rowCount===0){
    return {
      tipo:"SEM_PEDIDO" as const,
      processoId:null,
      mensagem:(await obterRespostaSistema("SEM_PEDIDO_ATIVO"))||"Não encontrei um pedido ativo para vincular este arquivo. Vou deixar registrado para a equipe conferir."
    };
  }

  if(result.rowCount===1){
    return {
      tipo:"UNICO" as const,
      processoId:result.rows[0].id as string,
      processo:result.rows[0]
    };
  }

  const opcoes=result.rows.map((p:any,i:number)=>{
    const nome=p.equipe_empresa?(" — "+p.equipe_empresa):"";
    return (i+1)+". Pedido #"+p.numero+nome;
  }).join("\n");

  return {
    tipo:"MULTIPLOS" as const,
    processoId:null,
    processos:result.rows,
    mensagem:(await obterRespostaSistema("MULTIPLOS_PEDIDOS",{lista_pedidos:opcoes}))||("Você tem mais de um pedido ativo. A qual deles este arquivo pertence?\n\n"+opcoes+"\n\nResponda com o número da opção ou com o número do pedido.")
  };
}


export async function resolverSelecaoPedido(clienteId:string,resposta:string){
  const result=await db.query(`
    SELECT id,numero,equipe_empresa,status,fase,data_fechamento,data_criacao
    FROM processos
    WHERE cliente_id=$1
      AND ativo=true
      AND fase IN ('ORCAMENTO','VENDA')
      AND status NOT IN ('CANCELADA','ENTREGUE')
    ORDER BY CASE WHEN fase='ORCAMENTO' THEN 0 ELSE 1 END, COALESCE(data_fechamento,data_criacao) DESC
  `,[clienteId]);

  if(!result.rowCount)return null;

  const texto=String(resposta||"").trim();
  const numeros=(texto.match(/\d+/g)||[]).map(Number);

  for(const n of numeros){
    const porNumero=result.rows.find((p:any)=>Number(p.numero)===n);
    if(porNumero)return porNumero;
  }

  if(numeros.length){
    const opcao=numeros[0];
    if(opcao>=1&&opcao<=result.rows.length)return result.rows[opcao-1];
  }

  return null;
}
