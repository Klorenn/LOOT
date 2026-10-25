/**
 * End-to-end on testnet through the SDK: create -> claim -> close (refund).
 *   npx tsx scripts/e2e.ts
 * Uses stellar-cli identities chestzk-e2e-creator / chestzk-e2e-player
 * (secrets are read from the CLI keystore and never printed).
 */
import { execFileSync } from "node:child_process";
import {
  claim,
  close,
  createChest,
  getChest,
  keypairSigner,
  listChests,
  quoteCreate,
} from "../src/index.js";

const secret = (name: string) =>
  execFileSync("stellar", ["keys", "secret", name], { encoding: "utf8" }).trim();
const creator = keypairSigner(secret("chestzk-e2e-creator"));
const player = keypairSigner(secret("chestzk-e2e-player"));
const ex = (h: string) => `https://stellar.expert/explorer/testnet/tx/${h}`;

const params = {
  question: "What is the capital of Portugal?",
  answer: "  Lisboa ",
  amountPerSlotXlm: 2,
  slots: 3,
  durationDays: 3,
};

console.log("quote:", await quoteCreate({ ...params, creator: creator.publicKey }));

const created = await createChest({ ...params, signer: creator });
console.log("create  :", created.chestAddress, ex(created.txHash));
let c = await getChest(created.chestAddress);
console.log("  balance", c.balanceXlm, "XLM, slots", c.slots, "expiry", c.expiry.toISOString());

const all = await listChests();
console.log("  listChests includes it:", all.includes(created.chestAddress), `(total ${all.length})`);

const claimed = await claim({
  chestAddress: created.chestAddress,
  answer: "lisboa",
  recipient: player.publicKey,
  signer: player,
});
console.log("claim   :", "paid", ex(claimed.txHash));
c = await getChest(created.chestAddress);
console.log("  balance", c.balanceXlm, "XLM, claims", c.claims);

const closed = await close({ chestAddress: created.chestAddress, signer: creator });
console.log("close   : refunded", closed.refundedXlm, "XLM", ex(closed.txHash));
c = await getChest(created.chestAddress);
console.log("  closed", c.closed, "balance", c.balanceXlm);
process.exit(0);
