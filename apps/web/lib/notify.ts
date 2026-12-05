/**
 * Notifications : e-mail (Resend, offre gratuite) et Web Push (VAPID, gratuit).
 */
import { Resend } from "resend";
import webpush from "web-push";
import { db } from "./db";
import { env } from "./env";

export interface NotifyResult {
  email: "sent" | "skipped" | "failed";
  push: { sent: number; failed: number };
  detail: string[];
}

export async function notify(subject: string, text: string, html: string, url: string): Promise<NotifyResult> {
  const e = env();
  const result: NotifyResult = { email: "skipped", push: { sent: 0, failed: 0 }, detail: [] };

  if (e.RESEND_API_KEY && e.NOTIFY_EMAIL) {
    try {
      const resend = new Resend(e.RESEND_API_KEY);
      const { error } = await resend.emails.send({ from: e.EMAIL_FROM, to: e.NOTIFY_EMAIL, subject, text, html });
      if (error) throw new Error(error.message);
      result.email = "sent";
    } catch (err) {
      result.email = "failed";
      result.detail.push(`e-mail : ${(err as Error).message}`);
    }
  } else {
    result.detail.push("e-mail non configuré (RESEND_API_KEY, NOTIFY_EMAIL)");
  }

  if (e.NEXT_PUBLIC_VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY) {
    webpush.setVapidDetails(e.VAPID_SUBJECT, e.NEXT_PUBLIC_VAPID_PUBLIC_KEY, e.VAPID_PRIVATE_KEY);
    const subs = await db.pushSubscription.findMany();
    for (const s of subs) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title: subject, body: text.split("\n").slice(2, 5).join(" "), url }),
        );
        result.push.sent += 1;
      } catch (err) {
        result.push.failed += 1;
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await db.pushSubscription.delete({ where: { id: s.id } });
      }
    }
  } else {
    result.detail.push("push non configuré (clés VAPID)");
  }
  return result;
}
