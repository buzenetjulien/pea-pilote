"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  async function submit(fd: FormData) {
    setError("");
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email: String(fd.get("email")), password: String(fd.get("password")) });
    if (error) return setError("Identifiants refusés.");
    router.push("/mfa");
  }
  return (
    <main>
      <h1>Connexion</h1>
      <form action={submit} className="card grid">
        <label className="full">E-mail<input type="email" name="email" autoComplete="username" required /></label>
        <label className="full">Mot de passe<input type="password" name="password" autoComplete="current-password" required /></label>
        <button className="full" type="submit">Continuer</button>
        {error && <p className="error full">{error}</p>}
      </form>
    </main>
  );
}
