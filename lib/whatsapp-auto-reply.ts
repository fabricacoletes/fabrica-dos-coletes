import { db } from "@/lib/db";
import { ensureWhatsappSchema } from "@/lib/ensure-whatsapp-schema";
import { ensureWhatsappAutomationSchema } from "@/lib/ensure-whatsapp-automation-schema";
import { ensureCompanySchema } from "@/lib/ensure-company-schema";

function normalizar(v:string){
  return String(v??"").trim().toLocaleLowerCase("pt-BR")
    .normalize("NFD").replace(/[\u0300-\u036f]/g,"");
}

export async function whatsappAutomaticMessagingEnabled(){
  await ensureWhatsappSchema();
  const r=await db.query(`
    SELECT automacao_ativa,ia_24h,mensagens_automaticas_ativas,fluxo_ia_ativo
    FROM whatsapp_configuracao
    WHERE id=1
    LIMIT 1
  `);
  const c=r.rows[0]??{};
  // Regra global: IA desligada significa silêncio automático total.
  // Mensagens manuais enviadas por usuários do sistema não passam por esta trava.
  return c.automacao_ativa===true &&
    c.ia_24h===true &&
    c.mensagens_automaticas_ativas===true &&
    c.fluxo_ia_ativo===true;
}

async function contextoTemplates(){
  await ensureCompanySchema();
  const [config,empresa]=await Promise.all([
    db.query(`
      SELECT pix_chave,pix_titular,pix_cnpj,pix_banco
      FROM whatsapp_configuracao
      WHERE id=1
    `),
    db.query("SELECT * FROM empresa_configuracao WHERE id=1")
  ]);

  const w=config.rows[0]??{};
  const e=empresa.rows[0]??{};
  const endereco=[
    e.logradouro,e.numero,e.complemento,e.bairro,e.cidade,e.uf,e.cep?"CEP "+e.cep:null
  ].filter(Boolean).join(" - ");
  const mapsUrl="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(
    [e.logradouro,e.numero,e.bairro,e.cidade,e.uf,e.cep].filter(Boolean).join(", ")
  );

  return {
    chave_pix:String(w.pix_chave??""),
    titular_pix:String(w.pix_titular??""),
    cnpj_pix:String(w.pix_cnpj??""),
    banco_pix:String(w.pix_banco??""),
    endereco_empresa:endereco,
    maps_url:mapsUrl,
    whatsapp_empresa:String(e.whatsapp??""),
    email_empresa:String(e.email??"")
  };
}

async function renderizar(texto:string,extras:Record<string,string|number|null|undefined>={}){
  const ctx={...(await contextoTemplates()),...extras};
  let out=String(texto??"");
  for(const [k,v] of Object.entries(ctx))out=out.replaceAll("{"+k+"}",String(v??""));
  return out;
}

export async function obterRespostaSistema(codigo:string,extras:Record<string,string|number|null|undefined>={}){
  await Promise.all([ensureWhatsappSchema(),ensureWhatsappAutomationSchema()]);
  const r=await db.query(`
    SELECT codigo,texto,ativo
    FROM whatsapp_respostas_automaticas
    WHERE codigo=$1
    LIMIT 1
  `,[String(codigo??"").trim().toUpperCase()]);
  if(!r.rowCount||r.rows[0].ativo===false)return null;
  return renderizar(r.rows[0].texto,extras);
}

export function perguntaSobreHorario(texto:string){
  const normal=normalizar(texto).replace(/[^a-z0-9 ]+/g," ").replace(/\s+/g," ").trim();
  if(normal.startsWith("/horario"))return true;
  return /\b(horario|horarios|funcionamento|abrem|abre|fecham|fecha|funcionam|funciona|atendem|atendimento|aberto)\b/.test(normal)
    && (/\b(qual|quais|que horas|quando|sabado|domingo|hoje|amanha|voces|loja|empresa|funcionam|funciona|abrem|abre|fecham|fecha|horario|horarios|funcionamento)\b/.test(normal));
}

export async function obterHorarioOficial(){
  await ensureWhatsappAutomationSchema();
  const r=await db.query(`
    SELECT texto FROM whatsapp_respostas_automaticas
    WHERE ativo=true AND lower(comando)='/horario'
    LIMIT 1
  `);
  if(!r.rowCount||!String(r.rows[0].texto||"").trim())return null;
  return renderizar(String(r.rows[0].texto));
}

export async function montarRespostaPorComando(comando:string,options:{manual?:boolean}={}){
  await Promise.all([ensureWhatsappSchema(),ensureWhatsappAutomationSchema()]);
  const cfg=await db.query("SELECT automacao_ativa,comandos_ativos FROM whatsapp_configuracao WHERE id=1");
  // O vendedor escolhe o envio manual; as travas continuam valendo nos disparos automáticos.
  if(!options.manual&&(cfg.rows[0]?.automacao_ativa!==true||cfg.rows[0]?.comandos_ativos!==true))return null;
  const cmd=String(comando??"").trim().split(/\s+/)[0].toLowerCase();
  if(!cmd.startsWith("/"))return null;

  const r=await db.query(`
    SELECT codigo,comando,nome,texto,ativo,automatico,arquivo_nome,arquivo_mime_type,arquivo_path,arquivo_tipo
    FROM whatsapp_respostas_automaticas
    WHERE ativo=true AND lower(comando)=lower($1)
    LIMIT 1
  `,[cmd]);
  if(!r.rowCount)return null;

  return {
    codigo:r.rows[0].codigo,
    comando:r.rows[0].comando,
    pronta_para_envio:true,
    texto:r.rows[0].texto?await renderizar(r.rows[0].texto):"",
    arquivo_nome:r.rows[0].arquivo_nome??null,
    arquivo_mime_type:r.rows[0].arquivo_mime_type??null,
    arquivo_path:r.rows[0].arquivo_path??null,
    arquivo_tipo:r.rows[0].arquivo_tipo??null
  };
}

export async function montarRespostaAutomatica(textoRecebido:string){
  await Promise.all([ensureWhatsappSchema(),ensureWhatsappAutomationSchema()]);
  const cfg=await db.query(`
    SELECT automacao_ativa,mensagens_automaticas_ativas,fluxo_ia_ativo
    FROM whatsapp_configuracao
    WHERE id=1
  `);
  const c=cfg.rows[0]??{};
  if(c.automacao_ativa!==true||c.mensagens_automaticas_ativas!==true||c.fluxo_ia_ativo!==true)return null;

  const direto=await montarRespostaPorComando(textoRecebido);
  if(direto)return direto;

  // Horário utiliza um único cadastro oficial, antes dos gatilhos genéricos.
  if(perguntaSobreHorario(textoRecebido)){
    const resposta=await montarRespostaPorComando("/horario");
    if(resposta?.texto)return resposta;
  }

  const recebido=normalizar(textoRecebido);
  const r=await db.query(`
    SELECT codigo,comando,nome,gatilhos,texto,arquivo_nome,arquivo_mime_type,arquivo_path,arquivo_tipo
    FROM whatsapp_respostas_automaticas
    WHERE ativo=true AND automatico=true
      AND codigo<>'BOAS_VINDAS'
    ORDER BY nome
  `);

  const encontrada=r.rows.find((item:any)=>
    (item.gatilhos??[]).some((g:string)=>{
      const bruto=String(g??"").trim();
      if(!bruto)return false;

      const aspasRetas=bruto.startsWith('"')&&bruto.endsWith('"')&&bruto.length>=2;
      const aspasCurvas=(bruto.startsWith("“")&&bruto.endsWith("”"))||(bruto.startsWith("‘")&&bruto.endsWith("’"));
      const exato=aspasRetas||aspasCurvas;
      const conteudo=exato?bruto.slice(1,-1):bruto;
      const gatilho=normalizar(conteudo);
      if(!gatilho)return false;

      return exato ? recebido===gatilho : recebido.includes(gatilho);
    })
  );

  if(!encontrada)return null;

  return {
    codigo:encontrada.codigo,
    comando:encontrada.comando,
    pronta_para_envio:true,
    texto:encontrada.texto?await renderizar(encontrada.texto):"",
    arquivo_nome:encontrada.arquivo_nome??null,
    arquivo_mime_type:encontrada.arquivo_mime_type??null,
    arquivo_path:encontrada.arquivo_path??null,
    arquivo_tipo:encontrada.arquivo_tipo??null
  };
}
