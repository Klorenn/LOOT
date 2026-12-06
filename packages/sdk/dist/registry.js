import { Client } from "./v2.js";
import { requireMainnetDeployment, resolveNetwork } from "./config.js";
/** Typed client for the Loot registry v2. Throws a clear error if the network has no registry yet. */
export function createRegistryClient(opts) {
    const net = resolveNetwork(opts.network);
    const contractId = opts.contractId ?? requireMainnetDeployment(net).registryV2;
    const rpcUrl = opts.rpcUrl ?? net.rpcUrl;
    return new Client({
        contractId,
        networkPassphrase: net.passphrase,
        rpcUrl,
        publicKey: opts.publicKey,
        signTransaction: opts.signTransaction,
        signAuthEntry: opts.signAuthEntry,
        // A plain-http RPC (local quickstart) needs allowHttp; claimChest already does the same for its own Server.
        allowHttp: opts.allowHttp ?? rpcUrl.startsWith("http://"),
    });
}
