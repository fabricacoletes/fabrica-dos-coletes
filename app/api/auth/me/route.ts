import { getSession } from "@/lib/auth";

export async function GET(){
  const session=await getSession();
  const headers={"Cache-Control":"private, no-store"};
  if(!session)return Response.json({ok:false},{status:401,headers});
  return Response.json({nome:session.nome},{headers});
}
