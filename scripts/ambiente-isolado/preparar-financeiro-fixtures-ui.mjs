import {SQL} from "bun";
if(Bun.env.RAILWAY_PROJECT_ID!=="0eca9c65-548e-4363-85eb-4cb19edc7d7a"||Bun.env.RAILWAY_ENVIRONMENT_ID!=="aa8a3446-da13-45e0-9f38-886743a0308a")throw Error("Ambiente não autorizado");
if(!Bun.env.DATABASE_URL){console.log("AGUARDANDO_BANCO");process.exit(0);}
const sql=new SQL(Bun.env.DATABASE_URL);
try{await sql.begin(async tx=>{
await tx.unsafe("SET LOCAL lock_timeout='3s'");await tx.unsafe("SET LOCAL statement_timeout='15s'");
await tx.unsafe("SELECT pg_advisory_xact_lock(20261015,132)");
if((await tx.unsafe("SELECT to_regclass('public.qa_financeiro_ui_20261015') AS t"))[0].t){console.log("FIXTURES_JA_PREPARADAS");return;}
const counts=(await tx.unsafe("SELECT (SELECT count(*)::int FROM processos) AS p,(SELECT count(*)::int FROM pagamentos) AS g,(SELECT count(*)::int FROM clientes) AS c,(SELECT count(*)::int FROM produtos) AS r"))[0];
if(counts.p!==2||counts.g!==2||counts.c!==0||counts.r!==0)throw Error("Base inicial divergente");
const baseline=await tx.unsafe("SELECT md5((SELECT jsonb_agg(to_jsonb(p) ORDER BY id)::text FROM processos p)) AS processos,md5((SELECT jsonb_agg(to_jsonb(g) ORDER BY id)::text FROM pagamentos g)) AS pagamentos");
await tx.unsafe("ALTER TABLE clientes ADD COLUMN IF NOT EXISTS telefone TEXT; ALTER TABLE clientes ADD COLUMN IF NOT EXISTS email TEXT; ALTER TABLE pagamentos ALTER COLUMN id SET DEFAULT gen_random_uuid(); CREATE TABLE public.qa_financeiro_ui_20261015(baseline JSONB NOT NULL)");
await tx`INSERT INTO public.qa_financeiro_ui_20261015(baseline) VALUES(${baseline[0]}::jsonb)`;
await tx.unsafe("INSERT INTO clientes(id,nome,equipe_empresa,ativo) VALUES('c1320000-0000-4000-8000-000000000001','QA_FIN_20261015 CLIENTE FICTICIO','QA_FIN_20261015',true)");
await tx.unsafe("INSERT INTO produtos(id,codigo,nome,preco,tamanho,ativo) VALUES('c1320000-0000-4000-8000-000000000002','9987','QA_FIN_20261015 PRODUTO FICTICIO',100,'P AO GG',true)");
const flags=await tx.unsafe("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao");
if(flags.some(f=>f.automacao_ativa||f.fluxo_ia_ativo||f.followups_ativos))throw Error("Automações devem estar desligadas");
console.log("FINANCEIRO_FIXTURES_PREPARADAS");});}finally{await sql.close();}
