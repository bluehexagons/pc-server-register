# Repository instructions for planner agents

These guides and the working templates are repository resources. They are not published on the review dashboard. Start with [AGENTS.md](../AGENTS.md) and [the agent workflow](workflow.md); read fresh canonical context before maintaining records.

## Planning and evidence

- [Agent workflow and validated register updates](workflow.md)
- [Purchase workflow and delivered-cost calculations](purchase-workflow.md)
- [Inventory fields, capability checks, and role states](inventory.md)
- [Hardware selection and fit](hardware-selection.md)
- [Research sources and refresh method](research.md)
- [Intake, backup, and migration procedures](operations.md)
- [Equipment recordkeeping](recordkeeping.md)

Physical checks require evidence from the user or another authorized source. Portfolio labels do not establish legal ownership, and a recommendation does not authorize a purchase.

## Registers, recovery, and publication

- [Register schemas and field meanings](../templates/local/README.md)
- [Local workspace and full-workspace backups](../local/README.md)
- [Data transfer and restore commands](data-transfer.md)
- [Site development, build, and publication](../web/README.md)

Keep project-specific research, proposals, and context output under Git-ignored `local/planning/`. Only generic operating instructions belong in this directory.

## Working templates

- [Used-hardware intake](../templates/used-hardware-intake.md)
- [Drive inventory](../templates/csv/drive-inventory.csv)
- [Server workloads](../templates/csv/cluster-workload-inventory.csv)
- [Business-use log](../templates/csv/business-use-log.csv)
- [Internet allocation workpaper](../templates/internet-allocation-workpaper.md)

## Public documentation boundary

Use `docs/` only for concise review guidance, explanations of dashboard views, and dated evidence a user needs to assess decisions. The root README is also published and provides the sidebar map. Do not link from either to repository-only resources.

The build includes the public documents, compiled browser modules and styles, and the six staged registers with their header schemas. It excludes this directory, working templates, schema prose, and the `local/` and `web/` README files. The header-only CSV schemas remain build dependencies for context generation and validated browser exports; they are not sidebar pages.
