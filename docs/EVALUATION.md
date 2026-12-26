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
