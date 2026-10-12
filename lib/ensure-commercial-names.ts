import { db } from "@/lib/db";
import { nomeOuNull, normalizarNomeCadastro } from "@/lib/commercial-name";

let execucao:Promise<void>|null=null;

export async function ensureCommercialNamesNormalized(){
  if(execucao)return execucao;

  execucao=(async()=>{
    const [clientes,processos,threads]=await Promise.all([
      db.query("SELECT id,nome,equipe_empresa FROM clientes"),
      db.query("SELECT id,equipe_empresa FROM processos WHERE equipe_empresa IS NOT NULL"),
      db.query("SELECT id,nome FROM whatsapp_threads WHERE nome IS NOT NULL").catch(()=>({rows:[] as any[]}))
    ]);

    const client=await db.connect();
    try{
      await client.query("BEGIN");
      await client.query("SET LOCAL lock_timeout='3s'");

      for(const c of clientes.rows){
        const nome=normalizarNomeCadastro(c.nome);
        const equipe=nomeOuNull(c.equipe_empresa);
        if(nome!==String(c.nome??"") || equipe!==(c.equipe_empresa??null)){
          await client.query(
            "UPDATE clientes SET nome=$1,equipe_empresa=$2,atualizado_em=now() WHERE id=$3",
            [nome||"CLIENTE",equipe,c.id]
          );
        }
      }

      for(const p of processos.rows){
        const equipe=nomeOuNull(p.equipe_empresa);
        if(equipe!==(p.equipe_empresa??null)){
          await client.query(
            "UPDATE processos SET equipe_empresa=$1,atualizado_em=now() WHERE id=$2",
            [equipe,p.id]
          );
        }
      }

      for(const t of threads.rows){
        const nome=nomeOuNull(t.nome);
        if(nome!==(t.nome??null)){
          await client.query(
            "UPDATE whatsapp_threads SET nome=$1,atualizado_em=now() WHERE id=$2",
            [nome,t.id]
          );
        }
      }

      await client.query("COMMIT");
    }catch(error){
      await client.query("ROLLBACK");
      throw error;
    }finally{
      client.release();
    }
  })().catch(error=>{
    execucao=null;
    throw error;
  });

  return execucao;
}
