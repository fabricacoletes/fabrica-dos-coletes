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
 await ensureClientPhotoSchema();const tag="HOMOLOG_API96:"+randomUUID(),nome="CLIENTE FICTICIO 7MC API96 "+tag.slice(-8);let id:string|undefined;
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const cleanup=async()=>{const rows=(await db.query("SELECT id FROM clientes WHERE observacoes=$1 AND upper(nome) LIKE 'CLIENTE FICTICIO%API96%' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=clientes.id)",[tag])).rows;for(const p of rows)await db.query("DELETE FROM clientes WHERE id=$1 AND observacoes=$2 AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[p.id,tag]);};
 try{
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(path:string,method:string,body?:unknown)=>{const r=await fetch("http://127.0.0.1:"+port+path,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});return {status:r.status,body:await r.json().catch(()=>({}))};};
  const row=async()=>(await db.query("SELECT nome,equipe_empresa,observacoes,ativo,recebe_campanhas FROM clientes WHERE id=$1",[id])).rows[0];
  add("Automações desligadas no início",await off());
  const required=["tipo_pessoa","nome","cpf_cnpj","email","telefone","whatsapp","equipe_empresa","vendedor_padrao_id","endereco_tipo","cep","logradouro","numero","complemento","bairro","cidade","uf","observacoes","foto_url","recebe_campanhas","ativo"];
  const cols=(await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='clientes'")).rows.map(p=>p.column_name),missing=required.filter(p=>!cols.includes(p));add("Esquema comporta todos os campos do cadastro",missing.length===0);if(missing.length)return Response.json({ok:false,total:testes.length,aprovados:testes.filter(p=>p.passou).length,testes,limite:"Campos ausentes: "+missing.join(", ")+". Nenhum cadastro fictício foi criado."});
  const invalid=await call("/api/clientes","POST",{nome:" "});add("Nome vazio rejeitado sem cadastro",invalid.status===400);
  const dados={nome,equipe_empresa:"BABA 7MC API96",observacoes:tag,ativo:false};
  const created=await call("/api/clientes","POST",dados);id=created.body.id;add("POST real cria cliente fictício",created.status===201&&typeof id==="string"&&/^[0-9a-f-]{36}$/i.test(id));if(!id)throw Error("Cadastro não retornou identificador.");
  let p=await row();add("Nome e equipe preservam números e normalização",p?.nome===normalizarNomeCadastro(nome)&&p?.equipe_empresa===normalizarNomeCadastro(dados.equipe_empresa));add("Observação fictícia persistida",p?.observacoes===tag);add("Cadastro inativo mantém envios desabilitados",p?.ativo===false&&p?.recebe_campanhas===false);
  const listed=await call("/api/clientes","GET");add("GET autenticado contém o cadastro próprio",listed.status===200&&Array.isArray(listed.body.clientes)&&listed.body.clientes.some((c:any)=>c.id===id));
  const novos={...dados,nome:nome+" EDITADO",equipe_empresa:"BABA 7MC API96 EDITADO"};const edited=await call("/api/clientes/"+id,"PUT",novos);add("PUT real edita somente cliente fictício",edited.status===200&&edited.body.ok===true);p=await row();add("Edição preserva números no nome e equipe",p?.nome===normalizarNomeCadastro(novos.nome)&&p?.equipe_empresa===normalizarNomeCadastro(novos.equipe_empresa));add("Observação permanece vinculada à fixture",p?.observacoes===tag);
  const rejected=await call("/api/clientes/"+id,"PUT",{...novos,nome:" "});add("PUT inválido preserva cadastro anterior",rejected.status===400&&(await row())?.nome===normalizarNomeCadastro(novos.nome));
  const active=await call("/api/clientes/"+id,"PATCH",{ativo:true});add("PATCH real ativa cadastro fictício",active.status===200);p=await row();add("Ativação sincroniza os dois campos",p?.ativo===true&&p?.recebe_campanhas===true);
  const inactive=await call("/api/clientes/"+id,"PATCH",{ativo:false});p=await row();add("Inativação mantém envios desabilitados",inactive.status===200&&p?.ativo===false&&p?.recebe_campanhas===false);
  add("Cadastro não cria orçamento ou pedido",(await db.query("SELECT id FROM processos WHERE cliente_id=$1",[id])).rowCount===0);
  const removed=await call("/api/clientes/"+id,"DELETE");add("DELETE real remove cadastro sem vínculos",removed.status===200&&removed.body.ok===true);add("Cliente fictício não permanece no banco",(await db.query("SELECT id FROM clientes WHERE id=$1",[id])).rowCount===0);
  await cleanup();add("Limpeza não deixa cadastros da fixture",(await db.query("SELECT id FROM clientes WHERE observacoes=$1",[tag])).rowCount===0);add("Automações permanecem desligadas",await off());
  return Response.json({ok:testes.every(p=>p.passou),total:testes.length,aprovados:testes.filter(p=>p.passou).length,testes,limite:"CRUD HTTP real apenas de cliente fictício próprio, sem telefone/WhatsApp, pedido, pagamento ou mensagem. Não certifica concorrência, formulário ou exclusão com vínculos."});
 }catch{return Response.json({ok:false,total:testes.length,aprovados:testes.filter(p=>p.passou).length,testes,erro:"Não foi possível concluir o CRUD fictício."},{status:500});}finally{await cleanup();}
}
