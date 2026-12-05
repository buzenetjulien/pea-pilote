import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/supabase-server";

const sub = z.object({ endpoint: z.string().url(), keys: z.object({ p256dh: z.string(), auth: z.string() }) });

export async function POST(req: Request) {
  await requireUser();
  const parsed = sub.safeParse(await req.json());
  if (!parsed.success) return new Response("abonnement invalide", { status: 400 });
  const { endpoint, keys } = parsed.data;
  await db.pushSubscription.upsert({ where: { endpoint }, create: { endpoint, ...keys }, update: keys });
  return Response.json({ ok: true });
}
