# MemoryVault

MemoryVault is a local photo library that keeps browsable WebP previews separate from byte-identical originals. This first slice imports JPEG, PNG and WebP files on one trusted machine. A paginated Next.js gallery reads the SQLite catalog and serves thumbnails. The system needs no AWS account.

## Run locally

Use Node 24.12 or later within the 24.x line and npm. From the project root:

```sh
npm ci
npm run auth:init
node scripts/demo.ts
npm run import -- ./inbox
npm run dev
```

Save the generated vault password in a password manager and use it to sign in at [the gallery](http://127.0.0.1:3000). The demo command creates a synthetic landscape once. Replace `./inbox` with a quoted file or directory path to import your own photos. The CLI walks subdirectories, skips symlinks and the vault itself, prints a summary, and exits nonzero if any files fail. Refresh the gallery after import. Rerunning the import records additional source paths for identical content.

The default vault is `.vault/`. To change it, copy `.env.example` to `.env` and set `VAULT_DIR` to a private directory on a local disk that supports hard links. Keep the vault and source media outside publicly served directories. Full source paths are stored locally in SQLite and failures are printed to the local terminal. Keep an independent backup of the originals.

## Photo dates

The library shows the camera time from EXIF DateTimeOriginal and its recorded UTC offset when available. Photos with a known offset sort by the corresponding instant across time zones. Photos with an unknown offset sort by their camera clock. Photos without a valid capture date use the import date and are labeled **Imported**.

To update photos imported by an earlier release, run `npm run dates:backfill`. The command checks stored local originals in batches and can be interrupted and rerun. Unreadable originals are reported and remain eligible for another attempt.

## Resume an import

Open **Import status** in the gallery and refresh for current counts and recent failures. Each import records one job per discovered file in SQLite. To continue already discovered work after closing the terminal, run:

```sh
npm run import -- --resume
```

A worker can take up to 30 seconds to reclaim an interrupted job. Selected transient filesystem errors retry up to three total attempts with backoff. For the most recent 50 failure details, run `npm run import -- --errors`. After fixing a file, import its path again. If directory discovery itself was interrupted, rerun the directory import to discover any remaining files. Keep the same vault and source paths when resuming.

## Docker Compose

Create `inbox/` and place photos there, or generate the demo using the native command above. With a Linux container engine running:

```sh
docker compose up --build -d --wait
docker compose exec gallery npm run auth:init
docker compose exec gallery npm run import -- /inbox
```

Use the same gallery URL. The container reads the inbox through a read-only mount and keeps its catalog and objects in a named volume. The native and container vaults are independent. Stop with `docker compose down` to retain the volume. Access is limited to loopback by default. For remote access, terminate TLS at a trusted reverse proxy and set the exact HTTPS origin. See the [operations guide](docs/operations.md) for session rotation, backups, restore drills, storage cleanup and troubleshooting.

## Verify

```sh
npm test
npm run lint
npm run build
npm run typecheck
node --test tests/gallery.smoke.ts
```

The smoke test launches the production build on loopback port 3187, imports a generated JPEG through the CLI, fetches its gallery page and WebP, and checks that the original object path returns 404. Set `SMOKE_PORT` to use another free port. Tests create disposable vaults in the OS temporary directory.

[Operations and recovery](docs/operations.md) · [AWS preparation](docs/aws.md) · [Architecture, decisions and development plan](docs/architecture.md) · [Storage cost assumptions](docs/costs.md)

MemoryVault is a working name. MIT is proposed pending the owner's confirmation. Confirm the name and license before publishing.
