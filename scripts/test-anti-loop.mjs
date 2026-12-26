// Unit test for the M7 anti-loop guard Function (pure run logic).
// Run: node scripts/test-anti-loop.mjs
import { cartValidationsGenerateRun } from "../extensions/anti-loop-guard/src/cart_validations_generate_run.js";

let passed = 0;
let failed = 0;
function check(name, cond) {
  if (cond) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${name}`);
  }
}

function blocks(result) {
  return (result.operations ?? []).some(
    (op) => (op.validationAdd?.errors ?? []).length > 0,
  );
}

const sampleLine = { quantity: 1, merchandise: { __typename: "ProductVariant", isSample: { value: "true" } } };
const fullSizeLine = { quantity: 1, merchandise: { __typename: "ProductVariant", isSample: { value: "false" } } };
const outstanding = { value: "true" };
const notOutstanding = { value: "false" };

function input({ step = "CHECKOUT_INTERACTION", flag = outstanding, lines = [sampleLine] } = {}) {
  return {
    buyerJourney: { step },
    cart: { buyerIdentity: { customer: { outstanding: flag } }, lines },
  };
}

console.log("Anti-loop guard run():");
check(
  "blocks: sample in cart + outstanding credit",
  blocks(cartValidationsGenerateRun(input({ lines: [sampleLine] }))),
);
check(
  "allows: outstanding credit but cart is full-size only",
  !blocks(cartValidationsGenerateRun(input({ lines: [fullSizeLine] }))),
);
check(
  "allows: sample in cart but no outstanding credit",
  !blocks(cartValidationsGenerateRun(input({ flag: notOutstanding, lines: [sampleLine] }))),
);
check(
  "allows: no customer metafield at all",
  !blocks(
    cartValidationsGenerateRun({
      buyerJourney: { step: "CHECKOUT_INTERACTION" },
      cart: { buyerIdentity: { customer: null }, lines: [sampleLine] },
    }),
  ),
);
check(
  "allows: not a checkout step (cart view)",
  !blocks(cartValidationsGenerateRun(input({ step: "CART_INTERACTION" }))),
);
check(
  "blocks at CHECKOUT_COMPLETION too",
  blocks(cartValidationsGenerateRun(input({ step: "CHECKOUT_COMPLETION" }))),
);
check(
  "mixed cart (sample + full-size) with outstanding → blocks",
  blocks(cartValidationsGenerateRun(input({ lines: [fullSizeLine, sampleLine] }))),
);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
