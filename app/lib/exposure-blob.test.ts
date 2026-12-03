import { beforeEach, describe, expect, it, vi } from "vitest";

// a plain function (not vi.fn): vitest's mock tracking turns a rejected return value into an unhandled rejection
let getImpl: (...a: unknown[]) => Promise<unknown> = async () => null;
vi.mock("@vercel/blob", () => ({ get: (...a: unknown[]) => getImpl(...a), put: vi.fn(), del: vi.fn(), list: vi.fn() }));

import { blobExposureStore } from "./exposure";

const stored = { next: 5, open: {}, holes: {}, seq: 2, updatedAt: 1, refreshedAt: 1, matched: [] };
const ok = (v: unknown) => ({ statusCode: 200, stream: new Response(JSON.stringify(v)).body });

describe("blobExposureStore.load: null only for a real not-found", () => {
  beforeEach(() => {
    getImpl = async () => null;
  });
  it("returns the stored snapshot", async () => {
    getImpl = async () => ok(stored);
    expect(await blobExposureStore.load("CREG")).toMatchObject({ next: 5 });
  });
  it("not found (get -> null, or BlobNotFoundError) is null: the first-ever snapshot", async () => {
    getImpl = async () => null;
    expect(await blobExposureStore.load("CREG")).toBeNull();
    getImpl = async () => {
      throw Object.assign(new Error("not found"), { name: "BlobNotFoundError" });
    };
    expect(await blobExposureStore.load("CREG")).toBeNull();
  });
  it("any other error fails closed instead of looking like a missing snapshot (no rescan, no overwrite)", async () => {
    getImpl = async () => {
      throw new Error("Vercel Blob: access denied");
    };
    await expect(blobExposureStore.load("CREG")).rejects.toThrow("access denied");
    getImpl = async () => ({ statusCode: 500, stream: null });
    await expect(blobExposureStore.load("CREG")).rejects.toThrow();
    getImpl = async () => ({ statusCode: 200, stream: new Response("not json").body });
    await expect(blobExposureStore.load("CREG")).rejects.toThrow();
  });
});
