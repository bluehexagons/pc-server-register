# PC & Server Register website

The repository includes a static review dashboard for an agent-maintained plan, plus a browser interface for Markdown documents and CSV registers. Agent interaction happens in a chat with your coding agent. The TypeScript under `web/` reads the repository map from the root `README.md`, then fetches each selected source file directly. Add public Markdown pages under `docs/` and link them in the map. The shared Markdown route renders new pages automatically. The three “Start here” links lead to the review dashboard, hardware comparison, and agent workflow. Level 3 headings under `## Repository map` create top-level folders, and levels 4–6 nest subcategories. Links to `templates/local/*.csv` open the corresponding staged registers in the browser. Working CSVs live in the Git-ignored `local/` directory.

Use Node.js 24 (recorded in `.node-version`; minimum 22.12), Python 3.10 or newer, and a POSIX shell. Python scripts use only the standard library. Build the TypeScript and then serve the generated static site:

```bash
npm ci
npm run build
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:4173/`.

## Published resources

`docs/` and the root README contain user review guidance. Agent procedures live under [`agent/`](../agent/README.md). Working templates, schema prose, and the `local/` and `web/` README files stay in the repository. The build copies Markdown pages from `docs/` recursively and includes browser CSS, compiled JavaScript, both license files, and the six register schemas and staged datasets. Schema CSVs support context generation and local data validation. Project and build checks require links in public Markdown to resolve to published resources.

## Public and private builds

Use `npm run build` for public hosting. The static output uses the six header-only schemas and an empty dashboard snapshot. All URLs are relative, so you can serve it from a subdirectory.

Use `npm run build:local` to preview working records or deploy to authorized viewers. It stages all six working CSVs and generates `agent-context.json` from them. Apply the same access policy to the generated context and the CSVs. Follow the workspace's private deployment instructions, if present, and verify the served records against the build. Only the local-data build adds a noindex directive. Use separate access controls to restrict access to that build.

Both builds validate the exact six schema files and require them to contain headers only. The local-data build also checks working CSV headers, quoting, and row widths. Public source trees must contain regular files and directories rather than symlinks. A validation or compilation failure preserves the previous build output. See [the local workspace guide](../local/README.md) for backup and restore commands.

## GitHub Pages

The **GitHub Pages** workflow checks and builds the public site from a fresh checkout and uploads only `dist/`, including the six header-only registers. Run it from **Actions → GitHub Pages → Run workflow** with publishing disabled to inspect the artifact.

To publish from the public repository, choose **GitHub Actions** under **Settings → Pages → Build and deployment → Source**. Run the workflow from the default branch and select **Publish the build to GitHub Pages**. The deployment job requires that selection, a public repository, and its default branch. The job reports the live URL. See [GitHub's publishing source guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

The interface provides:

- rendered Markdown with local-document and heading-fragment navigation and a section outline;
- sortable, searchable CSV tables with relevant categorical filters;
- a sourced market-observation scatter plot whose date and price axes adapt to the loaded records, separating asking prices from completed sales;
- a portfolio- and use-case-filtered value guide with qualitative rankings, decision conditions, and an explicitly limited RAM-per-price comparison;
- a record-detail panel for wide CSV rows;
- a dashboard with portfolio filters and reading views for decisions, budgets and scope, hardware roles, dated evidence, and agent work;
- copyable requests for a chat with your coding agent, with stable record keys and instructions to read fresh data; and
- raw-file links for checking the underlying source.

The **Download a data copy** page under **Reference** downloads a checksummed bundle of all six working registers. Import it on another checkout with `npm run data:restore -- /path/to/site-data.json`; see [`agent/data-transfer.md`](../agent/data-transfer.md) for replacement behavior and the full-workspace backup option.

The **Review dashboard** leads with recommendation cards and expandable reasoning, conditions, and evidence. Separate review views expose budget envelopes, historical purchases, portfolio questions, current hardware roles, and dated market observations directly from the six staged registers. The main dashboard keeps its repository introduction behind **About this workspace & repository map**; direct README heading links open it automatically. No private planning prose is published.

The **Agent work** view shows listing freshness, missing evidence, scope questions, and recorded inventory actions from the build snapshot. The 30-day listing freshness threshold is a review heuristic, and asset actions are instructions rather than a verified outstanding-work count.

General review requests stay short and focus on next decisions; batch requests include stable reference keys. Prepared requests update when the selected portfolio changes. Record links select the exact row in its register, and Show all records clears the selection and filters. Requests prepare text for the existing chat; there is no embedded model connection or server-side write endpoint. Clipboard failures leave selectable request text.

For repository maintenance, `npm run --silent agent:context -- --json` emits the complete current snapshot and hashes. `npm run data:apply -- local/planning/update.json` validates a structured proposal without writing; adding `--write` backs up and applies it through the existing import rollback path. See [the agent workflow](../agent/workflow.md) for operation structure, stale snapshot checks, field preservation, and the limits of concurrency protection. Context and proposals contain private data and belong in Git-ignored storage.

## Keyboard interaction

All sidebar categories start expanded. Users can collapse or reopen them with Enter, Space, or a click. Following a document or record link reveals its parent folders and marks the current page. Folder choices are retained while browsing; a search temporarily opens matching branches, then restores the browsing view when cleared. Search matches labels, paths, and category names, counts distinct destinations, and keeps every mapped page discoverable. Enter opens the first visible match; Escape clears the search before closing mobile navigation. On phones, typing opens the results drawer below the search field.

The themed dropdowns open with Enter, Space, or an arrow key; use Up/Down, Home/End, or type-to-search to choose an option, Enter or Space to apply it, and Escape to close. CSV tables keep one record row in the Tab order at a time: use Up/Down or Home/End to move, then Enter or Space to open its details. The details drawer traps focus while open and Escape returns focus to the row. Search and filter result counts are announced to assistive technology.

## Browser code

`app.ts` owns repository navigation, routing, and source loading. `lib/` contains shared HTML, CSV, and Markdown helpers. `components/` contains the agent dashboard, source navigation, value guide, CSV table, and market chart as isolated views. `lib/repository-map.ts` parses the README hierarchy and matches navigation search terms; `components/source-navigation.ts` renders the nested disclosures and manages active pages, search, and browsing expansion state. The value guide separates its typed domain model and row-query logic in `components/value-guide-model.ts` from DOM rendering and interaction state in `components/value-guide.ts`; its stylesheet lives beside them. The model is independently tested, while each mounted view keeps its own filter and sort state. The build emits browser JavaScript while preserving this module layout. Portfolio short labels and use-case display order come from the local registers, so adding a recommendation role does not require editing rendering code.

Run `npm run check` to catch malformed registers, schema mismatches, non-finite prices, broken cross-references, duplicate use-case rankings, docs pages missing from the README map, stale local document paths or heading fragments, broken browser-module references, malformed CSV quoting, parser and value-model regressions, TypeScript errors, lint findings, and formatting changes before building or publishing. Browser CSV parsing rejects duplicate or empty headers and incorrect row widths so malformed files cannot silently discard fields.

`npm test` runs Python's standard-library tests and compiles the TypeScript tests for Node's built-in test runner; it does not add a test-framework dependency. Agent-update, data-transfer, and build tests use synthetic records in temporary directories to verify rollback, archive safety, private export permissions, header-only previews, and exclusion of planning notes without touching the working registers.

GitHub Actions runs `npm ci`, `npm run check`, and the sanitized `npm run build` on pushes to `main`. It uses only tracked schemas and synthetic test records. Run the same commands locally to check a proposed change before merging. LAN publication remains a separate local operation. Run `npm run format` to apply the configured formatting before checking again.

Opening the source `index.html` as a `file://` URL will not work because browsers block its `fetch()` requests and it references compiled assets. Build first, then serve `dist/` with any static HTTP server.
