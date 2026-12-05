import { redirect } from "next/navigation";
import type { ParamKey } from "@pea/core";
import { PARAM_LABELS, PARAM_SCHEMAS } from "@/lib/param-schemas";
import { addParamVersion, loadInstruments, paramHistory } from "@/lib/repo";
import { db } from "@/lib/db";
import { fromIsoDate, toIsoDate } from "@/lib/convert";
import { requireUser } from "@/lib/supabase-server";
import { Tabs } from "../nav";

export const dynamic = "force-dynamic";

async function saveParam(fd: FormData) {
  "use server";
  await requireUser();
  const key = String(fd.get("key")) as ParamKey;
  const schema = PARAM_SCHEMAS[key];
  if (!schema) redirect(`/parametres?e=${encodeURIComponent("paramètre inconnu")}`);
  let value: unknown;
  try {
    value = schema.parse(JSON.parse(String(fd.get("value"))));
  } catch (e) {
    redirect(`/parametres?e=${encodeURIComponent(`${key} : ${(e as Error).message.slice(0, 300)}`)}#${key}`);
  }
  const validFrom = String(fd.get("validFrom"));
  const source = String(fd.get("source") || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validFrom) || !source) redirect(`/parametres?e=${encodeURIComponent("date d'effet et source obligatoires")}#${key}`);
  await addParamVersion({ key, value, validFrom, source, confirmed: fd.get("confirmed") === "on", note: String(fd.get("note") || "") || undefined });
  redirect(`/parametres?ok=1#${key}`);
}

async function setEligibility(fd: FormData) {
  "use server";
  await requireUser();
  const isin = String(fd.get("isin"));
  const source = String(fd.get("source") || "").trim();
  if (!source) redirect(`/parametres?e=${encodeURIComponent("source de vérification obligatoire")}`);
  await db.$transaction([
    db.instrument.update({ where: { isin }, data: { peaEligible: fd.get("eligible") === "on", peaSource: source, peaCheckedAt: fromIsoDate(toIsoDate(new Date())) } }),
    db.auditLog.create({ data: { action: "instrument.eligibility", detail: `${isin} : ${fd.get("eligible") === "on"} (${source})` } }),
  ]);
  redirect("/parametres?ok=1#titres");
}

export default async function ParamsPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const today = toIsoDate(new Date());
  const keys = Object.keys(PARAM_SCHEMAS) as ParamKey[];
  const histories = await Promise.all(keys.map((k) => paramHistory(k)));
  const instruments = await loadInstruments();
  return (
    <main>
      <h1>Paramètres</h1>
      {sp.e && <p className="error">{sp.e}</p>}
      {sp.ok && <p className="ok">Enregistré.</p>}
      <p className="muted">Chaque paramètre est versionné : une modification crée une nouvelle version datée et sourcée. Les fiches passées gardent les valeurs de leur date. Montants en centimes, taux en points de base (1 % = 100).</p>
      {keys.map((key, i) => {
        const hist = histories[i]!;
        const current = hist.find((p) => p.validFrom <= today && (p.validTo === null || today < p.validTo)) ?? hist[0];
        return (
          <section className="card" id={key} key={key}>
            <strong>{PARAM_LABELS[key]}</strong> <span className="muted">({key})</span>
            {current ? (
              <p className="muted">
                En vigueur depuis le {current.validFrom} · source : {current.source} ·{" "}
                <span className={current.confirmed ? "ok" : "warn"}>{current.confirmed ? "confirmé" : "à confirmer"}</span>
                {current.note && <><br />{current.note}</>}
              </p>
            ) : <p className="warn">Aucune valeur.</p>}
            <form action={saveParam}>
              <input type="hidden" name="key" value={key} />
              <textarea name="value" defaultValue={JSON.stringify(current?.value ?? {}, null, 2)} />
              <div className="grid" style={{ display: "grid", gap: 8, gridTemplateColumns: "1fr 1fr" }}>
                <label>Date d'effet<input type="date" name="validFrom" defaultValue={today} required /></label>
                <label>Confirmé par moi<input type="checkbox" name="confirmed" /></label>
                <label style={{ gridColumn: "1 / -1" }}>Source<input name="source" placeholder="ex. grille tarifaire caisse régionale, janvier 2027" required /></label>
                <label style={{ gridColumn: "1 / -1" }}>Note<input name="note" /></label>
                <button type="submit" style={{ gridColumn: "1 / -1" }}>Enregistrer une nouvelle version</button>
              </div>
            </form>
            {hist.length > 1 && (
              <details><summary className="muted">Historique ({hist.length} versions)</summary>
                <ul>{hist.map((h, j) => <li key={j}>{h.validFrom} → {h.validTo ?? "…"} · {h.source}</li>)}</ul>
              </details>
            )}
          </section>
        );
      })}

      <h2 id="titres">Titres et éligibilité PEA</h2>
      <table>
        <thead><tr><th>Titre</th><th>Place</th><th>PEA</th><th>Vérification</th></tr></thead>
        <tbody>
          {instruments.map((i) => (
            <tr key={i.isin}>
              <td>{i.name}<br /><span className="muted">{i.isin} · {i.ticker}</span></td>
              <td>{i.mic}</td>
              <td className={i.pea.eligible ? "ok" : "warn"}>{i.pea.eligible ? "éligible" : "non"}</td>
              <td>
                <span className="muted">{i.pea.checkedAt} · {i.pea.source}</span>
                <form action={setEligibility} style={{ display: "flex", gap: 6, marginTop: 4 }}>
                  <input type="hidden" name="isin" value={i.isin} />
                  <input type="checkbox" name="eligible" defaultChecked={i.pea.eligible} aria-label="Éligible PEA" />
                  <input name="source" placeholder="source" style={{ flex: 1 }} />
                  <button className="secondary" type="submit">OK</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Tabs />
    </main>
  );
}
