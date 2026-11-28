# Planning workflow

This page is the decision path for comparing and accepting a purchase. Project-specific budgets, portfolios, assets, candidate listings, and purchase decisions belong in the Git-ignored local registers and planning notes.

## Keep facts in the local workspace

- Record hardware and ownership in `local/assets.csv`.
- Record requirements, candidate listings, delivered costs, and purchases in `local/purchases.csv`.
- Record portfolio labels in `local/organizations.csv`; these labels do not establish legal title.
- Keep dated asking prices and sold examples in `local/market-observations.csv`.
- Keep use cases and relative rankings in their corresponding local registers.
- Put sensitive planning prose in `local/planning/`.

See [local data guidance](../local/README.md) for backup and restore instructions. The local-data build includes the six working registers; private planning notes remain outside the site. The sanitized build includes only tracked schemas.

## Have the agent check delivered cost

Ask the [planner agent](workflow.md) to compare options and maintain the evidence. The agent should gather the recorded unit price, quantity, order shipping, checkout tax, missing accessories or upgrades, and a repair allowance where justified. Confirm the basis of the price gate before comparing: a recorded gate may be a unit ask ceiling or a delivered ceiling, so its meaning must be explicit in the notes.

Unknown shipping, tax, condition, or repair costs remain unknown. The agent can report a range or a conditional decision and ask you only for facts it cannot obtain, such as the checkout destination or a seller screenshot. Record cost components, tax assumptions, source dates, and decision conditions in `local/purchases.csv`; put sensitive supporting prose in `local/planning/`. Do not turn an estimate into a verified invoice.

Treat quantity consistently: distinguish unit price from order-wide shipping and extras, and state whether a ceiling applies per unit or to the whole order. Use decimal arithmetic for USD and state rounding assumptions. Actual checkout totals take precedence. Budget rows, requirements, alternative listings, and completed purchases are different record types; do not add them together as spending.

The site shows review tasks and recorded recommendations rather than a manual cost worksheet. An attractive cost estimate still needs availability, condition, workload fit, return protection, and your purchase decision.

## Decision path

1. Define the capability gap and planning scope. Compare systems using the [hardware selection guide](hardware-selection.md) and [inventory roles](inventory.md).
2. Review [dated market observations](../docs/market-trends.md) and the [timing outlook](../docs/market-timing.md); distinguish completed sales from active asks.
3. Set a delivered-price ceiling. Record the listing, condition, shipping, return terms, missing parts, and acceptance checks in the local purchase register.
4. Preserve the return window and follow the [intake and acceptance checklists](operations.md) before assigning the system to an active role.
5. Record verified configuration, ownership, condition, and test results in the local registers; reconcile spending before approving another purchase.

A recommendation is conditional on the exact unit, delivered cost, serviceability, workload fit, and acceptance evidence. Keep public market research separate from private project decisions.
