import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  /** Seule adresse autorisée à se connecter. */
  ALLOWED_EMAIL: z.string().email(),
  /** Secret partagé avec Supabase Cron pour déclencher les tâches. */
  CRON_SECRET: z.string().min(32),
  EODHD_API_KEY: z.string().min(1),
  RESEND_API_KEY: z.string().optional(),
  NOTIFY_EMAIL: z.string().email().optional(),
  EMAIL_FROM: z.string().default("PEA <onboarding@resend.dev>"),
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default("mailto:admin@example.invalid"),
  APP_URL: z.string().url().default("http://localhost:3000"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;
export function env(): Env {
  cached ??= schema.parse(process.env);
  return cached;
}
