import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          /* appel depuis un composant serveur : le middleware rafraîchit la session */
        }
      },
    },
  });
}

/** Exige un utilisateur connecté, autorisé et ayant validé la double authentification (AAL2). */
export async function requireUser() {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");
  if (data.user.email?.toLowerCase() !== process.env.ALLOWED_EMAIL?.toLowerCase()) {
    await supabase.auth.signOut();
    redirect("/login?e=interdit");
  }
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== "aal2") redirect("/mfa");
  return data.user;
}
