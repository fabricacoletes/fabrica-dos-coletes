import {db} from '@/lib/db';

let running=false,lastRun=0;
let ultimoResultado:any={estado:'AGUARDANDO'};
export function estadoSincronizacaoLeitura(){return ultimoResultado;}
const canonical=(v:string)=>v.startsWith('55')&&v.length===13&&v[4]==='9'?v.slice(0,4)+v.slice(5):v;

/** Missing chats, unread/unknown states and explicit manual flags are never cleared. */
export async function aplicarLeiturasExternas(snapshot:any){
 const observado=new Date(snapshot?.observado_em).getTime();
 if(snapshot?.ok!==true||!Array.isArray(snapshot.chats)||!Number.isFinite(observado)||Math.abs(Date.now()-observado)>30000)return {corrigidas:0,conferidas:0};
 const states=new Map<string,any>();
 for(const c of snapshot.chats){
  if(!/^\d{10,15}$/.test(String(c.phone))||!Number.isInteger(c.unread)||c.unread<0||!Number.isFinite(c.lastActivity)||c.lastActivity<=0||c.lastActivity*1000>observado+300000)continue;
  const key=canonical(c.phone),prev=states.get(key);
  // Conflicting phone/lid records are ambiguous: do not lower their counters.
  states.set(key,prev?(prev.unread===c.unread?{...c,lastActivity:Math.min(prev.lastActivity,c.lastActivity)}:{...c,unread:-1}):c);
 }
 const threads=await db.query('SELECT id,wa_id FROM whatsapp_threads WHERE ativo=true AND nao_lidas>0');
 const matches=threads.rows.filter((t:any)=>states.get(canonical(t.wa_id))?.unread===0);
 const unique=new Map<string,number>();for(const t of threads.rows)unique.set(canonical(t.wa_id),(unique.get(canonical(t.wa_id))||0)+1);
 const anchors=matches.filter((t:any)=>unique.get(canonical(t.wa_id))===1).map((t:any)=>({id:t.id,timestamp:states.get(canonical(t.wa_id)).lastActivity}));
 if(!anchors.length)return {corrigidas:0,conferidas:states.size};
 const changed=await db.query(`WITH anchors AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,timestamp double precision)),
 remaining AS (SELECT t.id,t.nao_lidas AS original,count(m.id)::int AS quantidade FROM whatsapp_threads t JOIN anchors a ON a.id=t.id
  LEFT JOIN whatsapp_thread_mensagens m ON m.thread_id=t.id AND m.direcao='ENTRADA' AND m.excluido_em IS NULL
   AND (CASE WHEN COALESCE(m.raw_json->>'timestamp','') ~ '^[0-9]{1,12}$' THEN to_timestamp((m.raw_json->>'timestamp')::double precision) ELSE m.criado_em END)>to_timestamp(a.timestamp)
  WHERE COALESCE(t.dados_coletados->>'__nao_lida_manual','false')<>'true' GROUP BY t.id)
 UPDATE whatsapp_threads t SET nao_lidas=LEAST(t.nao_lidas,r.quantidade)
 FROM remaining r WHERE t.id=r.id AND t.nao_lidas=r.original AND t.nao_lidas>r.quantidade
  AND COALESCE(t.dados_coletados->>'__nao_lida_manual','false')<>'true'
 RETURNING t.id`,[JSON.stringify(anchors)]);
 return {corrigidas:changed.rows.length,conferidas:states.size};
}

export async function sincronizarLeiturasExternas(){
 if(running||Date.now()-lastRun<15000)return ultimoResultado;
 const base=String(process.env.WHATSAPP_PROFILE_SERVICE_URL||'').replace(/\/$/,''),token=process.env.WHATSAPP_RECOVERY_TOKEN;
 if(!base||!token)return {estado:'SEM_CONEXAO'};
 running=true;lastRun=Date.now();
 try{
  const r=await fetch(base+'/read-state',{headers:{'x-recovery-token':token},cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error('ESTADO_INDISPONIVEL');
  const result=await aplicarLeiturasExternas(await r.json());
  ultimoResultado={estado:'SINCRONIZADO',...result,atualizado_em:new Date().toISOString()};
  console.info('[whatsapp-read-sync]',JSON.stringify(ultimoResultado));
 }catch{ultimoResultado={estado:'INDISPONIVEL',atualizado_em:new Date().toISOString()};}
 finally{running=false;}
 return ultimoResultado;
}
