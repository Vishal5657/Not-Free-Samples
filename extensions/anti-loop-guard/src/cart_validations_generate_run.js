// @ts-check

/**
 * M7 — Anti-loop guard.
 * Block checkout when the cart contains a sample variant AND the buyer already
 * holds an unredeemed sample credit (so they must spend it on a full-size
 * product before buying another sample). Both signals come from app-owned
 * metafields read by the input query:
 *   - customer $app:outstanding_sample_credit === "true"
 *   - variant  $app:is_sample === "true"
 *
 * @typedef {import("../generated/api").CartValidationsGenerateRunInput} CartValidationsGenerateRunInput
 * @typedef {import("../generated/api").CartValidationsGenerateRunResult} CartValidationsGenerateRunResult
 */

const BLOCK_MESSAGE =
  "You already have store credit from a sample. Use it on a full-size product " +
  'first — tap "Apply store credit" at checkout. (One sample at a time keeps it fair!)';

/**
 * @param {CartValidationsGenerateRunInput} input
 * @returns {CartValidationsGenerateRunResult}
 */
export function cartValidationsGenerateRun(input) {
  const step = input?.buyerJourney?.step;
  // Only act during active checkout steps.
  if (step !== "CHECKOUT_INTERACTION" && step !== "CHECKOUT_COMPLETION") {
    return { operations: [] };
  }

  const outstanding =
    input?.cart?.buyerIdentity?.customer?.outstanding?.value === "true";
  if (!outstanding) {
    // No unredeemed sample credit → never block.
    return { operations: [] };
  }

  const lines = input?.cart?.lines ?? [];
  const cartHasSample = lines.some(
    (line) => line?.merchandise?.isSample?.value === "true",
  );
  if (!cartHasSample) {
    // Buying full-size (spending the credit) is exactly what we want — allow.
    return { operations: [] };
  }

  return {
    operations: [
      {
        validationAdd: {
          errors: [{ message: BLOCK_MESSAGE, target: "$.cart" }],
        },
      },
    ],
  };
}
