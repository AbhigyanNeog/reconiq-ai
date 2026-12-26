# Reconiq AI · Track 4 walkthrough

```mermaid
flowchart LR
  A[Orders, gateway payments, bank entries] --> B[Exact reference join]
  B --> C[ML for missing references]
  D[Live synthetic payment stream] --> E[Group by payout]
  E --> F[Verify chargeback reference and exact gap]
  F --> G[Compare expected and actual credit]
  C --> G
  G --> H[SQLite run and evidence]
  H --> I[Finance desk and review queue]
  I --> J[Audit events]
  H --> K[PDF, JSON and CSV]
  J --> K
  L[Separate labelled test sets] --> M[Rules and ML benchmarks]
```

## Five-minute demo

1. First 30 seconds. Start at the animated homepage. Explain why a single bank credit can represent many customer payments.
2. Through 1:20. Open Live simulator. Start with 1,000 payments, ten per payout and a 20% issue probability. Pause, inspect the stream and resume. The application saves one run at completion. This is a random scenario, so the number of issues will vary.
3. Through 2:10. Show the match rate for 100 payout groups. Open Transactions, inspect one payout and expand the calculation. In Audit trail, look for an automatically verified chargeback. The original expected amount and adjustment reference stay visible.
4. Through 3:15. Open Finance desk, ask for urgent cases and inspect a duplicate or missing credit. Escalate with an evidence note. Show the new audit entry and unchanged bank amounts. Use Guided simulation for a guaranteed example of a specific payment exception.
5. Through 4:20. Run Model evaluation on 1,000 independent payments. Distinguish clean results from the stressed data. Compare additional correct links, wrong links and measured throughput. ML is used for ambiguous individual records. Group-level debit verification is deterministic.
6. Final 40 seconds. Export the reconciliation report. Explain unresolved exceptions, unassigned bank entries, and why the linked-credit projection is not an account balance.

## Boundaries

The demo creates synthetic data locally. A stream is pull-paced in 50-payment chunks. Pausing stops requests for further chunks. Reset discards an unsaved preview. The processing timer excludes transport, generation, user pauses and persistence. Use the saved-run selector for the latest 30 reports. SQLite keeps earlier reports accessible by ID.

The simulator uses illustrative fee and tax assumptions. Each group is the unit of reconciliation and each member appears once. No discrepancy is assigned to an individual member without evidence. Only a single credit with a matching reference and an exactly explaining chargeback qualifies for automatic adjustment. No money moves. Manual decisions append to the audit log without rewriting statement values. There is no account authentication, remote bank connector or payment execution.

Gemini intent classification is optional. Set GEMINI_MODEL and GEMINI_API_KEY in the server environment, restart, and opt in per session. Only use synthetic questions. The server sends the question to Google, accepts a closed set of intent labels and computes answers locally. Direct ID lookups stay local. Unavailable credentials or invalid responses fall back to local keyword matching.
