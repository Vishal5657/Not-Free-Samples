import { Prisma } from "@prisma/client";

export const DEFAULT_CURRENCY = "INR";

/** Format a Decimal/number as INR for display. */
export function formatMoney(
  amount: Prisma.Decimal | number | string,
  currency: string = DEFAULT_CURRENCY,
): string {
  const value =
    typeof amount === "object" && "toNumber" in amount
      ? (amount as Prisma.Decimal).toNumber()
      : Number(amount);
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

/** Sum an array of Decimal amounts safely. */
export function sumDecimals(amounts: Prisma.Decimal[]): Prisma.Decimal {
  return amounts.reduce(
    (acc, a) => acc.add(a),
    new Prisma.Decimal(0),
  );
}
