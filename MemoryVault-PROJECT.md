# MemoryVault — Project brief for Codex

> Your lifetime of memories, without a lifetime of expensive subscriptions.

## 1. Contesto e obiettivo

MemoryVault (nome provvisorio) è un progetto personale da pubblicare come open source su GitHub: una galleria fotografica self-hosted, multipiattaforma, ottimizzata per archiviare foto e video per decenni a basso costo. Non vuole essere un clone completo di Google Photos: il suo elemento distintivo è separare le anteprime, sempre disponibili, dagli originali in cold storage.

L'utente possiede almeno 1 TB di foto e video distribuiti tra Windows, Mac e iPhone. Dimensionare inizialmente per 2 TB, con crescita indicativa di 100 GB/anno (scenario opzionale), e un orizzonte di 20 anni. Gli originali vengono consultati raramente, ma la galleria deve essere navigabile immediatamente. È accettabile attendere 12–48 ore per ripristinare un originale.

Il progetto deve essere utile anche come portfolio GitHub: codice leggibile, documentazione in inglese, architettura semplice, costi prevedibili, installazione riproducibile e test. L'autore è uno sviluppatore frontend con esperienza TypeScript/JavaScript, React/Next.js, Sass e Docker.

## 2. Principi e non-obiettivi

- Bring your own AWS account/bucket; nessun servizio SaaS obbligatorio di MemoryVault.
- Originali immutati, inclusi metadati incorporati; nessuna ricompressione distruttiva.
- Anteprime WebP e poster dei video immediatamente disponibili.
- Storage privato, nessuna credenziale nel browser o nel repository.
- Elaborazione locale/self-hosted; evitare servizi AWS sempre accesi e database gestiti nell'MVP.
- Portabilità: poter ricostruire il catalogo ed esportare i file anche senza MemoryVault.
- Non promettere costi fissi o durabilità assoluta; non sostituire un backup indipendente.
- MVP single-user, niente condivisione pubblica, app iOS nativa, AI o transcodifica video completa obbligatoria.

## 3. Stack proposto

| Componente | Tecnologia |
|---|---|
| UI e API | Next.js App Router, React, TypeScript |
| Styling | Tailwind CSS |
| Database | SQLite persistente, migrazioni versionate; scegliere un driver compatibile con Node e Docker |
| Object storage | AWS S3, AWS SDK for JavaScript v3 |
| Foto | Sharp; verificare supporto HEIC/HEIF nell'immagine Docker, prevedere fallback |
| Video | FFmpeg / ffprobe per poster, durata e metadati |
| EXIF | ExifTool o libreria equivalente verificata |
| Worker | Processo Node separato, coda persistente SQLite nell'MVP |
| Deploy | Docker Compose, volume persistente, esecuzione locale o self-hosted |
| Test | Unit/integration test + Playwright per i flussi principali |

Le dipendenze e le versioni esatte vanno scelte verificando documentazione e compatibilità correnti. Usare runtime Node per le operazioni server, non Edge. Non introdurre microservizi o infrastrutture a pagamento senza motivo.

## 4. Architettura

```mermaid
flowchart TD
  A[Windows / Mac / iPhone export] --> B[Import locale o upload autenticato]
  B --> C[Worker: hash, EXIF, Sharp, FFmpeg]
  C --> D[(SQLite: catalogo e job)]
  C --> E[S3 Standard: previews, manifest, backup catalogo]
  C --> F[S3 Glacier Deep Archive: originali]
  G[Next.js gallery] --> D
  G --> E
  G --> H[Restore API / worker]
  H --> F
  F --> I[Copia temporanea ripristinata]
  I --> J[Download autenticato con URL firmato]
```

### Object storage

Regione iniziale ipotizzata: `eu-west-1` (Irlanda). Un bucket privato con prefissi distinti è sufficiente; due bucket separati sono un'opzione se semplificano policy e gestione. Non assumere che la regione irlandese sia necessariamente la più conveniente senza verifica.

```text
originals/<sha256-prefix>/<sha256>.<ext>    DEEP_ARCHIVE
previews/<sha256>/thumb.webp              STANDARD
previews/<sha256>/display.webp            STANDARD (opzionale)
previews/<sha256>/poster.webp             STANDARD (video)
manifests/<asset-id>.json                 STANDARD
backups/catalog/<timestamp>.sqlite        STANDARD
```

Usare chiavi stabili indipendenti dal nome originale; conservare nome, percorso di provenienza e MIME type nel catalogo/manifest. Non applicare una lifecycle rule globale che archivi anche anteprime, manifest o backup. Per l'MVP caricare direttamente gli originali come `DEEP_ARCHIVE` dopo la generazione delle anteprime e dei metadati; eventuale area temporanea Standard va esplicitamente limitata e pulita.

### Importazione

1. Importare una directory locale o file selezionati via web; supportare import batch senza caricare interi file in RAM.
2. Calcolare SHA-256 in streaming; riconoscere duplicati esatti prima del caricamento. Preservare eventuali associazioni a più album/percorsi.
3. Estrarre data di scatto (EXIF, timezone quando disponibile), dimensioni, orientamento, GPS opzionale, durata video. Fallback documentato per metadati mancanti.
4. Generare miniatura WebP (obiettivo indicativo 50 KB, non limite rigido) e poster video. Eventuale preview più grande configurabile.
5. Caricare anteprime e originale usando AWS SDK; multipart upload per file grandi e checksum supportati da S3. Non usare ETag come hash universale del contenuto.
6. Verificare successo, dimensione e checksum quando disponibile. Salvare manifest e aggiornare lo stato del catalogo. Non cancellare mai automaticamente il file sorgente.
7. Rendere il job ripetibile e resiliente a interruzioni: retry con backoff, idempotenza, errori visibili, pulizia degli upload multipart incompleti.

Supportare JPEG, PNG, WebP e MP4/MOV inizialmente; pianificare HEIC, RAW e Live Photos (coppia foto/video) esplicitamente. File non supportati: conservare originale se possibile, mostrare placeholder ed errore di anteprima senza perdita dati.

### Ripristino degli originali

- Deep Archive non consente lettura diretta degli originali archiviati.
- Usare `RestoreObject` con tier Standard (tipicamente entro 12 ore) o Bulk (tipicamente entro 48 ore); nessuna garanzia di SLA applicativo.
- Mostrare stima del costo, tier e durata della copia temporanea (es. 3 giorni) prima della conferma.
- Memorizzare richiesta e stato nel DB; controllare `HeadObject` e header `x-amz-restore` tramite polling con backoff. Event notifications opzionali in seguito.
- Stati indicativi: archived, restore_requested, restoring, available, expired, failed.
- Quando disponibile, generare URL GET firmato a breve scadenza, dopo autenticazione. La storage class originale rimane Deep Archive; il ripristino crea una copia temporanea fatturata separatamente.
- Evitare richieste duplicate, gestire scadenze e ripristini multipli; niente restore automatico solo per aprire la galleria.
- Per i video, il poster è disponibile subito, il video originale dopo restore. Eventuali proxy video riproducibili subito sono una funzionalità futura con costi extra.

## 5. Modello dati indicativo

- `assets`: id, sha256 (unique), original_filename, source_path, media_type, mime_type, byte_size, captured_at, timezone, imported_at, width, height, duration, latitude/longitude opzionali, original_key, preview_key, poster_key, import_status.
- `albums`: id, title, created_at; `album_assets`: relazione molti-a-molti.
- `jobs`: id, type, asset_id, status, attempts, next_run_at, error, timestamps.
- `restores`: id, asset_id, tier, requested_at, status, available_until, last_checked_at, error.
- `settings`: configurazioni non segrete; credenziali AWS solo lato server tramite provider chain o secret esterno.

Manifest JSON versionato, autosufficiente per ricostruire il catalogo di base; prevedere export di album e associazioni. Backup SQLite coerente (online backup API o snapshot consistente, non copia casuale del file mentre scrive). Testare il ripristino del DB.

## 6. UI / UX

Design pulito, responsive, dark/light mode; desktop e mobile. Interfaccia inizialmente inglese, predisposta per i18n.

- Dashboard: spazio originali, spazio anteprime, numero asset, stima costo mensile (non fattura reale), job pendenti.
- Galleria cronologica per anno/mese, griglia virtualizzata o paginata, lazy loading, filtri per tipo media.
- Dettaglio asset: preview, nome, data, dimensioni, metadati, stato cold storage, pulsante `Restore original` e `Download` quando disponibile.
- Import: progresso, duplicati, errori, possibilità di riprendere.
- Settings: regione, bucket, verifica connessione, durata restore, dimensioni preview, prezzi configurabili, export e backup.
- Successivamente: album, ricerca per nome/data, mappa GPS, selezione multipla, import ricorrente, notifiche di restore, PWA.

Non esporre pubblicamente URL delle foto o GPS. Le anteprime hanno accesso autenticato tramite URL firmati oppure proxy autorizzato; evitare download dell'originale in background.

## 7. Modello economico

Stime illustrative della conversazione, NON tariffe AWS verificate per il momento dell'implementazione. Verificare su https://aws.amazon.com/s3/pricing/ e https://calculator.aws/ prima di acquistare; AWS quota generalmente in USD e il cambio/IVA dipendono dalla fatturazione. Usare GB decimali per questo esempio e dichiarare l'unità nel calcolatore.

Assunzioni: 2.000 GB originali, 10 GB anteprime, 20 anni (240 mesi), IVA 22%, tariffe ipotetiche in EUR pre-IVA:

| Storage | €/GB/mese | €/mese IVA inclusa | 20 anni IVA inclusa |
|---|---:|---:|---:|
| Deep Archive | 0,0009 | 2,196 | 527,04 |
| Standard | 0,0212 | 0,25864 | 62,0736 |
| Totale | — | 2,45464 | 589,1136 |

Totale annuo indicativo: 29,46 €. Sono esclusi upload/PUT, GET/LIST/HEAD, ripristini, copia temporanea Standard, egress, metadati per oggetto, versioni, backup catalogo extra, hosting ed elettricità. La tariffa può cambiare per 20 anni: non è un prezzo garantito.

Scenario crescita opzionale: 100 GB nuovi originali all'inizio di ogni anno dopo il primo; ultimo anno 3,9 TB, media 2,95 TB, anteprime fisse 10 GB => circa 839,46 € in 20 anni. Se le anteprime crescono proporzionalmente (da 10 GB a 19,5 GB), circa 868,94 €. Questi scenari non sono requisiti rigidi.

Formula: `(originalGB * deepRate + previewGB * standardRate) * (1 + vatRate)` per mese. Sommare mese per mese per crescita. Tenere separato il costo stimato di restore (richieste + retrieval per GB + copia temporanea + download/egress). Non presentare una stima come fattura AWS effettiva.

Attenzioni AWS:
- Deep Archive ha durata minima fatturata di 180 giorni, anche in caso di eliminazione anticipata.
- Ogni oggetto archiviato comporta 40 KB di overhead (8 KB fatturati a Standard, 32 KB alla classe di archivio). Modellare separatamente il numero di oggetti e unità effettive AWS.
- Le richieste iniziali possono essere significative con decine/centinaia di migliaia di foto.
- Il versioning può aumentare i costi: prevedere retention delle vecchie versioni deliberata, senza cancellazioni automatiche rischiose.
- Evitare ZIP monolitici per consentire il ripristino della singola foto; eventuale packing è una funzionalità futura con tradeoff espliciti.
- Nessun recupero massivo senza stima e conferma; budget AWS e alert sono raccomandati, non un tetto rigido alle spese.

## 8. Sicurezza e protezione dati

- S3 Block Public Access, bucket privato, TLS, cifratura server-side SSE-S3 di default. Non confondere SSE-S3 con crittografia end-to-end; cifratura lato client può essere valutata in futuro.
- IAM least privilege: separare permessi app/import/restore e operazioni amministrative; non concedere accesso root o `s3:*` indiscriminato. Nessun delete nell'ordinario flusso di import.
- MFA per account AWS, AWS Budgets, credenziali temporanee quando possibili; `.env.example` senza segreti, `.gitignore` per `.env`, DB, file privati e output locali.
- Login single-user robusto, sessioni sicure, CSRF dove applicabile; validare path, file, MIME e autorizzazioni. Non pubblicare l'app su Internet prima di configurare HTTPS e autenticazione.
- Conservare almeno una copia indipendente degli originali (es. HDD esterno), idealmente seguendo 3-2-1. S3 durability non protegge da perdita account, cancellazioni autorizzate o fatture non pagate.
- Nessuna telemetria di foto, nomi, GPS o credenziali. Demo GitHub solo con immagini pubbliche/sintetiche.

## 9. Roadmap di implementazione

### Phase 0 — Bootstrap
- Ispezionare il repository esistente; non sovrascrivere codice o configurazioni senza motivo.
- Se vuoto, inizializzare Next.js + TS + Tailwind, lint, test, Docker Compose, SQLite volume e migrazioni.
- Aggiungere `.env.example`, README inglese, documentazione architettura e costi, ADR per le scelte non ovvie.
- Scegliere una licenza open source (MIT come proposta da confermare), controllare disponibilità nome MemoryVault prima della pubblicazione.

### Phase 1 — MVP locale senza AWS reale
- Import CLI/worker da directory, hash, metadati, generazione preview, persistenza SQLite.
- Adapter storage locale/mock e interfaccia comune con S3; fixture di foto/video non private.
- Galleria, dettaglio, dashboard, import status.
- Test duplicati, file grandi, errori, restart, metadati mancanti.

### Phase 2 — Integrazione AWS
- Adapter S3, configurazione tramite env/provider chain, validazione bucket privato.
- Upload preview Standard + originali Deep Archive, manifest, checksum, retry.
- Restore flow, stati, polling, presigned URL, stima economica e conferma.
- Test unit con mock AWS SDK; integrazione reale solo opt-in con bucket di test e pochi file non personali. Emulatore S3 non prova necessariamente la semantica reale Glacier.

### Phase 3 — Affidabilità e distribuzione
- Backup e rebuild del catalogo da manifest; restore test end-to-end.
- Login e hardening, limiti concorrenza, rate limiting, gestione storage temporaneo.
- Docker Compose documentato, CI, guida AWS IAM/bucket/budget, troubleshooting.
- Documentare come esportare originali e catalogo senza lock-in applicativo.

### Phase 4 — Funzionalità opzionali
- Album, mappe, ricerca, PWA, import ricorrente, iPhone companion/backup automatico, Live Photos, proxy video, notifiche, multi-provider storage.
- Non promettere backup iOS automatico in background con la sola web app: richiede verifica tecnica e probabilmente integrazione nativa o flusso di esportazione dedicato.

## 10. Criteri di accettazione MVP

- Importare fixture JPEG e video, navigare preview senza ripristinare originali, riconoscere duplicati e mostrare errori senza perdere sorgenti.
- Simulare e poi testare su AWS (opt-in) upload nelle classi corrette e ripristino di un singolo originale.
- Nessuna credenziale o dato personale in frontend, log pubblici o Git.
- Download originale identico byte per byte alla sorgente (SHA-256 verificabile).
- Ripartenza del worker senza duplicazioni o perdita dello stato.
- Ripristino catalogo da backup/manifest dimostrato.
- Calcolo dei costi configurabile, verificato con test, con limitazioni chiaramente visibili.
- Installazione documentata e riproducibile con Docker Compose.

## 11. Istruzioni iniziali per Codex

Agisci come collaboratore senior full-stack. Leggi tutto il brief e ispeziona il repository. Proponi un piano breve e segnala incompatibilità o assunzioni. Poi implementa Phase 0 e un primo vertical slice della Phase 1: import locale di una foto → hash e miniatura → catalogo SQLite → galleria Next.js. Preferisci codice semplice, tipizzato e testabile; usa naming/commenti/documentazione in inglese. Aggiungi istruzioni per avvio e test. Esegui i test disponibili e riporta file modificati, risultati e limiti. Non creare risorse AWS, non eseguire upload reali e non generare costi senza autorizzazione esplicita. Non cancellare file personali. Mantieni separati MVP e funzionalità future.

Il brief descrive la direzione di prodotto; scelte implementative non ancora confermate possono essere documentate come decisioni provvisorie, non come requisiti immutabili.
