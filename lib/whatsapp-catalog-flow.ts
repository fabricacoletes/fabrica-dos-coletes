import { readFile } from "fs/promises";
import { db } from "@/lib/db";
import { enviarMidiaWhatsapp } from "@/lib/meta-whatsapp";
import { normalizarNomeCadastro } from "@/lib/commercial-name";

const FRASE_ANUNCIO="gostaria de conhecer o catálogo de produtos";

export const MENSAGEM_INICIAL_CATALOGO=[
  "Olá! 😊 Seja bem-vindo à Fábrica dos Coletes.",
  "Me chamo Tainá e vou te ajudar por aqui.",
  "",
  "Temos várias opções de materiais esportivos.",
  "Para um melhor atendimento, me informe seu nome e o que você está procurando:",
  "",
  "🦺 Coletes face única ou dupla face",
  "👕 Camisas face única ou dupla face",
  "🩳 Shorts face única ou dupla face"
].join("\n"););

function normalizarTexto(v:any){
  return String(v??"")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g,"")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9\s]/g," ")
    .replace(/\s+/g," ")
    .trim();
}

export function ehEntradaCatalogoAnuncio(texto:string){
  const t=normalizarTexto(texto);
  return t===normalizarTexto(FRASE_ANUNCIO) ||
    (t.includes("conhecer")&&t.includes("catalogo")&&t.includes("produto"));
}

export function categoriasCatalogoDaMensagem(texto:string){
  const t=normalizarTexto(texto);
  const categorias:string[]=[];

  const dupla=/dupla face|dupla-face/.test(t);
  const unica=/face unica|face-unica|simples/.test(t);

  if(/\bcamisa(s)?\b|\bcamiseta(s)?\b/.test(t)){
    if(dupla)categorias.push("CAMISA_DUPLA_FACE");
    else if(unica)categorias.push("CAMISA_FACE_UNICA");
    else categorias.push("CAMISA_FACE_UNICA","CAMISA_DUPLA_FACE");
  }

  if(/\bcolete(s)?\b/.test(t)){
    if(dupla)categorias.push("COLETE_DUPLA_FACE");
    else if(unica)categorias.push("COLETE_FACE_UNICA");
    else categorias.push("COLETE_FACE_UNICA","COLETE_DUPLA_FACE");
  }

  if(/\bshort(s)?\b|\bcalcao(oes)?\b/.test(t)){
    if(dupla)categorias.push("SHORT_DUPLA_FACE");
    else if(unica)categorias.push("SHORT_FACE_UNICA");
    else categorias.push("SHORT_FACE_UNICA","SHORT_DUPLA_FACE");
  }

  if(/uniforme completo|uniformes completos|kit completo|kits completos/.test(t)){
    categorias.push("UNIFORMES_COMPLETOS");
  }

  return [...new Set(categorias)];
}

export function extrairNomeRespostaCatalogo(texto:string){
  const original=String(texto??"").trim();
  if(!original)return null;

  const semCategorias=original
    .replace(/\b(coletes?|camisas?|camisetas?|shorts?|calções?|calcões?|uniformes?\s+completos?|kits?\s+completos?|dupla\s+face|face\s+única|face\s+unica)\b/giu," ")
    .replace(/\b(quero|gostaria|ver|conhecer|de|e|o|a|os|as|meu nome é|me chamo|sou)\b/giu," ")
    .replace(/\s+/g," ")
    .trim();

  const nome=normalizarNomeCadastro(semCategorias);
  if(!nome||nome.length<2||nome.split(" ").length>4)return null;
  return nome;
}

export async function marcarFluxoCatalogo(threadId:string){
  await db.query(`
    UPDATE whatsapp_threads
       SET dados_coletados=jsonb_set(
         COALESCE(dados_coletados,'{}'::jsonb),
         '{fluxo_catalogo_anuncio}',
         'true'::jsonb,
         true
       ),
       atualizado_em=now()
     WHERE id=$1
  `,[threadId]);
}

export async function fluxoCatalogoAtivo(threadId:string){
  const r=await db.query(
    "SELECT COALESCE((dados_coletados->>'fluxo_catalogo_anuncio')::boolean,false) AS ativo FROM whatsapp_threads WHERE id=$1",
    [threadId]
  );
  return Boolean(r.rows[0]?.ativo);
}

export async function salvarNomeCatalogo(threadId:string,clienteId:string|null,nome:string|null){
  if(!nome)return;
  await db.query(`
    UPDATE whatsapp_threads
       SET nome=$1,
           dados_coletados=jsonb_set(
             COALESCE(dados_coletados,'{}'::jsonb),
             '{nome_cliente}',
             to_jsonb($1::text),
             true
           ),
           atualizado_em=now()
     WHERE id=$2
  `,[nome,threadId]);
  if(clienteId){
    await db.query(
      "UPDATE clientes SET nome=$1,atualizado_em=now() WHERE id=$2",
      [nome,clienteId]
    );
  }
}

async function garantirTabelaCatalogo(){
  await db.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_catalogo_midias (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      categoria TEXT NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('IMAGEM','VIDEO')),
      nome_arquivo TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      arquivo_path TEXT NOT NULL,
      legenda TEXT,
      ordem INTEGER NOT NULL DEFAULT 0,
      ativo BOOLEAN NOT NULL DEFAULT true,
      criado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
      atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

export async function enviarCatalogos(args:{
  threadId:string;
  waId:string;
  phoneNumberId?:string|null;
  categorias:string[];
}){
  if(!args.categorias.length)return {enviadas:0};
  await garantirTabelaCatalogo();

  const r=await db.query(`
    SELECT id,categoria,tipo,nome_arquivo,mime_type,arquivo_path,legenda,ordem
    FROM whatsapp_catalogo_midias
    WHERE ativo=true
      AND categoria=ANY($1::text[])
    ORDER BY
      array_position($1::text[],categoria),
      ordem,
      criado_em
  `,[args.categorias]);

  let enviadas=0;
  for(const midia of r.rows){
    try{
      const bytes=await readFile(midia.arquivo_path);
      const enviado=await enviarMidiaWhatsapp({
        waId:args.waId,
        bytes,
        filename:midia.nome_arquivo,
        mimeType:midia.mime_type,
        tipo:midia.tipo==="VIDEO"?"video":"image",
        caption:midia.legenda||null,
        phoneNumberIdOverride:args.phoneNumberId,
        options:{automatico:true,origem:"CATALOGO_ANUNCIO"}
      });

      if((enviado as any)?.blocked)break;

      await db.query(`
        INSERT INTO whatsapp_thread_mensagens
          (thread_id,meta_message_id,direcao,tipo,texto,media_path,mime_type,nome_arquivo,status,raw_json)
        VALUES
          ($1,$2,'SAIDA',$3,$4,$5,$6,$7,'ENVIADA',$8)
      `,[
        args.threadId,
        (enviado as any)?.messages?.[0]?.id??null,
        midia.tipo==="VIDEO"?"VIDEO":"IMAGE",
        midia.legenda||null,
        midia.arquivo_path,
        midia.mime_type,
        midia.nome_arquivo,
        {...enviado,catalogo_midia_id:midia.id,categoria:midia.categoria}
      ]);
      enviadas++;
    }catch(error:any){
      console.error("[whatsapp-catalogo-envio]",JSON.stringify({
        midiaId:midia.id,
        categoria:midia.categoria,
        erro:String(error?.message??error)
      }));
    }
  }

  return {enviadas};
}
