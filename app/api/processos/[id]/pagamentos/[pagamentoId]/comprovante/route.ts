export const runtime = "nodejs";

import {readStoredFile as readFile} from "@/lib/private-file-storage";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; pagamentoId: string }> }
) {
  const session = await getSession();
  if (!session) return new Response("Não autorizado.", { status:401 });

  const { id, pagamentoId } = await context.params;

  const result = await db.query(
    `SELECT comprovante_nome, comprovante_path
       FROM pagamentos
      WHERE id=$1 AND processo_id=$2
      LIMIT 1`,
    [pagamentoId, id]
  );

  if (!result.rowCount || !result.rows[0].comprovante_path) {
    return new Response("Comprovante não encontrado.", { status:404 });
  }

  try {
    const file = await readFile(result.rows[0].comprovante_path);
    const nome = result.rows[0].comprovante_nome || "comprovante";
    const ext = nome.toLowerCase().split(".").pop();
    const tipo =
      ext === "pdf" ? "application/pdf" :
      ext === "png" ? "image/png" :
      "image/jpeg";

    return new Response(file, {
      headers: {
        "Content-Type": tipo,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(nome)}`,
      },
    });
  } catch {
    return new Response("Arquivo indisponível.", { status:404 });
  }
}
