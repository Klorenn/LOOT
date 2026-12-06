import { describe, expect, it } from "vitest";
import { createRegistryClient, networks } from "../src/index.js";

describe("createRegistryClient", () => {
  it("accepts a plain-http rpc url (local quickstart) without an explicit allowHttp", () => {
    const net = { ...networks.testnet, rpcUrl: "http://localhost:8000/rpc" };
    expect(() => createRegistryClient({ network: net })).not.toThrow();
  });
});
