# CasioController — Plan único de desarrollo

> **Versión de referencia:** v296 · **Actualizado:** 11 nov 2026
> **Este es el ÚNICO plan vigente.** Sustituye y absorbe a `PLAN_v218.md`, `PLAN_PRO_DSP_PARAMETERS.md`, `PLAN_PRO_ACOUSTIC_MIXER.md` y `casio_task.md` (eliminados, ver §8).
> **Revisión vigente:** §9 — hallazgos de la revisión v297 con evidencia y PoC (13 nov 2026). El histórico de auditorías vive en `docs/archive/` y no es una lista de tareas.
> Los documentos de auditoría (`AUDITORIA_*.md`, `MIXER_AUDIT.md`, `AUDIT_*.md`, `RESUMEN_SESION_*.md`) se conservan como **histórico**, no como plan: contienen hallazgos ya cerrados y no deben usarse como lista de tareas.

---

## Salvavidas: versión de referencia v325

> **v325 suena muy bien según el usuario (15 nov 2026).** Puede tener errores, pero se guarda como **referencia** y como **salvavidas** para cuando haya que resolver algo al instante tocando en vivo.

- **Commit:** `f284748` · **etiqueta Git:** `salvavidas-v325` (subida a GitHub). No se mueve ni se borra.
- **Qué incluye (todo hasta ese commit):** sin CC72 (el sustain del Casio ya no se corta al cambiar ambiente/perfil), volumen de U2 en 100, octava −1 por defecto con rango real ±24, reenvío de OCTAVE/TRANSPOSE tras cada Program Change (U2/L), perfiles por familia (bajos sin chorus, percusivos sin chorus, límites estrechos), 8 tonos reasignados, M3 y M7.
- **Qué NO incluye (lo posterior):** v326 botón *Pitch check*; v327 piano eléctrico con chorus hasta 12; v328 **BYPASS EQ = sonido propio del Casio** (no manda CC de perfil y reenvía los tonos) y el resto de la documentación de §1.15.

**Cómo usarla en una emergencia** (de más rápido a más completo):

0. **Publicada en Pages (copia de respaldo, no toca la app actual):** `https://jcgit-coding.github.io/casio-ct-s500-controller/salvavidas-v325/` — el título dice *SALVAVIDAS v325*. Vive en la carpeta `salvavidas-v325/` del repo (solo los archivos de la app, 843 KB) y comparte con la app principal la biblioteca, los eventos y el soundfont de la raíz (`../library/`, `../trainer/`, `../soundfont.sf2`). **Ojo:** ambas páginas comparten el mismo `localStorage` (mismo sitio), así que el estado guardado (octava, perfiles, BYPASS) es común; si dejaste BYPASS EQ activado en la versión nueva, la copia v325 arrancará con el BYPASS antiguo. Es una copia congelada: no se actualiza con los commits nuevos.
1. **Sin Git:** descargar `https://github.com/jcgit-coding/casio-ct-s500-controller/archive/refs/tags/salvavidas-v325.zip`, descomprimir y abrir `index.html` con `open-app.bat` (o servir la carpeta con cualquier servidor local: Web MIDI exige `localhost` o HTTPS, no `file://`).
2. **Con Git, sin tocar `main`:** `git worktree add ../CasioController-v325 salvavidas-v325` y abrir esa carpeta. Así `main` sigue intacto.
3. **Volver `main` a v325** (solo si hay que cortar por lo sano): `git revert` de los commits posteriores (`git log --oneline f284748..HEAD`), nunca `reset --hard` ni `push --force`.

**Para comparar:** `git diff salvavidas-v325 main -- eq.js app.js pitch.js` muestra exactamente qué cambió desde que sonaba bien. Si algo suena peor después, empezar por esas diferencias.

Si más adelante otra versión suena mejor, se añade una etiqueta nueva (`salvavidas-vNNN`) en vez de mover esta.

## 0. Reglas del proyecto

1. **Nada se da por hecho sin verificación.** Un cambio se cierra cuando se ve el mensaje MIDI real (o el comportamiento en el CT-S500), no cuando "debería" funcionar. Los últimos tres falsos positivos (`globalOctave`, octava por pista, transpose) salieron exactamente de cambiar el *default* del código y no el **estado persistido**.
2. **Un solo dueño por responsabilidad.** Pitch en un módulo, sustain en otro, EQ en `eq.js`. Si dos sitios envían lo mismo con timers distintos, es un bug esperando a ocurrir.
3. **Persistencia versionada.** Todo snapshot en `localStorage` lleva versión y migración explícita. Nunca se restaura un valor sin validarlo.
4. **Si no está verificado contra el CT-S500 o el MIDI Implementation oficial, se marca como no verificado** en la UI o en este plan. No se presenta como hardware real.
5. **Cada cambio:** `node --check` de los JS tocados + prueba en navegador con `midiOutput` falso + bump de versión en `index.html` + commit descriptivo.
6. **Hardware del usuario: CT-S500 con firmware 1.06 (la última).** No asumir 1.05. El MIDI Implementation oficial que aplica es *CT-S500 (Firmware 1.06 o superior)*; las funciones "FW 1.06+" (p. ej. Registration Memories) están disponibles.

### Cómo se verifica sin el teclado conectado

En la consola del navegador, sustituyendo la salida MIDI por un espía:

```js
const cap = [];
midiOutput = { send: m => cap.push(m), open: () => Promise.resolve() };
// …ejecutar la acción…
cap.filter(m => (m[0] & 0xF0) === 0xB0 && m[1] === 6); // Data Entry por canal
```

Con eso se comprueba qué se envió de verdad, en qué canal y con qué valor. Es la base del `SELFTEST` propuesto en §1.3.

---

## 1. PITCH — OCTAVE + TRANSPOSE global (prioridad 1)

> **Estado: implementado en v297** (`pitch.js`, controles en el header, atajos, `SELFTEST` y diagnóstico) y **verificado en navegador** (8/8 escenarios, mismos valores en los 3 canales en connect/tono/perfil/CC121/preset/estado legacy). Pendiente: confirmación en el CT-S500 con hardware real (§6).

**Decisión tomada:** OCTAVE y TRANSPOSE son **globales para U1, U2 y L**. La octava por pista no vuelve. Se quedan en el Mixer porque son un control de ejecución que se usa en vivo.

**Por qué RPN y no notas:** el teclado físico se toca a sí mismo; la app no puede transponer sus notas. La única palanca es `RPN 0x0002` (Coarse Tuning) por canal: `valor = 64 + octave*12 + transpose`.

### 1.1 Módulo `pitch.js` — estado deseado + reconciliación ✅ v297

Problema actual: el envío está repartido en ~10 llamadas a `sendCoarseTuning` y 3 temporizadores distintos (80 ms en `changeTone`, 150 y 400 ms en `scheduleProfile`), más llamadas sueltas desde los resets. Ningún sitio sabe si otro ya envió.

Diseño:

```
Pitch.setOctave(n) / Pitch.setTranspose(n)
        ↓  (debounce 40 ms, un solo envío aunque lleguen ráfagas)
Pitch.apply(reason) → RPN 0:2 a U1/U2/L, espaciado ~10 ms entre canales
        ↓
Pitch.status() → { octave, transpose, lastSentAt, lastValue, channels }
```

- **API pública:** `Pitch.get()`, `Pitch.setOctave(n)`, `Pitch.setTranspose(n)`, `Pitch.apply(reason)`, `Pitch.status()`, y compatibilidad con `window.sendCoarseTuning(part)`.
- **Contador de generación:** si llega un cambio nuevo mientras se está enviando, se descarta el envío viejo (nunca dos valores distintos para el mismo canal).
- **Disparadores de re-afirmación** (todos en un solo sitio): conectar/resync, Program Change (de la app o del teclado), `CC121`/`CC120` entrantes, carga de preset/estado, `visibilitychange`/`focus`, y botón manual.
- **Sustituye:** los `setTimeout` de `changeTone` (80 ms) y `scheduleProfile` (150/400 ms) pasan a ser responsabilidad del módulo, con los mismos retardos pero centralizados.
- **Orden de carga:** `pitch.js` entre `presets.js` y `app.js`.

### 1.2 Controles en el header (velocidad de uso) ✅ v297

- Mover los dos grupos `TRANSPOSE` / `OCTAVE` del `sub-header` del Mixer al **header fijo**, visibles desde LIBRARY, ARRANGER, TRAINER y HARMONY. **Mantener los IDs** (`gTrnVal`, `gOctVal`, `gTrnPlus`, …) para no tocar `loadPreset`/`loadAppState`.
- Atajos: `Alt+↑/↓` = transpose ±1; `Shift+Alt+↑/↓` = octava ±1. Mantener pulsado para repetir.
- Objetivos táctiles ≥ 44 px.
- Mostrar semitono + tonalidad resultante cuando haya tonalidad de referencia: `+2 (D)`. Si no la hay, solo `+2` (no inventar la tonalidad).

### 1.3 Diagnóstico y autotest (antídoto contra falsos positivos) ✅ v297

- Panel de debug (el que ya existe): línea `PITCH · UI: Oct 0 Trn +2 → enviado 76 (ch 0,1,2) · hace 0.4 s` y `Último reset detectado: PC ch2 → re-afirmado`.
- Botón `SELFTEST`: stubea `midiOutput` y corre la matriz de escenarios, mostrando ✅/❌ por caso. Escenarios:
  1. Arranque con estado legacy `v241 / octave -1` → todo neutro (64).
  2. Conectar (`pushAllToKeyboard`).
  3. Cambio de tono desde la app.
  4. Program Change desde el teclado.
  5. Carga de preset con transpose/octave a 0.
  6. Botones Reset.
  7. `CC121` entrante → re-afirmación.
  8. Octave +3 y transpose +12 (valores extremos).

### 1.4 Límites y bordes

- Rango: transpose −12..+12, octave −3..+3 → RPN 16..112.
- Validar el estado persistido: `NaN`, `null`, strings, valores fuera de rango → 0 (no solo el −1 legacy).
- Probar en hardware si el CT-S500 recorta el rango extremo (±48 semitonos).

**Criterios de aceptación:** los 8 escenarios del `SELFTEST` en verde; ningún envío con valor ≠ 64 cuando octave=0 y transpose=0; U1/U2/L siempre con el mismo valor.

### 1.5 Estilo visual del control PITCH (reportado 13 nov) ✅ v298

- **Problema:** la primera versión usaba colores literales (`rgba(59,130,246,…)`, `#93c5fd`). En tema claro se ve como una caja azul pálida que no encaja con el Mixer, cuyo lenguaje es acento cian (`--accent`) sobre superficies `--card-bg` / `--panel-bg`.
- **Regla del proyecto:** un componente nuevo no lleva colores literales. Usar `--accent`, `--card-bg`, `--panel-bg`, `--border-light`, `--text-muted`, `--input-bg`, `--surface-hover`.
- **Criterio:** revisar en tema oscuro **y** claro; la barra debe leerse como una tarjeta más del Mixer.
- **Estado:** CSS migrado a variables. Verificar en ambos temas al probar con el teclado.

### 1.6 Al transponer, el timbre se degrada (reportado 13 nov)

- **Síntoma:** al cambiar OCTAVE —y probablemente TRANSPOSE— los sonidos suenan "horribles".
- **Causa probable:** `RPN Coarse Tuning` no cambia de muestra: **re-muestrea** el tono completo. ±12 semitonos desplaza los formantes (efecto *chipmunk* hacia arriba, embarrado hacia abajo). Si además hay un perfil de EQ activo calibrado en el registro original, el resultado empeora.
- **Prueba que lo confirma:** comparar (a) RPN +12 sobre una tecla vs (b) tocar esa misma nota 12 semitonos más arriba en el teclado. Si (b) suena natural y (a) no, es re-muestreo.
- **Opciones a evaluar:**
  1. Limitar el rango por defecto (±1 octava / ±5 semitonos) y avisar fuera de ahí.
  2. "EQ neutro al transponer": no apilar perfil + transposición.
  3. Comprobar si los botones OCTAVE/TRANSPOSE del propio Casio cambian de muestra (no es detectable por MIDI estándar).
  4. SysEx GM2 Master Coarse Tuning **no** evita el re-muestreo: misma limitación.
- **Decisión pendiente:** ¿priorizamos calidad de timbre (transponer en el hardware) o comodidad (transponer desde la app)?

### 1.7 El Casio NO tiene mensaje MIDI para su Transpose/Octave (verificado 14 nov)

- **Fuente:** *CT-S500/CT-S1000V MIDI Implementation* oficial de Casio (firmware 1.06+). Líneas del texto extraído: Note On/Off (357, 370), RPN (709-750), SysEx universal (923-1015), SysEx Casio §13.3 (1049-1280).
- **Transpose y Octave Shift:** solo aparecen como efecto de **salida** (el teclado transmite otro número de nota). No hay mensaje de **entrada** que los active.
- **§14.15 "Octave Shift"** (ID 12H) es del *vocalist* de la CT-S1000V; no existe en el CT-S500.
- **Lo único aceptado para afinar:** Channel Coarse Tune (RPN 0:2, MSB 28H-58H) y Master Coarse Tuning (`F0 7F 7F 04 04 ll mm F7`). Ambos afinan el generador y se ignoran en tonos Drum.
- **Consecuencia:** no se puede "activar el Transpose del Casio" por MIDI. §1.6 sigue abierta: que RPN **re-muestree** es hipótesis, no está confirmado; la prueba A/B lo decide.
- **Nota:** no hay emulador oficial del CT-S500. Para pruebas sin teclado: puerto virtual (loopMIDI) + sintetizador GM + monitor de bytes; el timbre real solo se valida en hardware.

### 1.8 Conexión Bluetooth (WU-BT10) sin romper el cable ✅ v299

- **Antes:** el puerto se elegía por nombre; con cable y BT a la vez ambos puntuaban 5 y ganaba el primero de la lista (no determinista). Cada `statechange` (los puertos BLE parpadean) reenviaba el estado completo a las 3 partes (R2).
- **Ahora:** transporte BT/cable por nombre; **Auto = cable primero**, Bluetooth como alternativa; selector manual (Auto / Solo cable / Solo Bluetooth) persistido en `casioMidiTransport`; la entrada sigue al transporte de la salida; el estado completo solo se reenvía si **cambió el puerto** o se pulsa Reconnect.
- **Con solo cable conectado el comportamiento es el mismo que antes.**
- **Windows (14 nov, verificado):** el WU-BT10 **solo empareja como audio** (`WU-BT10 AUDIO`); no se crea ningún puerto MIDI. Foro Casio 2021-2023: nadie logró BLE MIDI en Windows; el controlador de Korg no lo reconoce; según soporte (de segunda mano) el MIDI Bluetooth es solo Android/iOS con Chordana. **No hay ruta documentada.** Alternativas: cable USB (funciona), adaptador BLE MIDI estándar por USB (no probado con el CT-S500), o puente rtpMIDI por Wi-Fi. El selector de §1.8 se queda por si Windows llega a exponer un puerto.
- **Pendiente en hardware:** nombre real del puerto BT (si no contiene WU-BT/BLE/BLUETOOTH se tratará como cable), latencia, y si las ráfagas de CC necesitan más espaciado por BLE.
- **Pendiente (decidido 14 nov, no empezar sin orden):** probar **Web Bluetooth** como vía alternativa a Web MIDI, en PC y en Android. Paso 1: página de diagnóstico (~40 líneas) que pida el WU-BT10 y compruebe si expone el servicio BLE MIDI estándar `03B80E5A-EDE8-4B33-A751-6CE34EC4C700` y su característica. Si lo expone → implementar conexión directa (paquetes BLE MIDI con timestamp). Si no (hay un reporte de foro de que no cumple el estándar) → cerrar el tema y quedarse con cable USB. En Android, Chrome ya no lista el WU-BT10 por Web MIDI; Casio solo lo documenta con Chordana / Music Space.
- **Cierra parcialmente R2 / L11** (el reenvío por reconexión); queda leer `_lastMidiOutputId` también al cargar.

### 1.9 Sustain fuera de la app ✅ v300 (pedido 14 nov)

- **Decisión:** el sustain lo maneja el usuario directamente (pedal / panel del Casio). La app ya no tiene control de sustain.
- **Quitado:** botón SUSTAIN por pista (Mixer), `tuning[part].sus`, `susRelease`/`CAT_SUS_RELEASE`, el envío de CC72 "largo", y su persistencia (`tuning` ya no se guarda en presets ni en `casioAppState`; los estados viejos con `tuning.sus` se ignoran sin error).
- **Se mantiene:** CC72 solo al neutro por categoría (`releaseNeutral`), y la re-afirmación del **pedal físico** (CC64 recibido del Casio) tras ráfagas de CC, para que un reset de controladores no suelte un sustain sostenido. Esto no es sustain de la app.
- **Se mantienen en el EQ:** SOSTENUTO (CC66) y SOFT (CC67). Se quitaron por error y se restauraron: el usuario solo tiene pedal de sustain (CC64), así que los botones de la app son su única forma de usar esos dos pedales.
- **Verificado en navegador:** 0 botones `sus-*`, sin texto SUSTAIN, `tuning` y `susRelease` ya no existen, estado legacy con `sus:true` carga sin errores, fader CUTOFF envía solo `74:70` y el perfil envía CC72=64 (neutro).

### 1.10 Tonos + ambientes: reglas de realismo ✅ v301 (prioridad máxima, pedido 14 nov)

- **Diagnóstico medido** (comparando el código v300 con el spec): cuerdas, pads y voces llevaban **delay 10-20**, **chorus 16-30**, y en Hall **reverb 70-72** (+30 sobre la base). Los CC71/73/74/76/77/78 son **relativos** (64 = diseño del tono), así que cada desviación se sumaba a lo que Casio ya había afinado (piano con cutoff +8, harpsi +16, bell +24, flauta +18...). Además el ambiente movía ataque y cutoff, no solo la sala.
- **Qué cambió** (`eq.js`): cada rol pertenece a una familia con **límites duros** (`CLASS_LIMITS`); el ambiente ya no toca filtro, ataque, vibrato ni delay.

| Familia | Roles (ej.) | Cutoff / Res. / Ataque / Vibrato (±) | Reverb | Chorus | Delay |
|---|---|---|---|---|---|
| natural | piano, ep, guitarra acústica, bajo, mallet | 4 / 2 / 6 / 4 | 8-34 | 0-6 | **0** |
| sustained | cuerdas, metales, vientos, voz, synth_brass | 6 / 2 / 10 / 6 | 14-40 | 0-4 | **0** |
| organ | organ | 6 / 2 / 6 / 12 | 14-40 | 0-24 | **0** |
| pad | pad_*, synth_pad, synth_strings | 12 / 6 / 14 / 8 | 20-52 | 0-14 | **0** |
| synth | bajos sint., guitarras eléctricas, edm, sfx | 12 / 6 / 12 / 6 | 8-32 | 0-20 | 0-8 |
| lead | lead, pluck, arp | 12 / 6 / 12 / 6 | 10-34 | 0-20 | 0-12 |

- **Ambientes (solo sala):** Studio = base; Live = reverb ×0,7; Hall = reverb +14 (techo de la familia +12); Jazz = reverb +4 y chorus ×0,5.
- **Resultado medido:** strings_ens Hall reverb 70 → 52, delay 12 → 0, chorus 16 → 4; pad_strings Hall 70 → 54, delay 16 → 0; synth_pad Hall 72 → 62, delay 20 → 0. Los 60 roles × 4 ambientes cumplen los límites (0 violaciones) y los 764 tonos resuelven a un rol válido.
- **BYPASS EQ** (Mixer → Acoustic Profile): manda todos los CC relativos a 64 y los sends a los valores GM (reverb 40, chorus 0, delay 0), ignorando perfiles y overrides, para comparar el mismo tono con y sin perfil.
- **CC72** (release): el "neutro" por categoría llegaba a +18 (pads 82). Ahora tope **+6**; BYPASS manda 64.
- **Verificado:** CC capturados en el navegador con STRING ENSEMBLE (Studio, Hall, bypass on/off).
- **Pendiente revisar JC (requiere oído, no se puede verificar sin el teclado):**
  1. Los límites de `CLASS_LIMITS` y los deltas de ambiente (Hall +14, Live ×0,7, Jazz +4): ¿Hall se nota lo bastante? ¿Pads en Hall (62) siguen "lavados"?
  2. El tope +6 de CC72 en cuerdas/pads/metales: comparar con BYPASS (64).
  3. El neutro real de CC71 (resonancia): el spec no tiene tabla; se asume 64.
  4. Defaults de BYPASS: 91=40/93=0/94=0 son los GM; el default real de cada tono del Casio no se puede leer por MIDI.
  5. Los overrides del usuario (`toneEQ`, al mover un fader) **no** se limitan a propósito.
  6. **Cambio real de ambiente** (tipo de reverb y de delay) solo es posible por SysEx: Reverb Type `F0 7F 7F 04 05 01 01 01 01 01 00 vv F7` (§13.1.4) y Casio §13.3.1 / §13.3.3; requiere `sysex: true` (§3 S3). Hoy el "ambiente" solo cambia el nivel de envío.

---

### 1.11 Rango real de OCTAVE + TRANSPOSE (v313)

- **Hallazgo:** el MIDI Implementation §7.23.3 dice que Coarse Tune acepta **28H a 58H (40 a 88)**, o sea 64 ± 24 semitonos. `pitch.js` permitía octava ±3 y transpose ±12 (hasta ±48) y enviaba valores fuera de rango (28 o 100) que el teclado no acepta.
- **Ahora:** octava −2…+2, transpose −12…+12, y **octava×12 + transpose limitado a ±24**: si lo que cambias lo pasaría, se recorta ese valor y la pantalla muestra lo que realmente se envía.
- **Verificado en navegador (MIDI simulado):** cada botón, Reset, atajos Alt+↑/↓ y Shift+Alt+↑/↓, reenvío a los 3 canales tras CC121, Program Change del Casio, cambio de tono desde la app, carga de preset, recarga de la página con estado guardado y reconexión. **No verificado en el teclado real.**
- **Pendiente revisar JC:** confirmar en el CT-S500 que ±2 octavas y ±12 semitonos suenan como muestra la pantalla.
- **v316, octava por defecto = −1** (`PITCH_DEFAULT_OCTAVE`, RPN 52): decisión del usuario. El botón Reset de OCTAVE vuelve a −1. Con −1 cualquier transpose −12…+12 cabe en el rango ±24 (con −2 el transpose negativo queda bloqueado). El estado guardado se migra una vez a −1 (versión 316). Los presets restauran el valor con que se guardaron. `Pitch.setBoth(oct, trn)` restaura ambos a la vez para que el valor actual de uno no recorte al otro. Verificado en navegador: 125 combinaciones octava×transpose sin anomalías; **no verificado en el teclado**. Pendiente revisar JC: confirmar que −1 suena a la altura que esperas.

### 1.12 CC72 pisaba el sustain del Casio (v319)

- **Causa (MIDI Implementation §7.13, Release Time CC72):** "It will be changed when sustain is used". El sustain propio del Casio se implementa cambiando su CC72. La app mandaba CC72 en cada perfil, ambiente, reconexión y cambio de tono, y pisaba ese valor: el sustain "se cortaba".
- **Evidencia en el SUSTAIN TEST del usuario:** cortó *Profile, 3 parts* (manda CC72); no cortaron *1 CC* ni *EQ burst U1* (no mandan CC72). La variabilidad (a veces cortaba, a veces no) depende de si el valor enviado coincidía con el release que el Casio tenía en ese momento.
- **Arreglo:** `sendCC` ya **no envía CC72 al teclado** (solo lo refleja al PC Synth). Verificado con MIDI simulado: 0 mensajes CC72 en perfil, reconexión y cambio de tono. **Pendiente revisar JC:** confirmar en el teclado que Profile, 3 parts y el cambio de ambiente ya no cortan el sustain.
- **v320, limpieza:** el reset del EQ ya no tocaba el release desde hace tiempo, pero quedaban dos envíos de CC72 (el "neutro por categoría" en cada perfil y en la reconexión). Se eliminaron junto con `releaseNeutral`, `CAT_RELEASE_NEUTRAL` y `RELEASE_MAX_DEV`. Verificado con MIDI simulado: 0 CC72 en perfil, cambio de ambiente y reenvío completo. El pendiente "CC72 tope +6 vs BYPASS" de §10 queda **obsoleto**: el release lo define el propio Casio.

### 1.13 Perfiles tono+ambiente v324 (más realistas)

Los CC71/73/74/76/77/78 son **relativos** al diseño de cada tono; cada desviación se suma a lo que Casio ya afinó. Por eso las familias acústicas quedan casi en neutro y solo pads/synths se mueven mucho. Nada de esto se oyó en el teclado: **Pendiente revisar JC** (comparar con BYPASS EQ).

| Familia | Cutoff / Res. / Attack / Vibrato (± desde 64) | Reverb | Chorus | Delay | Hall |
|---|---|---|---|---|---|
| natural (piano, EP, guitarras acústicas…) | 3 / 2 / 3 / 2 | 8–34 | 0–6 | 0 | ×1 |
| **plucked** (marimba, campanas, arpa, pizz, clav…) | 3 / 2 / 3 / 2 | 8–32 | **0–2** | 0 | ×1 |
| **bass** (bajos, también sintéticos) | 3 / 2 / 4 / 2 | **4–10** | **0** | 0 | **×0,3** |
| sustained (cuerdas, metales, vientos, voz) | 5 / 2 / 6 / 4 | 14–40 | 0–4 | 0 | ×1 |
| organ | 4 / 2 / 4 / 4 | 14–40 | 0–16 | 0 | ×0,8 |
| pad | 10 / 5 / 10 / 6 | 20–50 | 0–14 | 0 | ×0,8 |
| synth | 10 / 5 / 10 / 4 | 8–30 | 0–18 | 0–8 | ×0,8 |
| lead | 10 / 5 / 10 / 4 | 10–32 | 0–16 | 0–12 | ×0,8 |

- **Por qué:** reverb y chorus en un bajo ensucian el grave; chorus en sonidos percusivos borra el ataque; un attack lento (+14) en cuerdas hace que las notas respondan tarde en vivo; el vibrato de órgano a +12 suena artificial.
- **Ambientes (solo sala):** Live reverb ×0,7 (bajo ×0,5), Hall +14 con techo +12 (× el factor de la familia, bajo ×0,3), Jazz +4 y chorus ×0,5. Nunca tocan filtro, attack, vibrato ni delay.
- **Verificado:** 60 roles × 4 ambientes sin ninguna violación de límites; todos los roles pertenecen a una familia. Ejemplo bajo en Hall: reverb 24 → 14, chorus 6–14 → 0.

### 1.14 M3 y M7 (v323/v324)

- **M3:** los overrides guardados antes de v303 eran copias completas del perfil (congelaban valores viejos y se saltaban las guardas). Se eliminan **una sola vez**; la copia anterior queda en `localStorage casioToneEQ_backup_<hora>`. Los overrides por diferencia (lo que de verdad moviste) se conservan.
- **M7:** los widgets del EQ se buscan una vez por CC (`eqDom`) en vez de ~40 `querySelectorAll` por cambio de perfil.
- **v325, U2 y L sin octava (hipótesis, no verificada en el teclado):** al conectar, la app mandaba los 3 Program Change en el mismo milisegundo y el primer OCTAVE llegaba 46–67 ms después (el segundo a los 200 ms). El Casio resetea el Coarse Tune de cada parte cuando termina de cargar su tono; U1 (primero) lo conserva y U2/L, que cargan después, pueden perderlo. Ahora, tras cualquier Program Change (app, teclado o conexión), `Pitch.afterProgramChange` reenvía a los 3 canales a +60, +300, +700, +1300 y +2200 ms (mismo valor, idempotente). Medido con MIDI simulado: 7 envíos por canal entre +109 y +2424 ms, todos con el mismo valor. **Pendiente revisar JC:** si U2/L siguen distintos, probar si pasa también sin cambiar tonos (apunta a canales de recepción o a partes inactivas).
- **v325, auditoría de tonos:** los 764 tonos tienen rol propio (ninguno cae al respaldo por categoría) y todos los roles existen. Corregidos 8 mal asignados: *Bass/Piano* a piano; *Bass+Lead*, *Synth-Bass+Lead*, *GM Bass+Lead*, *EDM Bass* y *EDM Kick & Bass* a bass_synth (sin chorus ni delay, reverb baja); *VZ Harp* a harp; *GM Tinkle Bell* a bell.
- **Pitch (revisión de código):** un Program Change del Casio con un tono que la app no reconocía no reenviaba OCTAVE/TRANSPOSE; ahora se reenvía siempre, y también cuando el Casio manda su RPN al recuperar un Registration (con anti-bucle de 600 ms). Los canales de recepción por defecto del manual (§1.3.2) son Upper1=1, Upper2=2, Lower=3: **si cambiaste esos canales en el menú del Casio, pitch y EQ irían a las partes equivocadas**.

### 1.15 Hallazgos de la Guía del usuario (ES, `PIANO/CTS500_usersguide_ES.pdf`) y del MIDI Implementation (v328)

Fuentes: la guía en español y el MIDI Implementation 1.06 (ver rutas en la memoria del proyecto). Búsquedas web (foros, Sound On Sound, artículos de teclado de alabanza) solo dieron principios generales, **ningún valor numérico fiable**; los PDFs de soporte de Casio dan 404.

| Hallazgo | Fuente | Consecuencia |
|---|---|---|
| El botón **SUS** del Casio no es un pedal: alarga el tiempo de caída de las notas por parte (U1/U2/L), rango 0–9; con 0 el indicador desaparece. Eso es el **Release (CC72)**. | Guía ES-48/49; MIDI §7.13 | Confirma el diagnóstico del sustain (v319). |
| Al **cambiar el tono de una parte** el Casio restaura a los valores **recomendados del tono**: cutoff, resonancia, attack, **release**, tiempo de portamento, rango de modulación, vibrato (velocidad/profundidad/retardo) y envíos de reverb, chorus y delay. | Guía ES-63 | El corte del SUS **al cambiar de tono** es comportamiento del Casio, no evitable desde la app. También explica por qué el perfil se reenvía tras cada Program Change. |
| El **desplazamiento de octava de cada parte** (UPPER1/2/LOWER, −3…+3) vuelve al valor **recomendado del tono** al cambiar el tono de esa parte. | Guía ES-88 | Nuestro OCTAVE (RPN) se **suma** al octava propia de cada tono: tonos distintos pueden sonar a octavas distintas aunque el RPN sea igual. El botón *Pitch check* solo es comparable con el mismo tono en las 3 partes. |
| Los CC71/73/74/76/77/78 son el efecto de las **perillas** alrededor del valor recomendado; los envíos CC91/93/94 son absolutos y **sustituyen** los envíos recomendados del tono. | Guía ES-58/63; MIDI 7.12–7.22 | **BYPASS EQ** ya no manda 64/40/0/0 inventados: no manda ningún CC de perfil y reenvía los tonos para volver a los valores recomendados (v328). |
| Tipos de efecto del sistema: reverb *Off, Tone, Room 1–5, Large Room 1–2, Hall 1–6, Stadium 1–3, Plate 1–2, Delay, Pan Delay, Long Delay 1–2, Church, Cathedral*; chorus *Tone, Chorus 1–4, Feedback, Deep, Flanger 1–4, Short Delay 1–2*; delay *Tone, Short 1–2, Echo, Tempo Sync, Ambiance, Middle, Long, Pan…*. Elegir un tipo distinto de *Tone* **aumenta el envío** de la parte. | Guía ES-65…71; MIDI 14.9–14.11 | Base real para el ambiente (ver diseño abajo). |
| Canal MIDI **OUT** de Upper1/Upper2/Lower configurable; la recepción usa los canales 1/2/3 del MIDI Implementation. | Guía ES-233; MIDI §1.3.2 | Los canales de recepción no se cambian desde el menú, así que mi duda sobre canales de U2/L queda descartada. |
| **Salida mono:** las tomas LINE OUT son *R* y *L/MONO*; para mono se usa solo la toma L/MONO. | Guía ES-235 | No hay CC para esto: es cableado. |
| Bluetooth y cable: con el adaptador inalámbrico no se debe usar USB TO HOST, y con cable USB no se debe usar USB TO DEVICE. | Guía ES-229/230 | Explica por qué no se puede usar la tablet por cable y el PC por Bluetooth a la vez. |

**Diseño pendiente (no implementado, sin SysEx todavía): ambiente = tipo de reverb del Casio.** En vez de solo cambiar la cantidad de envío, cada ambiente elegiría el tipo de sala del propio Casio con el SysEx de Casio §13.3.1 (`F0 44 7E 7F 7F 04 00 00 00 cc tt F7`, cc = canal 0–4, tt = valor de 14.9) y dejaría los envíos de cada tono en su valor recomendado. Propuesta por revisar: *Studio* = Room 2 (`01`), *Live* = Plate 1 (`05`), *Hall* = Hall 3 (`17`), *Jazz* = Room 4 (`10`); iglesias grandes: Church (`16`) o Cathedral (`1E`). Requiere `sysex: true` (permiso de Chrome) y escucharlo en el teclado; **hay que confirmar si afecta a las partes del teclado** (el MIDI Implementation dice que depende del ajuste "MIDI IN 1-5 Ch port" A/C, que no aparece en la guía en español). Los tipos de chorus (`F0 44 7E 7F 7F 04 01 00 00 cc tt F7`, Tone=`10`) y delay (`…04 02 00 00…`) siguen el mismo formato.

## 2. Mixer / EQ (prioridad 2)

### 2.0 ⭐ PRIORITARIO: mezcla de capas U1 / U2 / L (consulta del 6 dic)

Síntoma: a veces U1, U2 y L «se pelean» en vez de superponerse y complementarse. Causa probable: cada parte se moldea por separado (`applySmartProfile`, `shapeProfile`), sin mirar las otras. **Orden de JC (6 dic):** «primero las jerarquías, luego seguimos probando con las otras cosas». C1 está hecha; **C2 a C6 no se han empezado** y se revisan con JC una por una:

| # | Propuesta | Detalle |
|---|---|---|
| C1 | ✅ **Jerarquía de volumen** (v330–v334, corregida en v367) | Antes CC7 = 100 en las tres. El 100 de U2 (v322) fue para igualar, no una decisión sobre la mezcla (JC, 6 dic). Ver estado abajo; **falta oírla**. |
| C2 | **Reparto de registro** | Pad/strings en otra octava que el piano; L en graves y medios, sin subir al registro de U1. |
| C3 | **Ataque distinto** | U1 percusivo + pad de ataque lento (CC73), para que no se emborronen. |
| C4 | **Reverb/chorus por combinación** | Pad/strings llegan a reverb 50 y se acumulan con U1. Reverb alto en una sola capa o corto en las de apoyo. |
| C5 | **Cortar graves/agudos** | Bajar cutoff (CC74) del pad; que L no tape los graves de U1. |
| C6 | **Perfil de mezcla por combinación** | Según la categoría de cada capa, ajustar CC7, reverb y corte de las secundarias; el override manual (`toneEQ`) va encima. |

**Estado C1 (v367, 22 dic).** Código en `eq.js` (`mixVolume`, `partMixPenalty`, `applyMixHierarchy`).
- **Regla:** pad −22, conjunto sostenido −12, voz principal 0; se normaliza para que la parte más fuerte quede siempre en 100. Los 764 tonos: 595 principales, 98 de apoyo, 71 pads. Lista en `docs/JERARQUIA_TONOS.md` (se regenera con `node tools/build-tone-hierarchy.js`). Los valores 22 y 12 son un punto de partida elegido sin oírlos: `MIX_PENALTY`.
- **Volumen a mano** (fader VOLUME del EQ, slider de VIRTUAL con EXT MIDI en ON, o CC7 que llegue del teclado): se respeta hasta que cambie el tono de esa misma parte o se pulse Reset EQ. No sobrevive a recargar la página ni a cargar un preset: ambos parten de la jerarquía de sus tonos. Los presets no guardan volumen.
- **BYPASS EQ:** las tres en 100 (salvo volumen puesto a mano).
- **Corregido en v367** (la auditoría del 22 dic encontró que v334 no cumplía lo que decía): BYPASS dejaba los volúmenes bajados; cambiar el ambiente borraba el volumen a mano; cargar un preset no aplicaba la jerarquía; el arranque heredaba el volumen de los tonos anteriores (ADV PIANO PAD en 78); el fader del EQ no actualizaba el slider de VIRTUAL.
- **Verificado:** `tools/mix-volume-selftest.js` 9/9 en navegador con MIDI simulado (antes del arreglo, 3/9), más arranque, slider de VIRTUAL, CC7 entrante y Reset EQ. **No verificado:** en el CT-S500.

**Pendiente de C1:**
- [ ] JC: oírla en el teclado con Piano + Pad + String (y su combinación habitual). Para comparar: BYPASS EQ quita también el resto del perfil; para aislar solo el volumen, subir el fader VOLUME de la capa a 100. Si el pad queda flojo, bajar `MIX_PENALTY.pad`.
- [ ] JC decide (se le preguntó dos veces; respondió «no sé, revisa a detalle»): ¿órgano de tubos (PIPE ORGAN 1–3, CHAPEL ORGAN, GM PIPE ORGAN) y acordeón (ACCORDION*, BANDONEON) siguen en 88 o suben a 100?
- [ ] DSP MODULATED SYNTH 1–3 quedan en 100: su rol interno es `piano_pad` pero su categoría es SYNTH-LEAD. Decidir de oído.
- [ ] Incoherencia menor: REED ORGAN está en 100 y GM REED ORGAN en 88; ORGEL en 88. Resolver junto con la decisión del órgano.
- [ ] Límite conocido: la app calcula siempre con los tres tonos elegidos y no sabe si una capa está apagada en el teclado. Un pad que suene solo mientras otra parte apagada tiene un piano queda en 78. Se corrige a mano con el fader VOLUME.

**Siguiente paso:** con C1 oída, seguir con C2 (registro), C3 (ataque), C4 (reverb/chorus) y C5 (corte). C6 es automatizar las que JC apruebe. Pregunta abierta a JC: ¿qué combinación suena peor (ej. Piano + Pad + String)? Base de comparación: `salvavidas-v325`.

| ID | Tema | Evidencia / detalle |
|---|---|---|
| M1 | ✅ **CC77 `def` 0 → 64** (v301) | El fader nacía en −64 (vibrato depth negativo máximo). Corregido, y `loadAppState` migra a 64 los `eqState[*][77] === 0` guardados. |
| M2 | **Recalibrar ROLES con `globalOctave = 0`** | Los ROLES se oyeron con la octava vieja (−1). Revisar cutoff/attack/reverb por rol. Prompt de trabajo en el anexo A. |
| M3 | **Override permanente del tono** (`MED-07`) | `saveToneEQForPart` copia el perfil completo: mover un fader congela los ~18 CC de ese tono y las mejoras futuras de la matriz ya no le llegan. **Medido en v297:** mover solo CUTOFF guardó 11 CCs. Guardar solo el **diff** contra el perfil base.  **✅ v303: `saveToneEQForPart` guarda solo el diff contra el perfil base (medido: mover CUTOFF guarda `{74:73}` en vez de 11 CC); un override es un diff sobre el base y BYPASS no persiste. Los overrides **legacy** (perfiles completos guardados antes) siguen reemplazando todo: Pendiente revisar JC (¿limpiarlos con Reset EQ por tono para que reciban las guardas de v301?).** |
| M4 | ~~Ramas muertas / secuestros de perfil en `eq.js`~~ ✅ **Obsoleto (v297)** | El resolver es exacto: `TONE_ROLE[nombre] \|\| CAT_ROLE[cat]`. Verificado con `MELLOW E.PIANO`→`ep`, `MELLOW/BRIGHT STRINGS`→`strings_ens`, `SYNTH STRINGS`→pad, `BRIGHTNESS`→pad. Ya no hay secuestros por substring. |
| M5 | **`_faderPart` se refresca en cada `input`** (`MED-05`) | `eq.js`: cambiar de parte a mitad de un drag escribe MIDI en una parte y persiste en otra.  **✅ v303: la parte se captura en `pointerdown` y se mantiene durante el arrastre; sin puntero sigue a la parte activa. Verificado: arrastre iniciado en U1, cambio a U2 → CC en canal 0; luego → canal 1.** |
| M6 | **DETUNE** (RPN 0:1) | Verificar rango real en el CT-S500 y si 64 = 0 cents. Añadir doble clic para reset si no existe. Es el único control del EQ que no es CC: no debe quedar fuera del modelo de estado. | **Obsoleto (v307):** DETUNE se quitó del EQ.
| M7 | **Rendimiento del EQ** (`MED-06`) | ~40 `querySelectorAll` globales por cambio de perfil y 2 por tick de drag. Precomputar un `Map` en `buildEQ`. |
| M8 | **CC verificados contra el spec (14 nov)** | Documentados por Casio: CC71 resonancia (47H, valor 0-127 sin tabla de neutro), CC72 release (48H), CC73 attack (49H), CC74 cutoff (4AH), CC76/77/78 vibrato rate/depth/delay (4CH/4DH/4EH), CC91/93/94 sends de reverb/chorus/delay (5BH/5DH/5EH). **CC72/73/74/76/77/78 son relativos −64…+63 con 64 = neutro**: un ROLE que ponga 90 en CC74 son +26, no "brillo": mover cutoff/attack con tanta amplitud explica sonidos artificiales (M10). Ya no hay CC "no verificados"; quitar esa marca. Falta verificar en hardware el neutro de CC71 (sin tabla). |
| M9 | **El preset no guarda el ambiente** (`A2`) | `captureAndSavePreset` no incluye `currentEnv` → un preset guardado en Hall se carga en Studio con los CC de Hall. Añadir `environment` al snapshot y restaurarlo. **✅ v301 (ver A2).** |
| M10 | **Los perfiles tono+ambiente suenan artificiales** (reportado 13 nov) | Hipótesis: (a) los ROLES son por rol, no por tono, y 764 tonos comparten ~40 perfiles; (b) se calibraron con `globalOctave = -1`; (c) desviaciones grandes en CC74/71 que el CT-S500 interpreta como filtro; (d) `derive()` mueve ataque/cutoff por ambiente, no solo reverb; (e) no hay bypass para comparar. **Plan:** toggle `BYPASS EQ`, tope de desviación ±6 (reverb/chorus aparte), auditar familia por familia con hardware (Anexo A) y dejar los ambientes solo en reverb/chorus. **Spec (14 nov):** los CC 72-78 son *relativos* (64 = 0), no absolutos: las desviaciones de ROLES/`derive()` se suman al ajuste interno de cada tono, por eso 764 tonos con ~40 perfiles se oyen planos o exagerados. Además M1 (CC77 en −64) afecta a todos. Prioridad: corregir M1 → BYPASS EQ → tope ±6. **v301: implementado en §1.10 (guardas por familia, ambientes solo sala, BYPASS EQ); falta validar de oído.** |

---

### 2.1 Auditoría de CC contra el MIDI Implementation oficial (v310, 14 nov)

Fuente: *CT-S500 MIDI Implementation, firmware 1.06 o superior* (§7 Control Change, §7.23 RPN, §13 SysEx). Texto extraído con `pdftotext`; el PDF dio un aviso de fuente japonesa, así que un párrafo suelto podría faltar.

| Mensaje | Estado en la app |
|---|---|
| CC0/32 Bank, CC7 Volume, CC10 Pan, CC11 Expression | ✅ ya en el Mixer |
| CC1 Modulation, CC5 Port. Time, CC65 Portamento | ✅ ya (controles de ejecución, no entran en perfiles) |
| CC66 Sostenuto, CC67 Soft | ✅ ya (el usuario solo tiene pedal de sustain) |
| CC71 Resonance, CC72 Release, CC73 Attack, CC74 Cutoff | ✅ ya |
| CC76/77/78 Vibrato Rate/Depth/Delay | ✅ ya (relativos, ver §1.10) |
| CC91/93/94 Reverb/Chorus/Delay send | ✅ ya |
| CC64 Sustain | El Casio lo recibe; en timbre Piano/LM Piano es **continuo** (velocidad de decaimiento), en Melody/Hex Layer on/off. La app no lo controla. |
| **RPN 0:0 Pitch Bend Range** (0–24 semitonos) | ❌ **no está.** Candidato real a añadir por pista. Pendiente revisar JC: confirmar si se quiere, y que el Program Change lo resetea como al fine tuning. |
| CC84 Portamento Control | ❌ no añadir: legato entre dos notas concretas, muy específico. |
| **CC126/CC127 Mono/Poly** | ⚠️ **El botón MONO no hace nada útil.** §7.29: "This Instrument always operates in Poly Mode On"; recibir CC126/127 solo ejecuta un **All Notes Off**. El botón (solo al pulsarlo, es de `PERFORMANCE_CCS`; nunca se manda solo) ejecuta un All Notes Off en esa pista. El manual no dice si las notas sostenidas por pedal se salvan: **no verificado**. No es la causa del corte de sustain al cambiar tono/ambiente. **✅ Botón MONO quitado en v311.** |
| Salida de audio (`PHONES` / `LINE OUT L/R` / `Speaker` / mono-estéreo) | ❌ **No controlable por MIDI.** No existe CC ni SysEx en el *MIDI Implementation* del CT-S500 para conmutar salidas físicas ni silenciar `LINE OUT` dejando solo `PHONES`. El ruteo analógico `PHONES` + `LINE OUT` comparte etapa de salida (y perilla `VOLUME`); solo el comportamiento de los altavoces (`Speaker` On/Off y `Speaker enabled when PHONES connected` On/Off) se ajusta en `MENU → Setting` del teclado. |

Resultado: no hay más CC documentados que valga la pena añadir; lo único pendiente es Pitch Bend Range y quitar MONO.

---

## 3. SysEx — investigación (prioridad 3)

Solo se implementa **después** de probarlo en el aparato. No se inventan estructuras.

| ID | Tema | Nota |
|---|---|---|
| S1 | **GM2 Master Coarse Tuning** `F0 7F 7F 04 04 ll mm ff F7` | Un solo mensaje para todos los canales: atómico, sin ráfagas. Si el CT-S500 lo acepta, sustituye el RPN por canal para OCTAVE/TRANSPOSE (el spec §13.1.3 lo documenta como Receive; no cambia el re-muestreo, solo elimina ráfagas). Contra: afecta también al canal 10 (ritmo). |
| S2 | **Active DSP / Reverb real (Casio SysEx)** | Requiere el *MIDI Implementation* oficial del CT-S500, sección 13.3. El antiguo plan usaba `F0 44 19 01 ...` como placeholder: **no es una especificación**. |
| S3 | **Habilitar `sysex: true` de forma opt-in** | Hoy se pide `sysex:false`. Si se habilita, solo en escritorio y con fallback claro si el usuario rechaza el permiso. |

---

## 4. Fuera del foco actual (prioridad 4)

| ID | Tema | Estado real a v296 |
|---|---|---|
| T1 | **Trainer sin archivos MIDI** | 15 piezas, **0 archivos `.mid`**: `fetch('trainer/{id}/{id}.mid')` → 404 siempre. O se generan los 15, o el índice marca `available:false`. |
| T2 | **Trainer: tempo / Pitch / Wait Mode** | `HIGH-03` (el tempo elegido antes de Play se ignora: `_applySpeed()` se llama antes de `isPlaying = true`), `HIGH-04` (Pitch no aplica nada), `HIGH-05` (Wait Mode es estado muerto). **Confirmado en v297.** |
| T3 | **Seguridad de Library** | `library.js` sigue construyendo `innerHTML` con nombres de canción/artista/evento. **PoC en v297:** un `title` con `<img onerror>` ejecuta JS (`window.__xss=1`). Tokens en `localStorage` en texto claro (`HIGH-27`). Es el hallazgo A1 de la auditoría.  **✅ v302 (A1). Tokens en `localStorage` en texto plano: se mantiene.** |
| T4 | **Partir `app.js`** | Sigue siendo el orquestador de ~1.600 líneas. Solo se hará si el pitch/sustain lo justifican; no es prioridad. |
| T5 | **Botón Import de Library roto** (`A3`) | `importFromText()` lee 3 IDs que no existen (`lib-song-title-input`, `lib-song-artist-input`, `lib-raw-text-input`) → `TypeError` al pulsar Import. Añadir los campos o quitar el botón.  **✅ v302 (A3).** |

---

## 5. Deuda técnica / limpieza (prioridad 5)

| ID | Acción | Por qué |
|---|---|---|
| L1 | `git rm midi.js` | Código muerto desde v228, duplicado divergente de `app.js`. Ya provocó que un comentario falso ("sendCoarseTuning ignora tuning.oct") pareciera verdad.  **✅ v304: `midi.js` eliminado y quitado del README.** |
| L2 | ~~Borrar `window.setGlobalTranspose`~~ ✅ v297 | Sin llamadores; resto del experimento de sync transpose (v289). Eliminado. |
| L3 | `mctrl-oct` (pestaña VIRTUAL, antes MIDI CTRL) | Es placebo: `mctrlOct` se muestra pero no entra en ningún cálculo. O se conecta a `Pitch`, o se elimina.  **✅ v304: eliminado el OCT por pista de la vista VIRTUAL (era placebo). Pendiente revisar JC: los faders RVB/CHO de VIRTUAL mandan CC directo sin pasar por `eqState`, pueden desincronizarse del Mixer.** |
| L4 | `soundfont.sf2` trackeado (31 MB) | `git rm --cached` y servir por release/CDN. | **Pendiente revisar JC:** `./soundfont.sf2` es el respaldo local del PC Synth (hoy roto, L10); quitarlo del repo solo si decides no usarlo.
| L5 | `presets.json` trackeado | Está en `.gitignore` pero ya trackeado: los presets del usuario quedan públicos. | **Pendiente revisar JC:** `presets.json` es el archivo de sync en la nube de `presets.js` (`GH_FILE`), no un residuo; dejarlo trackeado es el diseño. Decidir si los presets públicos son aceptables.
| L6 | `package.json` + `npm run check` | `node --check` de todos los JS + `tools/validate_raw.js` + CI. Hoy la única validación es manual.  **✅ parcial v304: `package.json` + `npm run check` (`tools/check.js`: sintaxis de los 10 scripts y archivos referenciados por `index.html`). Falta `validate_raw.js` y CI.** |
| L7 | `.editorconfig` UTF-8 sin BOM | Cerrar el mojibake de comentarios (~100 en `eq.js`). |
| L8 | README y changelog | Sigue en **v288** con ~9 versiones de retraso.  **✅ parcial v304: README en v304 con resumen de cambios; falta changelog completo.** |
| L9 | **Rate limit de GitHub en el badge** | Cada carga pide `api.github.com/.../commits/main`; sin caché, un 403 deja el badge sin fecha. Usar `raw.githubusercontent` o cachear.  **✅ v310:** la fecha se cachea 2 min en `localStorage` y un 403 ya no borra el badge. |
| L10 | **PC Synth no carga** | `import('esm.sh/spessasynth_lib@4.3.14')` falla con `KeyModifier` ausente en `spessasynth_core`. Fijar también la versión del core. (Fuera del foco, pero roto.) |
| L11 | **Reconexión MIDI recarga los tonos** (`R2` de §9) | `_lastMidiOutputId` se escribe y nunca se lee: `pushAllToKeyboard(!same)` restauraría el comportamiento documentado (mismo puerto → solo CCs).  **✅ v299/v304: el estado completo solo se reenvía si cambia el puerto (o con Reconnect).** |
| L12 | **Unificar el token de GitHub** (`R4` de §9) | `casioGhToken` y `github_pat` conviven; migrar a una sola clave.  **✅ v303 (ver R4).** |

---

## 6. Verificación en hardware (checklist)

- [ ] **CC77**: piano, enviar 0 y 64 → ¿hay vibrato en alguno? (define M1)
- [ ] **OCTAVE ±3** y **TRANSPOSE ±12**: ¿el CT-S500 recorta? ¿suena igual en U1/U2/L?
- [ ] **CC121** (Reset All Controllers) desde un dispositivo externo → ¿se pierde el pitch? (debe re-afirmarse)
- [ ] **GM2 Master Coarse Tuning** por SysEx → ¿responde? (S1)
- [ ] **DETUNE** ±50 cents → ¿cuánto desafina de verdad? (M6)
- [ ] **CC94 (Echo)** de 0 a 127 → ¿efecto audible? (M8)
- [ ] **Trainer** con un `.mid` importado → ¿el tempo elegido se respeta? (T2)

---

## 7. Descartado — no implementar

| Idea | Origen | Por qué no |
|---|---|---|
| Master EQ por CC102/103/104 (LOWS/MIDS/HIGHS) | PLAN_v218 / PLAN_PRO_ACOUSTIC_MIXER | Verificado: el CT-S500 los ignora. Ya eliminados de `eq.js`. |
| CC95 "DSP Drive" y CC94 "Echo" como EQ | PLAN_v218 | CC95 ya eliminado (nunca se enviaba, `HIGH-13`). CC94 sigue como fader, sin verificar contra el hardware. El efecto real es SysEx (§3). |
| Nombres DSP reales (Rotary, Tremolo, Auto-Wah…) mapeados a **CC16/17/18** | PLAN_PRO_DSP_PARAMETERS | Mapeo inventado, sin fuente en el manual. El Active DSP real es SysEx. |
| Octava por pista (`tuning[part].oct`) | código previo | Eliminada en v296: hacía que U1/U2/L divergieran de octava y no tenía UI para corregirla. |
| Sync automático canción → Mixer transpose | v289 (revertido) | La tonalidad de una canción es independiente del transpose de ejecución. Solo botón explícito, nunca automático. |
| Mostrar CC no verificados como si fueran hardware | — | Placebo silencioso. Se marcan como no verificados (§2 M8). |

---

## 8. Revisión de los planes anteriores

| Documento | Veredicto | Qué se hizo |
|---|---|---|
| `docs/PLAN.md` (11 oct) | Autocontradictorio (`MED-37`: marca cosas como ✅ y en el cuerpo dice "qué falta"; cita `getToneEnvPreset` en `app.js` cuando está en `eq.js`; ambientes que no existen) | **Reescrito** como este documento. |
| `docs/PLAN_v218.md` | Era una auditoría, no un plan; `MED-36`: 8 de sus 17 hallazgos ya eran falsos en v235 | **Eliminado.** Lo que seguía abierto se absorbe en §2/§4/§5. |
| `docs/PLAN_PRO_DSP_PARAMETERS.md` | Especulativo: CC16/17/18 y `F0 44 19 01` sin fuente | **Eliminado.** Solo sobrevive la línea de investigación SysEx (§3 S2). |
| `docs/PLAN_PRO_ACOUSTIC_MIXER.md` | Fases 1 y 2 ya implementadas (CC72/sustain, DETUNE RPN, MONO/POLY, Panic); el Master EQ por CC es falso | **Eliminado.** La Fase 3 (SysEx) se absorbe en §3. |
| `casio_task.md` | Lista de tareas suelta | **Eliminado.** CC77 → §2 M1; recalibración de ROLES → §2 M2 + anexo A. |
| `docs/AUDITORIA_*.md`, `MIXER_AUDIT.md`, `AUDIT_*.md` | Histórico | **Movidos a `docs/archive/`**: son registro, no tareas. |
| `docs/RESUMEN_SESION_*.md` | Registro de sesión | **Se conserva** como histórico. |

---

## 9. Hallazgos abiertos — revisión v297 (evidencia)

> Método: análisis estático (IDs, globales, `localStorage`, `fetch`, sintaxis) + navegador real con `midiOutput` interceptado. **No probado contra el CT-S500**: lo que depende del hardware está en §6.
> Cada hallazgo indica dónde se resuelve en este plan. El detalle de método está al final de la sección.

### 9.1 🔴 Alto

| ID | Hallazgo | Evidencia | Se resuelve en |
|---|---|---|---|
| ✅ **A1** (v301) | **XSS almacenado en Library** | `hl()` (`library.js:625`) no escapa el texto y los títulos/artistas se interpolan en `innerHTML` (`:642`, `:650`); los `id` van dentro de `onclick` (`:515/598/649`). **PoC ejecutado:** un `title` con `<img src=x onerror="window.__xss=1">` ejecutó JS (`window.__xss === 1`). Con el PAT en `localStorage`, permite robar el token. | §4 T3 | **Corregido:** `escHtml`/`jsArg`/`safeUrl` en `library.js` para títulos, artistas, ids, eventos, URL de fuente y el cuerpo de la canción (texto no confiable); verificado en navegador con el PoC (0 `<img>`, `window.__xss` = 0, id con comillas llega intacto).
| ✅ **A2** (v301) | **El preset no guarda el ambiente** | `captureAndSavePreset` (`presets.js:193-210`) no incluye `currentEnv`; `loadPreset` tampoco lo restaura. Guardar en Hall y cargar en Studio deja los CC de Hall con el selector en Studio. | §2 M9 | **Corregido:** el preset guarda `environment` y `loadPreset` restaura `currentEnv`, el selector y `casioEnv`.
| ✅ **A3** (v301) | **El botón Import de Library lanza excepción** | `importFromText()` (`library.js:57, 160-163`) lee `lib-song-title-input`, `lib-song-artist-input` y `lib-raw-text-input`, que no existen en `index.html`. Probado: `TypeError: Cannot read properties of null (reading 'value')`. | §4 T5 | **Corregido:** el botón ya tenía `onclick` hacia `LacuerdaImport`; un segundo listener llamaba a `importFromText` (inputs inexistentes → TypeError) y se quitó.

### 9.2 🟠 Medio

| ID | Hallazgo | Evidencia | Se resuelve en |
|---|---|---|---|
| **R1** | **Tempo del Trainer ignorado antes de Play** | `_applySpeed()` (`trainer.js:318`) exige `isPlaying`, que se pone en `:321`. El tempo elegido antes de Play nunca se aplica. | §4 T2 **✅ v305 (código): se quitó la guarda `isPlaying`. No verificado: el Trainer no tiene `.mid` (T1). Pendiente revisar JC.** |
| **R2** | **La reconexión MIDI recarga los 3 tonos** | `_lastMidiOutputId` se escribe (`app.js:318`) y nunca se lee: cada reconexión manda Program Change a las 3 partes y corta notas (`HIGH-07`). | §5 L11 (nuevo) |
| **R3** | **Un fader congela el perfil completo del tono** | Medido: mover solo CUTOFF guardó 11 CCs en `toneEQ` (`{10,71,73,74,76,77,78,91,93,94,999}`) en vez de `{74:101}` (`MED-07`). | §2 M3  **✅ v303 (ver M3).** |
| **R4** | **Dos claves para el token de GitHub** | `casioGhToken` (`presets.js:14`) y `github_pat` (`library.js:422`): el usuario pega el PAT dos veces (`HIGH-09`). | §5 L12 (nuevo)  **✅ v303: `ghPat()`/`setGhPat()` en `library.js` y `ghToken()` leen `casioGhToken` con respaldo en `github_pat`; al guardar o borrar se sincronizan las dos claves.** |
| **R5** | **El PC Synth no carga** | `import('https://esm.sh/spessasynth_lib@4.3.14')` → `KeyModifier` ausente en `spessasynth_core` (`app.js:1336`). | §5 L10 |
| **R6** | **Pitch y Wait Mode del Trainer sin lógica** | `this.pitch` solo pinta la UI (`trainer.js:90-100`); `waitMode` solo cambia CSS (`:111-114`). | §4 T2 |
| **R7** | **Los perfiles tono+ambiente suenan artificiales** | Reportado en uso real: "horribles, poco profesionales ni reales". ROLES por rol (no por tono), calibrados a otra octava, desviaciones grandes en CC74/71 y sin bypass para comparar. | §2 M10 |
| **R8** | **OCTAVE/TRANSPOSE degradan el timbre** | El RPN re-muestrea el tono: ±12 semitonos desplaza los formantes y, sumado al perfil de EQ, empeora. Es inherente al mecanismo, no un bug de envío. | §1.6 |

### 9.3 🟡 Bajo / ⚪ Nits

| ID | Hallazgo | Evidencia | Se resuelve en |
|---|---|---|---|
| B1 | Rate limit de GitHub en el badge | Cada carga pide `api.github.com/.../commits/main`; un 403 deja el badge sin fecha. | §5 L9 |
| B2 | `mctrl-oct` es placebo | `mctrlOct` se pinta pero no entra en ningún cálculo (`app.js:1445-1490`). | §5 L3 |
| B3 | `midi.js` muerto pero trackeado | No está en `index.html`; duplicado divergente de `app.js`. | §5 L1  **✅ v304 (L1).** |
| B4 | `soundfont.sf2` (31 MB) y `presets.json` trackeados | `git ls-files` los lista pese a `.gitignore`. | §5 L4 / L5 |
| B5 | README en v288 | 9 versiones de retraso. | §5 L8 |
| B6 | **La barra PITCH no seguía el tema visual** | Colores literales (`rgba(59,130,246,…)`, `#93c5fd`) en vez de variables: en tema claro se ve como una caja azul pálida, ajena al Mixer. | §1.5 (corregido v298) |
| N1 | `activeRhythmBadge` inexistente | `app.js:1110`, con guarda: código muerto. | limpieza |
| N2 | Autosave cada 1 s sin dirty-flag | `saveAppState` → ~86 400 escrituras/día. | limpieza |
| N3 | `sendCC` sin clamp defensivo | Confía en los llamadores. | limpieza |
| N4 | Reloj MIDI por `setInterval` | Medido 50 `F8`/s a 121 BPM (±3 %); en segundo plano colapsa a ~1 s. | §6 / limpieza |

### 9.4 ✅ Verificado correcto (navegador real)

| Área | Resultado |
|---|---|
| Carga de la app | 7 vistas renderizan; sin errores JS propios (solo `AudioWorklet` y permiso MIDI del entorno) |
| Sintaxis | `node --check` OK en los 9 JS de raíz |
| DOM / globales | 186 IDs, 0 duplicados; 0 globales duplicados entre scripts |
| **Pitch (v297)** | `SELFTEST 8/8`; connect, cambio de tono, PC del teclado, `CC121`, preset y estado legacy → mismo valor en canales 0,1,2 |
| Persistencia | `oct -1 / trn +3 / sustain U2 ON` sobrevive recarga; UI = valor RPN |
| Cambio de tono | PC + 55 CC + RPN correctos; `currentTone` y UI sincronizados |
| Faders EQ | Escriben `eqState` de la parte activa y envían al canal correcto; Reset re-aplica 18 CC |
| Sustain | ON → CC72=100; OFF → CC72=64 + CC64=0; CC72 entrante no contamina `eqState`; CC64 físico se espeja a las 3 partes |
| Teclado virtual | Note-off usa canal y nota originales (`HIGH-01` corregido) |
| Reloj MIDI | 50 `F8`/s a 121 BPM |
| Library | 3937 canciones; abre con acentos UTF-8 correctos; transpose de canción no toca el del Mixer |
| `ROLES` | `MELLOW E.PIANO`→`ep`, `MELLOW/BRIGHT STRINGS`→`strings_ens`, `SYNTH STRINGS`→pad, `BRIGHTNESS`→pad |
| Datos | `trainer/index.json` 15/15 meta; muestra de 25 canciones con sus `versions[].file` existentes |
| Ambientes | Studio/Live/Hall/Jazz distintos (reverb 22/16/52/28) |

### 9.5 Hallazgos anteriores ya obsoletos

| Hallazgo viejo | Estado en v297 |
|---|---|
| `HIGH-14`, `HIGH-15`, `MED-08`, `MED-09`, `MED-10`, `MED-31`, `V7` (cascada de substrings) | **Obsoleto**: resolver exacto `TONE_ROLE[nombre] \|\| CAT_ROLE[cat]` (verificado con 8 tonos) |
| `CRIT-04` (doble `initMIDI`) | Corregido: `midiInitAttempted` cubre badge y botón |
| `HIGH-01` (`noteOff` del VK) | Corregido: guarda `{ch, shiftedNote}` |
| CC102/103/104 y CC95 | Eliminados de `eq.js` |
| `.gitignore`, `fix_*.js`, `repertorio.js`, `.OBSIDIANTEST` | Resueltos |
| `V3`/`V4` (sustain tras ráfagas) | Mitigado en v294 |

### 9.6 Orden recomendado dentro de la revisión

1. **A1 (XSS)** — único hallazgo de seguridad explotable.
2. **A3 + A2** — features visibles rotas o inconsistentes.
3. **R2 + R4** — uso en vivo y token duplicado.
4. **R3** — para que las mejoras de perfiles sigan llegando a los tonos.
5. **R7 + R8** — calidad sonora de los perfiles y de la transposición (lo más audible para el usuario).
6. **R1 / R6** — cuando existan los `.mid` del Trainer.

---

---

## 10. Pendiente revisar JC (consolidado, actualizado 15 nov, v325)

Decisiones o pruebas que necesitan tu oído, tu teclado o tu criterio. No se hicieron a ciegas.

| # | Tema | Qué hay que decidir / probar |
|---|---|---|
| 1 | Límites por familia (§1.10) | ¿Se oyen profesionales cuerdas, metales y pads? Ajustar `CLASS_LIMITS` en `eq.js`. Usar BYPASS EQ para comparar. |
| 2 | Ambientes (§1.10) | Hall +14, Live ×0,7, Jazz +4 de reverb: ¿se notan lo suficiente o son demasiado tímidos? |
| 3 | ~~CC72 con tope +6~~ | **Obsoleto (v320):** la app ya no envía CC72 (es el sustain del Casio, §1.12). |
| 4 | Neutro de CC71 | El spec no lo define; se asume 64. |
| 5 | Reverb/Delay **tipo** por SysEx | El único modo de que "ambiente" cambie de verdad la sala. Requiere `sysex: true` (permiso de Chrome) y probar en hardware (§3 S1-S3). |
| 6 | ~~Overrides legacy (M3)~~ | ✅ v323: los perfiles completos viejos se eliminaron una vez (copia en `casioToneEQ_backup_<hora>`); lo que moviste a mano se conserva. |
| 7 | Transpose/Octave por RPN (§1.6/§1.7) | Prueba A/B con el teclado: RPN +12 vs tocar 12 semitonos más arriba. |
| 8 | VIRTUAL: faders RVB/CHO | Mandan CC directo, fuera de `eqState`: pueden desincronizarse del Mixer. ¿Quitarlos o enlazarlos? |
| 9 | Bluetooth | Web Bluetooth (§1.8 pendiente) y cuál alternativa si se quiere inalámbrico en el PC. |
| 10 | Trainer (R1/T1) | Tempo previo a Play corregido sin poder probarlo: faltan los `.mid`. |
| 11 | ~~Push~~ | ✅ Hecho: todo está en `main` (v321). Regla: commit y push tras cada cambio. |
| 12 | ~~Sustain del Casio al cambiar ambiente / perfil~~ (§1.12) | ✅ **Confirmado por el usuario en el teclado (15 nov): era el release (CC72).** Si el cambio de **tono** lo corta, sería el Program Change del Casio. |
| 13 | **Octava por defecto −1** (§1.11) | Confirmar que −1 (RPN 52) suena a la altura esperada en el CT-S500. Estado guardado migrado una vez a −1 en v316. |
| 14 | **TRANSPOSE y OCTAVE en el teclado** (§1.11) | Probar botones, Reset y atajos; el rango real es ±24 semitonos (octava −2…+2, transpose −12…+12, suma limitada). Verificado solo con MIDI simulado. |
| 15 | **Conexión MIDI en la tablet Android** (v321) | Por cable USB conecta tras dar el permiso de MIDI en Chrome. Si el selector CONEXIÓN estaba en "Solo Bluetooth", ahora cae al cable. Pendiente: decidir si se muestra un aviso más claro cuando Chrome bloquea el permiso. |
| 16 | **Pitch Bend Range** (RPN 0:0, §2.1) | Único control del manual que falta. ¿Se quiere por pista? |
| 17 | **Selector de ambiente y perfiles en el teclado** (§1.10) | Con CC72 fuera, volver a oír cuerdas, pads y metales: el release ahora lo define el Casio. Comparar con BYPASS EQ. |
| 18 | **U2 y L con la octava del resto** (§1.14, v325) | Hipótesis: el Casio resetea el pitch de cada parte al terminar de cargar su tono, y U2/L cargan después de U1. Ahora se reenvía 5 veces tras cada Program Change. Confirmar en el teclado; si sigue, probar si pasa también sin cambiar tonos (canales de recepción distintos del 1/2/3 por defecto, o partes inactivas). **v326: botón *Pitch check* en Settings (junto a PITCH): toca Do central en U1, U2, L y luego los tres juntos; deben sonar a la misma altura.** |
| 19 | ~~Volumen de U2 = 100~~ (v322/v323) | Sustituido por la jerarquía de volumen (§2.0, C1): U2 ya no es siempre 100. |
| 20 | **Tonos: mapeo y familias** (§1.13, §1.14) | 764 tonos con rol propio; 8 corregidos. Oír tonos de cada familia con BYPASS EQ y avisar los que suenen mal para reasignarlos. |
| 21 | ⭐ **Mezcla de capas U1/U2/L** (§2.0) | PRIORITARIO. C1 (volumen) implementada: oírla en el teclado y decidir órgano de tubos, acordeón y DSP MODULATED SYNTH. Luego C2–C6, sin empezar. |

## Anexo A — Prompt de recalibración de ROLES (§2 M2)

```
Contexto: app web para Casio CT-S500 vía Web MIDI. globalOctave ya es 0
(registro MIDI estándar). Los ROLES de eq.js se calibraron oyendo el
instrumento una octava más abajo.

Para cada rol (piano, ep, clav, mallet, organ, organ_pipe, bass, synth_pad,
sax, reed, …) escucha en el CT-S500 y propón ajustes solo si el timbre o el
espacio suenan mal respecto al calibrado anterior:
- CC74 Cutoff: a registro más alto suele sonar más brillante → bajar 2-4.
- CC73 Attack: el ataque se percibe más rápido → subir 2-3.
- CC91 Reverb: el reverb "mancha" menos → valorar subir levemente.
- CC77 Vibrato Depth: verificar primero el neutro (§2 M1).
Documenta el delta (ej. piano CC74: 72→70) y el ambiente afectado.
```

## Anexo B — Orden de ejecución sugerido

1. ~~§1.1 `pitch.js`~~ ✅ v297
2. ~~§1.2 header + atajos~~ ✅ v297
3. ~~§1.3 `SELFTEST` y diagnóstico~~ ✅ v297
4. **§9 A1** (XSS de Library) — seguridad.
5. **§9 A3 + A2** (Import roto, ambiente en presets).
6. **§9 R2 + R4** (reconexión, token único).
7. **§2 M3 / §9 R3** (overrides por diff) y **§2 M5** (`_faderPart`).
8. **§9 R7 + R8 + §2 M10** (calidad sonora: perfiles y transposición).
9. **§2 M1/M2/M6** con el teclado conectado (verificación en hardware, §6).
10. **§3 S1** (SysEx master tuning) → decidir si sustituye el RPN.
11. **§5 limpieza** (L1-L4, L11, L12) y **§4 T1/T2**.

## Evento "Acción de Gracia LEC" (2026-12-18) — revisión de letra y acordes

Continuado desde el hilo de Codex `01a28aed-d60e-7ff0-b845-cbc873b16bf8`; sus cambios (en el worktree de OpenCode) quedaron aplicados en v355.

- [x] La bondad de Dios: se queda en **F** por la voz de las cantantes (JC).
- [x] Santo de gloria: se canta la versión del chart (JC).
- [x] "Siento que el Espíritu Santo me está tocando": el chart está correcto (grabación de Propósito).
- [x] "Los muros se cayeron": solo el coro, **D–E–A en cada frase** (JC); quitados letra y enlace de Marco Barrientos.
- [x] "Rompe los cielos": la frase es "la unción que cambia todo" (La Cuerda, Nancy Ramírez); el chart no cambia.
- [ ] "Rompe los cielos": el chart está en A y la ficha del video en B♭; falta confirmar el tono.
- [x] Medley "Su nombre es Cristo + Santo de gloria": JC: "está en Ab". Chart transpuesto de F a Ab (v356).
- [ ] Ese medley: las fichas de YouTube dicen B♭ y C, sin verificar de oído; "Match chart" se calcula con ellas.
- [x] Ese medley: JC: usar la foto como referencia (no Cifra Club) en otra versión "Oxígeno" y usarla hoy. Creada `chords_v2_oxigeno.txt` (grados literales: 3 = Cm, 7 = Gdim), puesta en el evento de hoy (v357).

## Navidad (2026-12-20)

- [x] JC: "para hoy necesito villancicos y canciones cristianas de navidad". Importados 16 villancicos de La Cuerda (artista "Villancicos", 237 disponibles) y creado el evento "Navidad" con 12 canciones (v358).
- [x] (Obsoleto: la lista de 12 canciones fue reemplazada; ver "Estado final" abajo.)
- [x] JC (captura de WhatsApp): "crea este evento (va primero que los villancicos)". Evento "Adoración" con La persona más importante, Ven Espíritu ven y De tal manera me amó (v359).
- [x] JC: "Twice (los peruanos) tiene canciones de navidad, también Hillsong". Sumadas "Esta Navidad" y "Ha nacido el Rey" al evento "Navidad" (v361).
- [~] JC: "toda la discografía completa de Hillsong y Bethel"; "la cuerda es la fuente principal pero no la única"; "Sí, impórtalas". Importadas 116 en inglés de pnwchords.com (`tools/pnwchords-import.js`, v362). Cifra Club, WorshipChords y Worship Together dan 403 y Ultimate Guitar prohíbe copiar con programas: no se raspan. No es la discografía oficial completa.

### Navidad — historial de decisiones de JC (20 dic 2026)
- JC: "Agrega Cristo es mi superhéroe" → importada de La Cuerda (`xtreme_kids_superheroe`, título puesto a "Cristo es mi superhéroe", tono E). Es distinta de `hillsong_united_jesus_es_mi_super_heroe` (Hillsong Kids). No está en ningún evento.
- JC pasó dos videos "para lo de evento de navidad": youtu.be/9SZRg7WSW1g (compilado de 9 villancicos, Canción del Cielo GT) y youtube.com/watch?v=blcAIE9POSU ("Feliz Navidad", Juana, Mundo Canticuentos). Se enlazaron como referencia de tono (campo `youtube` en `villancicos_noche_de_paz` y `villancicos_feliz_navidad`; esta además `youtube_key: G`).
- JC: "solo usa estas canciones, quita las otras" → el evento quedó 10 canciones (las 9 del compilado + Feliz Navidad). Se importaron `villancicos_el_primer_noel` y `villancicos_santa_la_noche`. «Feliz Navidad» pasó a la v2 (armonía correcta) y +5 → G "como en el video".
- JC después dio el listado definitivo (reemplaza al anterior): **Vamos a cantar, Te doy gloria, Ven a cantar (D G A), Noche de paz en F**; luego: Te doy gloria = versión de En Espíritu y en Verdad; Vamos a cantar en D; Te doy gloria en D.

### Navidad — estado final (publicado, commits 48c785c y 8e838f7)
Evento `evt_navidad_20261220`, 4 canciones:
1. `en_espiritu_y_en_verdad_vamos_a_cantar` v1, transpose -1 (chart en D# → D). Meta `original_key` corregida a D#.
2. `en_espiritu_y_en_verdad_te_doy_gloria` v1, transpose +2 (C → D).
3. `villancicos_ven_a_cantar` v2 (D–G–A, importada de La Cuerda), transpose 0.
4. `villancicos_noche_de_paz` v1 (A), transpose -4 → F.
Las otras canciones del evento anterior siguen en la biblioteca (historial git: commits 164f1fc, 0267e16, 5dc046f).
- [x] Abierto en la app publicada (22 dic, navegador): un solo evento Navidad, 4 canciones, acordes en D, D, D y F. No comparado con grabaciones.
- Limitación conocida: `original_key` es por canción, no por versión. `villancicos_ven_a_cantar` tiene `original_key: C` (de la v1) pero el evento usa la v2 en D; sin `youtube_key` no afecta nada visible.
- «Vamos a cantar» (v1 de La Cuerda) está escrita en Eb con Cm/A#/G# y la tab es desordenada; revisar contra la grabación si hay dudas.

## Cambios de interfaz v363–v366 (dic 2026) y pendientes abiertos (corte 22 dic 2026)

Pedidos de JC ya hechos y publicados (GitHub Pages, v366):
- [x] v363 — "Renombra library full y focus library to focus": botones "Focus".
- [x] v364 — "En library cuando toque un acorde muestra una miniatura del acorde de harmony; harmony debe tener más acordes": `chords.js` (diccionario compartido `window.ChordDict`, popup `#chord-pop` en Library) y sección "todos los acordes" en Harmony (`#harm-all-chords`).
- [x] v365 — "En focus también muestra el transpose de la canción, no del piano": botones `Song ±N` en Focus (`_fs-trn-*`, `_updateTransposeLabels()` en `library.js`).
- [x] v366 — "Miniatura no aparece en Focus?": dentro de la pantalla completa el popup quedaba fuera de pantalla (el visor con glass mide `position:fixed` desde sí mismo); `chords.js` compensa midiendo. Probado simulando la pantalla completa; **no** en pantalla completa real ni en un teléfono.

Pendientes abiertos (nada de esto se ha hecho; ninguno bloquea el evento):
- [ ] Verificar v366 (miniatura en Focus) en el teléfono y en pantalla completa real.
- [ ] "Rompe los cielos": chart en A vs ficha de video en B♭/La Cuerda B♭; confirmar el tono (ver sección Acción de Gracia).
- [ ] Medley "Su nombre es Cristo": fichas de YouTube B♭ y C sin verificar de oído.
- [ ] Discografía completa de Hillsong y Bethel: solo hay 116 canciones de pnwchords.com; no es la discografía oficial. Fuentes bloqueadas: Cifra Club/WorshipChords/Worship Together (403), Ultimate Guitar (prohíbe copiar con programas).
- [x] `.git/packed-refs.lock` huérfano (fecha 6 dic 2026, 0 bytes): borrado el 23 dic tras OK de JC.
- [x] El repo vive en Google Drive (`I:\My Drive\...`): `.git` movido a `D:\git_repos\CasioController` el 24 dic (`gitdir:` en la raíz).
- [ ] Cambios sin commit que se dejaron a propósito (al 26 dic): `CLAUDE.md`, `.claude/`, `propuesta Gemini web/`, `archive/` (Codex movió JSON de opencode). `tools/lacuerda-import-report.json` cambia en cada importación (reporte de la última corrida) y tampoco se commitea.
- [ ] El worktree de OpenCode de Codex (`D:\OpenCode\share\worktree\3afab2\misty-wizard`) conserva copias sin commit; solo se leyó. **26 dic:** esas copias (4 archivos) son los cambios que ya se aplicaron en v355. Al mover `.git` a D: (24 dic), este worktree y `quiet-river` (misma carpeta, sin cambios propios) perdieron el enlace con git: sus archivos están enteros, pero git no funciona ahí. Falta que JC decida si se borran.
- [ ] `scripts/build_lyrics_index.js` tiene un modo nuevo `--update [ids...]` pero `scripts/` está en `.gitignore`: ese cambio es solo local (usar para refrescar el índice de letras tras importar).
- [ ] `original_key` es por canción, no por versión (ver Navidad).
- [ ] `marco_barrientos_mesias_mi_salvador`: sin acordes, solo tiene el comentario del autor (era una tablatura). Único error de `tools/validate-library.js` el 22 dic (4084 canciones, 41 avisos); no es de lo agregado en esta sesión. Reimportar de otra fuente o quitarla con OK de JC.
- Validadores: sobre Drive tardan minutos o fallan; correrlos en un clon en disco local (`git clone --depth 1` fuera de Drive): 11 s.

## Rediseño UI/UX, VIRTUAL y MIXER (pedido de JC, 22 dic 2026)

Pedido (palabras de JC): "revises toda la ui y ux, que podríamos mejorar"; "que podríamos copiar de padlabs y otros software de midi, porque quiero mejorar el virtual, toca mejorar mucho su ui, ux y los sonidos, no parece un midi virtual real"; para el mixer, "unificandolos para mostrar más por lista pero poder seleccionar el instrumento y canal u1, u2, L, propón un mockup pero aún no lo cambies".

**Estado: Mixer aprobado y hecho (v369); VIRTUAL hecho (v370); faltan sonidos mejores, pad continuo y móvil.**

Mockup interactivo (sin sonido): https://claude.ai/artifact/WWdgnpvXqVmGYpk5TxxP3L

**Hallazgos (22 dic, v367, revisados en navegador; V-1, V-2 y V-4 corregidos en v368)**
- [x] (v368) **V-1, el SF2 interno no carga (causa confirmada).** `app.js` importa `spessasynth_lib@4.3.14` desde esm.sh; esa librería pide `spessasynth_core: latest`, que ya va por 4.4.16 y quitó `KeyModifier`. Arreglo probado en navegador: `?deps=spessasynth_core@4.3.20` → carga en ~2 s y hay señal en piano, cuerdas y pad. Mejor aún: copiar la librería al repo para no depender de esm.sh.
- [x] (v368) **V-2:** jsDelivr rechaza GeneralUser GS (403, límite de 20 MB); siempre se usa el `soundfont.sf2` local. Quitar ese intento.
- [ ] **V-3:** el SF2 se carga con `programChange` sin banco: solo hay 128 sonidos GM, no los 764 tonos del Casio.
- [x] (v368) **V-4:** al apagar EXT MIDI o INTERNAL SF2 con una tecla pulsada, `vkActiveKeys[note]` es `{ch, shiftedNote}` pero se usa como número de canal: puede quedar una nota colgada (visto en el código, no reproducido).
- [x] (v370) **V-5:** el teclado tiene 2 octavas, velocidad fija, sin glissando, y las etiquetas C3/C4 no cambian con OCTAVE.
- [ ] **U-1, móvil (375 px):** la página mide 692 px de ancho (scroll lateral); los chips miden 19 px de alto; Mixer necesita 2617 px de scroll.
- [x] (v369) **U-2, Mixer:** 69 chips (23 repetidos ×3), unos 5 tonos visibles por lista, y la fila de categoría dice PIANO aunque el chip sea Strings/Pad.
- [ ] **U-3:** PRESETS mezcla token de GitHub, conexión MIDI, pruebas técnicas y presets; el texto mezcla inglés y español.

**v368 (JC: "Arregla el sonido"):** librería local `spessasynth_lib.min.js` (lib 4.3.14 + core 4.3.20, solo `WorkletSynthesizer`, hecha con esbuild; debe corresponder a `spessasynth_processor.min.js`). Cierra también L10 y R5. Además: el SF2 se guarda en caché antes de entregarlo al sintetizador; un archivo dañado se rechaza y se usa el del repo; los instrumentos elegidos se envían al cargar; VOL y RVB de VIRTUAL actúan sobre el sonido interno con EXT MIDI apagado; el botón INTERNAL SF2 muestra su estado real al recargar.
Verificado en navegador midiendo señal: tecla, volumen, cambio de instrumento, SF2 propio, notas soltadas al apagar, caché dañada, `mix-volume-selftest` 9/9 y `Pitch.selftest` 9/9. **Pendiente revisar JC:** oírlo en el PC, y en tablet o teléfono.
- [ ] La copia `salvavidas-v325/` conserva el fallo V-1 (su sonido interno no carga). No se tocó porque es una copia congelada; decide JC.

**Orden propuesto:** 1) ~~V-1, V-2 y V-4~~ ✅ v368; 2) ~~Mixer unificado~~ ✅ v369; 3) ~~Virtual nuevo~~ ✅ v370; 4) sonidos mejores (piano muestreado Salamander, CC-BY 3.0) y pad continuo; 5) U-1 y U-3.
**Falta de JC:** ver los pendientes de v369.

**22 dic, JC: "Empieza el Mixer"** → mockup del Mixer aprobado.

**v369, Mixer unificado (hecho):** tres capas U1/U2/L (volumen, anterior/siguiente, Mute, Solo, EQ) y una sola lista de 764 tonos con buscador, categorías, favoritos y recientes. Código en `mixer.js`; los `<select>` ocultos `list-*` y `search-*` siguen siendo el motor: no borrarlos.
Mute y Solo mandan CC7 = 0 sin tocar el volumen guardado; no se guardan y se sueltan al cerrar la página. Favoritos y recientes solo en ese navegador (`casioToneFavs`, `casioToneRecent`).
Verificado en navegador con salida MIDI simulada: tono, volumen y efectos iguales a v368, mute/solo, cambios desde el teclado, preset, recarga, `mix-volume-selftest` 9/9, `Pitch.selftest`, claro/oscuro, 375/768/1440 px. U-1 (en Mixer) y U-2 corregidos.
- [ ] JC: probar v369 con el Casio real y en la tableta/teléfono.
- [ ] El botón de intercambiar partes (`btn-swap`) ya no está: no salía en el mockup. Decide JC si vuelve.
- [ ] A 375 px aún se salen de ancho Harmony (430), Library (577) y Trainer (408).
- [ ] Limpieza: el CSS del Mixer viejo (`.track-card`, `.tone-list`, `.search-preset*`) quedó sin uso.

**22 dic, JC: "Empieza el Virtual"** → aprobado según el mockup.

**v370, VIRTUAL nuevo (hecho):** 61 teclas (C2 a C7) con varios dedos, deslizar, fuerza según dónde se toca, división L / U1+U2, sustain, nombre del acorde, cuatro perillas (mandan y guardan igual que el panel EQ), cuatro escenas y salida PC / Casio / Ambos. Código en `virtual.js`. Tonos y volúmenes son los mismos del Mixer.
Decisiones: el sustain de VIRTUAL no manda CC64 (retrasa el note-off) para no tocar el pedal de JC; el sonido del PC sigue el tono del Casio por su número de programa (General MIDI), con opción de fijarlo; lo que se toca en el Casio se ve en las teclas. Panic ahora sí calla el sonido del PC (antes llamaba a una función que no existía).
Verificado en navegador con salida MIDI simulada: notas y canales por capa, división, sustain, deslizar, cuatro dedos, soltar al perder el foco, escenas, Panic (medido), `mix-volume-selftest` 9/9, `Pitch.selftest`, claro/oscuro, 375 y 1440 px.
- [x] (v370) V-5. V-3 en parte: el PC sigue teniendo 128 sonidos, pero elige solo el más parecido.
- [ ] JC: probar v370 de oído en el PC, con el Casio real y en tableta/teléfono (retardo y varios dedos).
- [ ] Falta del mockup: pad continuo (va con los sonidos mejores, paso 4).

**22 dic, JC: "por qué lo haces para telefono?, principalmente uso pc para pruebas y tablet para tocar en vivo"** → prioridad: tableta (en vivo) y PC (pruebas); teléfono de último. Los pendientes de 375 px bajan de prioridad.
- [ ] VIRTUAL en tableta: a 1280×800 el teclado cabe entero (blancas de 33 px); a 1024×768 queda 16 px por debajo de la pantalla. Propuesta sin aprobar: modo en vivo a pantalla completa, solo escenas, capas y teclas grandes.

**22 dic, JC: "pero entonces debemos actualizar toda la ui y ux de la app?" → "sí"** al orden propuesto (una versión por paso, publicada y probada; mockup antes de los pasos 2 a 5; textos en inglés, ver abajo; sin tocar lo que se envía al Casio, canciones ni presets):
- [x] 1. **v371: base común.** Mismos botones, colores, tamaños táctiles (≥44 px) y letra (≥12 px) en todas las pantallas; encabezado en una sola fila; estilos sin uso borrados; EQ en dos filas por debajo de 1400 px. No mueve nada de sitio ni cambia lo que se envía al Casio.
  - **22 dic, JC: "todo debe estar en inglés, por qué cambias el idioma?, además por qué me muestras tamaños de pantalla tan pequeños???"** Regla: toda la interfaz en inglés (también lo que v369 y v370 dejaron en español); no se cambia el idioma sin que lo pida. Probar y mostrar capturas a tamaño de PC (1920×1080); tableta solo como comprobación.
  - Falta: que JC lo vea en su PC y su tableta, y con el Casio conectado.
- [x] 2. EQ del Mixer: pestañas **Tones | EQ**, capas siempre visibles, 5 controles grandes (Volume, Cutoff, Attack, Reverb, Chorus) y "More controls" (Resonance, Expression, vibrato, Echo, Glide, pedales, Mod wheel).
  - 22 dic, JC: "Haz el mockup" → hecho, interactivo y privado: https://claude.ai/artifact/DiXsfYbJM41pXSiVxabWt1. La app no se tocó. **JC lo eligió el 22 dic ("Pestañas Tones y EQ"); programado en v373.**
  - **22 dic, JC: "un mismo tono no puede ser U1, U2 Y L"** → regla: un tono solo puede estar en una capa a la vez. En el mockup, el tono en uso dice "In use on U1", sus otros dos botones quedan apagados y las flechas ‹ › se lo saltan; para pasarlo a otra capa, primero se cambia el tono de la capa que lo tiene. **Hecho en la app (v372):** lista, flechas y tocar el nombre. Los presets guardados y los cambios hechos en el propio Casio no se bloquean (por decidir).
  - **22 dic, JC: "borraste los presets de búsqueda???, aún hay que mejorar mucho mixer"** → los 22 botones (Piano, Organ… Perc, World, Pop, Rock, Solo, Adv) se quitaron en v369 al unificar el Mixer, sin avisar. **Devueltos en v372** (y en el mockup), una sola fila de botones para las tres capas; dan los mismos tonos que antes. Regla: no quitar funciones en un rediseño sin decirlo antes.
  - También salieron en v369: intercambiar tonos entre capas (**devuelto en v374**) y las flechas para cambiar de categoría (no han vuelto; ahora se elige en la lista de la izquierda).
  - **Hecho (v373): pestañas Tones | EQ** bajo las capas. EQ: Volume, Cutoff, Attack, Reverb y Chorus grandes, con marca del valor del tono y "Reset to N"; los otros 11 controles en "More controls"; Room, Bypass EQ y Reset EQ arriba. Mismos mensajes MIDI. Los controles siguen siendo `.eq-fader` / `.eq-switch` (los usan Virtual y la prueba de volumen).
  - Salieron en v373 por no hacer falta (avisado a JC): botón "Top" y la etiqueta "UPPER 1" que rotaba de capa; ahora se toca la tarjeta o su botón EQ.
  - Probado con Casio simulado a 1920×1080 y 1024×768. **Falta:** Casio real y tableta de JC.
  - **Hecho (v374), JC: "Intercambiar capas":** botón ⇄ en cada tarjeta (U1 ⇄ U2, U2 ⇄ L, L ⇄ U1). Cada tono lleva su EQ; Mute y Solo se quedan en la capa; el volumen puesto a mano vuelve al automático, como en cualquier cambio de tono. El segundo tono sale 0,4 s después para no saturar el Casio. Falta probarlo con el Casio real.
  - **22 dic, JC: "revisa como funcionaba antes, podía cambiar entre u1, u2, L, lo que no quiero es que el mismo tono tenga u1,u2,l"** → **hecho en v377**: la regla ya no bloquea botones. Cada tarjeta tiene U1 | U2 | L como antes de v369; tocar otra capa (en la tarjeta, en la fila o en el nombre) mueve el tono allí y la otra capa recibe el suyo. Sustituye al botón ⇄ de v374. Las flechas ‹ › siguen saltando tonos en uso.
  - **Siguiente propuesto:** tarjetas de capa más bajas. JC no ha dicho qué más mejorar del Mixer.
  - Propuestas del mockup: el botón EQ de una capa abre su EQ; una marca muestra el valor propio del tono y cada control tiene "Reset to N"; no cambia ningún mensaje MIDI. Transpose, Octave, Panic, Focus y el estado MIDI quedan como están (el mockup no dibuja los tres últimos).
- **App instalable, JC 22 dic: "podemos hacer eso para que la página funcione como una pseudo apk?"** → v375: `manifest.webmanifest` + iconos; en la tableta, Chrome → menú → "Instalar aplicación". Sin service worker a propósito: siempre carga la versión publicada y **necesita internet**. **Falta:** instalarla en la tableta de JC y ver que el Casio conecta. **Por decidir (JC):** que abra sin internet (guardar la app, y aparte el sonido interno de 32 MB y las canciones).
- **22 dic, JC: "se debe estar auto actualizando con nuestros push o con un botón, también necesito que siempre abra en modo desktop"** → v376. `update.js`: al abrir, si hay versión nueva publicada se recarga sola; si la app ya está en uso, el botón **Update** pasa a "Update to vN" (nunca recarga a mitad de una canción). Revisa al abrir, al volver a la app y cada 5 min. Vista de PC: en pantallas de menos de 1280 px se dibuja a 1280 y se reduce para caber. **Falta:** ver en la tableta de JC si los botones quedan cómodos.
- **22 dic, JC: "Sí, sin internet"** → **v378**: `sw.js` guarda la app, letras/iconos y `library/offline-bundle.json` (todas las canciones, lo arma `tools/build-offline-bundle.js`; el importador lo rehace solo). Primero internet; si falla o tarda más de 3 s, la copia. "Offline ready" junto a la versión indica que ya está guardado. El sonido interno ya se guardaba (IndexedDB). No funcionan sin internet: YouTube, importar canciones y guardar en GitHub. En localhost no se activa (salvo `?sw`). **Al cambiar canciones a mano, volver a correr el script.** **Falta:** probar en la tableta de JC en modo avión.
- **22 dic, JC: "debes funcionar en modo apk para varios tamaños de pc, laptop, tablet y telefono" y "siempre que entro a focus aparece un mensaje abajo que es molesto, lo puedes quitar?"** → **v379**. El mensaje lo ponía el navegador al pedir pantalla completa; Focus ahora llena la ventana con CSS y no la pide (Esc, Exit y el botón Atrás lo cierran). Tamaños: PC y laptop a tamaño real; tableta siempre con la vista de PC (mínimo 1024 px); teléfono (lado corto < 600 px) con su propio diseño, sin reducir. Revisadas las 7 pestañas a 1920, 1366, 1024, 844×390 y 390×844.
- **22 dic, JC: "para el telefono la usaría sin conexión midi para las notas, pero si lo uso para midi me toca rotar la pantalla porque no tengo soporte para telefono, además rotado me permite un mejor ux"** → **v380**: teléfono vertical abre en Library (primera pestaña); rotado abre en el Mixer, con U1, U2 y L a la izquierda y tonos/EQ a la derecha en una sola pantalla; en Virtual las teclas quedan primero; Library con lista y canción lado a lado. Probado en teléfonos simulados (800×330, 915×412, 667×375, 390×844); PC y tableta sin cambios. Falta: teléfono real con el Casio.
- [x] 3. Tableta: ajustar **dimensiones y distribución de las pantallas que ya existen**. **22 dic, JC: "live modo???, solo era ajustar las dimensiones y distribuciones de lo que se tenía, reemplazase a focus?, estoy confundido"** → el mockup de "Live mode" queda **descartado** (no hacer pantalla nueva; Focus se queda como está). **v381**, solo CSS y sin cambiar funciones: Mixer, Virtual, Arranger, Library y Trainer caben enteros en 1280×776 y en vertical (solo se desplazan las listas); Harmony muestra los acordes y su teclado lado a lado, el texto de abajo todavía se desplaza; letra de Library a 16 px. Aplica de 1001 a 1400 px de ancho (también laptops); PC 1920 y teléfono sin cambios. Falta: verlo en la tableta de JC. Presets se deja para el paso 5.
- [x] 3b. Focus: **22 dic, JC (sobre el mockup descartado): "aunque mira que nos sirve para focus"** → llevar a Focus lo útil de https://claude.ai/artifact/RQipoiGhBxh3bnnFXEw8Pb. Propuesta, **sin aprobar**: Focus abre igual que hoy (solo la canción) y suma dos botones que abren y cierran un panel: *Songs* (canciones del evento, a la izquierda) y *Mixer* (volumen y Mute de U1/U2/L, transpose, octava y Panic, a la derecha). Fuera: teclas en pantalla y sonido por canción.
  - **22 dic, JC: "revisa a detalle"** → revisado Focus v381 a 1280×776 con el evento "Domingo 8 nov" (sin cambiar la app). Fallos, **sin arreglar**:
    1. Al pasar de canción no vuelve arriba: tras bajar 565 px, la siguiente abrió en 565.
    2. Prev/Next no hacen nada ni avisan si no hay evento activo o la canción no es del evento.
    3. Tocar Next rápido varias veces solo avanza una (`_navSong` parte de la canción ya cargada).
    4. El cambio de Song transpose se pierde al cambiar de canción (+6 vuelve al +5 del evento).
    5. No se ve el título ni en qué canción del evento va.
    6. Botones de arriba de 33 px de alto (mínimo acordado 44); Prev tapa texto.
    7. YT Play sin video abre la barra de YouTube detrás de Focus: parece que no hace nada (visto en el código).
    8. La app no pide mantener la pantalla encendida (no hay `wakeLock`).
  - Espacio: la canción típica mide 51 caracteres de ancho y el 90 % hasta 70; a 1280 px sobra más de la mitad, caben los paneles sin tapar la letra.
  - **22 dic, JC: "Sí, todo"** → **HECHO en v382** (`focus.js`, nuevo): los ocho fallos arreglados y los dos paneles, *Songs* y *Mixer*, que se abren y cierran. Desde 1200 px caben los dos junto a la letra; de 1000 a 1199 uno a la vez; más pequeño, uno a la vez encima de la letra. El transpose de cada canción se recuerda mientras la app está abierta y no cambia el evento guardado. El tamaño de letra se recuerda en el equipo.
    - Probado en navegador a 1920×1080, 1366×650, 1280×776, 1024×1608, 1024×744, 800×330, 667×375, 390×844 y 360×740. Falta: tableta y teléfono reales con el Casio.
    - Anotado, sin arreglar (ya estaba antes): en teléfonos de 360 px de ancho, Library se sale 16 px a la derecha.
- [x] 3c. **22 dic, JC: "puedes deshabilitar reiniciar la app con scroll [...] que eso lo haga solo update si hay versiones nuevas reset app si no hay versiones nuevas"** → **HECHO en v383**: deslizar hacia abajo ya no recarga; el botón junto a la versión dice *Update to vN* si hay versión nueva y *Reset app* si no (recarga la misma, también sin internet). Se mantiene la actualización sola al abrir. En v384 el botón pasó al encabezado, visible en todas las pantallas (antes solo en Mixer, y en el teléfono de lado quedaba fuera). Falta probar el gesto en la tableta real.
- [x] 4. Library: letra y acordes cómodos en tableta. **22 dic, JC: "sigue con Library cómoda en tableta"** → **HECHO en v385**, solo tamaños y distribución: nombre y evento en una fila y controles en otra (la letra empieza 73 px más arriba a 1280×776); lista 31 % / canción 69 %; filas y botones de 44 px o más; índice de secciones junto a la letra sin tapar botones ni la barra; letras A–Z siempre a la vista; canción abierta marcada en las listas; el aviso del evento dice "Song 2 of 8" y solo ofrece *+ Add* si la canción no está; "Recientes" → "Recent".
  - Medido en nueve tamaños (1920×1080 a 360×740), sin desbordes. Los 16 px de más a 360 px (3b) quedaron arreglados. Falta: tableta real. En PC y teléfono la canción sigue alargando la página, como antes.
- [x] 4b. **22 dic, JC (capturas del índice de secciones y de las tarjetas del Mixer): "tiene problemas de ubicación / no ha necesidad de cambiarlos de posición si cambio entre u1, u2 y l"** → **HECHO en v386**: el índice sigue siempre a la letra (YouTube, versiones, evento, volver de otra pestaña). En Mixer, al cambiar de capa cada tono se queda en su tarjeta con su EQ, volumen puesto a mano, Mute y Solo; solo cambia la letra U1/U2/L. Al abrir la app el orden vuelve a U1, U2, L. Falta oírlo con el Casio.
- [x] 4c. **22 dic, JC: "para agregar una canción a un evento se debe preguntar al evento más reciente u otro?" → "Sí, que pregunte"** → **HECHO en v387**: *+ Add* (siempre visible) y el *+* de la lista del artista abren "Add to event": evento activo primero, luego del más reciente al más antiguo, y *New event*. Guarda versión y transpose de la canción abierta. No cambia el evento activo.
  - Arreglado de paso: una canción agregada a un evento publicado se perdía al reiniciar (`events.json` reemplaza la copia local); ahora se marca `added` y se conserva en ese equipo. El *+* del artista guardaba la versión de la canción abierta.
  - (Resuelto en 4d, v388) Lo agregado no pasaba a los otros equipos, y quitar una canción o borrar un evento publicado sigue volviendo al reiniciar (los cambios no se suben a GitHub; decisión de 5366bb9).
- [x] 4d. **22 dic, JC: "Sí, sincronizar"** (eventos entre equipos) → **HECHO en v388**, `events-sync.js`: `library/events.json` en GitHub es la copia común. Cada equipo envía solo sus cambios (`casio_events_ops`: create/delete/add/remove) sobre la copia más nueva, nunca su lista entera; si otro guardó en medio, relee y reintenta. Sincroniza al abrir, al cambiar algo, al volver a la app y al recuperar internet. Estado en la pestaña Events (tocar = sincronizar).
  - Leer no pide clave; compartir pide el token de GitHub de Presets en ese equipo. Los eventos que solo existían en un equipo no se suben solos: "Only on this device" + *Share with my devices*.
  - Probado con GitHub simulado y dos equipos (21 pruebas). **Falta:** el primer guardado real con el token de JC.
  - **Ojo al hacer push desde el PC:** la app ahora crea commits `chore(events)` en main; hacer `git fetch` antes y no editar `library/events.json` a mano con una copia vieja.
- [x] 4e. **22 dic, JC: "revisa esos eq, no se ven completos todos"** → **HECHO en v389**: el EQ del Mixer ocupa justo el alto que queda (`@container eq` en style.css) y las barras se lo reparten. Donde no caben los dos grupos, *More controls* muestra el segundo en lugar del primero y *Main controls* vuelve. Medido en 15 tamaños; en teléfono se sigue bajando para ver todo.
- [x] 4f. **22 dic, JC: "me refiero a tenerlos iguales como estaban antes pero mejores" / "se puede usar el tab, pero mejorando el diseño de los faders"** → **HECHO en v390** (reemplaza 4e y los cinco grandes de v373): la pestaña EQ muestra los 13 faders verticales y los 3 interruptores a la vez, en las 7 secciones de antes, sin *More controls*. Cada fader tiene nivel en el color de la capa, marca del valor propio del tono y botón para volver a él. En teléfono es una tira que se desliza de lado.
- [x] 4g. **22 dic, JC: "por qué el mixer de focus muestra un pre mixer, nunca pedí eso." → "Abrir el Mixer real"** → **HECHO en v391**: se quitó el panel reducido de Focus (v382); su botón *Mixer* abre el Mixer completo y el botón *Focus* del Mixer vuelve a la misma canción. El panel *Songs* sigue igual. Dentro de Focus ya no hay volúmenes, Mute, Octave ni Panic. No volver a poner un mixer reducido.
- [x] 4h. **22 dic, JC (dictado): un botón "random" para practicar un artista: un evento temporal o virtual, no registrado, con todas sus canciones, para tocarlas al azar en Focus** → **HECHO en v392**: *Random Focus* en la lista de cada artista. Baraja todas sus canciones sin repetir (`EventsMgr.random`, solo en memoria: no se guarda ni se sincroniza) y abre Focus con la lista. El evento activo vuelve al terminar: *End* en Library, elegir un evento o abrir una canción de otro artista. Al recargar la app la lista se pierde.
- [x] 4i. **22 dic, hecho por JC en Antigravity (v393–v394), revisado después aquí.** "panic debería estar tambien en focus, pero no lo llames panic" → botón **Silence** en la barra y en Focus. "u1 siempre en la izquierda, u2 central y l en la derecha, que cambien los tones" → tarjetas fijas; al intercambiar se mueven solo los tonos (reemplaza lo de v386). Mute y solo se quedan en la capa, ya no siguen al tono.
  - Verificado en navegador con MIDI simulado: Silence manda CC120/123/64 a las tres capas desde los dos sitios; tarjetas quietas al intercambiar; Focus en 5 tamaños. **No verificado:** en el Casio.
- [ ] 4j. **ABIERTO. 22 dic, JC: "revisa a detalle u1, u2, L, creo que pelean entre ellos para el sonido"; "el problema no es de volumen, si no como si las otras configuraciones de eq presentaran interferencias para los canales"; "será que el octave -1 defualtu está fallando en los otros u2 y L?"** (relacionado con §2.0)
  - Medido (MIDI simulado): cada fader del EQ llega solo al canal de su capa; el mismo tono recibe los mismos CC en U1, U2 o L; lo único que cambia al acompañarlo es CC7 (pad 78 con piano, 100 entre pads). Cambiar un tono reenvía a las otras dos capas solo la octava (RPN 0:2, mismo valor).
  - Guía del Casio, ES-99 a ES-101: Active DSP se aplica como máximo a dos partes a la vez, de fábrica U1 y U2, no L. Que afecte también a los tonos con DSP propio es hipótesis, sin confirmar. Polifonía 64 notas (32 en algunos tonos).
  - Falta: JC compara en el teclado con BYPASS EQ activado y desactivado, y usa Pitch check para la octava.
  - **22 dic, JC: "Pero está conectado a la tablet, no hay forma de enviar esa telemetría desde la tablet?" → "Sí, agrégala con micrófono".** HECHO (v395, `layer-test.js`): botón Layer test en el diagnóstico; toca el Casio, mide con el micrófono y sube solo números y mensajes MIDI a GitHub (el audio no sale de la tablet); sin token, copiar el resultado.
  - Cómo funciona: pestaña Presets → Layer test, unos 2 minutos. Rota los tres tonos cargados por U1, U2 y L (sin repetir), cada uno solo y A+B juntos, con EQ y con Bypass, dos veces; además pone el EQ de una capa al extremo mientras suena otra. Archivo: `telemetry/layer-test-<fecha UTC>.json`. El estado de la app no se guarda mientras corre y se restaura al terminar o cancelar.
  - Verificado en navegador con un Casio simulado que suena por el micrófono: sano, EQ filtrado de U2 a U1, sonido distinto en L y octava perdida en U2, cada fallo detectado; sin permiso, sin sonido, cancelar, sin token y token rechazado. **No verificado:** tablet y Casio reales, ni el envío real a GitHub.
  - **23 dic, JC: "ya hice el test, revisalo".** Leído `telemetry/layer-test-2026-12-23T19-03-37.json` (v399, Hall, octava -1; A = STAGE PIANO, B = ADV PIANO PAD, C = STRINGS PIANO). Subida real desde la app: funciona.
    - **Descartado con estos tonos:** el EQ de una capa callada no cambia a la otra (≤0,4 dB, dentro de lo normal); A y B suenan igual en U1, U2 y L (≤0,8 dB); la octava -1 llega igual a las tres capas. EQ contra Bypass: ≤0,7 dB.
    - **Encontrado:** A y B juntos pierden graves. El Do grave (nota 48) queda 8 a 9 dB por debajo de la suma esperada y unos 7 dB por debajo del piano solo, en las 4 tomas, con EQ y con Bypass; el Mi agudo (76), 5 a 8 dB menos. No es el EQ. Hipótesis: cancelación de fase entre dos tonos que llevan piano. El informe decía "same" porque solo mira el total (-1,1 dB): mejorar ese criterio.
    - ADV PIANO PAD suena 3,5 dB más fuerte que STAGE PIANO con el mismo CC7=100, y se mantiene mientras el piano decae.
    - **Sin medir:** C sonando (nunca sonó, solo rotó), tres capas a la vez, brass, SUS.
    - Falta: JC prueba de oído una capa de apoyo sin piano en el tono. Si mejora, evitar esas parejas; si no, probar unos cents de afinación en U2 y repetir el test.
- [ ] 4k. **22 dic, JC: "Mientras tanto ve revisando los Presets de eq mixer tome ambiente, revísalos todos".** Auditoría de los 764 tonos × 4 ambientes (solo revisión; el sonido no se cambia sin su OK).
  - **Revisado (764 tonos × 4 ambientes, solo cálculo y MIDI simulado; nada oído). No se cambió ningún perfil.** Bien: todos los tonos tienen perfil y respetan los límites; al cambiar Room llegan al canal correcto los 108 valores probados. Los perfiles son los mismos de la v325, salvo más chorus en pianos eléctricos.
  - **H1, 24 tonos mal clasificados:** ORGEL (es caja de música, mismo programa que MUSIC BOX; hoy órgano de tubos y volumen 88); OCTAVE PIANO 1–2 (como pad); VOICE PIANO (como coro) y NEW AGE PIANO (como pad); DSP MODULATED LEAD 1–3, SYNTH 1–3 y VOICE 1–3 (como piano con pad); CONTRABASS (como bajo; el GM va como cuerda solista); HARP & STRINGS (como arpa); FAST SYNTH-STRINGS (ataque +10, más lento); ER HU 1–4, SARANGI 1–2 y KEMENCHE (arco tratado como cuerda pulsada).
  - **H2, brillo:** 752 de 764 tonos suben el cutoff (+3 a +10) y 446 la resonancia; incluye 14 tonos MELLOW/WARM/SOFT. Con tres capas se suma en la misma zona: hipótesis para 4j. Además 7 tonos SLOW reciben ataque aún más lento.
  - **H3, Room:** las etiquetas no dicen lo que hace: "Studio (Dry)" tiene más reverb que "Live (Bright)" y Live no cambia el brillo. Jazz solo suma 0–4 de reverb; en 141 tonos es igual a Studio.
  - **H4, presets:** al cargar un preset con EQ a mano y cambiar Room, ese EQ se pierde (probado: cutoff 90 → 67 aunque se vuelva al mismo Room). `presets.json` en GitHub está vacío; los que haya solo en la tablet no se pudieron revisar, ni los EQ guardados por tono en ese equipo.
  - Orden propuesto: H1 y H4; H3; H2 solo después de Layer test y de oírlo. Falta: OK de JC.
- [ ] 4l. **22 dic, JC: "Sigue revisando a detalle, también revisa combinaciones, por ejemplo, a veces usos pad o strings o bass y se superponen notas, tendrá que ver con el Reverb?, revisa a detalle cada fader para cada preset".** Revisado.
  - Tabla de cada fader por perfil: `docs/REVISION_EQ.md`. Calculado y probado con MIDI simulado; nada oído. No se cambió la app.
  - **P1, pedal que no se suelta (error confirmado en el código y en simulación):** si con el pedal pisado cambia un tono, el Room o se reconecta, la app manda CC64 = 127 a U1, U2 y L aunque el pedal solo actúe en una, y al soltarlo nunca manda 0. En las capas donde el pedal esté desactivado en el Casio (guía ES-47) las notas pueden quedar sostenidas. **No verificado** en el teclado. Mientras tanto, Silence manda CC64 = 0 a las tres. Arreglo: respetar el canal del pedal y soltar lo que la app haya pisado.
  - **P2, reverb:** sí influye con pad y strings, no con bass (10). Cálculo relativo (volumen × envío, supone faders lineales): piano + WARM PAD = +5,9 dB de reverb sobre el piano solo; + STRINGS = +5,5; los tres = +8,1, con 85 % puesto por las capas de apoyo. Con el reverb de apoyo limitado a 16 bajaría a +1,2 / +1,5 / +2,4. El fader mueve cantidad, no duración: la duración la fija el tipo de reverb del Casio.
  - **P3, attack:** 140 tonos (pads, strings, coros) reciben +6 a +10 de ataque: entran tarde, cuando el acorde anterior aún suena.
  - **P4, la cola propia del tono (release):** la app no la controla (CC72 no se envía, por el SUS). Revisar en el Casio que SUS esté apagado.
  - **P5, registro:** la octava −1 es global; piano, pad y strings quedan en la misma zona, y un acorde en L por debajo del Do central baja a una zona donde las notas juntas suenan turbias. Es C2 de §2.0.
  - **P6, menores:** el vibrato no hace nada en 6 perfiles (123 tonos: rate/delay sin depth); pads y strings de apoyo llevan vibrato añadido (+4 a +6); en Live, coros y órgano de tubos bajan menos que el resto (40 → 35 frente a 40 → 28).
  - Orden propuesto: P1 y H1 (errores); luego, con Layer test hecho, P2 y P3 solo en capas de apoyo. Falta: OK de JC.
- [ ] 4m. **22 dic, JC (corrige 4l: no era bass): "era brass, perdón, tambien revisa otros casos donde reverb pueda afectar cuando esté usando sustain en el casio, activo el sustain manualmente en el teclado, tuve malas experiencias por eso no lo activo desde la app, pero reverb puede estar afectando strings, pad, leads, synth, brass, etc, revisa a detalle".** Regla: la app no activa ni controla el sustain. Revisado.
  - Tablas en `docs/REVISION_EQ.md` (sección SUS). Modelo de cálculo y MIDI simulado; nada oído. No se cambió la app.
  - **S1, la app no toca el SUS:** 12 acciones probadas, ninguna manda CC72 ni CC64 (sin pedal pisado). Pero cambiar un tono desde la app hace que el Casio devuelva la caída de esa capa a su valor recomendado (guía ES-63); Bypass, cargar un preset, reconectar y Layer test reenvían los tres tonos y afectan a las tres capas. Room, EQ, volumen, octava y Focus no.
  - **S2, reverb y SUS:** con SUS corto o apagado el reverb manda (strings: de 0,11 a 0,36 s; brass: de 0,11 a 0,23 s). Con SUS largo manda el propio SUS y el reverb añade poco (4 s: +5 %). Strings, pads, brass, leads, sax y órgano no decaen solos como el piano: con SUS el acorde anterior sigue a volumen pleno al empezar la caída.
  - **S3, combinaciones con brass:** piano + BRASS +3,2 dB de reverb sobre el piano solo; + STRINGS +6,7; + WARM PAD +7,0. En esas mezclas el pad o las strings ponen 55–58 % del reverb y el brass 22–23 %. Con las capas de apoyo limitadas a 16: +1,5 / +2,6 / +2,4.
  - **S4, volumen:** brass y synth-brass están como apoyo (igual que strings). Con strings sin piano quedan los dos en 100 y el pad en 90: ninguno destaca. Decidir con JC.
  - **S5, echo:** leads, EDM, arpegios y guitarras eléctricas llevan echo 8–12; las repeticiones se suman a la cola del SUS.
  - **Sin tocar la app:** el SUS se ajusta por capa en el Casio (guía ES-49, 0 a 9; 0 lo apaga en esa capa). Corrige P4: el SUS es intencional, no hay que apagarlo del todo. P1 (pedal) solo aplica si se usa pedal o si el Casio transmite el SUS como CC64, sin confirmar.
  - Propuesta: limitar el reverb solo cuando la capa acompaña a otra; el tono solo conserva su sonido. Falta: OK de JC.
- [x] 4n. **22 dic, JC: "para lo del token, no puedes poner un qr que escanee?, tengo github en mi telefono" → "Sí, agrega Show QR y Scan QR".** **HECHO en v396**, `token-qr.js` (botones en Presets → Presets on GitHub): el equipo que ya tiene el token muestra el QR y el otro lo lee con la cámara; el QR se crea y se lee en los equipos. El token solo se envía a GitHub para comprobarlo. El QR se oculta a los 60 s, al cerrar o al cambiar de app. Leer usa BarcodeDetector (Chrome en Android); en PC con Windows avisa que no puede. Probado con lector QR independiente (360 códigos), cámara y token simulados y 5 tamaños. **Falta:** JC lo prueba con teléfono y tableta reales.
- [x] 4o. **22 dic, JC: "antes de continuar ayudame con harmony, no muestras más notas para los otros grados, además necesito las escalas 5-3 y 3-5 para los dedos de las manos".** **HECHO en v397** (`harmony.js`): cada grado muestra las notas de su tríada, más extensiones (todas dentro de la escala) y, al tocarlo, *All chords* lista los 37 acordes de ese grado (antes solo los de la tonalidad). Nombres con bemoles donde toca (F mayor: Bb). Digitación de la escala elegida, dos manos, 12 tonalidades × 7 modos: derecha 3-5 (123 12345), izquierda 5-3 (54321 321); 4-4 si el pulgar caería en tecla negra (F derecha, B izquierda); desde tecla negra, los pulgares de la mayor con las mismas notas. Interpretación de "5-3 y 3-5" pendiente de que JC la confirme. Probado: 24 escalas contra la digitación habitual, 84 sin pulgar en negra, 4 tamaños.
- [x] 4p. **23 dic, JC: "mejora de lo de mano, usa 2 teclados y un color por dedo".** **HECHO en v398**: un teclado por mano (izquierda a la izquierda), cada tecla con el color y el número de su dedo, leyenda Thumb/Index/Middle/Ring/Little; recuadro propio `#harm-scale`. Probado: 168 teclados (12 × 7 × 2 manos) y 4 tamaños. Falta verlo en la tableta.
- [x] 4q. **23 dic, JC: "no se puede usar ambas cámaras para escanear el qr?, es decir, agrega la opción de cambiar de cámara".** **HECHO en v399** (`token-qr.js`): botón *Switch camera* en Scan QR, visible si hay dos o más cámaras. Empieza con la trasera; la frontal se ve en espejo. Con webcams que no dicen su lado pasa por todas. Si la otra no abre, vuelve a la anterior. Probado con cámaras simuladas y 5 tamaños. **Falta:** JC lo prueba con cámaras reales.
- [x] 4r. **23 dic: a la copia git de Drive le faltan objetos** (al menos `library/marcela_gandara_mi_peor_error`); `git fetch` falla con "did not send all necessary objects". GitHub está completo (clon nuevo, fsck limpio). **HECHO el 24 dic:** `.git` recreado limpio en `D:\git_repos\CasioController` (`git fsck --no-dangling` limpio) apuntando desde `I:\My Drive\3 Music\PIANO\CasioController`.
- [ ] 4s. **23 dic, JC: "podemos usar esos test para calibrar correctamente los preset de tone+ambiente? y probarlos con varios instrumentos para diferentes géneros musciales?"** JC: "Sí, empieza". Botón *Mix test* junto a Layer test (v400): 8 mezclas de worship, cada una en su Room, unos 4 minutos; no cambia ningún preset. Falta que JC lo corra en la tableta. Medir primero combinaciones reales por género (cada capa sola, por parejas y las tres), en el Room de cada una: balance de volumen, notas que se cancelan, cola del reverb y ataque. El test propone valores con antes/después; JC decide de oído y solo se guarda lo que apruebe. El micrófono mide comparaciones, no gusto, y depende de la sala y del parlante.
- [ ] 4t. **23 dic, JC: "ojalá puedar revisar todos los tonos+ambientes, y combinarlos en diferentes canales u1, u2 y L".** Plan: (a) recorrido de los 764 tonos uno por uno, por partes y que se pueda pausar y seguir; (b) los Rooms solo cambian reverb y chorus, así que se miden en una muestra por familia y no 764 × 4; (c) probar todas las parejas es imposible (unas 291.000), así que con los datos de cada tono se calcula el balance y solo se graban las mezclas reales; (d) en el Layer test A y B sonaron igual en U1, U2 y L, así que no hace falta repetir cada tono en las tres.
- [ ] 4u. **23 dic, JC: "no hay forma de copiar virtualmente al casio?, para poder hacer todas esas combinaciones desde acá".** Propuesta, sin programar: grabar cada tono una vez (audio, no solo números) y sumar las grabaciones en el PC para simular las parejas. Hipótesis: el Casio suma las capas sin alterarlas (sin compresor ni límite común) y arrancan siempre igual; validar primero con pocos tonos, comparando la suma con la mezcla real. Mejor por cable (LINE OUT o PHONES al PC). Por eso *All tones* (4t, v401, programado y probado con un Casio simulado, en la rama `tone-scan`) no se publica todavía: conviene hacer el recorrido una sola vez, ya con audio. **Conexión (23 dic):** el portátil de JC tiene un solo agujero de audio; hace falta un adaptador USB con entrada de línea estéreo (recomendado) o un divisor TRRS por el lado del micrófono (mono, solo para la prueba de 10 tonos). Espera a que JC lo consiga.
- [ ] 4v. **23 dic, JC: "tambien revisa lo de usar la app para otros sonidos y que sea la tablet/pc/telefono que lo emita, conecto por cable jack que salga a un adaptador y del adaptador al plus"; "es usar el virtual, pero a veces lo llamas synth, entonces es confuso"** → llamarlo siempre Virtual. Revisado, sin programar:
  - **Ya existe:** Virtual → PC sound → "What I play on the Casio also sounds on the PC" (apagado de fábrica): las teclas del Casio hacen sonar Virtual en el equipo donde está abierta la app.
  - **Conexión:** jack del equipo → cable estéreo 3,5 mm de 3 contactos → toma AUDIO IN del Casio (guía ES-236), o a la consola con adaptador 6,3 mm. El volumen de AUDIO IN no se ajusta en el Casio y no recibe su reverb. La guía no dice si AUDIO IN sale también por LINE OUT: comprobar.
  - **Solo Virtual, sin el Casio:** MENU → ajustes → Local Control Off en el teclado (guía ES-197); de fábrica On.
  - **Retraso medido en el PC de JC** (Chrome sin ventana): unos 5 a 14 ms de proceso más unos 42 ms que declara la salida de audio; se nota en piano, menos en pads y strings. Falta medir la tableta.
  - **Fallas encontradas:** con 30 notas fuertes Virtual pasa del máximo (pico 1,23) y puede distorsionar; su volumen es el de las capas del Casio, no tiene uno propio; en la app dice "PC sound" aunque suene en la tableta.
  - **JC: "sí". HECHO en v401** (`virtual.js`, `app.js`), en Virtual → Virtual sound: *Sound for the Casio keys* (una capa propia, aparte de U1, U2 y L; el Mixer no la cambia; cada tecla suena una vez aunque U1 y U2 la manden dos), cuatro mezclas (Worship pad, Soft strings, Choir pad, Shimmer pad), *Virtual volume*, protección contra distorsión sin retraso añadido, y el retraso que declara el equipo. Textos "PC sound" → "Virtual sound". Sigue apagado de fábrica.
  - Probado en navegador con teclas simuladas: capa, volumen, pedal, Silence, 45 notas fuertes sin pasar del máximo, 5 tamaños. **Falta:** JC lo oye en la tableta con el cable; nadie ha escuchado aún las mezclas.
  - **Pendiente:** sonidos grabados mejores (otro banco .sf2): elegir archivo, licencia y tamaño, y pedir permiso para descargarlo.
- [x] 4w. **23 dic, JC (dictado): "de que el virtual sea el motor pero el mixer sigue siendo el que administra, sea sonido de la tablet, o sea un sonido virtual que se agregue, o un sonido que tenga el Casio"; "para evitar lo que tienes ahora que es doble control de faders"; "sería duplicar trabajo y generar confusiones".** Además quiere poder usar el Casio como controlador, con el audio de la tableta a consola, amplificador o parlante. Propuesta, espera OK:
  - La lista del Mixer trae tonos del Casio y sonidos de Virtual; cada uno va a U1, U2 o L. Un solo volumen y un solo EQ por capa.
  - Capa con sonido de Virtual: suena en la tableta y el Casio calla esa capa (CC7 a 0; al volver a un tono del Casio se restaura).
  - La pestaña Virtual queda como teclado: teclas, escenas, Play on, división, sustain, retraso y cargar .sf2. Se quitan de ahí los volúmenes, las cuatro perillas, los sonidos por capa y lo agregado en v401 (*Sound for the Casio keys*, *Virtual volume*), porque pasan al Mixer.
  - Se conserva la protección contra distorsión; las cuatro mezclas pasan a la lista.
  - **JC: "Sí, hazlo". HECHO en v402** (`virtual.js`, `app.js`, `mixer.js`, `eq.js`, `presets.js`). Categoría VIRTUAL en el Mixer: 132 sonidos (4 mezclas y 128 instrumentos, nombres en inglés, marcados con V). Ids fijos: 1001–1128 y 2001–2004; los presets los guardan. En esa capa no salen Program Change ni EQ hacia el Casio, solo CC7 = 0.
  - También se quitó *What I play on the Casio also sounds on Virtual*: ya no hace falta, la capa con sonido de Virtual suena sola al tocar el Casio. Si en el Casio se elige un tono, esa capa vuelve al Casio con su volumen. Al cerrar la página se le devuelve el volumen.
  - Los perfiles de EQ por tono son para los tonos del Casio; en Virtual solo cambia la reverberación según Room (Studio 25, Live 32, Jazz 36, Hall 60: valores de partida, sin afinar de oído).
  - Layer test pide tonos del Casio en las tres capas (Virtual no sale por el Casio).
  - Probado en navegador con Casio simulado: lista, un solo fader, Mute, Solo, EQ, Room, intercambio, Bypass, reconexión, pedal, Silence, presets, escenas, 5 tamaños; Layer test sin cambios. **Falta:** JC con el Casio y la tableta reales. U2 y L deben estar encendidas en el Casio para mandar sus notas.
- [x] 4x. **23 dic, JC: "en desktop guardé unos sf2, renombralos mejor y subelos a la app"** → **v403**. Renombrados en el escritorio: *Ambient Worship Guitar* (62 MB), *Nord Grand Elegance* (157 MB), *Worship Piano Reverb* (81 MB).
  - **23 dic, JC: "no has renombrado y reubicado los sf2 del escritorio?"** → copiados a la carpeta de Drive `3 Music/PIANO/Virtual Sounds` (fuera del repositorio), idénticos a los del escritorio. JC: "la idea era cortarlos" → los del escritorio pasaron a la papelera de reciclaje.
  - **No se subieron a GitHub:** el repositorio es público, los archivos no traen autor ni licencia y uno parece grabado de un Nord; además GitHub no acepta archivos de más de 100 MB. En cambio, la app guarda archivos .sf2 propios en cada equipo: Virtual → Virtual sound → *Add your own sounds (.sf2)*, varios a la vez, con *Remove*.
  - Salen primero en la categoría VIRTUAL del Mixer y van a U1, U2 o L como los demás. El id sale del nombre del archivo: con el mismo nombre en otro equipo, los presets lo encuentran. Se cargan en memoria solo cuando una capa los usa.
  - Cambio: cargar un .sf2 ya no reemplaza todos los sonidos de Virtual, los suma. Si había uno cargado antes, pasa a la lista.
  - Probado en Chrome de PC con los tres archivos reales: afinación, nivel, los tres a la vez, recarga, preset, quitar, archivo dañado. **Falta:** agregarlos en el Chrome de JC y en la tableta, oírlos, y ver si la tableta puede con 300 MB a la vez.
- [x] 4y. **23 dic, JC: "esos sonidos virtuales se escuchan con poco volumen, comparados a los del casio, estoy usando la configuración jack sale de la tablet y se conecta al casio por audio in"** → **v404**: salida de Virtual más alta, sin control nuevo: unos 13 dB en notas sueltas y 10 dB en acordes, con un compresor que evita la distorsión (+6 ms de retraso). Medido en PC: tres capas con acordes fuertes, pico 0,85 de 1. **Falta:** que JC lo oiga por AUDIO IN. Si aún queda bajo: bajar las capas del Casio en el Mixer y subir el volumen general.
- [x] 4z. **23 dic, JC: "no tienes que forzar los db, no quiero saturar los parlantes del casio, quiero que el volumen sea como si estuviera tocando un sonido directamente del casio"; "como hacemos con el sustain de los sonidos virtuales, virtual tambien tiene que respetar el octave, transpose, etc?, quiero que usen el mismo del casio, que lo lean del casio y la app (transpose y octave pero calibra las octavas de los virtuales)"** → **HECHO en v405**:
  - **Volumen:** se quitó la ganancia forzada y el compresor de v404. Los 128 instrumentos quedaron igualados al piano de Virtual (medidos con un acorde). Botón nuevo *Match the Casio volume* (Virtual → Virtual sound): toca el mismo acorde en el piano del Casio y en el de Virtual, los compara con el micrófono (18 s) y ajusta Virtual, entre 0,2 y 3. Se guarda por equipo (`casioVirtualGain`; sin igualar, 2). Si no alcanza, pide subir el volumen del equipo.
  - **Sustain:** el pedal (CC64) ya se seguía. Ahora Virtual también sigue el SUS del Casio, que es Release (CC72), por capa. La app solo lo lee: no envía CC72 ni CC64. **Sin confirmar:** que el CT-S500 transmita CC72 al pulsar SUS; la línea "Sustain received from the Casio" lo muestra. Si no lo transmite, Virtual no puede saberlo.
  - **Octave y Transpose:** los de la app ya se aplicaban (RPN en el Casio, la misma suma en Virtual). Los del Casio cambian el número de nota que transmite, así que llegan solos. **Causa de octavas corridas:** cada tono del Casio trae su propio desplazamiento de octava (guía ES-88), que quedaba en la capa debajo del sonido Virtual. Ahora, al poner un sonido Virtual, la capa del Casio pasa a STAGE PIANO (sin desplazamiento) y sigue muda. Como todo cambio de tono, eso reinicia el SUS de esa capa.
  - Afinación medida: los 128 instrumentos, las mezclas y los tres .sf2 de JC están en su octava. En la prueba real del Casio (telemetry 23 dic) la nota 60 con octava −1 suena 48, igual que en Virtual.
  - Probado con Casio simulado. **Falta JC:** Match en la tableta, SUS, y Octave/Transpose del propio Casio.
- [x] 4aa. **23 dic, JC (captura de Virtual): "con los nuevos cambios en mixer, muchas de estas cosas no son redudantes?"** → JC: "Sí, quítalos" → **HECHO en v407**:
  - Se quitaron las escenas (Piano, Piano + pad, Organ, Strings), *Play on*, *Change* y el título. Las tarjetas son ahora tres botones U1, U2 y L con el nombre del tono; solo eligen qué capas tocan las teclas de la pantalla.
  - Automático: los tonos del Casio suenan en el Casio y los de Virtual en el equipo. Sin Casio conectado, sus tonos se imitan en el equipo y la pantalla lo avisa.
  - *Split* solo aparece con L y una capa Upper encendidas. Las teclas son más altas.
  - **Pendiente con el paso 5:** pasar las cuatro escenas a Presets, si JC aprueba ese diseño. Tonos (U1/U2/L): Piano 1; Piano + pad 1/490/271; Organ 92/517/215; Strings 271/517/266.
- [x] 4ab. **23 dic, JC: "la tablet está reenviando audio al casio cuando toco sonidos del casio, revisa porque tengo esa duda"; "debe haber una forma de apagar el virtual, no siempre tengo el cable conectado"** → **v406**.
  - **Audio:** medido en PC con teclas simuladas en las tres capas y el pedal pisado: con tonos del Casio salen 0 notas y silencio. Solo suena la capa que tiene un sonido Virtual (también al volver a un tono del Casio queda muda).
  - **Botón *Virtual: On / Off*** en la barra del Mixer; se recuerda por equipo. Off: el motor de audio se detiene, la categoría VIRTUAL se oculta y las capas con sonido Virtual pasan a un tono parecido del Casio (los presets también). On: vuelven los sonidos que había, con el volumen puesto a mano.
- [x] 4ac. **23 dic, JC: enlace público de *Virtual Sounds* en la app, y lag de Virtual por Bluetooth.** Resumen de la conversación:
  - **Pedido:** poner en Virtual un enlace público a la carpeta de Drive para descargar los .sf2 desde cualquier equipo. JC: "no, que el link público aparezca en virtual, y ahí me redirija a descargar los sf2".
  - **Tropiezo:** la cuenta de Google conectada al plugin de Drive no veía la carpeta `Virtual Sounds` (la ruta `I:\My Drive` es de otra cuenta), así que no se podía crear el enlace desde aquí. JC pegó el enlace él mismo: https://drive.google.com/drive/folders/1tqPlaWv5NEmuMop0cL3eTfbyYLco4HwM
  - **HECHO** (sin subir la versión, v408): en Virtual → Virtual sound, debajo de *Add your own sounds (.sf2)*, botón **Download Virtual Sounds (.sf2)** que abre la carpeta en otra pestaña (`index.html`; estilo `.vk-link` en `style.css`). Verificado con captura en el navegador (servidor local): el botón se ve y apunta a ese enlace.
  - **No se puede descargar y usar sola:** Drive no deja que una página web descargue sus archivos (CORS) y para archivos grandes (62, 81 y 157 MB) devuelve una pantalla de confirmación, no el archivo. JC eligió quedarse con el enlace. Flujo: descargar en el equipo → *Choose Files* en *Add your own sounds* → salen primero en la categoría VIRTUAL del Mixer (solo en ese equipo; hay que repetirlo en cada uno). Alternativa descartada por ahora: subirlos a un Release de GitHub y bajarlos desde la app.
  - **Publicación:** la carpeta del proyecto se renombró a `1. Piano` y se volvió a `PIANO`; con el nombre nuevo el asistente no podía ejecutar comandos. El primer `git push` falló: la copia de Drive estaba 20 commits por detrás de GitHub (v400–v408) aunque sus archivos ya coincidían con GitHub. No se forzó nada: se deshizo el commit local y se publicó sobre la versión remota desde un clon temporal (commit `430a132`, 3 líneas). La copia de Drive sigue marcando "atrasada"; `git pull` la actualiza (relacionado con 4r).
  - **Lag de Virtual con Bluetooth (JC):** MIDI por cable (el cable USB original está dañado, usa adaptador) y el audio de la tableta va al parlante del Casio por el **adaptador Bluetooth de audio del Casio**. Virtual suena tarde respecto a los tonos del Casio. Causa: el Bluetooth de audio (A2DP) suma unos 150 a 300 ms (estimado, sin medir); lo declarado por la app en el PC era unos 40 ms. El contexto de audio ya usa la latencia mínima del navegador (`app.js`), así que no hay ajuste de software que lo arregle.
  - **Decisiones de JC:** no retrasar el Casio (descartado: retrasar las notas del Casio para alinearlas). "Toca por cable, no hay de otra manera": **audio por cable** de la tableta a AUDIO IN del Casio (jack 3,5 mm o adaptador USB-C), como en 4v. Mientras use Bluetooth, dejar el piano en el Casio y usar Virtual solo para pads y cuerdas lentas. Ofrecido y sin pedir OK: aviso en *Virtual sound* que mida la latencia de salida y recomiende cable si pasa de 100 ms.
  - **Falta JC:** conseguir el cable de audio, cambiar o arreglar el cable MIDI, y cargar los .sf2 en la tableta.
- [ ] 4ad. **23 dic, JC en Antigravity (v409–v411), revisado el 24 dic en v412.** Conversación: "Google Drive Virtual Sounds Link".
  - **JC:** "ya tengo el cable, pero los sonidos virtuales siguen sonando muy bajos de volumen"; "que tal si haces test en settings?"; "ni subiendo el volumen al maximo se escuchan bien" → "perdón el volumen de la tablet estaba bajo".
    - v409 (`b758c0cf`): *Virtual level test* en Settings → Tests; iguala los .sf2 al piano de Virtual, sin micrófono ni cable. v410 (`ce750cda`): control *Virtual output level* en Virtual → Virtual sound; Match llega hasta 8×.
  - **JC:** "los sonidos virtuales se escuchan peores que los de casio, se supone que la idea era tener sonidos más realistas"; "tanto los tuyos como los míos suenan muy mal y su sustain es muy malo"; "quiero instrumentos reales"; "por lo general usa la tablet android y mi telefono android para tocar en vivo o en prácticas grupales" → v411 (`06a40ef7`): piano SPLENDID GRAND (Steinway muestreado) y reverb en todo Virtual.
  - **Fallos encontrados en la revisión y corregidos en v412:**
    - El level test no acertaba nunca: el volumen MIDI actúa al cuadrado y corregía el doble. Dejaba Worship Piano y Nord unos 2 dB desviados y decía "limit was reached" sin ser cierto. Ahora los tres .sf2 quedan a menos de 0,5 dB (90, 89 y 73). **Quien lo haya corrido antes debe repetirlo.**
    - SPLENDID GRAND sonaba unos 10 dB más fuerte que el piano de Virtual, así que Match no servía para él. Igualado.
    - Pedal pisado + cambio de tono dejaba el sustain del piano enganchado. No seguía SUS (CC72), Cutoff ni Reverb. Ahora sí. Siguen sin efecto en él: Resonance, Attack, vibrato, Chorus, Echo y pitch bend.
    - La reverb nueva sonaba aunque Reverb estuviera en 0. Ahora sigue el fader (40 = como en v411). Los sonidos del motor comparten una sala: manda la capa Virtual con más Reverb.
    - Silence no cortaba la cola de la reverb ni la del piano. Ahora corta; el piano vuelve a sonar a los 0,5 s.
    - Sin internet el piano no cargaba (el código venía de un CDN y sin versión fija). Ahora `smplr.min.js` 1.3.0 (MIT) va dentro de la app. Las muestras (dominio público, Akai) se bajan la primera vez que se usa: **hay que elegirlo una vez con internet en cada equipo**. Mientras carga dice "loading…".
  - Probado en PC con Casio simulado y los tres .sf2 reales; también sin internet. **No probado en el Casio ni en la tableta.**
  - **PENDIENTE, sin resolver — JC: "tiene lag", "tiene latencia"** (última frase de la conversación, sobre SPLENDID GRAND en la tableta). Falta el dato: qué ms marca *Virtual → Virtual sound → Delay of this device*. Pedir `latencyHint: 'interactive'` (lo ofrecido por Antigravity) no cambia nada: ya es el valor por defecto. Mientras tanto: piano en el Casio, Virtual para pads y cuerdas.
  - **PENDIENTE — calidad:** JC no ha dicho si SPLENDID GRAND y la reverb le suenan bien. Solo hay piano real; faltan otros instrumentos muestreados si los quiere.
  - **PENDIENTE JC:** en la tableta: Reset app hasta v413 o posterior, elegir SPLENDID GRAND con internet, repetir *Virtual level test* y después *Match the Casio volume*. Cambiar el cable MIDI dañado.
  - **PENDIENTE decidir (JC):**
    - El commit `06a40ef7` salió con su nombre y correo reales, igual que `f971f04d`: el repositorio es público. Causa: la identidad global de git del PC. Quitarlos exige reescribir el historial.
    - Las cinco carpetas temporales de Antigravity en %TEMP% (`casio-wt`, `-409`, `-410`, `-411`, `casio-push-411`) ya fueron borradas (24 dic).
    - El enlace público deja descargar los .sf2 a cualquiera que abra la app; su licencia no se conoce.
  - **Hallazgo anterior a Antigravity (v233), sin tocar:** si se cambia de tono con el pedal pisado, la app reenvía al Casio CC64 = 127 en esa capa. Choca con la regla de no enviar sustain; decidir con JC.
- [x] 5. Presets separados de los ajustes técnicos.
  - **23 dic, JC: "sigue con el mockup de Presets"** → mockup interactivo y privado: https://claude.ai/artifact/HgDitV2hzgQkKNJhSRaD2n. La app no se tocó (luego aprobado e implementado en v408).
  - Hoy la página empieza por el token, la conexión y las pruebas; los presets quedan abajo. Propuesta: dos pestañas dentro de Presets, como Tones y EQ en el Mixer. *Presets*: sonido actual, guardar, y una tarjeta por preset con sus tonos, Room, Transpose y Octave. *Settings*: Connection, GitHub, PA console y Tests.
  - No se quita ninguna función. Cambios de forma: el token de GitHub se escribe en un solo lugar (hoy hay dos); el botón *Save* de cada preset, que sobrescribe, pasa a llamarse *Replace*; la confirmación sale en la tarjeta; "Valor" y "Nota" pasan a inglés; *Copy result* sigue saliendo al terminar una prueba. Nuevo: la marca *Loaded*.
  - Hallazgo: `presets.json` en GitHub está vacío; ningún preset se ha guardado allí. Revisar en la tableta si hay presets solo en ese equipo.
  - **23 dic, JC: "separamos presets de mixer de settings?"; "por ejemplo que preset tenga su propio tab y que settings el suyo"** → **HECHO en v408**: *Presets* y *Settings* son dos pestañas del menú.
    - *Presets*: sonido actual, guardar y una tarjeta por preset (Load, Replace, Delete, marca *Loaded*). Las cuatro escenas de Virtual están abajo, en *Ready-made sounds*; no se guardan en GitHub y usan el Room, Transpose y Octave del momento.
    - *Settings*: Connection, GitHub (token en un solo lugar, QR), PA console y Tests. No se quitó ninguna función.
    - **Falta JC:** revisar en la tableta que aparezcan sus presets.
- [ ] 4ae. **25 dic, JC: "Gemini propuso usas mejoras, revisa si las podemos aplicar" → archivado en `propuesta Gemini web/archivo/2026-12-25/` (archivos originales conservados + `DECISIONES_Y_APLICACION.md`).** **HECHO en v413** (`app.js`, `virtual.js`, `eq.js`), solo las mejoras de 0 ms de latencia:
  - **Reverb mejorada:** IR estéreo de 2,4 s con reflexiones tempranas descorrelacionadas + `preDelay` de 22 ms + `HPF 180 Hz` + `LPF 4,8 kHz` en paralelo (incluye `SPLENDID GRAND`).
  - **Blends estéreo:** `CC10` Pan y `RPN 0:1` Fine Tuning (`fineTune` en `pcSynth`) en `WORSHIP PAD`, `SOFT STRINGS`, `CHOIR PAD` y `SHIMMER PAD`. El fader Pan del Mixer actúa relativo al estéreo.
  - **Curvas de velocidad:** tablas `Uint8Array(128)` por familia solo en Virtual (sin tocar el MIDI al Casio).
  - **Reverb y jerarquía por familia en Virtual:** `Virtual.roleOf(id)` mapea GM, blends, `SPLENDID GRAND` y `.sf2` propios (inferencia por nombre) a los roles de `eq.js`; `getToneEnvPreset` aplica solo `CC91` por familia/Room y deja el resto en neutro (`BYPASS_PROFILE`).
  - **No aplicados (conservados en la carpeta archivada):** `grandCutoffHz` continuo (en neutro 64 cortaba `SPLENDID GRAND` a ~2,86 kHz), `DynamicsCompressorNode` (+6 ms latencia), EQ maestro fijo de 3 bandas y multiplicadores ×2,2–2,5 en `adaptProfileForVirtualEngine` (en SF2/SpessaSynth esos CCs son relativos).
  - **Falta JC:** probar v413 de oído en la tableta y el Casio (reverb, blends estéreo, curvas de velocidad y nivel de reverb por familia). Puntos concretos de la conversación de Antigravity "Revisión Y Documentación De Mixer MIDI":
    1. `SPLENDID GRAND` + `WORSHIP PAD`: que los acordes graves sigan claros y el pad abra sin mover el piano.
    2. Pasar de un blend a un tono GM: que no quede desafinado.
    3. Reverb en Live y Hall: `SPLENDID GRAND` (15 / 36) frente a `SOFT STRINGS` (28 / 52) y `WORSHIP PAD` (34 / 59).
    - Repetir *Match the Casio volume*: con la curva nueva el piano de Virtual suena algo más fuerte a la misma fuerza (90 pasa a 96), y lo guardado antes de v413 queda un poco desviado.
  - **Revisado el 26 dic en Claude Code** (GitHub, página publicada y copia de Drive idénticas en los archivos cambiados). Medido en PC con el motor real, sin Casio: el desafine responde (+20 pedidos, +20 medidos) y vuelve a 0 al pasar de blend a GM; los blends abren a izquierda y derecha y Pan los mueve; `SPLENDID GRAND` suena y Silence lo corta. Antigravity solo lo había probado con un motor simulado.
  - **Límites conocidos, sin tocar:**
    - La reverb por familia vale con una sola capa Virtual del motor. Con dos, comparten sala y manda la que tiene más: bajo solo 10, bajo + `WORSHIP PAD` 48 para los dos (Studio). `SPLENDID GRAND` sí tiene la suya. Arreglarlo pide un envío de reverb por capa; decidir si de oído molesta.
    - Las muestras de `WORSHIP PAD` ya venían desafinadas (cuerdas −8, coro +13 cents en La4); con el ±5 añadido quedan cerca de −12 y +16. Si suena desafinado, bajar ese ajuste.
    - (Corregido en v414) `inferRoleFromName`: un .sf2 llamado "E.Piano" se toma como piano y "Pipe Organ" como órgano eléctrico. No afecta a los tres .sf2 de JC.
    - (Hecho en v414) `VIRTUAL_ROOM` en `eq.js` ya no se usa; quitar en un próximo cambio.
  - **Sin revisar:** `PROPUESTA_EQ_Y_DSP_VIRTUALES.md.gdoc` es un enlace a Google Docs y nadie lo ha leído; solo se evaluaron los tres `.js`. Falta que JC pegue el texto o confirme que dice lo mismo.
- [x] 4af. **26 dic, JC:** "lo de la foto [índice A–Z #] siempre debe estar en las búsquedas de canciones y/o eventos, escribo algo y de una se pierde"; "tambien revisa las propuestas de gemini web, además revisa a detalle los sonidos virtuales, y tambien su sustain virtual". **HECHO en v414** (falta que JC lo oiga).
  - **Índice A–Z #:** sale siempre en Songs (artistas, búsqueda, sin resultados, canciones de un artista) y en Events; las letras sin nada quedan apagadas. Las letras de canciones que llegaban tarde de una búsqueda anterior ya no repintan la lista. Probado en 4 tamaños (teléfono vertical y horizontal, tableta, PC) en el navegador; no en los equipos de JC.
  - **Sustain, fallos corregidos:**
    - El botón *Sustain* de la pestaña Virtual solo sostenía las teclas de la pantalla; ahora también las notas Virtual tocadas en el Casio. No envía nada al Casio. Al cambiar de tono, las notas sostenidas con el botón se sueltan (con el pedal siguen).
    - Los .sf2 *Ambient Worship Guitar* y *Worship Piano Reverb* traen un release de 0,1 s y se cortaban en seco, y SUS no podía alargarlos. Ahora tienen 1 s, el del piano de Virtual. Se aplica al cargarlos: no hay que volver a añadirlos.
    - SPLENDID GRAND: SUS llegaba solo a 2 s; ahora a 6 s. Con SUS largo, después de *Silence* quedaba mudo hasta 2 s; ahora suena enseguida.
  - **Reverb por capa:** antes había una sola para U1, U2 y L y mandaba la capa que tuviera más (un bajo recibía la del pad). Ahora cada capa tiene su envío. El motor sumaba además una reverb interna propia: apagada.
  - **Medido con el motor real (PC, sin salida de audio):** 120 sonidos GM (0–119; sin 120–127, efectos). Ninguno mudo. Los que se apagan solos (marimba, pizzicato, woodblock, etc.) lo hacen por naturaleza. Afinación revisada en 15 notas de 6 sonidos: bien; el CHOIR AAHS baja unos 15 cents en C3–D3 (muestra original). *Ambient Worship Guitar* midió +28 cents en C4 en una sola medición: **confirmar de oído**.
  - **Gemini web:** no hay archivos nuevos. Se corrió su `audit-matrix.js` en una copia (10 764 combinaciones): solo marca avisos de los tonos del Casio que ya están en 4k–4m (VOICE PIANO, NEW AGE PIANO, ORGAN PAD y GM TIMPANI; Jazz con la misma reverb que Studio; bajos con reverb en Hall). No se cambió el EQ del Casio. Se mantienen las decisiones de `DECISIONES_Y_APLICACION.md`. El `.gdoc` sigue sin leer: falta que JC pegue el texto.
  - **Límite:** los sonidos GM salen de un archivo de 324 instrumentos con muestras cortas; el sustain ya funciona, pero su realismo no cambia. Para más realismo hacen falta más instrumentos muestreados como SPLENDID GRAND (candidatos: cuerdas, órgano, EP). Lo decide JC.
  - **Falta JC:** Reset app hasta v414 y oír en la tableta y el Casio: SUS y pedal con Virtual, botón Sustain, la reverb por capa y los dos .sf2.
- [x] 4ag. **26 dic, JC:** "Cuerdas. Busco cuerdas reales con licencia libre y las agrego como SPLENDID GRAND" (eligió cuerdas como primer instrumento muestreado). **HECHO en v415**: tono *STUDIO STRINGS* en VIRTUAL (id 2006). Falta que JC lo oiga.
  - **Origen:** VSCO 2 Community Edition, de Versilian Studios, licencia CC0. Secciones de violines, violas y chelos, y un contrabajo solista: 50 notas grabadas. En cada tecla suenan dos secciones; por encima de D6 solo violines.
  - **Archivos:** `sounds/strings.ogg` (5 MB) y `sounds/strings.pdta`, hechos con `tools/build-strings.mjs`. Originales (125 MB) en `D:\CasioController (Local)\strings-src`; se pueden volver a descargar. Si cambian los archivos hay que subir el número `?3` y `LENGTH` en `loadStrings` (`virtual.js`; desde v416, en `BUILT`).
  - **Diferencia con SPLENDID GRAND:** usa el motor normal, así que obedece todos los controles de la capa. Se descomprime al elegirlo, no al tocar, para no cortar el sonido.
  - **Medido (PC):** carga en 1 s, 70 teclas (E1 a C#7) sin ninguna muda, afinación en general a menos de 10 cents, sostiene sin fin con pedal, 192 voces sin retraso, funciona sin internet después de la primera vez. El ataque llega en 20–60 ms en la mayoría de las teclas y hasta unos 110 ms en las más agudas. **Sin medir en la tableta:** en memoria ocupa unos 32 MB, y hasta unos 64 MB más mientras se tocan todas las teclas.
  - **Falta JC:** Reset app hasta v415, elegirlo una vez con internet y oírlo en la tableta con el Casio. Siguientes candidatos: piano eléctrico y órgano.
- [x] 4ah. **26 dic, JC:** "Piano eléctrico. Busco un piano eléctrico grabado y libre, y lo agrego igual; el órgano queda para después". **HECHO en v416**: tono *STUDIO RHODES* en VIRTUAL (id 2007). Falta que JC lo oiga.
  - **Origen:** jRhodes3d, de Jeff Learman: Rhodes Mark I Stage 73 de 1977. 65 grabaciones, hasta 5 niveles de fuerza por nota. Licencia CC BY 4.0: obliga a dar crédito; está en Virtual › Virtual sound y en `sounds/README.md`. **No quitarlo.** Descartado por ahora: Wurlitzer EP200, Pianet T y CP80 de Greg Sullivan (CC BY 3.0), por si JC quiere otro piano eléctrico.
  - **Archivos:** `sounds/rhodes.ogg` (2,2 MB) y `.pdta`, hechos con `tools/build-rhodes.mjs`. Originales en `D:\CasioController (Local)\rhodes-src`.
  - **Para agregar otro instrumento:** un `tools/build-*.mjs` que use `tools/sf-pack.mjs`, y una línea en `BUILT` (`virtual.js`) con `length` (la imprime el script) y `v` (subirlo si cambian los archivos; la app borra la copia vieja).
  - **Cambios sobre el original:** los primeros segundos son la grabación; después sigue un bucle con la caída medida en cada nota. Se emparejaron notas mucho más fuertes que sus vecinas (E5, 5 dB). Es mono, como el original: para abrirlo están Chorus y Reverb.
  - **Medido (PC):** carga en 1,3 s, afinación casi exacta desde D2, volumen igual al de los demás, pedal, SUS, botón Sustain y Silence bien; a la vez que STUDIO STRINGS en otra capa, bien. **Sin medir en la tableta.**
  - **Falta JC:** Reset app hasta v416, elegirlo una vez con internet y oírlo. Queda pendiente el órgano.
- [x] 4ai. **26 dic, JC:** "ahora agrega el órgano" (grabado y libre, igual que STUDIO RHODES). **HECHO en v417**: tono *STUDIO PIPE ORGAN* en VIRTUAL (id 2008). Falta que JC lo oiga.
  - **Origen:** órgano de tubos real de VCSL (Versilian Studios), grabado por Simon Dalzell, registro "Loud", 21 notas en estéreo. Licencia CC0.
  - **Por qué no es un Hammond:** no se encontró ninguno que sea a la vez grabado de un instrumento real y libre. Lo revisado: Don-Key B-2 y zynthian-b3 (sintetizados), Musical Artifacts (copias de Kurzweil, Akai, Yamaha o VB3, o sin origen), Polyphone (sin origen, pide registro), HamOrg (con copyright). FreePats y "Real Rotor Organ": ver 4aj.
  - **Si JC quiere el Hammond:** hacerlo sintetizado, con ruedas y Leslie propios (las muestras de Don-Key B-2 son CC0). No sería una grabación. Decide JC.
  - **Archivos:** `sounds/organ.ogg` (2,9 MB) y `.pdta`, hechos con `tools/build-organ.mjs`. Originales en `D:\CasioController (Local)\organ-src` (sus nombres están una octava abajo; el script lo corrige).
  - **Cómo responde:** la fuerza cambia poco el volumen (de 20 a 127 hay unos 7 dB), como en un órgano. Al soltar se apaga como en la sala. Cada nota ondula despacio (cerca de 1 Hz): es de la grabación. El registro "Quiet" se descartó: hasta 25 dB de diferencia entre notas.
  - **Medido (PC):** afinación de −5 a +2 cents, volumen igual al de STUDIO STRINGS, uniones del bucle sin saltos, pedal, Silence, dos capas a la vez y carga sin internet bien. **Sin medir en la tableta.** Con Virtual apagado usa PIPE ORGAN 1 del Casio.
- [x] 4aj. **26 dic, JC:** "Seguir buscando. Reviso FreePats y Real Rotor Organ, que hoy no pude leer" (Hammond grabado y libre). **REVISADO: ninguno se puede publicar en la app como grabación libre.**
  - **Real Rotor Organ (Indiginus):** sí es un Hammond B3 real de 1957 con Leslie lento (688600000), gratis y con versión .sf2. Pero su licencia prohíbe distribuirlo "in any way" (https://badger-terrier-fpjb.squarespace.com/support). **No subirlo nunca a este repositorio, que es público.** JC sí puede descargarlo y agregarlo como archivo propio en Virtual: queda solo en su tableta. Sin probar: no se descargó.
  - **FreePats, Electric Organ:** tres sonidos (Drawbar, Percussive y Rock organ), CC0, 6–12 MB. Son grabaciones del sintetizador setBfree, no de un Hammond real. Se pueden publicar si JC acepta un sonido sintetizado: https://freepats.zenvoid.org/Organ/electric-organ.html
  - **Falta JC:** elegir entre cargar Real Rotor Organ él mismo, agregar el de FreePats a la app, o las dos.
- [ ] 4ak. **26 dic, JC:** "descarga todos los virtuales posibles de freepats". **HECHO en v418, salvo el botón único (falta una clave de Google, ver abajo).**
  - **Carpeta pública "Virtual Sounds":** 61 sonidos nuevos, 4,6 GB, con sus licencias en "Licences". Son los 67 .sf2 de FreePats menos 7 versiones reducidas, y el acordeón, convertido de .sfz. Copia de trabajo: `D:\CasioController (Local)\freepats`.
  - **App (Virtual › Virtual sound):** "Not on this device yet" lista los sonidos de la carpeta que faltan en ese dispositivo. La lista es `sounds/drive.json`; tras agregar archivos a la carpeta: `node tools/drive-sounds.mjs` y commit. Niveles medidos en `tools/drive-levels.json`.
  - **Límite de Google:** una página web no puede leer Drive sin clave (403 comprobado). Sin clave, cada "Download" baja el archivo con el navegador y se agrega con "Add your own sounds". Con clave, un botón baja y agrega todos los faltantes de hasta 200 MB (1,2 GB) y los más grandes, uno por uno.
  - **Drive:** los 64 archivos ya están subidos y en la lista (26 dic). Salamander (1,3 GB) sin probar en la app.
  - **Falta JC:** crear la clave (Google Cloud: proyecto, activar Google Drive API, clave de API limitada a `https://jcgit-coding.github.io/*` y a Drive API) y pegarla en `DRIVE_KEY` de `virtual.js`. Es pública por diseño; por eso va limitada.
  - **Probado (PC, con la carpeta simulada):** bajar uno, bajar todos, detener y reanudar; los 55 tocan, casi todos al volumen del piano. **Sin probar:** contra Google con clave real, y en la tableta.
  - **Corregido:** el navegador no guardaba archivos de más de 133 MB (Nord Grand Elegance fallaba).
  - **Orden de JC (26 dic):** "debes guardarlos en el virtual sounds, la carpeta de drive que es pública, al app que descargue los sonidos virtuales faltantes (puede que haya descargado algunos en el dispostivio que esté usando)".
- [ ] 4al. **26 dic, JC:** "tambien consulta por otros free sonidos virtuales profesionales". **CONSULTADO** (licencias leídas en su origen salvo donde se dice). JC elige qué se agrega.
  - **Se pueden incluir en la app, como STUDIO STRINGS** (CC0, o CC BY con crédito):
    - Pianos: Yamaha C3 Headroom (CC BY 4.0, 134 MB), Steinway B de VCSL (CC0, 1,3 GB de originales), Osiris (CC0, 437 MB), Salamander, Yamaha C5 (CC BY 3.0).
    - Piano eléctrico: Wurlitzer EP200, Pianet T y Yamaha CP80 (Greg Sullivan, CC BY 3.0, 18 MB los tres).
    - Solistas: violonchelo Karoryfer/Bigcat (CC0, 126 MB), saxos MTG (CC BY 4.0, 100 MB); vientos y metales de VSCO 2 CE (CC0).
    - Otros: guitarra eléctrica Emilyguitar (CC0, 99 MB); arpa, vibráfono, campanas tubulares y armónica de VCSL (CC0).
  - **Solo para la tableta de JC** (gratis, no se pueden repartir): Headphonaut (.sf2 pequeños: pads, coros sintéticos, órgano Gospel Rotary Drawbars) y Real Rotor Organ (4aj).
  - **Con .sf2 completo:** GeneralUser GS (32 MB, General MIDI; su autor no asegura el origen de todas las muestras). MuseScore General (206 MB, MIT según una guía, sin confirmar en su origen).
  - **No sirven:** Pianobook (prohíbe convertir a otro formato), Decent Samples (no trae .sf2 y prohíbe repartir), G-Town Church (Sampling Plus 1.0), "Nord Pad Worship 4" y similares de Polyphone (dicen "public domain" sin origen; parecen copias de un Nord).
  - **No encontrado:** coro real ni pads de alabanza grabados, profesionales y libres.
- [ ] 4am. **26 dic, JC:** "split (lower) no está teniendo en cuenta el octave". **CORREGIDO en v419 (causa probable); falta que JC lo confirme en el Casio.**
  - **Causa probable:** la app mandaba el octave a las tres capas solo al cambiar octave, transpose o tonos. Al pulsar SPLIT o LAYER el Casio no avisa a la app; si ahí L vuelve a su afinación normal, nadie se la devolvía. No comprobado en el teclado (no estaba conectado).
  - **Ahora:** `Pitch.partPlayed` (`pitch.js`): cuando una capa empieza a sonar, o llevaba 4 s callada, recibe otra vez octave y transpose, solo en su canal. Son 5 mensajes; tocando seguido no se repiten. Necesita que el Casio mande las notas a la app (canales de fábrica: L = 3).
  - **Probado con un Casio simulado** que pierde la afinación de L al activar Split: se recupera con la primera nota (octave −1 y +1); las otras capas no reciben nada; no manda CC72; selftest de pitch bien.
  - **Si sigue pasando:** ver si el octave que mueve es el del Casio. Su cambio de octava "UPPER" (guía ES-87) no incluye LOWER, por diseño; para L hay que usar el de la parte (ES-88) o el Octave de la app. También cada tono trae su propia octava recomendada.
  - **26 dic, JC:** "creo que el split se da normalmente en F#3, pero como tenemos octava variando, puede afectarlo?" El punto (F#3 de fábrica, guía ES-197) no debería moverse: el octave de la app cambia la afinación, no las teclas. **Otra causa posible, sin comprobar:** en la zona grave el tono llega a su límite y deja de bajar ("con algunos tonos, las octavas no cambian en los extremos del teclado", guía, solución de problemas); con octave −1, y peor con bajos que ya traen −1. Prueba: tocar L con octave −1, 0 y +1; si sigue a +1 pero no a −1, es ese límite.
  - **26 dic, JC (confirma que L sí recibe el octave):** "L sí está recibiendo el octave, pero como tenemos defaul -1, se escucha muy grave, entonces por eso propongo calcular la tecla split en función del octave". **Revisado; JC elige.**
    - **Cálculo:** tecla de corte = F#3 − 12 × octave: −2 → F#5, −1 → F#4, 0 → F#3, +1 → F#2 (con transpose, restar también sus semitonos).
    - **Límites:** no se encontró un mensaje MIDI que mueva el Split Point del Casio (el PDF oficial ya da 404 y no se pudo releer; la revisión de §1.7 no lo menciona). Habría que ponerlo a mano (mantener SPLIT). Con F#4 la mano derecha queda con 31 teclas, y las teclas graves de L siguen sonando igual de graves.
    - **Alternativa DESCARTADA por JC:** octave propio para L (por ejemplo L en 0 con U1/U2 en −1), automático por el RPN de su canal, igual en Virtual. Cambia la decisión de §1 (octave global), así que necesita el OK de JC.
  - **26 dic, JC:** "si el F#3 es la tecla split por default cuando el octave está en cero, entonces cuando el octave está en menos 1 debemos mover la tecla split también 1/8 [una octava] hacia adelante". **HECHO en v420.**
    - Mixer, junto a Octave: "Split: F#4", calculado con `splitKeyFor` (`pitch.js`): F#3 − 12 × octave, entre C2 y C7. En el Casio se pone a mano (mantener SPLIT y girar el dial). El transpose no lo mueve.
    - Teclado de Virtual: el corte se mueve solo con Octave (antes estaba fijo en C4); *Split −/+* lo corre desde ahí, por semitonos, y ese ajuste se conserva al cambiar Octave.
    - Probado en el navegador: octave −2 a +2, ajuste manual y textos en 1280×800, 1024×768 y 375×812. **Falta JC:** poner F#4 en el Casio y decir si L queda bien.
    - **Decisión de JC (26 dic):** el octave es siempre el mismo para todas las capas; nada de octave propio para L. Lo que cambia con el octave es la tecla de Split: −1 octave = Split una octava más arriba.
  - **26 dic, JC:** "Probemos quitándole octave a split". Entendido así: L no sigue el octave (suena en 0) y U1/U2 sí. **HECHO en v421, a prueba.** Reemplaza por ahora la decisión anterior (un octave para todas las capas).
    - L suena siempre en octave 0; el transpose sigue en las tres capas. Igual en tonos del Casio (RPN del canal 3) y en Virtual. Split vuelve a F#3, fijo; si en el Casio quedó en F#4, hay que devolverlo a mano.
    - **Para volver atrás:** `SPLIT_TAKES_OCTAVE = true` en `pitch.js` (L sigue el octave y Split se mueve con él, como en v420).
    - *Layer test* pone las tres capas a la misma altura mientras mide.
    - Probado con Casio simulado: octave −2 a +2, transpose +3, L al volver a sonar, selftest de pitch y notas de Virtual; sin CC72. **Falta JC:** oírlo en el Casio y decir si se queda.
  - **26 dic, JC, tras la prueba de v421: "No, volver a v420".** **HECHO en v422** (código igual al de v420). **Decisión vigente:** el octave es el mismo para U1, U2 y L, y la tecla de Split se calcula con él (−1 = F#4). La constante `SPLIT_TAKES_OCTAVE` ya no existe; la prueba queda en el commit de v421 (`debe0f97`).
- [ ] 4an. **26 dic, JC:** "Revisa las propuestas de Gemini". **Revisado:** no hay archivos nuevos desde el 25 dic; lo aplicado en v413 sigue en la app (reverb con pre-delay y filtros, blends estéreo, curvas de velocidad, reverb por familia) y lo descartado sigue descartado por las mismas razones.
  - **Hallazgo, sin corregir (espera OK de JC, cambia el sonido):** `inferRoleFromName` (`virtual.js`, idea de Gemini) reconoce mal varios sonidos de FreePats, y eso decide su reverb por Room y su curva de fuerza. *Steel String Guitar* pasa por cuerdas, *Bagpipe* por órgano de tubos, *FM Piano 1 y 2* por piano acústico, *Synthesizer Percussion* por synth lead, *Choir Pad* por pad (aceptable). Las guitarras eléctricas van como acústica, y *Synth Bass* y *Lately Bass* como bajo acústico. 17 quedan sin familia (acordeón, clarinete, arpa, campanas, kalimba, ocarina, flauta dulce, xilófono, timbales, percusión...).
  - **Documento de Google sin leer:** pide la cuenta de Google de JC. Se abrió la página de inicio de sesión en el navegador de la app; falta que JC entre, o que pegue el texto.
- [ ] 4ao. **27 dic, JC (en remoto, sin tableta):** "empieza con los errores y luego los sonidos". **HECHO en v423 y v424; falta que JC lo oiga.** Errores: (1) pedal que no se suelta (4l P1); (2) EQ de presets que se pierde al cambiar Room (4k H4); (3) 24 tonos del Casio mal clasificados (4k H1); (4) familias de los sonidos de FreePats (4an). Luego sonidos: piano Yamaha C3 Headroom y Wurlitzer (4al).
  - **Errores: HECHOS en v423.** Probado en el navegador con un Casio simulado (volumen 9/9, pitch bien, sin CC72). **Falta JC:** oírlo en el Casio.
    1. **Pedal (4l P1):** la app repite el pedal solo en la capa por la que llegó y, al soltarlo, manda el 0 que faltaba. También lo suelta al reconectar el cable y con Silence. Supone que el Casio manda el pedal por el canal de cada parte; sin confirmar. En Virtual el pedal sigue valiendo para todas las capas.
    2. **EQ de presets (4k H4):** al volver al Room del preset, el EQ queda exacto; en otro Room se conserva lo movido a mano y solo reverb y chorus siguen al Room. Termina al cambiar de tono o con Reset. No toca los EQ guardados por tono.
    3. **24 tonos del Casio (4k H1):** ORGEL como campana (sube de 88 a 100); OCTAVE PIANO 1–2 como piano; VOICE y NEW AGE PIANO como piano con pad; DSP MODULATED LEAD y SYNTH como lead, y VOICE como voz; CONTRABASS, ER HU, SARANGI y KEMENCHE como cuerda solista; HARP & STRINGS como cuerdas (baja de 100 a 88); FAST SYNTH-STRINGS sin ataque lento.
    4. **FreePats (4an):** reglas por nombre en orden (`NAME_ROLES`, `virtual.js`): 63 de 64 con familia; solo queda sin ella FreePats General MIDI, que trae de todo.
  - **Sonidos: HECHOS en v424.** Dos tonos nuevos en VIRTUAL. Probado en el PC con el motor real. **Falta JC:** Reset app, elegir cada uno una vez con internet y oírlos en la tableta con el Casio.
    1. **HEADROOM PIANO** (id 2009): piano de cola Yamaha C3 de Bengt Nilsson, CC BY 4.0. Lleva su nombre original porque el autor lo pide: **no cambiarlo**. 120 grabaciones en estéreo: 30 notas con 4 fuerzas; se dejó fuera la quinta, la más fuerte. `sounds/headroom.*` (7,6 MB), `tools/build-headroom.mjs`.
    2. **STUDIO WURLITZER** (id 2010): Wurlitzer EP200 de Greg Sullivan, CC BY 3.0. 42 grabaciones, mono, 4 fuerzas. `sounds/wurli.*` (0,7 MB), `tools/build-wurli.mjs`.
    - **Créditos obligatorios:** en Virtual › Virtual sound y en `sounds/README.md`. No quitarlos.
    - **Cambios al Yamaha:** los micrófonos de cerca hacían saltar notas vecinas de un lado a otro (hasta 13 dB) y algunas sonaban hasta 9 dB distintas; se emparejaron. Los agudos venían hasta 40 cents altos: ahora unos 10–20.
    - **Medido:** volumen parecido al de SPLENDID GRAND y STUDIO RHODES, ninguna de 21 teclas muda, afinación de C2 a C6 dentro de 10 cents, pedal, Silence, dos capas a la vez y carga sin internet bien. El Yamaha tarda unos 2 s en cargar en el PC.
    - **Sin medir en la tableta:** el Yamaha ocupa unos 52 MB de memoria (las cuerdas, 32) y bastante más mientras carga. Si va lenta: quitar una fuerza o acortar notas en `build-headroom.mjs`.
    - **Virtual apagado:** el Yamaha usa STAGE PIANO del Casio y el Wurlitzer, 60'S E.PIANO.
    - Originales en `D:\CasioController (Local)\c3-src` y `ep-src`; se pueden volver a descargar.
- [ ] 4ap. **27 dic, JC:** "Muchas canciones tienen errores y/o no muestras las versiones ni usan las mejores versiones, por ejemplo, la de Poderoso Dios de Marcos Witt, así hay muchos ejemplos". **Acordes corregidos en v425; faltan las versiones, que importa JC.**
  - **Versiones (medido con las listas de La Cuerda, 27 dic):** 3.920 canciones venían del importador viejo, que guardaba una sola. A 1.434 les faltan 2.202 versiones de Letra y Acordes; 852 no muestran la que el sitio pone primero. Poderoso Dios: 6 de Letra y Acordes, la app tiene 1 (más la de Cifraclub).
  - **Canciones con versiones faltantes por artista:** marcos_witt 190, jesus_adrian_romero 137, marco_barrientos 132, hillsong_united 124, miel_san_marcos 94, danilo_montero 79, juan_carlos_alvarado 62, en_espiritu_y_en_verdad 54, ebenezer 52, marcos_brunet 47, new_wine 47, rojo 44, marco_vidal 37, coalo_zamorano 36, christine_dclario 34, marcela_gandara 31, barak 28, abel_zavala 26, jaime_murrell 24, elevation_worship 21, fernel_monroy 19, ingrid_rosario 19, ibi 18, bethel_music 15, israel_houghton 12, montesanto 10, twice 10, majo_y_dan 9, chris_tomlin 6, grupo_grace 6, toma_tu_lugar 5, art_aguilera 4, upperroom 2.
  - **Claude no descarga ni publica letras** (son de terceros y el repo es público): lo hace JC con Library → Import. Probar primero con marcos_witt + *Only one song* = poderoso_dios.
  - **Importador (v425):** solo pide lo que falta; nunca borra ni reescribe acordes; nombre de archivo = número en el sitio; conserva los datos del video; guarda calificación y votos; ordena como el sitio (si la primera no era de La Cuerda, sigue primera); un evento sin versión anotada queda fijo en la que usaba; espera 5 s entre consultas (robots.txt); un texto recortado no se guarda. Campo nuevo *Only one song*. Probado con páginas inventadas; **no probado** en GitHub Actions ni con el sitio real.
  - **Acordes que la app no reconocía (v425, `library.js`):** `E7(#9)`, `Gma7`, `E°`, `F♯m`, `FAdd2`, `C#m7b5`, `Dm7 (4x)`, bajo separado `Bb /D`... No se resaltaban y al transponer se quedaban en el tono viejo. 607 canciones mejoran. B# y E# se transponían medio tono abajo. En las tablaturas ya no se transpone el nombre de la cuerda. Los 4.150 textos transpuestos +5 sin fallos.
  - **Sin corregir:** 8 canciones sin acordes reconocibles (hillsong_united: evermore, for_who_you_are, selah, tu_mereces, you; jaime_murrell_grande_eres_tu, marco_barrientos_mesias_mi_salvador, rojo_quieromas_de_ti). 387 textos llevan el correo de quien los transcribió y unos 950 un saludo o comentario: falta OK de JC para quitarlos. `original_key` no coincide con los acordes en unas 2.700; solo afecta a *Match chart/Casio* con video (4 canciones lo tienen).
- [ ] 4aq. **27 dic, JC:** "Compara eq con el de la semana pasada, hoy suena muy raro".
  - **Comparado** (v366 del 20 dic contra v425, con un Casio simulado y los mensajes MIDI de las dos): el EQ base es igual en 740 de los 764 tonos, en las cuatro Room. Los otros 24 son los que v423 cambió de familia (OCTAVE PIANO, VOICE PIANO, NEW AGE PIANO, DSP MODULATED, ER HU...).
  - **Error encontrado (existía también en v366):** al abrir, los tres tonos de inicio recibían el EQ de los tonos de la última sesión. Ejemplo: STAGE PIANO con el ataque lento y la reverb de SLOW STRINGS. **Arreglado en v426:** cada tono arranca con su propio EQ, la Room guardada y lo movido a mano en ese tono.
  - **Diferencias que quedan contra v366:** desde v367, al arrancar, U2 y L ya no heredan el volumen de la sesión anterior (quedan en 100, el que les toca); desde v423 el pedal ya no queda pegado en U2 y L tras cambiar de tono.
  - **Posible resto:** si se movió un fader mientras el tono tenía el EQ ajeno, ese EQ quedó guardado como hecho a mano en ese tono. Se quita con *Reset* en la pestaña EQ, por capa y por Room.
  - **Falta:** que JC confirme de oído en el Casio y diga con qué tonos sonaba raro. No se comparó el audio de Virtual (la semana pasada no tenía sonidos propios en el Mixer).
  - **27 dic, JC: "revisa lo que falta del eq".** Con el Casio simulado, comparando lo enviado, lo guardado y lo que muestran los faders:
    - **Bien:** intercambiar capas (también con EQ y volumen a mano), Reset EQ, Mute, Solo, tres cambios de tono seguidos, tono y Room a la vez, Bypass, reconexión con otro puerto, presets (en su Room, en otra y de vuelta), sonidos listos, tonos Virtual y Virtual apagado/encendido.
    - **Error encontrado y arreglado (v427):** si el Casio se apagaba y se encendía con la app abierta, la app no le reenviaba nada: la pantalla mostraba unos tonos y un EQ que el Casio ya no tenía. Ahora, si el Casio falta más de 2 segundos, al volver recibe tonos, EQ, octava y transpose. Un corte más corto no reinicia los tonos.
    - **Falta:** probarlo apagando y encendiendo el Casio real; ver la medición de los controles de Virtual abajo.
    - **Controles en Virtual, medidos con una nota** (GRAND PIANO, STUDIO STRINGS, STUDIO RHODES, SPLENDID GRAND): Volume funciona en los cuatro. Cutoff oscurece al bajar, pero por encima de 64 no aclara. Expression funciona en todos menos SPLENDID GRAND. Attack y vibrato Depth no dieron cambio medible. En SPLENDID GRAND solo actúan Volume, Cutoff y Reverb. No se cambió nada.
- [~] 4ar. **27 dic, JC:** evento de hoy (`evt_domingo_20261227`): "adoraciones en A (mismas de domingo 22 Nov) Medley Cristo Jesús eres mi plenitud + Yahweh de Oasis Ministry"; "agrega rey de Christian dclario en E y rompe los cielos en G C D C".
  - Hecho (v428): las cuatro están en el evento. "Rompe los cielos" es canción aparte (`varios_rompe_los_cielos`, parte 6 del Medley Alabanzas sin tocar el texto, A con −2 = G C D C).
  - **Falta:** "Rey" solo tiene la tablatura de guitarra (v1). Las v2 y v3 del sitio, con letra y acordes en E, las importa JC: Artist `christine_dclario`, Only one song `rey`. El evento ya apunta a la v3 con transpose 0; mientras no exista, abre la v1.
  - JC en vivo ("Házlo tú"): el evento abre `chords_solo_acordes.txt` (acordes por sección, sin letra, en E, con enlace a La Cuerda). **Al importar la v3:** poner el evento en `chords_v3_lacuerda.txt` y preguntar a JC si la de solo acordes se queda.
  - v429: enlace que abre el importador con los datos puestos (`?view=library&import=christine_dclario&importSong=rey`); JC solo toca Import.
  - JC: "Usa la mejor versión de grande y fuerte de miel San Marcos". Agregada al evento (5.ª) con `chords_solo_acordes.txt` (acordes de la versión 7 del sitio, Am/C, sin letra). La biblioteca solo tenía la tablatura (v1). **Al importar** (`miel_san_marcos` / `grande_y_fuerte`): poner el evento en `chords_v7_lacuerda.txt`.
- [ ] 4as. (hecho en v430, falta oírlo) **27 dic, JC: "cuando todo varios capas de tones a la vez, siguen sonando raro, como si tuvieran un conflicto"** (sigue 4j y 4l). Revisado; sin cambios de sonido hasta su OK.
  - **Causa 1 (medida el 23 dic, 4j):** los tres tonos de arranque (v241, pedidos por JC) llevan piano: STAGE PIANO, ADV PIANO PAD y STRINGS PIANO. Los dos primeros juntos pierden unos 7 dB en el Do grave frente al piano solo. La app los trata a los tres como voz principal: volumen 100 los tres.
  - **Causa 2 (calculada, no oída):** con las tres capas, el reverb sube unos 12 dB (Hall) y 14 dB (Studio) sobre el piano solo; con WARM PAD y STEREO STRINGS, 10 y 11 dB. Las capas de apoyo llevan reverb 40-59 y ataque 70-74 (entran tarde).
  - **Propuesta:** (1) arranque con STAGE PIANO, WARM PAD (490) y STEREO STRINGS (271), que ya son el sonido listo *Piano + pad*; (2) cuando una capa acompaña a otra: menos reverb, sin ataque añadido y sin brillo extra; un piano con pad debajo de otro piano baja de volumen. Lo puesto a mano se respeta.
  - **Prueba de JC sin cambiar nada:** Presets, *Piano + pad*, contra los tonos de arranque.
  - **27 dic, JC: "Revisa a detalle".** Revisado en v429 con Casio simulado, cálculo y los datos del 23 dic. Sin cambios de sonido.
    - **Confirmado con la prueba real (4 tomas):** STAGE PIANO + ADV PIANO PAD: el Do3 queda 7,1 dB por debajo del piano solo y el Mi5 5,1 dB por debajo del más fuerte de los dos; el resto del acorde se suma bien. STRINGS PIANO sigue sin medir.
    - **Corrección de la causa 2:** los 12-14 dB de reverb no contaban que el sonido directo también sube. En proporción al sonido directo son 2,6 (Hall) a 4,7 dB (Live) con los tres de arranque y 2,3 a 4,1 con Piano + WARM PAD + STEREO STRINGS. Influye, pero menos de lo dicho.
    - **Causa 3 (cálculo):** 13 tonos híbridos (ids 8, 24-28, 62-64, 78, 80, 142, 563) cuentan como voz principal: volumen 100 al lado de un piano. En 10 de ellos (8, 24-28, 62-64, 142) la app sube el ataque a 70-74, y eso retrasa también el piano o la guitarra que llevan dentro frente al de U1.
    - **Bien (simulado):** al tocar no se duplican notas ni sale nada por el pedal; en 4 combinaciones cada capa recibe exactamente el EQ de la pantalla, en su canal.
    - **Dudas que solo el Casio aclara:** (a) tras 4 s sin tocar una capa, la app le reenvía el octave justo cuando empieza el acorde (3 capas = 15 mensajes); (b) el octave se manda 5 veces tras cambiar un tono porque el Casio lo borra al cargar, pero el EQ solo una vez, a los 150 ms: si el Casio también lo borra tarde, U2 y L se quedan sin él.
    - **Orden propuesto:** tonos de arranque; híbridos (volumen de apoyo y sin ataque añadido); reverb y brillo de las capas de apoyo; después las dudas (a) y (b).
  - **27 dic, JC: "Todo". HECHO en v430; falta que JC lo oiga en el Casio.** Código en `eq.js` (`layerProfile`, `layerPenalty`, `refreshLayerEQ`).
    - **Arranque:** STAGE PIANO, WARM PAD (490) y STEREO STRINGS (271). Reemplaza los de v241 (1, 8 y 24).
    - **13 tonos mixtos** al lado de un piano, piano eléctrico, guitarra u órgano: volumen 78. Solos, o con bajo o pad, siguen como voz principal en 100.
    - **Capa que acompaña** (también pads, cuerdas, coros, brass de sección): ataque y cutoff sin subir de 64 y reverb no mayor que el del tono al que acompaña. Se recalcula al cambiar el tono de otra capa. No aplica con solo un bajo, ni a tonos Virtual, ni en Bypass.
    - **Se respeta** lo movido a mano y los presets guardados (suenan como se guardaron en su Room).
    - **Probado (Casio simulado):** `tools/layer-eq-selftest.js` 18/18 dos veces, `mix-volume-selftest` 9/9, 12.208 combinaciones sin valores fuera de rango. Las dudas (a) y (b) siguen abiertas.
    - **Si el pad queda seco o flojo:** subir el tope de reverb en `layerProfile` o bajar `MIX_PENALTY.pad`. Versión anterior: commit f6e8b213 (v429).
  - **27 dic, JC: "Pero que pasa si después llega a usar esos tones?, vuelve a pasar el mismo problema?" y "Revisa a detalle".** Revisado en v430, por cálculo; sin cambios de sonido.
    - 36 tonos con piano acústico o eléctrico de cola (30 normales y 6 mixtos). Piano normal + mixto: 100/78, bien (180 parejas). **Sin cubrir:** dos normales juntos, 100/100 (435 parejas); dos mixtos sin otro piano, 100/100 y los dos con ataque retrasado (15, por ejemplo ADV PIANO PAD + STRINGS PIANO).
    - Que dos pianos normales se cancelen es hipótesis: solo se ha medido STAGE PIANO + ADV PIANO PAD.
    - **La app misma ofrece la pareja medida:** el sonido listo *Piano* (Presets) es STAGE PIANO + ADV PIANO PAD + ACOUSTIC BASS 1.
    - Do grave frente al piano solo según el volumen del segundo (cálculo con CC7 al cuadrado): 100 = -7,1 dB; 88 = -5,3; 78 = -4,0; 70 = -3,1; 60 = -2,2. Bajar el volumen reduce el choque, no lo quita.
    - **Propuesta, falta OK de JC:** un solo piano principal (el primero de U1, U2, L; uno normal antes que uno mixto), los demás a 78 y sin ataque añadido, salvo volumen a mano; y en el sonido listo *Piano*, WARM PAD en lugar de ADV PIANO PAD.
  - **27 dic, JC: "Sigue revisando a detalle".** Con Casio simulado:
    - **Error de la v430, corregido en v431:** con piano + ADV PIANO PAD + cuerdas, las cuerdas seguían el reverb del ADV PIANO PAD (40) y no el del piano (22). Prueba añadida: 19/19.
    - **Bien:** tono cambiado desde el propio Casio, siete cambios de tono seguidos, Mute, Solo, piano Virtual + ADV PIANO PAD y sonido listo *Piano*: lo enviado es igual a la pantalla.
    - **Límite:** la app no sabe si una capa está en Mute o apagada en el Casio; un ADV PIANO PAD en Solo sigue en 78 y se sube a mano.
    - **Otras familias:** dos órganos, dos pianos eléctricos o dos cuerdas van al mismo volumen. No hay ninguna medición de que choquen; no tocar sin medir.
    - **Un cambio de tono** manda 109 mensajes, 95 son del octave (19 veces, hasta 2,3 s después); el EQ sale una sola vez, a los 0,16 s. Si el Casio borra el EQ más tarde, no se recupera (duda b). Comprobar en el Casio antes de cambiarlo.
    - Siguen esperando OK: dos pianos normales, dos mixtos y el sonido listo *Piano*.
- [ ] 6. Arranger, Harmony y Trainer: revisar si basta con la base común.
