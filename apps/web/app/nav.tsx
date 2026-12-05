import Link from "next/link";

export function Tabs() {
  return (
    <nav className="tabs">
      <Link href="/">Accueil</Link>
      <Link href="/fiche">Fiche</Link>
      <Link href="/ordres">Ordres</Link>
      <Link href="/primes">Primes</Link>
      <Link href="/parametres">Paramètres</Link>
    </nav>
  );
}
