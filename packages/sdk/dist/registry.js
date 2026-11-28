import { Client } from "./v2.js";
import { requireMainnetDeployment, resolveNetwork } from "./config.js";
/** Typed client for the Loot registry v2. Throws a clear error if the network has no registry yet. */
export function createRegistryClient(opts) {
    const net = resolveNetwork(opts.network);
    const contractId = opts.contractId ?? requireMainnetDeployment(net).registryV2;
    return new Client({
        contractId,
        networkPassphrase: net.passphrase,
        rpcUrl: opts.rpcUrl ?? net.rpcUrl,
        publicKey: opts.publicKey,
        signTransaction: opts.signTransaction,
        signAuthEntry: opts.signAuthEntry,
        allowHttp: opts.allowHttp,
    });
}
