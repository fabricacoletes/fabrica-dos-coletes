import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
let ready:Promise<unknown>|undefined;
export async function ensureProdutosUI144(){
 if(!financeiroUI71Isolado())throw Error("Ambiente isolado obrigatório.");
 if(!ready)ready=db.query("CREATE TABLE IF NOT EXISTS homolog_produtos_ui144(usuario_id uuid PRIMARY KEY,tag text NOT NULL,hash_antes text NOT NULL,leituras integer NOT NULL DEFAULT 0,criado_em timestamptz NOT NULL DEFAULT now())").catch(e=>{ready=undefined;throw e});await ready;
}
export async function produtosUI144Read(userId:string){
 if(!financeiroUI71Isolado())return 0;
 await ensureProdutosUI144();
 const r=await db.query("UPDATE homolog_produtos_ui144 SET leituras=leituras+1 WHERE usuario_id=$1 AND tag=$2 AND leituras<3 AND EXISTS(SELECT 1 FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false) RETURNING leituras",[userId,"HOMOLOG_UI144:"+userId]);
 return Number(r.rows[0]?.leituras||0);
}
export async function produtosUI144Hash(){
 return String((await db.query("SELECT md5(jsonb_build_object('produtos',(SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id),'[]') FROM produtos p),'automacoes',(SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.produto_id),'[]') FROM produto_automacoes a))::text) AS hash")).rows[0]?.hash);
}
