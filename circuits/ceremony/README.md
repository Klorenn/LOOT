# Ceremonia Groth16 de Loot (multi-parte)

Reemplaza el setup de una sola parte de `circuits/scripts/setup.sh` (quien lo corrió conoce el toxic waste
y podría falsificar pruebas) por:

- **Fase 1 (universal):** el Powers of Tau público de Hermez/Polygon, `powersOfTau28_hez_final_12.ptau`
  (54 contribuciones + beacon, parte de Perpetual Powers of Tau). No lo generamos nosotros.
- **Fase 2 (de este circuito):** N contribuciones humanas encadenadas + un **beacon** final con el hash de un
  ledger FUTURO de Stellar mainnet, anunciado antes de que cierre.

La seguridad es **1-de-N honestos**: alcanza con que UN participante haya descartado su entropía para que nadie
pueda falsificar pruebas. El beacon impide que el último participante elija el resultado.

El circuito NO cambia: la ceremonia es sobre el `circuits/build/chest.r1cs` congelado
(sha256 `c7696685…5403d2`, fijado en `lib.sh`; los scripts abortan si cambia).

## Archivos

| Script | Quién | Qué hace |
|---|---|---|
| `lib.sh` | — | constantes (sha del r1cs/wasm, URL + blake2b del ptau, exp del beacon) y helpers |
| `fetch_ptau.sh` | coordinador | baja el ptau, chequea el blake2b publicado, `snarkjs powersoftau verify` |
| `init.sh` | coordinador | `groth16 setup` r1cs + ptau → `work/chest_0000.zkey` (determinístico, sin contribuciones) |
| `contribute.sh` | **cada participante** | `zkey contribute` con entropía tipeada + 64 bytes de RNG; entropía solo por stdin, nunca a disco |
| `verify.sh` | todos | `zkey verify` de la cadena completa desde r1cs + ptau; lista cada contribución con su hash |
| `beacon.sh` | coordinador | espera el ledger anunciado, toma su hash de Horizon (cross-check con un 2.º Horizon), `zkey beacon … 10` |
| `export.sh` | coordinador | re-verifica, exporta VK, prueba de ejemplo, crate Soroban del verificador, assets de la app |
| `dryrun.sh` | — | ensayo completo en una máquina (DRY RUN, no para mainnet) |
| `TRANSCRIPT.md` | coordinador | plantilla del registro público de la ceremonia |
| `dryrun/` | — | evidencia del ensayo del 2026-10-25 |

Requisitos: `snarkjs@0.7.6` (`npm i -g snarkjs@0.7.6`), `node`, `python3`, `curl`, `jq`. Para exportar el
verificador además `soroban-verifier-gen` y rustc ≥ 1.91 (soroban-sdk 27.0.6).

## Cómo contribuir (participante)

Solo necesitás `snarkjs@0.7.6` y dos archivos: `lib.sh` y `contribute.sh` (o el repo entero).

1. Recibís del coordinador `chest_000K.zkey` y su sha256. Chequealo: `shasum -a 256 chest_000K.zkey`.
2. (Opcional, recomendado) verificá lo que recibiste: `./verify.sh chest_000K.zkey` (necesita el repo y el ptau).
3. Contribuí, idealmente con la máquina sin red:
   ```sh
   ./contribute.sh chest_000K.zkey chest_000(K+1).zkey "Tu nombre"
   ```
   Te pide que tipees basura aleatoria (no se ve). Tarda segundos.
4. Mandá de vuelta **dos cosas**: el archivo `chest_000(K+1).zkey` (~0,5 MB) y el contenido de
   `chest_000(K+1).zkey.contribution.txt` (tu contribution hash + sha256 de entrada y salida).
   Publicá también tu contribution hash por tu lado (tweet, gist firmado, mensaje en un canal público):
   eso es lo que permite a cualquiera comprobar que tu contribución está en la cadena final.
5. Borrá tu copia de la zkey y cerrá la terminal. No hay archivo de entropía que borrar: nunca se escribió.

RNG por hardware: `ENTROPY_DEVICE=/dev/hwrng ./contribute.sh …` (Linux con TRNG). snarkjs además mezcla
64 bytes propios de `crypto.randomFillSync`.

## Runbook del coordinador (ceremonia real, 2–3 personas)

Tiempos medidos en el dry run: cada contribución y el beacon tardan segundos; `zkey verify` ~10 s;
`powersoftau verify` del ptau completo tarda bastante más (decenas de minutos): correlo ANTES de empezar.

**T-60 min · preparar**
```sh
cd circuits/ceremony
./fetch_ptau.sh                  # blake2b + powersoftau verify (largo; arrancalo primero)
./init.sh                        # → work/chest_0000.zkey; anotá los 3 hashes en TRANSCRIPT.md
```
Publicá en el canal de la ceremonia: sha256 del r1cs, ptau y `chest_0000.zkey`, y la lista/orden de participantes.

**Por cada participante i = 1..N (en orden)**
1. Mandale `work/chest_000(i-1).zkey` + su sha256.
2. Recibís `chest_000i.zkey` + `contribution.txt`. Guardalo en `work/`.
3. `./verify.sh work/chest_000i.zkey` → tiene que decir `ZKey Ok!` y listar la contribución #i con el MISMO
   hash que te mandó. Si no coincide, se descarta y se repite.
4. Anotá en TRANSCRIPT.md y publicá el hash.

El coordinador puede contribuir también (como 1.º), pero la seguridad no debe depender de él.

**Beacon (después de publicar el hash de la ÚLTIMA contribución)**
1. Mirá el último ledger cerrado de mainnet:
   `curl -s 'https://horizon.stellar.org/ledgers?order=desc&limit=1' | jq '._embedded.records[0].sequence'`
2. Elegí `SEQ = actual + 300` (~30 min; ledgers cada ~5–6 s) y **anuncialo públicamente** con timestamp
   ("el beacon será el hash del ledger SEQ de Stellar mainnet") ANTES de que cierre. Commit a git + mensaje público.
3. `./beacon.sh work/chest_000N.zkey work/chest_final.zkey SEQ mainnet` — espera solo hasta que cierre,
   cruza el hash con un 2.º Horizon y aplica el beacon con 2^10 iteraciones.

**Cierre**
```sh
./export.sh work/chest_final.zkey work/export
(cd work/export/verifier && cargo test && cargo build --release --target wasm32v1-none)
```
Completá TRANSCRIPT.md (incluye el sha256 de la zkey final, de la VK y del wasm del verificador), commitealo
y publicalo. Cualquiera puede re-verificar con `./verify.sh chest_final.zkey` usando el r1cs y el ptau públicos.

## Después de la ceremonia: qué cambia

Una ceremonia nueva = **otra verification key**. Una prueba hecha con la zkey nueva NO verifica contra el
verificador viejo y viceversa (comprobado en el dry run: misma entrada pública, `Invalid proof` cruzado).

### Archivos que carga la app

| Qué | Dónde | Cambio |
|---|---|---|
| circuito wasm | `app/public/zk/chest.wasm` | **ninguno** (mismo circuito; sha `53d2ae69…6af36`) |
| proving key | `app/public/zk/chest_final.zkey` (via `ZK_ASSETS` en `app/lib/config.ts`) | reemplazar por `work/export/app/zk/chest_final.zkey` |
| verificador | `CONTRACTS.verifier` y `FACTORY.contract` en `app/lib/config.ts`, `deployments/*.json` | nuevas direcciones |
| VK de referencia | `circuits/build/verification_key.json` | `work/export/verification_key.json` |

### Contratos

1. **Verificador:** copiar `work/export/verifier/src/lib.rs` y `verifier-manifest.json` a `contracts/verifier/`
   (misma forma que el actual, solo cambian los bytes de la VK y el test vector), `cargo test`, build wasm
   (~19 KB), `stellar contract upload` + `stellar contract deploy`. Upload + deploy en mainnet ≈ 19 XLM
   (estimación del equipo; confirmar con `--sim-only` antes). `vk_fingerprint()` del contrato nuevo tiene que
   coincidir con el `vk_sha256` del manifest.
2. **Factory:** la dirección del verificador vive en `Config.verifier`, fijada en el `__constructor`. **No hay
   `set_verifier`** (solo `set_fees`, `set_treasury`, `set_chest_wasm`, admin). Para apuntar a un verificador
   nuevo hay que **deployar una factory nueva** con el verificador nuevo en el constructor.
3. **Cofres existentes:** cada cofre copia `verifier` en su `ChestInit` al crearse y no se puede cambiar.
   Un cofre creado antes **sigue usando el verificador viejo** y solo acepta pruebas de la zkey vieja.

### Migración propuesta

**Testnet (demo en vivo):** no romper los cofres vivos.
- Deployar verificador nuevo + factory nueva; la app crea cofres solo en la factory nueva.
- Servir las dos zkeys: `/zk/chest_final.zkey` (vieja, legacy) y p. ej. `/zk/v2/chest_final.zkey`, y elegir
  la zkey según `get_info().verifier` de cada cofre (mapa `verifier address → zkey path` en `config.ts`).
  Así los cofres viejos se siguen pudiendo reclamar hasta que expiren/se cierren, y los nuevos usan la ceremonia.
- Listar ambas factories mientras haya cofres vivos en la vieja; después retirar la zkey vieja.
- Alternativa más simple si los cofres viejos son descartables: cerrar/expirar todo y cortar de una.

**Mainnet:** deploy limpio, sin migración. Verificador de la ceremonia + factory nueva desde el día 1; una sola
zkey. El setup de una sola parte nunca toca mainnet.

Opcional (cambio de contrato, fuera de este alcance): agregar `set_verifier` admin-only a la factory permitiría
rotar el verificador para cofres FUTUROS sin redeploy, a costa de más poder del admin; los cofres ya creados
igual quedarían con el viejo.
