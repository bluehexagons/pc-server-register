# Local CSV schemas

These header-only CSV files define the format for the Git-ignored working registers in [`local/`](../../local/README.md). The working records themselves belong in `local/` and are not committed.

Use the [agent workflow](../../agent/workflow.md) to read a complete snapshot and apply validated updates. Keep column names and order exactly as these schemas define them. CSV values are text; dates use `YYYY-MM-DD`, numeric fields use finite nonnegative numbers, and blanks mean unknown or unrecorded. A known zero is `0`, not a blank. Do not fabricate defaults to satisfy a dashboard task.

## Stable identifiers and relationships

| Register | Stable key | Relationships |
| --- | --- | --- |
| `assets.csv` | `record_id` | `portfolio_id` names a planning portfolio; `parent_asset_id` records a containing asset when known. |
| `purchases.csv` | `record_id` | `portfolio_id` names a planning portfolio. |
| `organizations.csv` | `portfolio_id` | Labels, scope, budget responsibility, and open questions for the planning group. |
| `use-cases.csv` | `use_case_id` | Display names and unique integer `sort_order` values. |
| `value-rankings.csv` | `item_id` plus `use_case_id` | An existing asset or purchase record and an existing use case. |
| `market-observations.csv` | Dated observation, no mutable ID | Historical evidence; the update tool supports appending only. |

Asset and purchase IDs must be unique across both registers. Use descriptive IDs and preserve them when facts change. A ranking's `rank` is a positive integer, unique within a use case; **1 is best**. The item/use-case pair is also unique. Cross-portfolio comparisons may exist within one use case; filtering does not renumber rankings.

Inventory parent links must name an existing asset and must not form a cycle. The existing `MULTIPLE` parent marker denotes an unresolved group, rather than a specific containing asset; preserve it until individual relationships can be established from evidence. Use-case display orders are numerically unique (`1` and `01` conflict). Every market observation needs its observation date.

## Purchases and cost meaning

- `record_type` distinguishes `requirement`, `listing`, `budget`, and completed `purchase` records. Keep alternatives and budget reserves separate from actual spending.
- `unit_price_usd` is the recorded unit amount; `quantity` is the unit count. A row's `budget_usd` describes that row's planning allowance; it is not automatically additive with other rows.
- `price_gate_usd` records a decision threshold. Specify its basis in `notes`: unit asking price, delivered unit cost, or whole-order ceiling. Do not silently change the basis or copy it into a delivered-cost comparison without checking.
- `observed_date` is when the evidence was observed, not automatically a transaction or placed-in-service date. Record transaction dates and source details explicitly in `notes` when applicable.
- `status`, `priority`, `phase`, and `role` are descriptive text. A preferred or leading status does not establish availability or purchase approval. Preserve historical sold/unavailable examples.
- `url`, `shipping_returns`, and `required_checks` hold source evidence, terms, and acceptance conditions. Record order-wide shipping, tax, accessory costs, repair allowances, rounding assumptions, and confidence in `notes`; distinguish estimates from checkout totals. Keep sensitive supporting prose in `local/planning/`.
- `tax_planning_class` describes recordkeeping context; it does not establish tax treatment or legal ownership.

## Assets and planning scope

Record the verified configuration and health evidence in the inventory fields. `current_role` and `planned_role` describe use; `record_action` contains instructions or follow-up, not proof that a task is still open or has been completed. Update health and action notes when tests are actually observed. `current_legal_owner` and `business_use_status` require evidence independent of `portfolio_id`.

Organizations hold planning labels and questions. `UNASSIGNED` is the conventional unresolved planning scope, not an owner. Legal-owner defaults and budget responsibility are context to verify against actual records, not facts to copy into every asset.

## Market evidence and recommendations

Append a new observation when a price or availability changes; retain the older row. `market_status` distinguishes asking prices and completed sales. `delivered_price_usd`, when all components are present, equals `listed_price_usd` plus `shipping_usd`; this schema's value excludes checkout tax. Record tax and other inclusions in notes rather than silently changing that meaning. A source URL and configuration make an observation more useful than a headline price alone.

Rankings are qualitative decisions based on recorded evidence. `tier`, `recommendation`, and `reason` explain fit; `conditions` captures what must be verified or true. Reassess affected rankings after material price, condition, availability, capability, or user-priority changes. Do not remove conditions merely to make a recommendation appear complete.
