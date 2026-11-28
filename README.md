# PC & Server Register

A static dashboard for reviewing PC and server purchases, inventory, budgets, and market evidence. A coding agent with access to your checkout can research options and update your local records. The dashboard shows the recorded recommendations and their supporting evidence so you can follow up in chat.

## Run locally

Install Node.js 22.12 or later, Python 3.10 or later, and a POSIX shell. The repository uses Node.js 24 for development.

```bash
npm ci
npm run build
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Open [http://127.0.0.1:4173/](http://127.0.0.1:4173/). The default build starts with empty registers.

To start a planning workspace, run `npm run data:init` to create the six working CSVs in `local/`. If you already have a data bundle, restore it first with `npm run data:restore -- /path/to/site-data.json`. Use `npm run build:local` to review working records on a private preview.

## Start here

- [Compare hardware](docs/value-rankings.md)
- [Work with the planner agent](docs/agent-workflow.md)

Start with the dashboard's **Decisions** view. Review the reasoning, delivered-cost assumptions, and conditions, then use a prepared request to continue in chat. Budgets, hardware roles, recent evidence, and agent tasks have their own views.

## Data and privacy

The local-data build serves the six working registers as static files and derives the dashboard from them. Serve that build only to authorized viewers. The default build contains header-only schemas and an empty dashboard snapshot. Working records, backups, and private planning notes stay outside Git.

The register links below open the tracked schemas on GitHub and the staged registers in the dashboard.

## Repository map

### Review guides

- [Work with the agent](docs/agent-workflow.md)

#### Decisions and hardware

- [Compare hardware](docs/value-rankings.md)
- [Review a purchase decision](docs/plan.md)
- [Understand hardware status](docs/inventory.md)

#### Market evidence

- [Market chart and evidence](docs/market-trends.md)
- [Purchase timing outlook](docs/market-timing.md)

### Working registers

#### Equipment and purchases

- [Hardware inventory](templates/local/assets.csv)
- [Purchases and price gates](templates/local/purchases.csv)

#### Planning and portfolios

- [Value rankings](templates/local/value-rankings.csv)
- [Use cases](templates/local/use-cases.csv)
- [Planning portfolios](templates/local/organizations.csv)

#### Market history

- [Market observations](templates/local/market-observations.csv)

### Reference

- [Ownership and receipts](docs/tax.md)
- [Download a data copy](docs/data-transfer.md)

Market prices are dated observations. The agent should verify the exact configuration, delivered cost, condition, and terms before recommending a purchase.

## Contributing and licensing

See `CONTRIBUTING.md` in the source tree for development and data-handling guidance. The project is licensed under [Apache-2.0](LICENSE). The original image asset `favicon.svg` is dedicated under [CC0 1.0 Universal](LICENSE-CC0).
