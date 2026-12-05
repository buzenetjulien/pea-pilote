import { exportOrdersCsv } from "@pea/core";
import { loadOrders } from "@/lib/repo";
import { requireUser } from "@/lib/supabase-server";

export async function GET() {
  await requireUser();
  const csv = exportOrdersCsv(await loadOrders());
  return new Response("﻿" + csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="pea-ordres.csv"` },
  });
}
