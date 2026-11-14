# Roadmap — Loot, Entregable 1 (Instawards)

Fuente: [instawards-sow.md](instawards-sow.md), Deliverable 1. Sprint: **2026-12-01 → 2026-12-30** (día 1 = 1 dic).
Objetivo: ceremonia multi-party + verifier y registry v2 en mainnet + creación abierta con topes en el contrato + panel v2 + CI con tests negativos, e2e y Scout.

---

## ⚠️ Urgente (antes del 17-11)

El SOW promete publicar la convocatoria de la ceremonia **14 días antes del sprint**, o sea, a más tardar el **2026-11-17**.

| # | Tarea | Dónde |
|---|---|---|
| U1 | Actualizar el checkout local: está 81 commits atrás de `origin/main` y tiene 20 archivos sin commitear. Decidir qué hacer con esos cambios (commit en una rama o stash) antes de hacer `pull`. | repo |
| U2 | Congelar los inputs de la ceremonia: sha256 del r1cs y del wasm del circuito, URL y blake2b del ptau de Hermez, versión de snarkjs y commit de `circuits/`. | `circuits/`, `docs/CEREMONY-PLAN.md` |
| U3 | Fijar el beacon: ronda `R` de drand y ledger `L` de Stellar, las dos ≥24 h después del cierre (día 7 → 2026-12-07). Incluirlas en el anuncio. | `docs/CEREMONY-PLAN.md` |
| U4 | **Publicar la convocatoria** (issue en el repo + X + Discord de Stellar dev + Stellar Chile): fechas, regla del beacon, ~5 min con cualquier laptop, cómo registrarse con GitHub o X. | GitHub, X, Discord |
| U5 | Pedir la revisión del contrato a un dev de Stellar Chile, con fecha para los días 8–11 (8–11 dic). | — |

> El SOW dice que el trabajo previo al sprint se limita a estas publicaciones y no se paga. U1–U3 son preparación mínima para poder publicar.

---

## Pre-sprint (18-11 → 30-11)

- Juntar inscripciones: lista ordenada de contribuyentes con su handle. Meta ≥8, con ≥5 externos; mínimo 3 externos que no sean de Loot ni de Tellus.
- Publicar `chest_0000.zkey` reproducible y sus hashes.
- Confirmar al revisor y su disponibilidad.

---

## Semana 1 (1–7 dic)

| # | Tarea | Archivos | Listo cuando |
|---|---|---|---|
| 1.1 | Abrir la ventana de contribuciones (día 1) y coordinar el relevo zkey → zkey. Saltar a quien no responda en 24 h. | `circuits/ceremony/` | Contribuciones entrando, con hashes publicados |
| 1.2 | **Topes en el contrato:** rechazar `prize × max_claims > 50 XLM` y `deadline > 30 días` (hoy `MAX_DEADLINE` = 90). Mantener el check de solo XLM nativo y el `checked_mul`. | `contracts/chest/src/lib.rs` | Compila, con errores de contrato nuevos |
| 1.3 | Tests unitarios de los topes: >50 XLM, deadline >30 días, overflow, token no nativo. | `contracts/chest/src/test.rs` | `cargo test` en verde |
| 1.4 | **Creación abierta en testnet:** sacar la allowlist de creadores para v2; las reglas de listado son ≥1 XLM por lugar y máximo 5 cofres abiertos por creador. | `app/lib/relay-policy.ts`, `app/app/create` | Cualquier wallet crea un cofre con tope en testnet |
| 1.5 | **Panel v2:** `/api/chests` y `/panel` leen v2, muestran el estado real y permiten cerrar. | `app/app/api/chests`, `app/app/panel` | Cofre v2 listado y cerrado en testnet |
| 1.6 | Mandar el diff del tope y de la creación abierta al revisor. | PR | PR abierto y revisor notificado |

**Gate del día 7:** ≥3 contribuyentes externos. Si no se llega, la ventana se extiende 5 días (hasta el 12 dic) y el deploy pasa a la semana 3.

---

## Semana 2 (8–14 dic)

| # | Tarea | Archivos | Listo cuando |
|---|---|---|---|
| 2.1 | Cerrar la ventana el día 7, aplicar el beacon anunciado (≥24 h después) y publicar el transcript con cada contribución. | `circuits/ceremony/<release>/TRANSCRIPT.md` | Transcript reproducible por cualquiera |
| 2.2 | Exportar el `verification_key.json` y regenerar el verifier Soroban desde la key de la ceremonia. | `contracts/verifier-mainnet/` | `vk_fingerprint` coincide con el transcript |
| 2.3 | Regenerar el fixture de prueba con la key nueva y correr los tests negativos existentes (`real_proof_cannot_be_replayed`, `nullifier_cannot_be_reused`, robo de prueba con `InvalidProof`, replay entre cofres de un set). | `contracts/chest/src/integration.rs` | Tests en verde con el fixture nuevo |
| 2.4 | **CI:** job de e2e con `app/scripts/e2e-claim-auth.mjs` contra testnet y job de **Scout** (CoinFabrik) sobre registry v2. | `.github/workflows/ci.yml` | CI en verde, con reporte de Scout como artefacto |
| 2.5 | **Build reproducible:** GitHub Actions con soroban-build-workflow; hashes de los wasm en el README. | `.github/workflows/`, `README` | Release con tag y hashes |
| 2.6 | Revisión (días 8–11): resolver cada hallazgo o aceptarlo con justificación en el issue. | PR / issue | Revisión linkeada y hallazgos cerrados |
| 2.7 | Dry-run completo en testnet con el verifier nuevo. | `deployments/` | Claim real en testnet con la key de la ceremonia |
| 2.8 | **Deploy a mainnet (≥ día 12)**: verifier + registry v2, solo si el CI está en verde, Scout no tiene hallazgos High y la revisión está cerrada. Fuente verificada en stellar.expert. | `deployments/registry-v2-mainnet.json` | Contratos live y fingerprint coincidente |

---

## Semana 3 (15–21 dic)

| # | Tarea | Listo cuando |
|---|---|---|
| 3.1 | Habilitar la creación abierta en la app y el relayer para mainnet (activar v2 en mainnet en `app/lib/network.ts` y `testnet-features.ts`). | Una wallet fuera de la allowlist crea un cofre en mainnet |
| 3.2 | Límites del relayer en mainnet: se mantienen 10 req/min por IP, 120/min global y tope de fee de 0,3 XLM; nuevo **soft stop de 1.000 XLM** de exposición total. | Configurado y documentado |
| 3.3 | Invitar a creadores externos en el Discord de Stellar Chile y en los eventos. Desde acá corre la ventana de creadores (día 15 → 30). | Invitación publicada, con link |
| 3.4 | Primer reporte semanal de exposición (suma de saldos abiertos) en el update del chapter. | Publicado |

---

## Semana 4 (22–30 dic) — evidencia y cierre

| # | Evidencia | Cómo |
|---|---|---|
| 4.1 | 2 tx fallidas en mainnet: cofre con `prize × max_claims > 50 XLM` y otro con deadline >30 días. | Enviar con la simulación desactivada y guardar los hashes y el error |
| 4.2 | 1 tx fallida en mainnet: prueba repetida, rechazada con `InvalidProof` o error de nullifier. | Igual que 4.1, más el log de simulación |
| 4.3 | Cofre v2 listado y cerrado en `/panel`. | Hash de la tx de cierre |
| 4.4 | Check de Protocol 30: rerun de los tests y del e2e en mainnet (o en testnet P30 si todavía no salió). | Link al run |
| 4.5 | Reporte final con el mapa de evidencia en el README. | — |

---

## Fallbacks (del SOW)

- **Ceremonia sin mínimo después de la extensión:** v2 se queda en testnet, mainnet sigue con la beta cerrada v1 y se **devuelven US$645**. El código del tope y de la creación abierta igual se entrega en testnet.
- **Hallazgos High abiertos el día 25:** v2 se queda en testnet y aplica la misma regla de devolución.
- **Si la semana 2 se atrasa:** el deploy pasa a la semana 3 y el panel v2 pasa al follow-on.

## Checklist de evidencia del Entregable 1

- [ ] Transcript con cada contribuyente, su hash y los inputs del beacon
- [ ] IDs del verifier y del registry v2 en mainnet (stellar.expert), con fingerprint coincidente
- [ ] Cofre en mainnet creado por una wallet fuera de la allowlist
- [ ] 2 tx fallidas por los topes, más los tests unitarios
- [ ] PR del panel mergeado, más la tx de cierre de un cofre v2
- [ ] Tx fallida por prueba repetida, más el log de simulación
- [ ] CI en verde: tests negativos con el fixture nuevo, e2e y Scout
- [ ] Revisión externa linkeada, con hallazgos cerrados

## Pendiente de confirmar

- Tope de 50 XLM por cofre, soft stop de 1.000 XLM y reglas de listado (1 XLM por lugar, 5 cofres por creador).
- Nombre del revisor.
- Qué hacer con los 20 archivos sin commitear antes de actualizar el checkout.
