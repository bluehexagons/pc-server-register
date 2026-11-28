# Purchase, burn-in, backup, and migration checklists

Use the local registers for purchases, ownership, and acceptance results. This page provides a general workflow; project-specific instructions belong in ignored local planning notes.

## Before each order

- Re-open the listing and record price, tax, shipping, seller, exact configuration, warranty, and return deadline in `local/purchases.csv`.
- Confirm the intended planning scope, purchaser/payor, legal owner, and user. Do not infer title from operational use.
- Set a delivered-price limit and preserve any contingency needed for shipping, tax, repairs, and acceptance risk.
- Save the listing, invoice, payment record, and seller messages in the appropriate private record store.
- For a used computer, obtain the serial/service tag, BIOS-lock status, RAM layout, drive health, included parts, and actual-unit photos.

## Used-computer intake

Use [used-hardware-intake.md](../templates/used-hardware-intake.md) and finish inside the return window:

1. Photograph packaging, chassis, labels, ports, and internals before modification.
2. Verify CPU, RAM layout, storage model and health, NICs, TPM, virtualization/IOMMU, and firmware access.
3. Update supported firmware, then save settings and an inventory snapshot.
4. Run memory testing, storage diagnostics, CPU stress, network saturation, cold boots, and power-loss recovery.
5. For a mini PC, add sustained CPU/GPU load, display, sleep/wake, USB, Wi-Fi, fan/noise, and Linux tests as relevant.
6. Reject unexpected locks, unstable thermals, storage errors, flaky NICs, or material configuration mismatch.

## First server node gate

Do not acquire a matching node until the first can:

- install the intended hypervisor cleanly;
- run the critical guest set within the measured memory target;
- replicate a representative guest/data set over the wired network;
- restore a guest from backup onto a different host;
- recover from a simulated boot-disk replacement using saved configuration;
- run unattended for an agreed acceptance period without hardware errors, thermal throttling, or network loss.

## Drive intake

Record every disk in [drive-inventory.csv](../templates/csv/drive-inventory.csv). Before storing authoritative data:

- verify serial, capacity, firmware, recording type, interface, and power-disable-pin behavior;
- capture full SMART data and power-on hours;
- run an extended SMART test and destructive full-surface validation when appropriate;
- reject a drive with growing reallocated, pending, or uncorrectable sectors;
- label the drive and its host/bay;
- encrypt data at rest and escrow recovery keys separately.

A passing test is a snapshot, not a lifetime guarantee.

## Minimum backup state before migration

For irreplaceable data, require an authoritative copy, a replica on a separate host, a tested disconnected copy, an encrypted off-site copy, and file-level and system-level restore tests. Document any data that has less coverage.

## Migration and maintenance

1. Inventory workloads with [cluster-workload-inventory.csv](../templates/csv/cluster-workload-inventory.csv).
2. Move stateless/test services first, followed by development services.
3. Move data-backed or critical services only after restore and failover tests.
4. Keep the old host intact until a backup cycle and rollback window have passed.
5. Review storage health, replication, backup jobs, restores, UPS runtime, and recovery configuration regularly.
6. Do not expose public services through a residential router without a separate reviewed plan.
