# Export and restore site data

The site uses six CSV registers from the Git-ignored `local/` directory. A site-data bundle packages those exact registers as JSON and includes a SHA-256 checksum for each file. Use it to move the planner's working records to another checkout or system.

## Export from the site

Open **Reference → Download a data copy** in the sidebar and select **Download data bundle**. The browser reads all six registers served by this site and downloads a dated `pc-server-register-site-data-*.json` file. Keep the bundle in protected storage; it contains private records and must not be committed or placed in a shared project backup.

## Restore on another system

1. Check out the planner repository at the version you want to use. The application and generic documents come from Git; the bundle supplies the private site records.
2. Copy the JSON bundle onto that system, outside the checkout.
3. From the repository root, import the registers:

   ```bash
   npm run data:restore -- /protected/path/pc-server-register-site-data-YYYYMMDD.json --replace
   ```

   `--replace` is required when the destination already has local records. Before importing, the command validates the bundle version, exact six-file set, checksums, UTF-8 CSV content, and headers against `templates/local/`. It then replaces only those six registers, preserving the destination's `local/README.md`, planning notes, and other local files. When existing local data is present, it first writes a full rollback archive to the Git-ignored `backups/` directory. On a fresh checkout with no records, `--replace` can be omitted.
4. Build the destination site's local-data version with `npm run build:local`. Confirm that `dist/local/` has the restored records before serving or publishing it. For private hosting, follow the workspace’s deployment instructions and preserve its access policy. See [the site guide](../web/README.md) for build details.

This bundle is a complete transfer of the data registers used by the site. It does not contain the repository code or project-specific files such as `local/planning/`. To move the entire private `local/` workspace, use the full-workspace tar backup instead:

```bash
npm run data:export
npm run data:restore -- /protected/path/local-data-YYYYMMDD-HHMMSS-ffffff.tar.gz --replace
```

Both formats are unencrypted. Store and transfer them only through protected channels, and keep them outside Git repositories and shared backups.

If a restore reports an incomplete rollback, it preserves the original files in the temporary directory named in the error. Keep that directory and the `backups/before-restore-*.tar.gz` archive until you have recovered and checked the original workspace.
