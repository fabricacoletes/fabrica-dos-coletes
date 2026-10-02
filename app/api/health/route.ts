import { db } from "@/lib/db";

export async function GET() {
  try {
    const result = await db.query("select now() as now");
    return Response.json({ ok: true, database: "connected", now: result.rows[0].now });
  } catch (error) {
    console.error(error);
    return Response.json({ ok: false, database: "disconnected" }, { status: 500 });
  }
}
