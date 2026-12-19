# Operating MemoryVault

## Single-user access

Run `npm run auth:init` in the same environment and vault as the gallery. The command displays a randomly generated password once. Save it in a password manager. On Compose use `docker compose exec gallery npm run auth:init`. Older installations require this step after upgrading. The local CLI and filesystem remain accessible to the OS account that owns the vault.

The web service protects the gallery, job history and previews. The password and session tokens are stored as digests in a separate auth.sqlite database. Sessions expire after 12 hours. Sign out from the library to revoke the current session. Five invalid passwords within one minute temporarily block the single account, including across web process restarts. To recover access or revoke all sessions, run `npm run auth:init -- --rotate` from the vault host.

Default deployment binds port 3000 to loopback. Compose uses http://127.0.0.1:3000 as its origin. When deploying behind a TLS reverse proxy, keep the application port private, set VAULT_ORIGIN to the exact external HTTPS origin without a trailing slash, and recreate the gallery. Login and logout check the browser origin. HTTPS sessions use Secure, HttpOnly and SameSite=Strict cookies. Keep the disk and backups private to the service account. Manifests include historical source paths and original media can contain GPS.

## Create and verify a recovery copy

Choose a new directory on a separate local disk with enough capacity for the entire collection. Its parent must exist. From the project root, substitute your own paths:

```sh
npm run vault -- backup "/backup/disk/memoryvault-december"
npm run vault -- rebuild "/backup/disk/memoryvault-december" "/recovery/new-vault"
```

On Windows use paths such as `D:\Backups\memoryvault-december`. Both commands reserve a fresh destination and refuse to overwrite an existing directory. An interrupted attempt can leave a partial directory. Retry to a fresh destination and inspect the incomplete one separately. A completed export contains snapshot.json, written last. Keep the original vault until the recovered library has been verified.

The backup command takes a coherent SQLite online snapshot, reads its asset and source rows, and copies each referenced immutable original and preview. It checks every original's SHA-256 and size. Version 1 stores one JSON manifest per line in catalog.ndjson. snapshot.json records the version, record count and manifest digest. Rebuild verifies these, every original digest and each preview digest before publishing the new database. Checksums cover accidental damage. Protect backup media against unauthorized modification.

**Full SQLite restore.** Copy the entire completed snapshot directory to a fresh working directory, preserving originals/, previews/ and catalog.sqlite. Point VAULT_DIR at the working copy. It includes import-job history as of the snapshot. Pending jobs still refer to the original source paths. Review them before resuming imports. Keep the backup itself offline or read-only.

**Manifest-only restore.** The rebuild command reads catalog.ndjson, snapshot.json and the media directories. It restores asset metadata, capture dates, source aliases and both object classes. Its job history starts empty. For either restore, initialize a new password in the recovered working vault, start the gallery and check known photos. Authentication data is intentionally excluded from recovery copies. Rebuild can take time proportional to the entire library size.

**Export without MemoryVault.** The snapshot is also the portable export. Open originals/ directly with ordinary image tools. Each manifest's asset.filename is the original display name, asset.original_key is the relative path, asset.sha256 is the content checksum, and sources lists the associated paths. Two photos can share a filename. Preserve the digest when exporting into a single directory. Any SQLite reader can open the snapshot catalog, for example:

```sql
SELECT filename, sha256, bytes, original_key FROM assets ORDER BY filename;
SELECT sha256, path FROM sources ORDER BY sha256, path;
```

## Compose and storage

Start with `docker compose up --build -d --wait`. The unprivileged gallery uses a named volume at /data and a read-only host inbox at /inbox. Inspect health with `docker compose ps` and logs with `docker compose logs gallery`. Stop with `docker compose down` to retain data. The native CLI uses its own VAULT_DIR, so run maintenance for a Compose installation with `docker compose exec gallery`.

For a large backup, bind a private backup disk into the container. For example, add this file as compose.backup.yaml and ensure the service user can write to the chosen host directory:

```yaml
services:
  gallery:
    volumes:
      - /mnt/backup/memoryvault:/backup
```

```sh
docker compose -f compose.yaml -f compose.backup.yaml up -d --wait
docker compose exec gallery npm run vault -- backup /backup/snapshot-001
```

One active import lease per vault limits concurrent staging and image processing across CLI processes. Expired leases allow recovery after a worker stops. Staging reserves 64 MiB beyond the source size and enforces the measured input byte budget while copying. Free space can also change because of other processes. Run `npm run vault -- clean-staging` to clean recognized job scratch directories older than 24 hours with no active matching lease. The command skips unrecognized directories, links and unexpected files. Legacy photo-* directories require manual review with workers stopped.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Login requests setup or an old password stops working | Run auth:init in the correct vault, or use explicit rotation to recover access. |
| Origin mismatch | Open the exact configured URL. Check scheme, hostname and port, then restart after changing VAULT_ORIGIN. |
| HTTP 429 on login | Wait one minute from the start of the failed-attempt window. |
| Import stalls after interruption | Use `npm run import -- --resume`. A stale worker lease takes up to 30 seconds to expire. |
| Low disk space | Check the volume holding VAULT_DIR, run clean-staging, and check capacity on the separate backup disk. |
| Checksum mismatch or missing completion header | Preserve the failing copy for diagnosis and rebuild from another completed snapshot or the independent source copy. |
| Docker cannot connect | Start the Linux container engine and confirm `docker info` succeeds in the same terminal. |
| Restored gallery has no photos | Check VAULT_DIR in the running process or the Compose volume mapping. The recovered directory must contain catalog.sqlite alongside originals/ and previews/. |

GitHub Actions runs lint, migration/import/recovery tests, production build and typecheck, an authenticated HTTP restore drill, and a Compose health check. These tests use synthetic fixtures and require no AWS account.
