# Contributing

Use Node.js 24, Python 3.10 or later, and a POSIX shell. Install dependencies with `npm ci`. Run `npm run check` for validation, tests, type checking, lint, and formatting. Run `npm run build` to verify the static site using the empty public schemas. See the [site development guide](web/README.md) for the browser code and the [agent guide](agent/README.md) for record maintenance.

When reporting an issue, include steps to reproduce it, the expected and observed behavior, and the relevant versions. Use fictional records and sanitized screenshots in issues, pull requests, and tests. Keep working CSVs, data bundles, backups, and deployment details in private storage. The CSVs in `templates/local/` are header-only schemas used by the public build.

For dashboard documentation, add the page under `docs/` and link it under **Repository map** in the README. Keep repository procedures in the contributor and agent guides.

For a source release from a private checkout, review the tracked files and run `npm run check`. Export the reviewed commit's tree with `git archive --format=tar.gz --prefix=pc-server-register/ --output=/path/to/release.tar.gz HEAD^{tree}`. Verify the archive with a fresh extraction, `npm ci`, `npm run check`, and `npm run build`. Seed a new public repository from the verified extraction so it starts with a fresh Git history.

Before accepting contributions in a new public repository, open **Settings → Actions → General** and select **Require approval for all external contributors**. A fork can propose its own workflow, so leave fork workflow runs unapproved and review workflow changes before merging. Limit repository write access to maintainers. Contributors can run the project checks locally, and GitHub Actions verifies changes after they reach `main`. See [GitHub's repository Actions settings guide](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository#controlling-changes-from-forks-to-workflows-in-public-repositories).
