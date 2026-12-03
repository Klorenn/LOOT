import { readChest, readNextId } from "./chain";
import { openExposureStroops } from "./relay-policy";
import { refOf } from "./registry";
import { scanUpTo } from "./registry-scan";

/** Mainnet soft stop on open funds in registry v2 (see RelayPolicy.exposure). Default 1000 XLM. */
export const DEFAULT_MAX_EXPOSURE_XLM = 1000;

/** RELAY_MAX_EXPOSURE_XLM_MAINNET (XLM, may have decimals) -> stroops; invalid or missing = default. */
export function exposureLimitStroops(): bigint {
  const n = Number((process.env.RELAY_MAX_EXPOSURE_XLM_MAINNET ?? "").trim());
  const xlm = Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX_EXPOSURE_XLM;
  return BigInt(Math.round(xlm * 1e7));
}

/** Beyond this many ids the scan would be too heavy per creation: the exposure is reported as unavailable (fail closed). */
const MAX_SCAN_IDS = 5000;

const isMissing = (e: unknown) => /Error\(Contract,\s*#1\)|ChestNotFound/i.test((e as { message?: string })?.message ?? String(e));

/**
 * Open exposure of registry v2 from the chain: every chest 1..NextId-1 (ids of sets are holes), summed with
 * openExposureStroops. Never cached (the soft stop must see the latest state). Throws if anything cannot be read.
 */
export async function readV2Exposure(registryId: string, nowSec = Math.floor(Date.now() / 1000)): Promise<bigint> {
  const nextId = await readNextId(registryId);
  if (nextId - 1 > MAX_SCAN_IDS) throw new Error("registry too large to scan for exposure");
  const chests = await scanUpTo(
    nextId,
    (id) =>
      readChest(refOf(2, id)).catch((e) => {
        if (isMissing(e)) return null;
        throw e;
      }),
    MAX_SCAN_IDS,
  );
  return openExposureStroops(chests, nowSec);
}
