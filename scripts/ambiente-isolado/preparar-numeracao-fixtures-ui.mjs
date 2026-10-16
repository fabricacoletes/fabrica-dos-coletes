import {SQL} from "bun";
if(Bun.env.RAILWAY_PROJECT_ID!=="0eca9c65-548e-4363-85eb-4cb19edc7d7a"||Bun.env.RAILWAY_ENVIRONMENT_ID!=="aa8a3446-da13-45e0-9f38-886743a0308a")throw Error("Ambiente não autorizado");
if(!Bun.env.DATABASE_URL){console.log("AGUARDANDO_BANCO_ISOLADO");process.exit(0);}
const sql=new SQL(Bun.env.DATABASE_URL);
try{await sql.begin(async tx=>{
await tx.unsafe("SET LOCAL lock_timeout='3s'");await tx.unsafe("SET LOCAL statement_timeout='15s'");
await tx.unsafe("SELECT pg_advisory_xact_lock(20261015,131)");
if((await tx.unsafe("SELECT to_regclass('public.qa_ui_orcamento_20261015') AS t"))[0].t){console.log("PREPARACAO_JA_EXECUTADA_SEM_DUPLICAR");return;}
const counts=(await tx.unsafe("SELECT (SELECT count(*)::int FROM processos) AS p,(SELECT count(*)::int FROM pagamentos) AS g,(SELECT count(*)::int FROM clientes) AS c,(SELECT count(*)::int FROM produtos) AS r"))[0];
if(counts.p!==2||counts.g!==2||counts.c!==0||counts.r!==0)throw Error("Base divergente; nenhuma alteração");
const nums=await tx.unsafe("SELECT numero FROM processos ORDER BY numero");
if(nums[0].numero!==990001||nums[1].numero!==990002)throw Error("Registros anteriores divergentes");
const triggers=await tx.unsafe("SELECT tgname FROM pg_trigger WHERE tgrelid='public.processos'::regclass AND NOT tgisinternal");
if(triggers.length)throw Error("Numeração já configurada; não substituir");
const before=await tx.unsafe("SELECT md5((SELECT jsonb_agg(to_jsonb(p) ORDER BY id)::text FROM processos p)) AS processos,md5((SELECT jsonb_agg(to_jsonb(g) ORDER BY id)::text FROM pagamentos g)) AS pagamentos");
await tx.unsafe("\nCREATE SEQUENCE public.processos_numero_teste_seq START WITH 3000;\nCREATE FUNCTION public.atribuir_numero_processo_teste() RETURNS trigger LANGUAGE plpgsql AS $fn$\nBEGIN\n IF NEW.numero IS NULL THEN NEW.numero:=nextval('public.processos_numero_teste_seq'); END IF;\n RETURN NEW;\nEND\n$fn$;\nCREATE TRIGGER atribuir_numero_processo_teste BEFORE INSERT ON public.processos FOR EACH ROW EXECUTE FUNCTION public.atribuir_numero_processo_teste();\nCREATE UNIQUE INDEX processos_numero_teste_unico ON public.processos(numero);\nALTER TABLE public.processos ALTER COLUMN numero SET NOT NULL;\nALTER TABLE public.processos ALTER COLUMN valor_pago SET DEFAULT 0;\nALTER TABLE public.processos ALTER COLUMN status_financeiro SET DEFAULT 'PENDENTE';\nCREATE TABLE public.qa_ui_orcamento_20261015(baseline JSONB NOT NULL);\n");
await tx`INSERT INTO public.qa_ui_orcamento_20261015(baseline) VALUES (${JSON.stringify(before[0])}::jsonb)`;
await tx.unsafe("INSERT INTO clientes(id,nome,equipe_empresa,ativo) VALUES('c1300000-0000-4000-8000-000000000001','QA_UI_20261015 CLIENTE FICTICIO','QA_UI_20261015',true)");
await tx.unsafe("INSERT INTO produtos(id,codigo,nome,preco,tamanho,ativo) VALUES('c1300000-0000-4000-8000-000000000002','9988','QA_UI_20261015 PRODUTO FICTICIO',100,'P AO GG',true)");
const after=await tx.unsafe("SELECT md5((SELECT jsonb_agg(to_jsonb(p) ORDER BY id)::text FROM processos p)) AS processos,md5((SELECT jsonb_agg(to_jsonb(g) ORDER BY id)::text FROM pagamentos g)) AS pagamentos");
if(JSON.stringify(before)!==JSON.stringify(after))throw Error("Registros anteriores alterados");
const flags=await tx.unsafe("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao");
if(flags.some(f=>f.automacao_ativa||f.fluxo_ia_ativo||f.followups_ativos))throw Error("Automações devem permanecer desligadas");
console.log("NUMERACAO_3000_E_FIXTURES_PREPARADAS_COM_DADOS_PREVIOS_PRESERVADOS");
});}finally{await sql.close();}
