import { describe, expect, it } from "vitest";
import { ChestError, contractErrorCode, toChestError } from "../src/index.js";

describe("contract errors", () => {
  it("extracts the code", () => {
    expect(contractErrorCode(new Error("HostError: Error(Contract, #16)"))).toBe(16);
    expect(contractErrorCode("nothing")).toBeNull();
  });
  it.each([
    [1, "ChestNotFound"],
    [2, "ChestClosed"],
    [3, "ChestExpired"],
    [4, "SoldOut"],
    [5, "NullifierUsed"],
    [6, "InvalidProof"],
    [16, "AlreadyClaimed"],
    [17, "FundingCapExceeded"],
  ])("maps #%i to %s", (code, name) => {
    const e = toChestError(new Error(`Error(Contract, #${code})`));
    expect(e).toBeInstanceOf(ChestError);
    expect(e.name).toBe(name);
    expect(e.code).toBe(code);
  });
  it("passes unknown errors through as ChestError(Unknown)", () => {
    expect(toChestError(new Error("boom")).name).toBe("ChestError");
  });
});
