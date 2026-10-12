import {getSession} from "@/lib/auth";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {renderizarOrcamentoPdf} from "@/lib/orcamento-pdf-renderer";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:Request){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const scenario=new URL(request.url).searchParams.get("cenario")||"80";
 if(!["80","500","texto"].includes(scenario))return Response.json({ok:false,erro:"Cenário inválido."},{status:400});
 const count=scenario==="500"?500:scenario==="texto"?1:80;
 const rows=Array.from({length:count},(_,index)=>({descricao:`QA115_ITEM_${String(index+1).padStart(3,"0")}_INICIO `+(scenario==="texto"?"X".repeat(4096):"Camisa esportiva fictícia com personalização e tamanho P ao GG. ".repeat(3))+` FIM_QA115_${String(index+1).padStart(3,"0")}`,quantidade:1,valor_unitario:20,desconto:2,subtotal:18,unidade:"und"}));
 const response=await renderizarOrcamentoPdf({numero:"QA115-"+scenario,valor_total:count*18-3,desconto_total:3,cliente_nome:"CLIENTE FICTÍCIO QA115",equipe_empresa:"EQUIPE FICTÍCIA QA115",observacoes:"DOCUMENTO DE TESTE SEM GRAVAÇÃO NO BANCO. FIM_DOCUMENTO_QA115",data_criacao:"2026-10-12T12:00:00Z"},{rows},{rows:[{nome_fantasia:"FÁBRICA DOS COLETES — HOMOLOGAÇÃO"}]},{rows:[]});
 if(new URL(request.url).searchParams.get("download")==="1")response.headers.set("Content-Disposition",`attachment; filename="qa115-${scenario}.pdf"`);
 return response;
}
