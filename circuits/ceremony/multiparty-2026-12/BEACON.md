# Beacon

- Input zkey: chest_0004.zkey (contribution #4), sha256 `d0baa00b0997587bdbdca8cdf8413c7094ae770f34baecd8949bab537af3d7c9`
- drand chain `8990e7a9aaed2ffed73dbd7092123d6f289930540d7651336225dc172e51b2ce`, round 6691286, randomness `56ed48d8ecd69c43de3e9641a434554eb0c8d4f1458c3a2a68737c5c7a9cc63c`
- Stellar mainnet ledger 65785400, hash `9cabdc0059a827b9807da1450dc1d85a1d74609ada0deaae10c5ea794bd04d46` (horizon.stellar.org = horizon.stellar.lobstr.co)
- beacon = sha256(bytes(randomness) || bytes(ledger hash)) = `cd9b975cb932162ca571de70e0b03e504019ad8c97cf973c765e1c5c4dfaaab8`
- Command: `snarkjs@0.7.6 zkey beacon chest_0004.zkey chest_final.zkey cd9b975cb932162ca571de70e0b03e504019ad8c97cf973c765e1c5c4dfaaab8 10 -n="beacon drand 6691286 + stellar 65785400"`
- chest_final.zkey sha256 `aae29cb3456d7bd8d723b752e31e978211e67b05383b1805dc9052e20f8b32a0`
- verification_key.json sha256 `59f9451c9fafef920a324914b42dab8b893bdf9321cf3361823632ee80fa5cc6`

Reproduce: `bash scripts/ceremony/finalize.sh` on a checkout with the same chest_0004.zkey gives a byte-identical chest_final.zkey.
