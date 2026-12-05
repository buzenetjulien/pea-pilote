-- Tâches planifiées (Supabase Cron = pg_cron + pg_net), à exécuter une fois dans l'éditeur SQL de Supabase.
-- Remplace <APP_URL> par l'adresse de l'application (ex. https://pea-pilote.vercel.app)
-- et enregistre CRON_SECRET dans le coffre Supabase (Vault) sous le nom « cron_secret ».
-- Horaires en UTC : Paris = UTC+1 en hiver, UTC+2 en été. Les tâches vérifient elles-mêmes les jours de bourse.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- select vault.create_secret('<CRON_SECRET>', 'cron_secret');

create or replace function public.pea_call(job text) returns void
language plpgsql security definer as $$
begin
  perform net.http_post(
    url := '<APP_URL>/api/cron/' || job,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
end $$;

-- Fiche du mois : chaque matin à 6 h 30 UTC (7 h 30 ou 8 h 30 à Paris) ; elle n'est générée que le jour d'investissement.
select cron.schedule('pea-sheet', '30 6 * * *', $$ select public.pea_call('sheet') $$);
-- Taux de référence BCE (publié vers 16 h à Paris).
select cron.schedule('pea-fx', '0 16 * * 1-5', $$ select public.pea_call('fx') $$);
-- Clôtures des titres suivis, après la clôture d'Euronext.
select cron.schedule('pea-quotes', '45 16 * * 1-5', $$ select public.pea_call('quotes') $$);
-- Alertes (variation de plus de 5 %, concentration, éligibilité).
select cron.schedule('pea-alerts', '15 17 * * 1-5', $$ select public.pea_call('alerts') $$);
