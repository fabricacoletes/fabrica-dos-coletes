import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {ensureClientPhotoSchema} from "@/lib/ensure-client-photo-schema";
import {normalizarNomeCadastro} from "@/lib/commercial-name";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 await ensureClientPhotoSchema();const tag="HOMOLOG_API97:"+randomUUID(),nome="CLIENTE FICTICIO API97 "+tag.slice(-8);let id:string|undefined;
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const cleanup=async()=>{const rows=(await db.query("SELECT id FROM clientes WHERE observacoes=$1 AND upper(nome) LIKE 'CLIENTE FICTICIO API97%' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=clientes.id)",[tag])).rows;for(const p of rows)await db.query("DELETE FROM clientes WHERE id=$1 AND observacoes=$2 AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[p.id,tag]);};
 try{
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(path:string,method:string,body?:unknown)=>{const r=await fetch("http://127.0.0.1:"+port+path,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});return {status:r.status,body:await r.json().catch(()=>({}))};};
  const dados={nome,observacoes:tag,ativo:false},row=async()=>(await db.query("SELECT nome,observacoes,ativo,recebe_campanhas FROM clientes WHERE id=$1",[id])).rows[0],unchanged=async()=>{const p=await row();return p?.nome===normalizarNomeCadastro(nome)&&p?.observacoes===tag&&p?.ativo===false&&p?.recebe_campanhas===false;};
  add("Automações desligadas no início",await off());
  const postCases:[string,unknown][]=[["corpo nulo",null],["corpo array",[]],["corpo texto","texto"],["nome nulo",{...dados,nome:null}],["nome numérico",{...dados,nome:12}],["nome objeto",{...dados,nome:{}}],["nome array",{...dados,nome:[]}],["ativo texto",{...dados,ativo:"false"}],["ativo número",{...dados,ativo:1}],["telefone número",{...dados,telefone:123}],["tipo de endereço inválido",{...dados,endereco_tipo:"OUTRO"}],["tipo de pessoa inválido",{...dados,tipo_pessoa:"OUTRO"}],["UF longa",{...dados,uf:"BAHIA"}],["vendedor malformado",{...dados,vendedor_padrao_id:"invalido"}],["e-mail objeto",{...dados,email:{}}]];
  for(const [label,body]of postCases){const r=await call("/api/clientes","POST",body);add("POST rejeita "+label+" sem cadastro",r.status===400&&(await db.query("SELECT id FROM clientes WHERE observacoes=$1",[tag])).rowCount===0);}
  for(const bad of ["invalido","1","00000000","00000000-0000-0000-0000-00000000000X"])for(const method of ["PUT","PATCH","DELETE"]){const r=await call("/api/clientes/"+bad,method,method==="PUT"?dados:method==="PATCH"?{ativo:false}:undefined);add(method+" rejeita identificador "+bad,r.status===400);}
  const absent=randomUUID();for(const method of ["PUT","PATCH","DELETE"]){const r=await call("/api/clientes/"+absent,method,method==="PUT"?dados:method==="PATCH"?{ativo:false}:undefined);add(method+" rejeita cadastro inexistente",r.status===404);}
  const created=await call("/api/clientes","POST",dados);id=created.body.id;add("Cliente fictício válido continua sendo criado",created.status===201&&typeof id==="string");if(!id)throw Error("Cadastro indisponível.");
  for(const [label,body]of [["nome nulo",{...dados,nome:null}],["ativo texto",{...dados,ativo:"false"}],["observação objeto",{...dados,observacoes:{}}],["UF numérica",{...dados,uf:123}]] as [string,unknown][]){const r=await call("/api/clientes/"+id,"PUT",body);add("PUT rejeita "+label+" preservando cadastro",r.status===400&&await unchanged());}
  const patchCases:[string,unknown][]=[["corpo nulo",null],["corpo array",[]],["corpo vazio",{}],["campo não suportado",{nome:"NAO DEVE GRAVAR"}],["ativo texto",{ativo:"false"}],["ativo numérico",{ativo:1}],["vendedor malformado",{vendedor_padrao_id:"invalido"}],["vendedor inexistente",{vendedor_padrao_id:randomUUID()}]];
  for(const [label,body]of patchCases){const r=await call("/api/clientes/"+id,"PATCH",body);add("PATCH rejeita "+label+" preservando cadastro",r.status===400&&await unchanged());}
  const fresh={...dados,nome:nome+" EDITADO"},edited=await call("/api/clientes/"+id,"PUT",fresh);add("PUT válido continua editando",edited.status===200&&(await row())?.nome===normalizarNomeCadastro(fresh.nome));
  const upper=await call("/api/clientes/"+id.toUpperCase(),"PATCH",{ativo:false});add("UUID válido em maiúsculas continua aceito",upper.status===200&&(await row())?.ativo===false);
  add("Nenhum pedido criado para o cliente fictício",(await db.query("SELECT id FROM processos WHERE cliente_id=$1",[id])).rowCount===0);
  const removed=await call("/api/clientes/"+id,"DELETE");add("Cliente fictício válido continua removível",removed.status===200&&(await db.query("SELECT id FROM clientes WHERE id=$1",[id])).rowCount===0);
  await cleanup();add("Limpeza exclusiva não deixa cadastros",(await db.query("SELECT id FROM clientes WHERE observacoes=$1",[tag])).rowCount===0);add("Automações permanecem desligadas",await off());
  return Response.json({ok:testes.every(p=>p.passou),total:testes.length,aprovados:testes.filter(p=>p.passou).length,testes,limite:"Validação HTTP real em cadastros fictícios próprios e IDs inexistentes; não confirma concorrência, vínculos ou permissões por cargo. Sem pagamentos, produção ou mensagens."});
 }catch{return Response.json({ok:false,total:testes.length,aprovados:testes.filter(p=>p.passou).length,testes,erro:"Não foi possível concluir as validações de Clientes."},{status:500});}finally{await cleanup();}
}
