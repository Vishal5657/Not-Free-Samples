import prisma from "../db.server";

/**
 * Clean send-path interface for expiry reminders (M9).
 * Prod plugs the existing Firebase/WhatsApp send-path in behind this interface;
 * dev uses the console channel. We do NOT build WhatsApp here.
 */
export interface ReminderMessage {
  shop: string;
  shopifyCustomerId: string;
  grantId: string;
  kind: "expiring_30d" | "expiring_7d" | "never_redeemed_21d";
  amount: string;
  expiresAt: Date | null;
}

export interface ReminderSender {
  send(message: ReminderMessage): Promise<void>;
}

/** Default dev sender: logs to console. */
export const consoleSender: ReminderSender = {
  async send(message) {
    console.log(
      `[reminder:${message.kind}] shop=${message.shop} customer=${message.shopifyCustomerId} grant=${message.grantId} amount=${message.amount}`,
    );
  },
};

/**
 * Firebase/WhatsApp sender — interface stub only (spec §11: leave a clean
 * interface, don't build the integration in V1). Wire the real send-path here.
 */
export const whatsappSender: ReminderSender = {
  async send() {
    throw new Error(
      "WhatsApp send-path not implemented in V1 — set REMINDER_CHANNEL=console or email.",
    );
  },
};

export function getSender(channel = process.env.REMINDER_CHANNEL): ReminderSender {
  switch (channel) {
    case "whatsapp":
      return whatsappSender;
    case "console":
    case "email":
    default:
      return consoleSender;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Select grants due a reminder and dispatch, idempotently (no double-send/day). */
export async function runReminders(sender: ReminderSender = getSender()) {
  const now = Date.now();
  const grants = await prisma.creditGrant.findMany({
    where: { status: "issued" },
  });

  const startOfToday = new Date(new Date().setHours(0, 0, 0, 0));
  let sent = 0;

  for (const g of grants) {
    let kind: ReminderMessage["kind"] | null = null;
    if (g.expiresAt) {
      const daysLeft = Math.ceil((g.expiresAt.getTime() - now) / DAY_MS);
      if (daysLeft === 30) kind = "expiring_30d";
      else if (daysLeft === 7) kind = "expiring_7d";
    }
    if (!kind) {
      const daysOld = Math.floor((now - g.issuedAt.getTime()) / DAY_MS);
      if (daysOld === 21) kind = "never_redeemed_21d";
    }
    if (!kind) continue;

    // Idempotency: skip if we already logged this reminder kind for this grant today.
    const already = await prisma.eventLog.findFirst({
      where: {
        shop: g.shop,
        type: "reminder_sent",
        createdAt: { gte: startOfToday },
        payload: { contains: `"grantId":"${g.id}"` },
      },
    });
    if (already) continue;

    await sender.send({
      shop: g.shop,
      shopifyCustomerId: g.shopifyCustomerId,
      grantId: g.id,
      kind,
      amount: g.amount.toString(),
      expiresAt: g.expiresAt,
    });
    await prisma.eventLog.create({
      data: {
        shop: g.shop,
        type: "reminder_sent",
        actor: "system",
        payload: JSON.stringify({ grantId: g.id, kind }),
      },
    });
    sent += 1;
  }

  return { sent };
}
