import { Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { Server } from "@stellar/stellar-sdk/rpc";
import { Buffer } from "buffer";
import { buildClaimTxWithAuth, checkClaimAuthEntry, prepareClaimAuth, sendAndWait, signClaimAuthEntry, AUTH_VALID_LEDGERS, claimArgsToScVals, } from "./claim-auth.js";
import { provingAssets, requireMainnetDeployment, resolveNetwork } from "./config.js";
import { tryChestError } from "./errors.js";
import { parseKdf } from "./kdf.js";
import { proveClaim } from "./proof.js";
import { createRegistryClient } from "./registry.js";
import { V2_REF_OFFSET, splitRef } from "./ids.js";
function resolveChestId(i) {
    if ((i.chestId === undefined) === (i.chestRef === undefined))
        throw new Error("pass exactly one of chestId or chestRef");
    if (i.chestId !== undefined)
        return BigInt(i.chestId);
    const { version, id } = splitRef(i.chestRef);
    if (version !== 2)
        throw new Error(`chestRef ${i.chestRef} is a registry v1 chest (refs >= ${V2_REF_OFFSET} are v2); the SDK only claims on v2`);
    return BigInt(id);
}
/**
 * Read the chest, derive the answer with its kdf/salt, prove, sign the recipient auth entry, submit.
 * Contract failures throw named errors (AlreadyClaimed, SoldOut, InvalidProof, ...): see `ChestError`.
 */
export async function claimChest(i) {
    const net = resolveNetwork(i.network);
    const contractId = i.contractId ?? requireMainnetDeployment(net).registryV2;
    if (i.recipientKeypair && i.signer)
        throw new Error("pass either recipientKeypair or signer, not both");
    parseKdf(i.kdf); // unknown tag: fail before any network call, as UnknownKdfError
    const recipient = i.recipientKeypair?.publicKey() ?? i.signer?.address;
    if (!recipient)
        throw new Error("pass recipientKeypair or signer");
    const signer = i.recipientKeypair ?? i.signer.sign;
    const feePayer = i.feePayer ?? i.recipientKeypair;
    if (!feePayer)
        throw new Error("pass feePayer when claiming with a signer callback");
    const chestId = resolveChestId(i);
    const rpcUrl = i.rpcUrl ?? net.rpcUrl;
    try {
        i.onStage?.("read");
        const reader = createRegistryClient({ network: net, contractId, rpcUrl, publicKey: recipient });
        const chest = (await reader.get_chest({ chest_id: chestId })).result.unwrap();
        const groupId = BigInt(chest.group_id);
        i.onStage?.("prove");
        const defaults = provingAssets(net);
        const prove = await proveClaim({
            answer: i.answer,
            salt: i.salt,
            kdf: i.kdf,
            groupId,
            recipient,
            wasm: i.wasm ?? defaults.wasm,
            zkey: i.zkey ?? defaults.zkey,
        });
        i.onStage?.("auth");
        const server = new Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") });
        const args = { chestId, recipient, nullifier: Buffer.from(prove.nullifier), proof: {
                a: Buffer.from(prove.proof.a), b: Buffer.from(prove.proof.b), c: Buffer.from(prove.proof.c),
            } };
        let tx;
        if (feePayer.publicKey() === recipient) {
            // Same account pays and receives: Soroban uses source-account credentials, so no separate auth entry is
            // needed. Simulate (surfaces contract errors), assemble, sign the envelope.
            i.onStage?.("submit");
            const account = await server.getAccount(recipient);
            const raw = new TransactionBuilder(account, { fee: "1000", networkPassphrase: net.passphrase })
                .addOperation(Operation.invokeContractFunction({ contract: contractId, function: "claim", args: claimArgsToScVals(args) }))
                .setTimeout(120)
                .build();
            tx = await server.prepareTransaction(raw);
        }
        else {
            // Relayer flow (separate fee payer): the recipient signs the claim auth entry, the fee payer signs the envelope.
            const o = { networkPassphrase: net.passphrase, contractId, source: feePayer.publicKey(), args };
            const prep = await prepareClaimAuth(server, o);
            const maxExpirationLedger = prep.latestLedger + AUTH_VALID_LEDGERS;
            if (prep.validUntilLedger > maxExpirationLedger)
                throw new Error("auth validity window is too long");
            // check what we are about to sign (the simulated entry must be exactly this claim), sign, check the result
            checkClaimAuthEntry(prep.authEntry, { contractId, args, allowUnsigned: true });
            const signed = await signClaimAuthEntry(prep.authEntry, signer, prep.validUntilLedger, net.passphrase);
            const auth = checkClaimAuthEntry(signed, { contractId, args, currentLedger: prep.latestLedger, maxExpirationLedger });
            tx = (await buildClaimTxWithAuth(server, { ...o, auth, fee: "1000", instructionLeeway: 100_000_000 })).tx;
            i.onStage?.("submit");
        }
        tx.sign(feePayer);
        const sent = await sendAndWait(server, tx);
        return { hash: sent.hash, ledger: sent.ledger, chestId, groupId, prove };
    }
    catch (e) {
        // contract errors become named ChestErrors; anything else (UnknownKdfError, network, ...) is rethrown as is
        throw tryChestError(e) ?? e;
    }
}
