import { describe, expect, it } from "vitest";
import { escrowOf, metaStatus, statusOf, type StatusInput } from "./listing-status";

const NOW = 1_800_000_000;
const base = (o: Partial<StatusInput> = {}): StatusInput => ({
  closed: false,
  claims: 0,
  maxClaims: 30,
  deadline: NOW + 1000,
  prize: BigInt(10_000_000),
  ...o,
});

// v1 and v2 chests are both read into the same OnChainChest shape (lib/chain.ts), so one table covers both.
describe("status and escrow", () => {
  it("open: before deadline, claims left", () => {
    const c = base({ claims: 5 });
    expect(statusOf(c, NOW)).toBe("open");
    expect(escrowOf(c)).toBe(BigInt(25) * BigInt(10_000_000));
  });

  it("partial + expired: Expired, unclaimed prizes still in escrow", () => {
    const c = base({ claims: 19, deadline: NOW - 10 });
    expect(statusOf(c, NOW)).toBe("expired");
    expect(escrowOf(c)).toBe(BigInt(11) * BigInt(10_000_000));
  });

  it("sold out: Claimed, nothing in escrow", () => {
    const c = base({ claims: 30 });
    expect(statusOf(c, NOW)).toBe("claimed");
    expect(escrowOf(c)).toBe(BigInt(0));
  });

  it("sold out and past deadline stays Claimed", () => {
    expect(statusOf(base({ claims: 30, deadline: NOW - 10 }), NOW)).toBe("claimed");
  });

  it("closed after partial claims: Closed (not Claimed), nothing in escrow", () => {
    const c = base({ claims: 19, closed: true, deadline: NOW - 10 });
    expect(statusOf(c, NOW)).toBe("closed");
    expect(escrowOf(c)).toBe(BigInt(0));
  });

  it("closed and sold out: Closed, nothing in escrow", () => {
    const c = base({ claims: 30, closed: true });
    expect(statusOf(c, NOW)).toBe("closed");
    expect(escrowOf(c)).toBe(BigInt(0));
  });
});

describe("metaStatus (chest page, deadline in unix seconds)", () => {
  const m = (o: object = {}) => ({ claims: 0, maxClaims: 3, deadline: NOW + 1000, ...o });
  it("open", () => expect(metaStatus(m(), NOW)).toBe("open"));
  it("expired", () => expect(metaStatus(m({ claims: 1, deadline: NOW - 1 }), NOW)).toBe("expired"));
  it("sold out", () => expect(metaStatus(m({ claims: 3 }), NOW)).toBe("claimed"));
  it("closed wins over expired", () => expect(metaStatus(m({ closed: true, deadline: NOW - 1 }), NOW)).toBe("closed"));
  it("sold out wins over expired", () => expect(metaStatus(m({ claims: 3, deadline: NOW - 1 }), NOW)).toBe("claimed"));
  it("missing counters are open", () => expect(metaStatus({}, NOW)).toBe("open"));
});
