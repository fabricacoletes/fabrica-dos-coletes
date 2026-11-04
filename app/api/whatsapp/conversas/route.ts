import {reconciliarConversasRespondidas} from "@/lib/whatsapp-unread";
import {sincronizarLeiturasExternas,estadoSincronizacaoLeitura} from "@/lib/whatsapp-external-read-sync";
import { vendedorComercialSql } from "@/lib/vendedor-comercial";
import {after} from "next/server";
import {ensureWhatsappOwnershipSchema,validarFiltroResponsavel} from "@/lib/whatsapp-ownership";
import { db } from "@/lib/db";
import { ensureClientPhotoSchema } from "@/lib/ensure-client-photo-schema";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { ensureCommercialNamesNormalized } from "@/lib/ensure-commercial-names";
import { reconciliarWhatsappOperacao } from "@/lib/whatsapp-reconcile";
import { mapearConversasParadasPorFluxoAntigo, recuperarConversasParadasPorFluxoAntigo, auditarProcessoWhatsapp3000 } from "@/lib/whatsapp-recovery";

export async function GET(request:Request){
  const params=new URL(request.url).searchParams;
  const pagina=Math.max(1,Math.min(100000,Number(params.get('pagina')||1)||1));
  const paginas=pagina===1?Math.max(1,Math.min(100,Math.floor(Number(params.get('paginas')||1))||1)):1;
  const limite=50*paginas;
  const busca=String(params.get('busca')||'').trim().slice(0,120);
  const filtroEtiqueta=String(params.get('etiqueta')||'').trim();
  const somenteNaoLidas=params.get('naoLidas')==='1';
  const aba=String(params.get('aba')||'ORCAMENTOS');
  if(!['ORCAMENTOS','ANDAMENTO','TODAS'].includes(aba))return Response.json({erro:'Aba inválida.'},{status:400});
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await Promise.all([ensureWhatsappInboxSchema(),ensureClientPhotoSchema(),ensureCommercialNamesNormalized()]);
  await ensureWhatsappOwnershipSchema();
  let responsavel:string;
  try{responsavel=validarFiltroResponsavel(String(params.get("responsavel")||"meus"));}
  catch{return Response.json({erro:"Filtro inválido."},{status:400});}
  await reconciliarConversasRespondidas();
  after(async()=>{await sincronizarLeiturasExternas();});
  after(async()=>{await reconciliarWhatsappOperacao({maxMidias:30}).catch(error=>console.error("[whatsapp-reconcile-list]",String(error?.message??error)));});
  await mapearConversasParadasPorFluxoAntigo().catch(error=>console.error("[whatsapp-recovery-audit-error]",String(error?.message??error)));
  await recuperarConversasParadasPorFluxoAntigo().catch(error=>console.error("[whatsapp-recovery-run-error]",String(error?.message??error)));
  await auditarProcessoWhatsapp3000().catch(error=>console.error("[whatsapp-audit-3000-error]",String(error?.message??error)));

  const r=await db.query(`
    SELECT
      t.*,
      vr.nome AS responsavel_nome,
      c.nome AS cliente_nome,
      c.foto_url,
      p.numero AS processo_numero,
      p.fase AS processo_fase,
      COALESCE(p.equipe_empresa,c.equipe_empresa) AS equipe_empresa,
      p.status AS processo_status,
      p.status_financeiro,
      COALESCE((
        SELECT json_agg(json_build_object('id',e.id,'nome',e.nome,'cor',e.cor) ORDER BY e.nome)
        FROM whatsapp_thread_etiquetas wte
        JOIN whatsapp_etiquetas e ON e.id=wte.etiqueta_id
        WHERE wte.thread_id=t.id AND e.ativo=true
      ),'[]'::json) AS etiquetas
    FROM whatsapp_threads t
    LEFT JOIN vendedores vr ON vr.id=t.responsavel_id
    LEFT JOIN clientes c ON c.id=t.cliente_id
    LEFT JOIN processos p ON p.id=t.processo_id
    WHERE t.ativo=true AND ($8='TODAS' OR t.aba_atendimento=$8)
      AND ($1::text='' OR t.nome ILIKE '%'||$1||'%' OR c.nome ILIKE '%'||$1||'%' OR t.wa_id ILIKE '%'||$1||'%' OR COALESCE(p.equipe_empresa,c.equipe_empresa,'') ILIKE '%'||$1||'%' OR p.numero::text ILIKE '%'||$1||'%'
        OR EXISTS(SELECT 1 FROM whatsapp_thread_mensagens m WHERE m.thread_id=t.id
          AND m.excluido_em IS NULL AND split_part(COALESCE(m.texto,''),'[MÍDIA ANALISADA]',1) ILIKE '%'||$1||'%'))
      AND ($2::text='' OR EXISTS(SELECT 1 FROM whatsapp_thread_etiquetas x WHERE x.thread_id=t.id AND x.etiqueta_id::text=$2))
      AND (NOT $3::boolean OR t.nao_lidas>0)
      AND ($6::text='todos' OR ($6='meus' AND t.responsavel_id=$7::uuid)
        OR ($6='sem' AND t.responsavel_id IS NULL) OR t.responsavel_id::text=$6)
    ORDER BY t.ultima_mensagem_em DESC NULLS LAST,t.criado_em DESC
    LIMIT $4 OFFSET $5
  `,[busca,filtroEtiqueta,somenteNaoLidas,limite+1,(pagina-1)*50,responsavel,session.userId,aba]);

  const [vendedores,contagem]=await Promise.all([
    db.query(`SELECT id,nome,(SELECT count(*)::int FROM whatsapp_threads t
      WHERE t.ativo=true AND t.nao_lidas>0 AND t.responsavel_id=vendedores.id AND ($1='TODAS' OR t.aba_atendimento=$1)) AS nao_lidas
      FROM vendedores WHERE ativo=true AND ${vendedorComercialSql()} ORDER BY nome`,[aba]),
    db.query(`SELECT count(*) FILTER(WHERE responsavel_id=$1)::int AS meus,
      count(*) FILTER(WHERE responsavel_id IS NULL)::int AS sem,count(*)::int AS todos,
      count(*) FILTER(WHERE nao_lidas>0 AND ($2::text='todos'
        OR ($2='meus' AND responsavel_id=$1::uuid)
        OR ($2='sem' AND responsavel_id IS NULL) OR responsavel_id::text=$2))::int AS nao_lidas
      FROM whatsapp_threads WHERE ativo=true AND ($3='TODAS' OR aba_atendimento=$3)`,[session.userId,responsavel,aba])
  ]);
  return Response.json({sincronizacao_leitura:estadoSincronizacaoLeitura(),usuario_id:session.userId,vendedores:vendedores.rows,contagem:contagem.rows[0],conversas:r.rows.slice(0,limite),pagina,limite,temMais:r.rows.length>limite});
}






