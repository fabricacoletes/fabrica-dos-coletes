import {alterarEtapaPedido} from "@/lib/order-stage-sync";
import {normalizarStatusPedido} from "@/lib/order-stage-names";

// Only on the first replacement mark. Repeated payment receipts must not
// rewind an order that has since advanced to production or completion.
export async function iniciarDigitacaoReposicao(client:any,processoId:string,usuarioId:string){
 const p=(await client.query("SELECT fase,status,reposicao,data_inicio_producao FROM processos WHERE id=$1 AND ativo=true FOR UPDATE",[processoId])).rows[0];
 if(!p||!p.reposicao||p.fase!=='VENDA')return;
 if(p.data_inicio_producao||!['DIGITACAO','LAYOUT_APROVACAO'].includes(normalizarStatusPedido(p.status)))return;
 await alterarEtapaPedido(client,processoId,'DIGITACAO',usuarioId);
}
