# Local data workspace

The CSV registers in this directory are the working records for this project. Git ignores every item here except this README, so edits to the CSVs and local databases stay on this machine unless you deliberately export and share a backup.

Git ignore rules apply to untracked files. Keep exports, planning records, and backups out of commits.

## Files

- `assets.csv` — hardware inventory, ownership, capabilities, and roles
- `purchases.csv` — requirements, listings, purchases, and price gates
- `market-observations.csv` — dated asking and sold-price evidence
- `value-rankings.csv` — recommendations by item and use case
- `organizations.csv` — planning portfolios and labels
- `use-cases.csv` — use-case names and display order
- `planning/` — workspace-specific plans, research, and deployment instructions, excluded from builds

Header-only schemas are kept in [`templates/local/`](../templates/local/README.md). On a fresh clone, run `npm run data:init` to create the six CSVs or restore an existing backup with `npm run data:restore -- backups/your-backup.tar.gz`. Initialization fills in missing registers and preserves existing files. `npm run check` validates the working registers when all six are present. It validates the tracked schemas in a fresh clone and reports an incomplete working set when only some registers exist.

To transfer only the six registers served by the site, download a site-data bundle from **Reference → Download a data copy** and import it with `npm run data:restore -- /protected/path/site-data.json --replace`. This replaces those six CSVs while preserving other files in `local/`; when local records already exist, a full rollback archive is written before the import. See [`docs/data-transfer.md`](../docs/data-transfer.md) for the complete restore workflow.

## Backups

Create a compressed tar archive outside this directory:

```bash
npm run data:export
```

The script prints the archive path; by default it writes to the Git-ignored `backups/` directory. The archive is not encrypted, so keep it on encrypted storage and share it only through a protected channel. To restore into an empty workspace:

```bash
npm run data:restore -- backups/local-data-YYYYMMDD-HHMMSS-ffffff.tar.gz
```

If the workspace already has records, restore requires `--replace`. Before replacing, the script exports the current files to a separate `before-restore-…tar.gz` archive. The restore accepts regular files and directories under `local/` and rejects archive paths that escape the workspace, links, and special files. The archive includes local files and databases but excludes this README. For a future live SQLite database, stop its writer or use its backup/checkpoint API before exporting so its files form a consistent snapshot.

The local-data build copies the six working CSVs to `dist/local/` for authorized viewers. The default build uses header-only schemas and is suitable for public previews. Both builds exclude `planning/`.
