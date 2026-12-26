# Evaluation and limitations

Initial local run: 1,000 held-out synthetic payments (seed 99), training seeds 11–13, model prewarmed.

| Metric | Observed |
|---|---:|
| Link precision | 100% |
| Link recall | 100% |
| Link F1 | 100% |
| Exact payment link accuracy | 100% |
| Status accuracy | 100% |
| False positive links | 0 |
| False negative links | 0 |
| Exceptions | 250 |
| Inference time | 6.01 ms |

The timing depends on hardware and batch contents. The easy synthetic generator frequently provides exact references or distinct amounts. These results do not establish generalization to payment industry data. Stress evaluation should include collisions, many-to-one settlements, unknown references, partial credits, currency conversion, timing uncertainty, and corrupted merchant records. The model's probability is an uncalibrated classifier score.

Five automated tests passed in the initial run. They cover the demo API, independent evaluation, CSV export, human audit, custom input validation and basic static dashboard delivery.

## Extended stress comparison

The new benchmark uses seed 101 for all five methods. It removes one in four bank references after shuffling and inserts one competing deposit per 40 payments. The clean seed 99 evaluation is separate. The maturity of both sets is limited by synthetic generation.

For 1,000 payments in the development environment, exact references linked 710 correct pairs, unguarded logistic matching linked 914, guarded forest linked 830, guarded boosting linked 829 and the active hybrid linked 827. Only boosting made a false link in that run (one). The active policy rejects shared candidates and small score margins. It sacrifices recall here, and this particular test does not prove a precision advantage over plain logistic matching.

Throughput measures records per second during one warmed engine pass, cached until server restart. The status matrix treats a correctly cleared payment as a true positive. The threshold plot varies the hybrid score gate while keeping its ambiguity checks. The confidence histogram includes only top scores for ML candidates. These scores are not calibrated probabilities of financial correctness.
