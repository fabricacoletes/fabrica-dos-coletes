import { destroySession } from "@/lib/auth";

export async function POST() {
  await destroySession();
  return new Response(null, {
    status: 303,
    headers: { Location: "/login", "Cache-Control": "no-store" },
  });
}
