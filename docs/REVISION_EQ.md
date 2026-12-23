# Revisión de cada fader por perfil (v395, 22 dic 2026)

Los 764 tonos usan 60 perfiles. Valores que la app envía hoy, calculados con `eq.js`; **nada de esto se ha oído en el Casio**.
Cutoff a Vib. delay: diferencia respecto al diseño del propio tono (0 = sin cambio). Reverb, Chorus y Echo: cantidad de 0 a 127. Vol.: volumen al tocar junto a un instrumento principal.

| Perfil | Tonos | Vol. | Cutoff | Reson. | Attack | Vib. rate | Vib. depth | Vib. delay | Reverb Studio / Live / Hall / Jazz | Chorus | Echo | Ejemplos | Observaciones |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| piano | 25 | 100 | +3 | 0 | −3 | 0 | 0 | 0 | 22 / 15 / 36 / 26 | 0 | 0 | STAGE PIANO, CLASSIC GRAND | — |
| piano_pad | 18 | 100/88 | +6 | 0 | +6 | +2 | +2 | +6 | 44 / 31 / 55 / 48 | 14 | 0 | ADV PIANO PAD, OCTAVE PIANO 1 | entra tarde; reverb alto para acompañar |
| voice | 22 | 100/88/78 | +4 | −2 | +6 | +2 | +4 | +4 | 40 / 35 / 52 / 40 | 4 | 0 | VOICE PIANO, CHURCH LEAD | entra tarde; reverb alto para acompañar; vibrato añadido en acompañamiento; Jazz igual a Studio |
| synth_pad | 42 | 100/78 | +8 | +2 | +10 | 0 | 0 | +6 | 48 / 34 / 59 / 50 | 14 | 0 | NEW AGE PIANO, OLD TAPE PAD | vibrato sin efecto; entra tarde; reverb alto para acompañar; muy brillante |
| ep | 32 | 100 | +3 | 0 | −3 | +2 | 0 | 0 | 22 / 15 / 36 / 26 | 12 | 0 | AMP E.GRAND, MODERN E.G.PIANO | vibrato sin efecto |
| harpsi | 5 | 100 | +3 | +2 | −3 | 0 | 0 | 0 | 16 / 11 / 30 / 20 | 0 | 0 | HARPSICHORD 1, HARPSICHORD 2 | — |
| clav | 9 | 100 | +3 | +2 | −3 | 0 | 0 | 0 | 14 / 10 / 28 / 18 | 2 | 0 | CLAVI 1, WAH CLAV | — |
| mallet | 20 | 100 | +3 | +2 | −3 | 0 | 0 | 0 | 26 / 18 / 40 / 30 | 2 | 0 | VIBRAPHONE 1, AMBIENT VIBRAPHONE | — |
| bell | 7 | 100 | +3 | 0 | −3 | 0 | 0 | 0 | 32 / 24 / 44 / 32 | 2 | 0 | CELESTA, GLOCKENSPIEL | Jazz igual a Studio |
| organ_pipe | 11 | 88/78/100 | +5 | 0 | −2 | 0 | 0 | 0 | 40 / 35 / 52 / 40 | 0 | 0 | ORGEL, ORGAN PAD | reverb alto para acompañar; Jazz igual a Studio |
| organ | 37 | 100 | +4 | 0 | −4 | +4 | +4 | 0 | 24 / 17 / 35 / 28 | 16 | 0 | JS ORGAN, AMP ORGAN 1 | — |
| accordion | 12 | 88/100 | +5 | +2 | −6 | 0 | 0 | 0 | 20 / 14 / 34 / 24 | 4 | 0 | ACCORDION FRENCH 1, ACCORDION FRENCH 2 | — |
| guitar_acoustic | 15 | 100 | +3 | +2 | −3 | 0 | 0 | 0 | 22 / 15 / 36 / 26 | 6 | 0 | DYNAMIC NYLON GUITAR, DYNAMIC STEEL GUITAR | — |
| guitar_pad | 1 | 100 | +2 | −2 | +10 | +2 | +2 | +6 | 44 / 31 / 55 / 48 | 14 | 0 | GUITAR PAD | entra tarde; reverb alto para acompañar |
| guitar_12str | 1 | 100 | +3 | +2 | −3 | 0 | 0 | 0 | 24 / 17 / 38 / 28 | 6 | 0 | 12 STR.GUITAR | — |
| folk_pluck | 10 | 100 | +3 | +2 | −3 | 0 | 0 | 0 | 18 / 13 / 32 / 22 | 2 | 0 | MANDOLIN, UKULELE | — |
| guitar_clean | 14 | 100 | +10 | +2 | −6 | +2 | 0 | 0 | 22 / 15 / 33 / 26 | 18 | 8 | CLEAN LEAD GUITAR, CLEAN GUITAR 1 | vibrato sin efecto; muy brillante |
| guitar_dist | 13 | 100 | +10 | +5 | −10 | +2 | 0 | 0 | 20 / 14 / 31 / 24 | 8 | 8 | DISTORTION GUITAR 1, SOLO FEEDBACK GUITAR | vibrato sin efecto; muy brillante |
| guitar_drive | 21 | 100 | +10 | +5 | −8 | +4 | 0 | 0 | 22 / 15 / 33 / 26 | 12 | 8 | DOUBLE TRACK GUITAR, CRUNCH ELEC.GUITAR 1 | vibrato sin efecto; muy brillante |
| guitar_talk | 3 | 100 | +10 | +5 | −10 | +4 | +4 | 0 | 18 / 13 / 29 / 22 | 10 | 8 | TALK GUITAR OH-YEAH, TALK GUITAR UUH-WAH | muy brillante |
| guitar_synth | 2 | 100 | +10 | +4 | −4 | +4 | +4 | +4 | 26 / 18 / 37 / 30 | 18 | 8 | SOLO GUITAR SYNTH, GUITAR SYNTH | muy brillante |
| guitar_jazz | 5 | 100 | −3 | 0 | −3 | 0 | 0 | 0 | 24 / 17 / 38 / 28 | 6 | 0 | JAZZ GUITAR 1, JAZZ GUITAR 2 | — |
| guitar_mute | 4 | 100 | +3 | +2 | −3 | 0 | 0 | 0 | 16 / 11 / 30 / 20 | 2 | 0 | MUTE GUITAR, PHASER MUTE GUITAR | — |
| bass | 42 | 100 | +3 | 0 | −4 | 0 | 0 | 0 | 10 / 5 / 14 / 10 | 0 | 0 | ACOUSTIC BASS 1, ACOUSTIC BASS 2 | Jazz igual a Studio |
| bass_synth | 22 | 100 | +3 | +2 | −4 | 0 | 0 | 0 | 10 / 5 / 14 / 10 | 0 | 0 | SYNTH-BASS 1, SYNTH-BASS 2 | Jazz igual a Studio |
| strings_solo | 14 | 100/88 | +5 | +2 | +6 | +4 | +4 | +4 | 32 / 22 / 46 / 36 | 4 | 0 | SOLO VIOLIN, VIOLIN | entra tarde; vibrato añadido en acompañamiento |
| harp | 6 | 100 | +3 | 0 | −3 | 0 | 0 | 0 | 30 / 21 / 44 / 32 | 2 | 0 | HARP 1, HARP 2 | — |
| strings_ens | 20 | 88 | +5 | 0 | +6 | +4 | +4 | +4 | 40 / 28 / 52 / 40 | 4 | 0 | STEREO STRINGS, MELLOW STRINGS 1 | entra tarde; reverb alto para acompañar; vibrato añadido en acompañamiento; Jazz igual a Studio |
| pizz | 3 | 100 | +3 | 0 | −3 | 0 | 0 | 0 | 22 / 15 / 36 / 26 | 2 | 0 | PIZZICATO STRINGS, CELLO FINGERED | — |
| hit | 4 | 100 | +10 | +2 | −10 | 0 | 0 | 0 | 28 / 20 / 39 / 30 | 0 | 8 | ORCHESTRA HIT 1, ORCHESTRA HIT 2 | muy brillante |
| brass_solo | 17 | 100 | +5 | +2 | −4 | +4 | +4 | +2 | 24 / 17 / 38 / 28 | 0 | 0 | SOLO TRUMPET, TRUMPET 1 | — |
| brass_ens | 17 | 88 | +5 | +2 | −6 | 0 | 0 | 0 | 26 / 18 / 40 / 30 | 4 | 0 | FRENCH HORN SECTION, SYMPHONIC BRASS | — |
| brass_hard | 1 | 88 | +5 | +2 | −6 | 0 | 0 | 0 | 22 / 15 / 36 / 26 | 4 | 0 | HARD BRASS | — |
| synth_brass | 14 | 88/100 | +5 | +2 | −6 | 0 | 0 | 0 | 22 / 15 / 36 / 26 | 4 | 0 | SYNTH-BRASS 1, SYNTH-BRASS STAB | — |
| edm | 16 | 100/78 | +10 | +5 | −10 | 0 | 0 | 0 | 20 / 14 / 31 / 24 | 18 | 8 | TRANCE BRASS, TRANCE POLY LEAD | muy brillante |
| sax | 27 | 100/88 | +5 | +2 | −4 | +4 | +4 | +2 | 26 / 18 / 40 / 30 | 4 | 0 | SOLO TENOR SAX 1, SOLO TENOR SAX 2 | vibrato añadido en acompañamiento |
| reed | 12 | 100 | +5 | +2 | −2 | +4 | +4 | +2 | 26 / 18 / 40 / 30 | 0 | 0 | SOLO OBOE, SOLO BASSOON | — |
| flute | 25 | 100/88 | +5 | −2 | +4 | +4 | +4 | +4 | 34 / 24 / 48 / 38 | 4 | 0 | SOLO FLUTE 1, SOLO FLUTE 2 | vibrato añadido en acompañamiento |
| synth_lead | 55 | 100 | +10 | +4 | −6 | +2 | +2 | +4 | 22 / 15 / 33 / 26 | 16 | 10 | SAW LEAD 1, AMP SAW LEAD | muy brillante |
| pluck | 6 | 100 | +10 | −4 | −10 | 0 | 0 | 0 | 18 / 13 / 29 / 22 | 12 | 0 | TRANCE PLUCK, PROGRESSIVE PLUCK | — |
| seq_bass | 3 | 100 | +3 | +2 | −4 | 0 | 0 | 0 | 10 / 5 / 14 / 10 | 0 | 0 | VA SYNTH SEQ-BASS 1, VA SYNTH SEQ-BASS 2 | Jazz igual a Studio |
| lead_soft | 4 | 100 | +10 | −4 | −2 | 0 | +2 | +2 | 26 / 18 / 37 / 30 | 16 | 8 | SINE LEAD, VELO.SINE LEAD | — |
| arp | 8 | 100 | +10 | 0 | −10 | 0 | 0 | 0 | 24 / 17 / 35 / 28 | 16 | 12 | SEQUENCE SAW, SEQUENCE SINE | — |
| pad_strings | 15 | 78 | +10 | +4 | +10 | +6 | +6 | +6 | 40 / 28 / 51 / 44 | 14 | 0 | SYNTH-STRINGS 1, SYNTH-STRINGS 2 | entra tarde; reverb alto para acompañar; muy brillante; vibrato añadido en acompañamiento |
| pad_saw | 5 | 78 | +10 | +2 | +10 | 0 | +6 | +6 | 46 / 32 / 57 / 50 | 14 | 0 | SUPER SAW PAD, FAT SAW PAD | entra tarde; reverb alto para acompañar; muy brillante; vibrato añadido en acompañamiento |
| pad_glass | 5 | 78 | +10 | 0 | +2 | +6 | +6 | +6 | 50 / 36 / 60 / 50 | 14 | 0 | BRIGHT BELL PAD, GM BOWED GLASS | reverb alto para acompañar; vibrato añadido en acompañamiento; Jazz igual a Studio |
| vocoder | 1 | 100 | +10 | +5 | −4 | +4 | +4 | +2 | 30 / 21 / 40 / 30 | 18 | 8 | VOCODER | muy brillante |
| generic | 1 | 100 | +8 | +2 | −2 | +2 | 0 | 0 | 22 / 15 / 33 / 26 | 15 | 0 | VL-TONE | vibrato sin efecto; muy brillante |
| synth_strings | 3 | 100/78 | +10 | +4 | +10 | +6 | +6 | +4 | 36 / 25 / 47 / 40 | 14 | 0 | CZ VIOLIN, GM SYNTH-STRINGS 1 | entra tarde; muy brillante; vibrato añadido en acompañamiento |
| ethnic_pluck | 14 | 100/88 | +3 | +2 | −3 | 0 | 0 | 0 | 24 / 17 / 38 / 28 | 2 | 0 | SITAR 1, SITAR 2 | — |
| harmonium | 3 | 88 | +5 | +2 | −4 | 0 | 0 | 0 | 26 / 18 / 40 / 30 | 4 | 0 | HARMONIUM 1, HARMONIUM 2 | — |
| dulcimer | 6 | 100 | +3 | 0 | −3 | 0 | 0 | 0 | 28 / 20 / 42 / 32 | 2 | 0 | SANTUR 1, SANTUR 2 | — |
| ethnic_string | 18 | 100 | +3 | 0 | −3 | +2 | +2 | +2 | 30 / 21 / 44 / 34 | 6 | 0 | SAROD 1, SAROD 2 | — |
| ethnic_reed | 8 | 100 | +5 | +2 | −6 | +4 | +4 | +2 | 24 / 17 / 38 / 28 | 4 | 0 | SHANAI, PUNGI | — |
| ethnic_flute | 10 | 100 | +5 | −2 | +2 | +4 | +4 | +4 | 32 / 22 / 46 / 36 | 4 | 0 | BANSURI, SHORT SULING | — |
| ethnic_perc | 18 | 100 | +3 | +2 | −3 | 0 | 0 | 0 | 30 / 21 / 44 / 32 | 2 | 0 | TABLA, ANGKLUNG TREM. | — |
| bagpipe | 2 | 88 | +5 | +2 | −4 | 0 | 0 | 0 | 18 / 14 / 32 / 22 | 4 | 0 | BAGPIPE, GM BAGPIPE | — |
| harmonica | 1 | 100 | +5 | +2 | −6 | 0 | 0 | 0 | 22 / 15 / 36 / 26 | 4 | 0 | GM HARMONICA | — |
| bass_slap | 2 | 100 | +3 | +2 | −4 | 0 | 0 | 0 | 10 / 6 / 14 / 10 | 0 | 0 | GM SLAP BASS 1, GM SLAP BASS 2 | Jazz igual a Studio |
| sfx | 7 | 100 | 0 | 0 | −10 | 0 | 0 | 0 | 30 / 28 / 40 / 30 | 0 | 8 | GM SF, GM SEASHORE | Jazz igual a Studio |

Los faders Expression, Modulation, Glide time, Portamento, Sostenuto y Soft pedal no forman parte de ningún perfil: quedan como los dejes.

## Reverb con el SUS del teclado activado

JC activa el sustain a mano en el Casio; la app no lo controla. **Modelo de cálculo, no medición:** supone 2 s de reverb, faders lineales y que el envío al máximo iguala al sonido directo. El Casio no publica cuántos segundos es cada nivel de SUS (0 a 9).

Segundos hasta que el acorde anterior baja 20 dB:

| Cola del tono al soltar (60 dB) | Sin reverb | Reverb 26 (brass) | Reverb 40 (strings, coros) | Reverb 48 (pads) | Reverb 59 (pads en Hall) |
|---|---|---|---|---|---|
| Corta, 0,3 s | 0,11 | 0,23 | 0,36 | 0,41 | 0,47 |
| 1 s | 0,34 | 0,40 | 0,46 | 0,50 | 0,55 |
| 2 s | 0,67 | 0,70 | 0,74 | 0,76 | 0,80 |
| 4 s | 1,33 | 1,36 | 1,39 | 1,41 | 1,44 |

| Familia | Tonos | Reverb Studio / Live / Hall / Jazz | Echo | Con SUS |
|---|---|---|---|---|
| Pads | 52 | 46-50 / 32-36 / 57-60 / 50 | 0 | El caso con más reverb |
| Strings (conjunto) | 20 | 40 / 28 / 52 / 40 | 0 | Alto |
| Synth-strings | 18 | 36-40 / 25-28 / 47-51 / 40-44 | 0 | Alto |
| Coros y órgano de tubos | 33 | 40 / 35 / 52 / 40 | 0 | Alto; en Live casi no baja |
| Violín, viola, cello solistas | 14 | 32 / 22 / 46 / 36 | 0 | Medio |
| Flautas | 35 | 32-34 / 22-24 / 46-48 / 36-38 | 0 | Medio |
| Brass (conjunto y solista) | 35 | 22-26 / 15-18 / 36-40 / 26-30 | 0 | Moderado; sube mucho en Hall |
| Synth-brass | 14 | 22 / 15 / 36 / 26 | 0 | Moderado; sube mucho en Hall |
| Sax y reed | 39 | 26 / 18 / 40 / 30 | 0 | Moderado; sube mucho en Hall |
| Leads | 59 | 22-26 / 15-18 / 33-37 / 26-30 | 8-10 | Moderado, más repeticiones del echo |
| EDM, arpegios y plucks | 30 | 18-24 / 13-17 / 29-35 / 22-28 | 0-12 | Bajo, más repeticiones del echo |
