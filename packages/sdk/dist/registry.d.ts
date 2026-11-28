import { Client } from "./v2.js";
import { type NetworkConfig, type NetworkName } from "./config.js";
export type RegistryClient = Client;
export type RegistryClientOptions = {
    network: NetworkName | NetworkConfig;
    /** Source/signer public key for write calls. */
    publicKey?: string;
    /** Override the registry contract id (otherwise the network's registryV2). */
    contractId?: string;
    /** Pass `signTransaction`/`signAuthEntry` (e.g. from `basicNodeSigner`) to sign and send write calls. */
    signTransaction?: ConstructorParameters<typeof Client>[0]["signTransaction"];
    signAuthEntry?: ConstructorParameters<typeof Client>[0]["signAuthEntry"];
    rpcUrl?: string;
    allowHttp?: boolean;
};
/** Typed client for the Loot registry v2. Throws a clear error if the network has no registry yet. */
export declare function createRegistryClient(opts: RegistryClientOptions): RegistryClient;
