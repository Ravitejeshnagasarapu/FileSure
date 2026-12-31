# FileSure Dataset

This directory contains `companies.json` (`157,047 B` on disk), the unmodified `600`-record synthetic Indian company dataset converted verbatim from the supplied `../companies.csv` (`61,117 B`).

## Important notice

These records are synthetic assignment data. They are not verified official Ministry of Corporate Affairs (MCA) records.

## Record schema

Every object contains exactly seven fields:

| Field | Type | Description |
| --- | --- | --- |
| `company_number` | `string` | Unique 21-character Company Identification Number (CIN) |
| `name` | `string` | Current registered company name |
| `old_name` | `string` | Previous registered company name, or empty string `""` |
| `state` | `string` | Registered state (`10` distinct values in this dataset) |
| `incorporated` | `string` | Incorporation date in `YYYY-MM-DD` format |
| `status` | `string` | Current company status (`Active`, `Amalgamated`, `Strike Off`, `Under Liquidation`) |
| `paid_up_capital_inr` | `number` | Paid-up capital in Indian Rupees (INR) |

## Integrity notes

- Record count: `600`
- CSV to JSON cell mismatches: `0`
- Duplicate CINs: `0` (`0` invalid CIN formats)
- Unique current names: `424` raw (`417` normalized after `Pvt`/`Ltd` expansion)
- Repeated current names: `132` distinct groups shared across `308` records
- Populated `old_name` entries: `90` (`510` blank; `86` raw / `84` normalized; `4` repeated groups across `8` records)
- Full validation output: [../docs/03-data-validation-report.md](../docs/03-data-validation-report.md)

## Production note

`data/companies.json` is staged into `public/data/companies.json` and served at runtime. This `data/README.md` file remains in Git and is excluded from production output by `scripts/prepare-public.mjs`, `.vercelignore`, and `Fronend-Server.py`.
