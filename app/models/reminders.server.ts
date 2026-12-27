import { Prisma } from "@prisma/client";
import prisma from "../db.server";

/**
 * M9 — Expiry reminders.
 * A scheduled job selects grants that are expiring soon or long-unredeemed and
 * sends one reminder per (grant, kind), ever (idempotent via ReminderSend).
 *
 * Delivery is pluggable. In dev we log via `consoleSender`. In prod, a clean
 * `MessageTransport` interface lets the existing Firebase/WhatsApp (or email)
 * send-path drop in without touching selection/idempotency logic.
 *
 * NOTE: expiry ENFORCEMENT is native to Shopify (FIFO) — this job is reminders
 * only (see docs/platform-constraints.md §5).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export type ReminderKind = "expiry_30" | "expiry_7" | "never_redeemed_21";

export interface DueReminder {
  grant: {
    id: string;
    shop: string;
    shopifyCustomerId: string;
    sampleSku: string;
    amount: Prisma.Decimal;
    currency: string;
    expiresAt: Date | null;
    issuedAt: Date;
  };
  kind: ReminderKind;
}

export interface ReminderPayload extends DueReminder {}

export interface ReminderSender {
  /** Deliver one reminder. Returns the channel used, or ok:false to retry later. */
  send(p: ReminderPayload): Promise<{ ok: boolean; channel: string }>;
}

/** Dev default: log the reminder instead of sending. */
export const consoleSender: ReminderSender = {
  async send({ grant, kind }) {
    console.log(
      `[reminder:${kind}] shop=${grant.shop} customer=${grant.shopifyCustomerId} ` +
        `${grant.currency} ${grant.amount.toString()} expires=${grant.expiresAt?.toISOString() ?? "—"}`,
    );
    return { ok: true, channel: "console" };
  },
};

/**
 * Transport interface for the real send-path (Firebase/WhatsApp/email). Left as
 * a stub to wire later — selection + idempotency above are transport-agnostic.
 */
export interface MessageTransport {
  sendMessage(args: {
    to: string; // resolved recipient (email / phone) — resolution is the transport's job
    template: ReminderKind;
    vars: Record<string, string>;
  }): Promise<void>;
}

/**
 * Wrap a MessageTransport as a ReminderSender. The transport resolves the
 * recipient (email/phone) from the customer id out of band.
 */
export function createTransportSender(
  transport: MessageTransport,
  channel: string,
): ReminderSender {
  return {
    async send({ grant, kind }) {
      try {
        await transport.sendMessage({
          to: grant.shopifyCustomerId,
          template: kind,
          vars: {
            amount: grant.amount.toString(),
            currency: grant.currency,
            sku: grant.sampleSku,
            expiresAt: grant.expiresAt?.toISOString() ?? "",
          },
        });
        return { ok: true, channel };
      } catch (err) {
        console.error(`reminder transport failed (${kind}):`, err);
        return { ok: false, channel };
      }
    },
  };
}

/**
 * Built-in HTTP transport: POSTs the reminder to `REMINDER_WEBHOOK_URL` as JSON
 * `{ to, template, vars }`. This is the drop-in for an existing Firebase /
 * WhatsApp / email send-path — that service resolves the recipient from the
 * customer id and renders the template. Returns null when no URL is configured.
 */
export function webhookTransport(
  url = process.env.REMINDER_WEBHOOK_URL,
): MessageTransport | null {
  if (!url) return null;
  return {
    async sendMessage(args) {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(process.env.REMINDER_WEBHOOK_TOKEN
            ? { Authorization: `Bearer ${process.env.REMINDER_WEBHOOK_TOKEN}` }
            : {}),
        },
        body: JSON.stringify(args),
      });
      if (!res.ok) throw new Error(`reminder webhook ${res.status}`);
    },
  };
}

/**
 * The sender the scheduled job should use: the configured HTTP transport if
 * `REMINDER_WEBHOOK_URL` is set, otherwise the dev console sender.
 */
export function defaultSender(): ReminderSender {
  const transport = webhookTransport();
  return transport ? createTransportSender(transport, "webhook") : consoleSender;
}

/** Select grants due for a reminder (non-overlapping expiry windows). */
export async function selectDueReminders(
  shop: string,
  now = Date.now(),
): Promise<DueReminder[]> {
  const issued = await prisma.creditGrant.findMany({
    where: { shop, status: "issued" },
  });

  const in7d = now + 7 * DAY_MS;
  const in30d = now + 30 * DAY_MS;
  const day21 = now - 21 * DAY_MS;
  const due: DueReminder[] = [];

  for (const g of issued) {
    if (g.expiresAt) {
      const t = g.expiresAt.getTime();
      if (t > now && t <= in7d) {
        due.push({ grant: g, kind: "expiry_7" });
      } else if (t > in7d && t <= in30d) {
        due.push({ grant: g, kind: "expiry_30" });
      }
    }
    // Long-unredeemed nudge (independent of expiry).
    if (g.issuedAt.getTime() <= day21) {
      due.push({ grant: g, kind: "never_redeemed_21" });
    }
  }
  return due;
}

export interface ReminderRunResult {
  sent: number;
  skipped: number;
  errors: number;
  byKind: Record<ReminderKind, number>;
}

/**
 * Run reminders for a shop. Idempotent: one send per (grant, kind) ever. On a
 * send failure the claim is released so the next run retries.
 */
export async function runReminders(
  shop: string,
  sender: ReminderSender = consoleSender,
  now = Date.now(),
): Promise<ReminderRunResult> {
  const due = await selectDueReminders(shop, now);
  const result: ReminderRunResult = {
    sent: 0,
    skipped: 0,
    errors: 0,
    byKind: { expiry_30: 0, expiry_7: 0, never_redeemed_21: 0 },
  };

  for (const item of due) {
    // Claim (grant, kind) atomically; a replay hits the unique constraint.
    let claimed = false;
    try {
      await prisma.reminderSend.create({
        data: { shop, grantId: item.grant.id, kind: item.kind, channel: "pending" },
      });
      claimed = true;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        result.skipped += 1;
        continue;
      }
      throw err;
    }

    if (!claimed) continue;

    const res = await sender.send(item);
    if (!res.ok) {
      // Release the claim so a later run retries.
      await prisma.reminderSend
        .deleteMany({ where: { grantId: item.grant.id, kind: item.kind } })
        .catch(() => {});
      result.errors += 1;
      continue;
    }

    await prisma.reminderSend.updateMany({
      where: { grantId: item.grant.id, kind: item.kind },
      data: { channel: res.channel },
    });
    await prisma.eventLog.create({
      data: {
        shop,
        type: "reminder_sent",
        actor: "system",
        payload: JSON.stringify({
          grantId: item.grant.id,
          kind: item.kind,
          channel: res.channel,
        }),
      },
    });
    result.sent += 1;
    result.byKind[item.kind] += 1;
  }

  return result;
}
