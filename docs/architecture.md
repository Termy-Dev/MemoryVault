# Architecture and development plan

## Implemented flow

The CLI processes one file at a time in a process separate from Next.js. It streams the source to a unique staging directory while computing SHA-256. Sharp decodes the staged bytes, detects the format, reads the stored pixel dimensions, applies orientation, and generates a metadata-stripped WebP fitting inside 640 × 640. Generated object keys use the digest and detected format. The original retains its embedded metadata.

The local adapter publishes complete files, then SQLite commits the asset and its source association together. The gallery queries at most 48 rows per page and loads previews by validated digest. The indexed timeline orders by capture time, then by digest for ties. Offset-aware capture times use their UTC instant for sorting. An unknown offset keeps the camera clock value for comparison. Missing or invalid capture dates fall back to the UTC import timestamp. The HTTP routes expose thumbnails and gallery fields only.

## ADR 001 · SQLite on the local filesystem

Use Node 24 and its built-in SQLite driver to keep the runtime and Docker setup small. Schema changes are ordered in `lib/catalog.ts` and tracked by SQLite's user_version. An immediate transaction serializes migration writers. WAL and a busy timeout support a CLI writing alongside a gallery reading the same disk. Keep SQLite on a local volume. Use an online backup or a consistent offline snapshot for future backups. Copying an active WAL database file alone can miss committed changes. [Node SQLite API](https://nodejs.org/docs/latest-v24.x/api/sqlite.html)

## ADR 002 · Publish objects before catalog rows

There is no transaction spanning SQLite and object storage. The object writer uses hard links within one filesystem to atomically create each key. Concurrent attempts converge on the same bytes. Retrying after a partial publish fills missing objects before exposing the row. A hard stop can leave unreferenced objects or private staging files. The importer checks free space before staging. The maintenance CLI removes old job staging directories whose lease is no longer active. The initial importer assumes objects in a private vault have not been independently modified. An integrity audit should verify stored hashes before backup or migration.

Plan for disk headroom for the local original collection and one staged input per worker. Hashing and copying use bounded buffers. Image decode also needs working memory proportional to decoded pixel dimensions. Benchmark representative phone panoramas and large videos before scaling to a full library.

## Delivery sequence

1. **Bootstrap and photo slice (implemented).** Native and Compose entry points, SQLite migration, local writer, photo CLI, synthetic fixture, preview gallery, integration and HTTP smoke tests.
2. **Finish local ingestion.** The SQLite import queue now records attempts and outcomes, retries transient I/O errors, and reclaims expired worker leases. Photo import extracts EXIF capture dates and preserves known UTC offsets. Add FFmpeg poster and duration extraction for MP4/MOV. Test HEIC against the actual container codecs. Preserve unsupported originals and show a placeholder. Today an unsupported file stays at its source and the CLI reports a failure. Add asset detail and dashboard views and browser tests.
3. **Prove portability and recovery.** Versioned export snapshots now contain source associations, a SQLite online backup and checksum-verified objects. CI rebuilds a library and opens it through the authenticated gallery. Exercise multi-GB streaming, disk exhaustion and concurrent import. Model Live Photos as related assets. Keep RAW previews and Live Photo pairing explicit.
4. **Implement and test the S3 adapter against mocks.** Match stable keys to storage class per prefix. Add multipart checksums, abort/retry handling, restore confirmation, polling, expiry and a configurable cost estimate. Never infer a SHA-256 from an ETag. Separate metadata/thumbnail reads from requests that can incur retrieval charges.
5. **Gate release and real integration separately.** The local gallery requires a vault session, including for preview reads. Login and logout enforce the configured origin. Deployment and AWS preparation are documented in the operations guides. Real Glacier behavior requires a separately authorized opt-in test with synthetic media. Confirm project name and license before publication.

The foreground CLI can drain previously discovered work with --resume. Import workers renew a 30-second lease every ten seconds. An expired lease can be claimed by another worker. Each claim increments an attempt counter so that an old worker cannot overwrite the newer outcome. A crash between publishing an asset and recording job completion can produce a duplicate outcome on replay. The catalog retains a single asset.
