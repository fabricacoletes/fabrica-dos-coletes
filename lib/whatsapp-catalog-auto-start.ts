export function pedidoCatalogoAtivaIA(texto:unknown){
  return String(texto??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/[.!?]+$/g,'').trim().replace(/\s+/g,' ')==='gostaria de conhecer o catalogo de produtos';
}

// Only a newly received customer text can start automation. Do not replay imports,
// take an assigned conversation away from a seller or override a human handoff.
export async function ativarIAPorPedidoCatalogo(db:any,threadId:string,mensagem:{tipo:string;texto:unknown;timestamp:unknown},agora=Date.now()){
  if(mensagem.tipo!=='TEXT'||!pedidoCatalogoAtivaIA(mensagem.texto))return null;
  const timestamp=Number(mensagem.timestamp)*1000;
  if(!Number.isFinite(timestamp)||timestamp<=0||timestamp>agora+5*60*1000||agora-timestamp>=24*60*60*1000)return null;
  const r=await db.query(`UPDATE whatsapp_threads t
    SET modo_atendimento='IA',erro_ia=NULL,atualizado_em=now()
    WHERE t.id=$1 AND t.ativo=true AND t.modo_atendimento='AGUARDANDO'
      AND t.responsavel_id IS NULL AND t.aguardando_humano=false
      AND t.status_atendimento='ABERTO'
      AND EXISTS(SELECT 1 FROM whatsapp_configuracao WHERE id=1
        AND automacao_ativa=true AND ia_24h=true AND fluxo_ia_ativo=true)
      AND NOT EXISTS(SELECT 1 FROM whatsapp_thread_etiquetas w JOIN whatsapp_etiquetas e ON e.id=w.etiqueta_id
        WHERE w.thread_id=t.id AND e.nome='ATENDIMENTO HUMANIZADO')
      AND (t.processo_id IS NULL OR EXISTS(SELECT 1 FROM processos p
        WHERE p.id=t.processo_id AND p.ativo=true AND p.fase='ORCAMENTO'))
    RETURNING t.*`,[threadId]);
  return r.rows[0]??null;
}
