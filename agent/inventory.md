# Inventory, capabilities, and role map

This page explains how to use the local registers to track systems, ownership, roles, and acceptance evidence. The registers are the authoritative records; this page contains no unit-level inventory or project budget.

## Source of truth

| Need | Canonical source | Use |
|---|---|---|
| Hardware identity, configuration, ownership, condition, and roles | `local/assets.csv` | One row per system or component; update when verified facts or assignments change. |
| Requirements, listings, purchases, and price gates | `local/purchases.csv` | Preserve expired listings as dated market evidence. |
| Planning scopes | `local/organizations.csv` | A portfolio is a planning label, not proof of legal title. |
| Market observations | `local/market-observations.csv` | Record the date, direct URL, asking or sold price, condition, and terms. |
| Use cases and recommendations | `local/use-cases.csv`, `local/value-rankings.csv` | Keep rankings linked to a role and explain the condition that could change them. |
| Storage and workload details | `templates/csv/drive-inventory.csv`, `templates/csv/cluster-workload-inventory.csv` | Track health, placement, recovery priority, and capacity assumptions. |

See [local data guidance](../local/README.md) for backup and restore. Sensitive project decisions belong in the ignored `local/planning/` directory.

## Capability checklist

Record each capability as known, tested, unknown, or not applicable. A specification copied from a listing is not a passed test.

| Capability | Evidence to collect |
|---|---|
| CPU and graphics | Exact model from firmware or OS; display and workload test |
| RAM | Total, module layout, speed, replaceability, free slots, ECC support |
| Storage | Model, interface, health, hours/TBW, bays, boot mode |
| Network | NIC model/speed, VLAN/bridge behavior, link test |
| Virtualization | VT-x/AMD-V, IOMMU, nested virtualization, suspend/resume, power recovery |
| Firmware and management | UEFI access, Secure Boot, management locks, update path, boot order |
| Display and peripherals | Ports, panel, audio, webcam, keyboard/touchpad, any workaround |
| Power and serviceability | Adapter, battery health, idle/load power, thermals, noise, replaceable parts |
| Operational condition | Photos, physical checks, burn-in, recovery test |

## Role states

1. **Candidate** — recorded in the purchase register; not owned or accepted.
2. **Purchased / intake** — receipt and listing recorded; acceptance work is in progress.
3. **Accepted / active** — relevant hardware, network, power, and recovery checks pass.
4. **Active / constrained** — useful in a narrower role with a documented limitation.
5. **Retired / reassignment** — migrate services and verify recovery before changing its role.
6. **Personal or unassigned** — keep outside a project budget until scope and ownership are documented.

Record physical ownership separately from operational use and planning scope. Moving a part between systems is an inventory change; a new acquisition needs a purchase record and receipt.

For the end-to-end buying sequence, use the [purchase workflow](purchase-workflow.md). The [operations checklists](operations.md) cover physical intake, burn-in, backup, and migration.

Do not duplicate serials, receipts, exact paid amounts, or per-device condition notes in tracked documentation.
