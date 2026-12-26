# Changelog

Registro semanal de LOOT durante Instawards (segundo sprint, "modo evento"). La entrada más reciente va primero.

LOOT es un juego de cofres sobre Stellar: alguien guarda un premio en un cofre con un acertijo, y quien lo resuelve desde su teléfono se lleva el premio sin revelar la respuesta. El jugador entra con una passkey (Face ID o huella), sin instalar una billetera ni pagar comisiones.

Los paquetes de npm llevan su propio changelog: [packages/sdk/CHANGELOG.md](packages/sdk/CHANGELOG.md) y [packages/widget/CHANGELOG.md](packages/widget/CHANGELOG.md).

## Semana 2 — 22 al 28 de diciembre de 2026

### Resumen

Esta semana quedó armado el modo evento de punta a punta en testnet: un organizador crea un evento desde un formulario o un archivo CSV, imprime una hoja con un código QR por cofre, y los asistentes cobran escaneando el QR. El servicio que paga las comisiones ahora aguanta varios cobros a la vez. Todo está probado en una red local (un evento de 10 cofres y tres cobros simultáneos); falta la prueba con un teléfono real contra el sitio publicado.

### Agregado

- **Cuentas canal del relayer.** El servicio que paga las comisiones firmaba todo desde una sola cuenta, así que dos cobros al mismo tiempo chocaban por el número de secuencia. Ahora, en testnet, cada cobro en vuelo usa su propia cuenta "canal" (10 por defecto, las crea el kit de arranque). Si todas están ocupadas, el servidor responde "ocupado, reintenta" en vez de compartir una cuenta. Se activa con `RELAYER_CHANNEL_SECRETS`; sin esa variable todo funciona como antes.
- **Creación de eventos en el servidor.** Un organizador con sesión puede crear un evento de hasta 20 cofres y 200 XLM de prueba. Cada evento recibe su propia cuenta de Stellar, fondeada desde una cuenta "pool" (o Friendbot si no hay pool), y los cofres se crean uno por uno desde esa cuenta; si una petición se corta a la mitad, se puede reintentar sin crear el cofre dos veces. Límites que se aplican: 2 eventos abiertos por passkey, 1.000 XLM de salida del pool por día y tope de peticiones por IP.
- **Clave del evento cifrada.** La clave de la cuenta del evento y las sales de los cofres se guardan cifradas (AES-256-GCM) con un secreto aparte, `EVENT_KEY_SECRET`. Las respuestas nunca llegan al servidor: el navegador envía solo la huella de cada respuesta.
- **Datos del evento.** Una vista pública (título, cofres, premios) sin datos sensibles, y una vista solo para el organizador dueño con las sales que van en los códigos QR.
- **Formulario y carga por CSV.** En `/event/new`, el organizador con sesión escribe el título, la fecha de cierre y los cofres (pregunta, respuesta, premio, cupos, pista), o los carga desde un CSV (archivo o texto pegado, con plantilla descargable). El formulario muestra el total contra los topes (20 cofres, 200 XLM) y marca cada error con su línea. Si la creación se corta, la misma página permite retomarla.
- **Hoja de QR para imprimir.** `/event/<código>/qr` muestra una tarjeta por cofre con su QR, la pregunta y el premio, lista para imprimir en dos columnas. Solo la ve el organizador dueño del evento.
- **Página del evento para asistentes.** `/event/<código>` lista los cofres del evento y explica cómo jugar. Cada QR abre la página del cofre que ya existía, donde el asistente responde y cobra con su passkey.
- **Prueba de punta a punta en red local.** Un test crea un evento de 10 cofres con el mismo código que usa el servidor y luego tres asistentes cobran al mismo tiempo desde sus enlaces QR, cada cobro pagado por una cuenta canal distinta. Corre también en CI.

### Cambiado

- La página `/event/new` pasó de "solo iniciar sesión" a crear eventos.
- Un evento cuya fecha de cierre ya pasó deja de contar para el límite de 2 eventos abiertos por passkey.
- `scripts/testnet/README.md` y `app/.env.example` documentan las variables nuevas: `EVENT_KEY_SECRET`, `RELAYER_CHANNEL_SECRETS` y `EVENT_POOL_SECRET`.

### Corregido

- **Check de seguridad "scout" en CI.** Dejó de instalarse porque una dependencia nueva de su herramienta exige una versión de Rust más reciente que la que Scout usa por dentro. Ahora esa instalación interna usa las versiones fijadas por la propia herramienta. El contrato no cambió.

### Progreso vs. semana anterior

| Ítem del plan (semana 2) | Estado |
| --- | --- |
| Creación de eventos desde formulario | Hecho |
| Creación de eventos desde CSV | Hecho |
| Hoja de QR | Hecho |
| Flujo del asistente | Hecho (usa la página de cofre existente) |
| Cuentas canal del relayer | Hecho |
| Evidencia: un teléfono cobra escaneando el QR de un evento de 10 cofres | Pendiente: necesita el despliegue en testnet y un teléfono real |

Medido en red local: crear el evento de 10 cofres tomó 19 segundos; tres cobros simultáneos por cuentas canal distintas tomaron 4 segundos, y cada asistente recibió exactamente el premio (la comisión la pagó la cuenta canal).

### Bloqueos y aprendizajes

- La app todavía no puede apuntar a la red local (tiene fija la red de testnet), así que la prueba local ejercita el código del servidor y el cobro, pero no las pantallas con passkey. Las pantallas se revisaron a mano en un servidor local.
- Para la evidencia con teléfono hay que configurar en el despliegue de testnet `EVENT_KEY_SECRET`, `RELAYER_CHANNEL_SECRETS` y `EVENT_POOL_SECRET`, y fondear esas cuentas.
- Cerrar un evento y recuperar los fondos no existe todavía (semana 3). Hasta entonces los premios no cobrados quedan en los cofres.
- Las respuestas de menos de 6 caracteres siguen bloqueadas, igual que en los cofres normales. Para eventos conviene usar frases.

### Próxima semana

- Resultados en vivo del evento.
- Exportar resultados.
- Cerrar todos los cofres de un evento y recuperar los fondos.
- Prueba de carga (20 cofres, 15 cupos).

### Enlaces

- Especificación: [docs/EVENT-MODE-SPEC.md](docs/EVENT-MODE-SPEC.md)
- Cómo correr la prueba local: [scripts/testnet/README.md](scripts/testnet/README.md)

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
