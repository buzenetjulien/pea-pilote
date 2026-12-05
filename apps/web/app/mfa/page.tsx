"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";

/** Double authentification TOTP obligatoire : inscription au premier passage, vérification ensuite. */
export default function MfaPage() {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const sb = supabaseBrowser();
      const { data: user } = await sb.auth.getUser();
      if (!user.user) return void (window.location.href = "/login");
      const { data } = await sb.auth.mfa.listFactors();
      const verified = data?.totp.find((f) => f.status === "verified");
      if (verified) return setFactorId(verified.id);
      const { data: enrolled, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: `PEA ${Date.now()}` });
      if (error || !enrolled) return setError("Impossible de préparer la double authentification.");
      setFactorId(enrolled.id);
      setQr(enrolled.totp.qr_code);
      setSecret(enrolled.totp.secret);
    })();
  }, []);

  async function verify(fd: FormData) {
    setError("");
    if (!factorId) return;
    const sb = supabaseBrowser();
    const { data: ch, error: e1 } = await sb.auth.mfa.challenge({ factorId });
    if (e1 || !ch) return setError("Échec du défi.");
    const { error: e2 } = await sb.auth.mfa.verify({ factorId, challengeId: ch.id, code: String(fd.get("code")).trim() });
    if (e2) return setError("Code refusé.");
    window.location.href = "/";
  }

  return (
    <main>
      <h1>Double authentification</h1>
      {qr && (
        <div className="card">
          <p>Scanne ce code avec ton application d'authentification (Google Authenticator, 1Password, Aegis…).</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="QR code TOTP" width={200} height={200} />
          <p className="muted">Clé manuelle : <code>{secret}</code></p>
        </div>
      )}
      <form action={verify} className="card grid">
        <label className="full">Code à 6 chiffres<input name="code" inputMode="numeric" pattern="\d{6}" autoComplete="one-time-code" required /></label>
        <button className="full" type="submit">Valider</button>
        {error && <p className="error full">{error}</p>}
      </form>
    </main>
  );
}
