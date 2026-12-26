# Changelog

Registro semanal de LOOT durante Instawards (segundo sprint, "modo evento"). La entrada más reciente va primero.

LOOT es un juego de cofres sobre Stellar: alguien guarda un premio en un cofre con un acertijo, y quien lo resuelve desde su teléfono se lleva el premio sin revelar la respuesta. El jugador entra con una passkey (Face ID o huella), sin instalar una billetera ni pagar comisiones.

Los paquetes de npm llevan su propio changelog: [packages/sdk/CHANGELOG.md](packages/sdk/CHANGELOG.md) y [packages/widget/CHANGELOG.md](packages/widget/CHANGELOG.md).

## Semana 2 — 22 al 28 de diciembre de 2026

### Resumen

_En curso._

### Agregado

- **Cuentas canal del relayer.** El servicio que paga las comisiones firmaba todo desde una sola cuenta, así que dos cobros al mismo tiempo chocaban por el número de secuencia. Ahora, en testnet, cada cobro en vuelo usa su propia cuenta "canal" (10 por defecto, las crea el kit de arranque). Si todas están ocupadas, el servidor responde "ocupado, reintenta" en vez de compartir una cuenta. Se activa con `RELAYER_CHANNEL_SECRETS`; sin esa variable todo funciona como antes.

- **Creación de eventos en el servidor.** Un organizador con sesión puede crear un evento de hasta 20 cofres y 200 XLM de prueba. Cada evento recibe su propia cuenta de Stellar, fondeada desde una cuenta "pool" (o Friendbot si no hay pool), y los cofres se crean uno por uno desde esa cuenta; si una petición se corta a la mitad, se puede reintentar sin crear el cofre dos veces. Límites que se aplican: 2 eventos abiertos por passkey, 1.000 XLM de salida del pool por día y tope de peticiones por IP.
- **Clave del evento cifrada.** La clave de la cuenta del evento y las sales de los cofres se guardan cifradas (AES-256-GCM) con un secreto aparte, `EVENT_KEY_SECRET`. Las respuestas nunca llegan al servidor: el navegador envía solo la huella de cada respuesta.
- **Datos del evento.** Una vista pública (título, cofres, premios) sin datos sensibles, y una vista solo para el organizador dueño con las sales que van en los códigos QR.

## Semana 1 — 15 al 21 de diciembre de 2026

### Resumen

Esta semana dejamos lista la base del modo evento. Ahora un solo comando levanta LOOT completo en una red Stellar nueva, y una prueba automática lo repite en cada cambio. El cobro de un premio quedó grabado de punta a punta en un iPhone simulado, que era lo pendiente del sprint anterior. También armamos el ingreso con passkey para quienes organizan eventos. Falta la medición en un teléfono Android real.

### Agregado

- **Kit de arranque.** `scripts/testnet/bootstrap` despliega los contratos, verifica que el verificador de pruebas coincide con la ceremonia pública, financia las cuentas del servicio que paga las comisiones y crea un cofre de demostración. En una red local nueva tarda 77 segundos. ([PR 42](https://github.com/Klorenn/LOOT/pull/42))
- **Prueba automática del kit.** Un trabajo de GitHub Actions levanta una red Stellar vacía, corre el kit y cobra un cofre. Pasa en 1 min 40 s. ([ejecución en main](https://github.com/Klorenn/LOOT/actions/runs/47697710291))
- **Cobro en iPhone, grabado.** En el Simulador de iOS de Xcode (iPhone 17, Safari) se creó una passkey con Face ID, el teléfono generó la prueba en unos 8 segundos y el premio llegó a la billetera. [Grabación y transacciones](docs/evidence/week1-ios-simulator.md).
- **Ingreso de organizadores.** La página `/event/new` deja entrar con passkey a quien va a crear un evento. Solo funciona en testnet (la red de pruebas de Stellar). El servidor comprueba la firma contra la billetera en la red y limita los intentos por dirección IP. ([PR 44](https://github.com/Klorenn/LOOT/pull/44), abierto)
- **Límites por evento.** Reglas que acotan cuántos cofres tiene un evento, cuánto dinero mueve, cuántos eventos abiertos puede tener un organizador y cuánto sale por día del fondo común. ([PR 44](https://github.com/Klorenn/LOOT/pull/44))

### Cambiado

- El botón para generar la prueba queda desactivado hasta que cargan los datos del cofre. Antes se podía pulsar demasiado pronto y el cobro fallaba.

### Corregido

- **Contratos que "se dormían".** En Stellar, un contrato que nadie usa por un tiempo se archiva, y reactivarlo cuesta una comisión extra. El verificador de testnet estaba archivado, así que todos los cobros fallaban con `claim fee above the relayer cap`: la comisión superaba el tope que acepta nuestro servicio. Lo reactivamos a mano, y el kit de arranque ahora extiende la vida de los contratos unos 174 días después de desplegarlos.

### Progreso vs. semana anterior

Es la primera semana de este sprint. El punto de partida era el cierre del sprint anterior, que dejó pendiente la prueba en iOS.

| Meta de la semana | Resultado |
|---|---|
| Cobro en el Simulador de iOS, grabado | Cumplido: 1 cobro confirmado, video de 3 min 11 s |
| Kit de arranque y prueba automática en red local | Cumplido: 77 s en local, 1 min 40 s en GitHub Actions |
| Ingreso de organizadores y límites | Listo y con las 8 verificaciones del PR en verde; falta revisarlo y unirlo a `main` |
| Medición base en Android | Pendiente: el procedimiento está escrito, falta correrlo en un teléfono real |

En números: 4 cobros confirmados en testnet esta semana (3 en Chrome, 1 en el Simulador de iOS).

### Bloqueos y aprendizajes

- **El verificador archivado nos costó dos intentos fallidos en iOS.** El mensaje de error hablaba de comisiones y no de archivado, por eso tardamos en dar con la causa. La extensión que hicimos a mano en testnet dura unos 29 días: vence a mediados de enero si no se renueva.
- **El primer cofre de prueba quedó inservible.** Se creó como privado sin guardar el dato del enlace de invitación, así que nadie puede abrirlo. Tiene 1 XLM de prueba dentro.
- **El simulador no reemplaza a un teléfono.** Confirma que el flujo funciona en Safari, pero los tiempos son los del Mac. Las mediciones de rendimiento hay que hacerlas en un dispositivo real.
- **Una ejecución de la prueba de navegador falló** porque Vercel suspendió el almacenamiento que usa la integración continua. Pasó al reactivarlo.

### Próxima semana

- Unir el PR 44 a `main` y publicarlo.
- Medir el cobro en un teléfono Android real.
- Creación de eventos: que el servidor aplique los límites antes de financiar los cofres.

### Enlaces

- Video: pendiente
- Post en X: pendiente
- PRs: [42, kit de arranque](https://github.com/Klorenn/LOOT/pull/42) · [43, topes de comisión](https://github.com/Klorenn/LOOT/pull/43) · [44, organizadores y límites](https://github.com/Klorenn/LOOT/pull/44)
- Cobro en iOS: [`595b178a…cc54`](https://stellar.expert/explorer/testnet/tx/595b178a8150b08b2b1e3816eff379b3c0924d6e4c413e28cadbb7c7d483cc54)
- Cobros en Chrome: [`3c91d40b…0e66`](https://stellar.expert/explorer/testnet/tx/3c91d40b0f3d588314d8d01bc50e95e824eeb8912f3e04e4b965e59a89630e66) · [`b85bc3e7…c6f2`](https://stellar.expert/explorer/testnet/tx/b85bc3e77415b59f2e82b3c1aab966d6fd161523670fd5a4402eaa6c1aa7c6f2) · [`7a9a4753…b3ed`](https://stellar.expert/explorer/testnet/tx/7a9a4753929cef31d96d99777673500360c1a52fd9d587ef04007a75f611b3ed)
- Detalle técnico de la semana: [docs/progress/event-mode-week-1.md](docs/progress/event-mode-week-1.md)
