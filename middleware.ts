import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value) throw new Error("AUTH_SECRET não configurado");
  return new TextEncoder().encode(value);
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Homologação não aceita webhooks nem disparadores externos, mesmo se
  // alguém configurar credenciais por engano.
  if(pathname.startsWith("/api/whatsapp/webhook")||
     pathname.startsWith("/api/whatsapp/followups/run")||
     pathname.startsWith("/api/whatsapp/send")){
    return Response.json({ok:false,erro:"INTEGRACAO_EXTERNA_DESATIVADA_NA_HOMOLOGACAO"},{status:403});
  }
  if(pathname.startsWith("/api/setup")||pathname==="/setup"){
    return Response.json({ok:false,erro:"PRIMEIRO_USUARIO_GERADO_COM_CREDENCIAIS_ISOLADAS"},{status:403});
  }


  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/setup") ||
    pathname.startsWith("/api/setup") ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/health") ||
    pathname.startsWith("/api/whatsapp/webhook") ||
    pathname.startsWith("/api/whatsapp/followups/run") ||
    pathname.startsWith("/politica-de-privacidade") ||
    pathname.startsWith("/termos-de-uso") ||
    pathname.startsWith("/exclusao-de-dados") ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get("fdc_session")?.value;

  if (!token) {
    if (pathname.startsWith("/api/")) {
      return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  try {
    await jwtVerify(token, secret());
    return NextResponse.next();
  } catch {
    if (pathname.startsWith("/api/")) {
      return Response.json({ ok:false, erro:"Sessão inválida ou expirada." }, { status:401 });
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    const response = NextResponse.redirect(url);
    response.cookies.delete("fdc_session");
    return response;
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
