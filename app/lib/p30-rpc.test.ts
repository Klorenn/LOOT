import { rpc, xdr } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Protocol 30 regression: a ledger header captured from the live testnet RPC
 * (protocolVersion 30). The SDK must decode it; SDK 16.3.0 throws
 * "XDR Read Error: unknown StellarValueType member for value 3" in
 * rpc.Server.getLatestLedger() -> parseRawLatestLedger().
 */
const P30_LATEST_LEDGER = {
  id: "f3e3594dd13b25fccad68207f705fecd0053ea57d23d1b2814398807539081b9",
  protocolVersion: 30,
  sequence: 5766029,
  closeTime: "1794853790",
  headerXdr:
    "AAAAHr4bpdxhtTlpN0R6b1HHw8nVAEn2DY6eR02LSi9scsfsUuy0ZF/0AZWpSiScVg1F6M9flqFKZA1Jf8mXhI8w6b0AAAAAavtLngAAAAAAAAADAAABoeWfZQ4AAAAA1XJp2WJQ90ltB5vi6DUSNu//6NOcLga/q7FCHxf8ZxwAAABAQsN3UFZXVzIwTzmBPwYyXRR/my0pJ3VIKZ/Oi/oUFOulnEjSjH5d74OZHg8U7Ghl4KyIVfOI2H7f7IhWeMJqAdGhp/JnZNuHy27Dnc+tXgHiXSY34843SDBbXwevfES7r1T0yJmkam0n43fw7xm9M4OPLOzq87HnYvcbzZP2eewAV/uNDeC2s6dkAAAAAC0zMl+aZwAAAAAAAAAAAA7ypwAAAGQATEtAAAAAyOqjyKx9rhI5aGawFY4xBssIbM5aA2kYvgn84+1aRIyjdn5y9LxwptgVd7z83bjoaUunaW79ftkgglEfZ24X738hUR8+RPG78t5V2Z/KN5UZ1yhjYCbU/IPTmD1wlg2Q/0TAaAz0AcKXg+0YuEt37ZCofX9OhI4/zMdPViWaDD1oAAAAAA==",
};

afterEach(() => vi.unstubAllGlobals());

describe("Protocol 30 XDR", () => {
  it("rpc.Server.getLatestLedger decodes a P30 ledger header", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ jsonrpc: "2.0", id: 1, result: P30_LATEST_LEDGER }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    const server = new rpc.Server("https://soroban-testnet.stellar.org");
    const latest = await server.getLatestLedger();
    expect(latest.sequence).toBe(5766029);
    expect(latest.protocolVersion).toBe(30);
  });

  it("xdr.LedgerHeader decodes the P30 header directly", () => {
    const header = (xdr.LedgerHeader as unknown as {
      fromXDR?: (v: string, f: string) => unknown;
      fromXdr?: (v: string, f: string) => unknown;
    });
    const decode = header.fromXdr ?? header.fromXDR;
    expect(() => decode!.call(xdr.LedgerHeader, P30_LATEST_LEDGER.headerXdr, "base64")).not.toThrow();
  });
});
