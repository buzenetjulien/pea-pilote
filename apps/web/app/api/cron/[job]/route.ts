import { timingSafeEqual } from "node:crypto";
import { runAlerts, runFx, runQuotes, runSheet } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const expected = process.env.CRON_SECRET ?? "";
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  if (expected.length < 32 || got.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

const JOBS = { quotes: runQuotes, fx: runFx, alerts: runAlerts, sheet: runSheet } as const;

export async function POST(req: Request, { params }: { params: Promise<{ job: string }> }) {
  if (!authorized(req)) return new Response("non autorisé", { status: 401 });
  const { job } = await params;
  const fn = JOBS[job as keyof typeof JOBS];
  if (!fn) return new Response("tâche inconnue", { status: 404 });
  try {
    return Response.json({ ok: true, result: await fn() });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
