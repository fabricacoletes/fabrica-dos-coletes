import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
let ready:Promise<unknown>|undefined;
export async function ensureProdutosUI145(){
 if(!financeiroUI71Isolado())throw Error("Ambiente isolado obrigatório.");
 if(!ready)ready=db.query("CREATE TABLE IF NOT EXISTS homolog_produtos_ui145(usuario_id uuid PRIMARY KEY,tag text NOT NULL,nome_novo text NOT NULL,nome_edicao text NOT NULL,produto_novo uuid,produto_edicao uuid NOT NULL,falhou_novo boolean NOT NULL DEFAULT false,falhou_edicao boolean NOT NULL DEFAULT false,hash_antes text NOT NULL)").catch(e=>{ready=undefined;throw e});await ready;
}
export async function falharProdutoUI145(userId:string,id:string,nome:string,editing:boolean){
 if(!financeiroUI71Isolado()||!nome.startsWith("TESTE HOMOLOG_UI145:"))return false;await ensureProdutosUI145();
 const condition=editing?"produto_edicao=$2 AND nome_edicao||' EDITADO'=$3 AND falhou_edicao=false":"produto_novo IS NULL AND nome_novo=$3 AND falhou_novo=false";
 const assignment=editing?"falhou_edicao=true":"produto_novo=$2,falhou_novo=true";
 const r=await db.query("UPDATE homolog_produtos_ui145 SET "+assignment+" WHERE usuario_id=$1 AND "+condition+" AND EXISTS(SELECT 1 FROM produtos p WHERE p.id=$2 AND p.nome=$3 AND p.preco=0.01 AND p.ativo=true) AND EXISTS(SELECT 1 FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false) RETURNING usuario_id",[userId,id,nome]);return r.rowCount===1;
}
