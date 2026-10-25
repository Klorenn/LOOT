# DRY RUN — NO ES PARA MAINNET

Ensayo de punta a punta de la ceremonia en una sola máquina, 2026-10-25, `./dryrun.sh 65136722 mainnet`.
Las dos contribuciones son dummies (entropía solo de `/dev/urandom`, misma persona) y el beacon usa un ledger
**ya cerrado** (predecible). Sirve para probar el pipeline, no da ninguna garantía. Esta zkey/VK no se despliega
y no reemplaza la zkey/verificador de la demo de testnet.

## Entradas

| Artefacto | Valor |
|---|---|
| r1cs sha256 | `c7696685542f119b8b37e748a23b3556181048cb4dadcab7fceef797505403d2` (1035 constraints, 2 públicas + 2 salidas) |
| ptau | `powersOfTau28_hez_final_12.ptau` desde https://circom.info/powersOfTau28_hez_final_12.ptau |
| ptau blake2b-512 | `ded26941…758b8a4a` = valor publicado en https://github.com/iden3/snarkjs#7-prepare-phase-2 (commit `22003fb`) |
| ptau sha256 | `dcf4ea473bf14b971ce5f7b7c1d6ce1c41a8ed042cdb75b65ca9178e3a3c7c17` |
| `chest_0000.zkey` sha256 | `309d64b82771a1daece987a72c0fa9234b307d1324da09d892a4293d56c34388` |
| Circuit Hash | `533054030f713a0a2069f7ac4ea04c016e97b4bbe541aee366b889169ab558d253e13b34b0dc1d3833d584703817a26b44bae1fb4886f3244d0d83907eabc044` |

## Contribuciones

| # | Participante | Contribution hash | zkey salida sha256 |
|---|---|---|---|
| 1 | DRY RUN dummy #1 | `0a280e54bba8319e0a24e69b00a30ea175e9e7bb1486eddd2827c18a1a55e5481fb23da7d7210d64b76f880a597644a32e0db77ad9d6d58904af4052436a4ca6` | `3ae947ec…ab25496a` |
| 2 | DRY RUN dummy #2 | `fb143704f9c65c2951c81b6e1b85380df69a70ee6ecfe6f9295d2f7c8169ec5bdddfe7eababa14a5edd5682f26da3efb9892aa41e3a03a21c87fba61fd637b51` | `191434b1…1e22760d` |

## Beacon

| Campo | Valor |
|---|---|
| Ledger | Stellar mainnet 65136722, closed_at 2026-10-25T23:03:13Z (PASADO: solo ensayo) |
| Hash (beacon) | `dc043e328d7d37504864cbd2b0bf0fe1b0a2795cc2934fabf94f59708c378938` |
| Cross-check | horizon.stellar.org = horizon.stellar.lobstr.co |
| Iteraciones | 2^10 |
| Contribution hash | `d5971d72e41b2dc1dfde8e247c086916db0dd2bec1085fc7b1956195f6b50f3cda6bce5e2cd037e0d83a1c13ed1b0c897cca953436c54353b199cab278ef99d0` |

## Salida y pruebas

| Check | Resultado |
|---|---|
| `zkey verify` cadena completa (`chest_final.verify.log`) | `ZKey Ok!` — lista las 3 contribuciones; snarkjs recalcula el beacon (`Beacon generator: dc043e…`, exp 10) |
| `chest_final.zkey` sha256 | `23675f1736460ffd9ff8f23931c7a1b69f180bfefc301cedbc81d2c62cdcd649` |
| `verification_key.json` sha256 | `b36f7476cdf15495e2d4888c28a49c3da0e4ece51edbc24b064b7de64a9589c1` |
| witness → `groth16 prove` → `groth16 verify` (input `circuits/build/input.json`) | `OK!` |
| Verificador Soroban generado (`soroban-verifier-gen`, Cargo.lock de `contracts/verifier`) `cargo test` | 3 passed (incluye `verifies_embedded_test_vectors` con la prueba real del dry run, pairing BN254 del host) |
| wasm del verificador (`wasm32v1-none --release`) | 19 KB, sha256 `3a572f1365cee1abe002df5a7f98ce80b53d334be8ae68d545076957f7b0b0b8` |
| Prueba del dry run contra la VK de producción (`circuits/build/verification_key.json`) | `Invalid proof` (mismas señales públicas) |
| Prueba de producción contra la VK del dry run | `Invalid proof` |
| Prueba de producción contra la VK de producción (control) | `OK!` |

Las dos últimas filas confirman que un cofre que apunta al verificador viejo no acepta pruebas de la zkey nueva
(y viceversa): la migración necesita verificador + factory nuevos y que la app elija la zkey por cofre.
