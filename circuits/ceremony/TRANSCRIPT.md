# Loot · Transcript de la ceremonia Groth16 (fase 2)

> Plantilla. Copiar a `TRANSCRIPT-<fecha>.md`, completar durante la ceremonia y publicar al cerrar.

- Fecha (UTC):
- Coordinador:
- Repo / commit de los scripts:
- snarkjs: 0.7.6

## Entradas

| Artefacto | Valor |
|---|---|
| r1cs `circuits/build/chest.r1cs` sha256 | `c7696685542f119b8b37e748a23b3556181048cb4dadcab7fceef797505403d2` |
| circuito wasm sha256 | `53d2ae693ea92495be4d7b48d8f898b8598b5fe49dc87a4b9be6524d6446af36` |
| ptau | `powersOfTau28_hez_final_12.ptau` — https://circom.info/powersOfTau28_hez_final_12.ptau |
| ptau blake2b-512 (publicado por snarkjs) | `ded2694169b7b08e898f736d5de95af87c3f1a64594013351b1a796dbee393bd825f88f9468c84505ddd11eb0b1465ac9b43b9064aa8ec97f2b73e04758b8a4a` |
| ptau sha256 | `dcf4ea473bf14b971ce5f7b7c1d6ce1c41a8ed042cdb75b65ca9178e3a3c7c17` |
| `snarkjs powersoftau verify` | `Powers of Tau Ok!` (sí/no) |
| `chest_0000.zkey` sha256 | |
| Circuit Hash (snarkjs) | |

## Contribuciones

| # | Participante | Publicado en (link) | Contribution hash (blake2b, 4 líneas) | zkey salida sha256 |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |

## Beacon

| Campo | Valor |
|---|---|
| Anuncio público del ledger (link + timestamp) | |
| Red | Stellar mainnet |
| Ledger seq | |
| Último ledger cerrado al anunciar | |
| closed_at | |
| Hash del ledger (beacon) | |
| Horizon | https://horizon.stellar.org/ledgers/<seq> (cross-check: horizon.stellar.lobstr.co) |
| Iteraciones | 2^10 |
| Contribution hash del beacon | |

## Salida

| Artefacto | sha256 |
|---|---|
| `chest_final.zkey` | |
| `verification_key.json` | |
| `vk_sha256` (verifier-manifest / `vk_fingerprint()`) | |
| verificador wasm (`chestzk_verifier.wasm`) | |
| `./verify.sh chest_final.zkey` | `ZKey Ok!` (log adjunto) |

## Despliegue

| Red | Verificador | Factory | Tx upload / deploy |
|---|---|---|---|
| testnet | | | |
| mainnet | | | |
