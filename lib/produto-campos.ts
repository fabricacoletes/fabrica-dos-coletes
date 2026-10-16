import { db } from "@/lib/db";

// Campos opcionais existem apenas em algumas versões do schema.
// A lista é fixa: nomes enviados pelo cliente nunca entram no SQL.
export async function camposProduto(body:any, codigo:string, nome:string){
  const preco=body.preco===""||body.preco==null?null:Number(body.preco);
  const campos:Record<string,unknown>={
    codigo,nome,tamanho:body.tamanho||null,
    preco:Number.isFinite(preco)?preco:null,unidade:body.unidade||"UN",ativo:body.ativo!==false
  };
  const opcionais=["ncm","cfop_padrao","cst_csosn","dados_fiscais"] as const;
  const result=await db.query(
    "SELECT attname AS nome FROM pg_attribute WHERE attrelid='produtos'::regclass AND attnum>0 AND NOT attisdropped"
  );
  const colunas=new Set(result.rows.map((r:any)=>r.nome));
  if(!colunas.has("unidade")){
    await db.query("ALTER TABLE produtos ADD COLUMN IF NOT EXISTS unidade text NOT NULL DEFAULT 'und'");
  }
  for(const campo of opcionais){
    if(!Object.prototype.hasOwnProperty.call(body,campo))continue;
    if(!colunas.has(campo)){
      const valor=body[campo];
      if(valor!=null&&valor!==""&&(campo!=="dados_fiscais"||Object.keys(valor).length>0)){
        throw new Error("O banco não oferece suporte ao campo fiscal "+campo+".");
      }
      continue;
    }
    campos[campo]=campo==="dados_fiscais"?(body[campo]||{}):(body[campo]||null);
  }
  return campos;
}
