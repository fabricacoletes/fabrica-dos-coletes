// Conta técnica de revisão não participa das listas comerciais.
const literal=(value:string)=>"'"+value.replace(/'/g,"''")+"'";
export function vendedorComercialSql(alias="vendedores"){
 if(!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(alias))throw new Error("Alias de vendedor inválido.");
 const nomes=["meta reviewer","meta viewer",String(process.env.META_REVIEWER_NAME??"").trim().toLowerCase()].filter(Boolean);
 const usuario=String(process.env.META_REVIEWER_USER??"").trim().toLowerCase();
 return "COALESCE(lower(btrim("+alias+".nome)),'') NOT IN ("+nomes.map(literal).join(",")+")"+
  (usuario?" AND COALESCE(lower(btrim("+alias+".usuario)),'')<>"+literal(usuario):"");
}
