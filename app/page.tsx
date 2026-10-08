import {redirect} from "next/navigation";
import {getSession} from "@/lib/auth";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import Link from "next/link";
export const dynamic="force-dynamic";
export default async function Home(){
 const session=await getSession();
 if(!session)redirect("/login");
 await iniciarHomologacao();
 return <main style={{maxWidth:850,margin:"48px auto",padding:24,fontFamily:"Arial,sans-serif"}}>
  <h1>Ambiente de Homologação</h1>
  <p>Bem-vindo(a), {session.nome}. Este ambiente utiliza exclusivamente registros fictícios em banco separado.</p>
  <div style={{border:"1px solid #ddd",borderRadius:12,padding:20,marginTop:24}}>
   <h2>Verificações isoladas</h2>
   <p>Automações, agendadores e todas as integrações WhatsApp permanecem desligadas.</p>
   <p><Link href="/homologacao">Abrir painel de testes de homologação →</Link></p>
   <p><Link href="/api/health">Verificar isolamento do banco →</Link></p>
  </div>
 </main>;
}
