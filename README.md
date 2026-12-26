# Reconiq AI

Razorpay AI Buildathon — Track 4: AI Finance Controller.

Reconiq reconciles merchant orders, payment gateway records and bank credits, flags exceptions, records review decisions, and reports matching quality. This first release runs entirely on your laptop without API credentials.

## Quick start (Windows Command Prompt)

Install Python 3.11 or 3.12 and Git. From the repository root:

```cmd
python -m venv .venv
.venv\Scripts\activate
python -m pip install -r requirements.txt
python run.py
```

Start at http://127.0.0.1:8001/ for the animated introduction. Select **Open dashboard** to enter the workspace. Click the Reconiq AI logo to return home. The direct link http://127.0.0.1:8001/dashboard skips the introduction. Interactive API documentation is available at http://127.0.0.1:8001/docs. A 500-payment synthetic batch is generated automatically when you first open the workspace. The local SQLite database is stored under ignored `data/`.

On macOS/Linux, activate with `source .venv/bin/activate`.

### Troubleshooting an HTTP 404 at the dashboard

If an existing server is using port 8000, the browser may be showing a different app. The dedicated launcher defaults to port 8001. Keep the terminal running, then open http://127.0.0.1:8001/ in a new tab. The dashboard is also available at http://127.0.0.1:8001/dashboard.

Confirm you are connected to Reconiq by opening http://127.0.0.1:8001/api/health. The response must include `"service":"reconiq-ai"`. If port 8001 is already occupied, run `python run.py --port 8002` and use port 8002 in your browser.

To use port 8000 explicitly, stop the previous server and run `python run.py --port 8000`.

## Track 4 demonstration

Use **Live simulator** for grouped bank payouts. Use **Guided simulation** for the original payment-by-payment sandbox. Both save to the same run history. The JSON importer retains its original individual-payment schema.

- **Finance desk** ranks exposure, shows automatic matches and unresolved amounts, and offers local questions, PDF, CSV and JSON exports. Try “duplicates above INR 10000”, “urgent cases” or a payment ID. Optional Gemini intent routing requires server environment variables and opt-in.
- **Model evaluation** compares reference rules, logistic regression, random forest, gradient boosting and the guarded hybrid on a separate stress dataset.
- **Cash outlook** estimates linked credits for the next seven dates after the last linked credit using four prior weeks. It excludes expenses and assumes zero when a date is absent.
- See [architecture and demo script](docs/ARCHITECTURE.md) for assumptions, setup and presentation.

### Optional local Docker deployment

```sh
docker build -t reconiq .
docker run --rm -p 127.0.0.1:8001:8001 -v reconiq-data:/app/data reconiq
```

Keep the service local. Use only synthetic inputs.

## Guided simulation

Choose **Guided simulation** in the dashboard. Select a case, start the synthetic batch, filter the transactions and investigate the suggested payment. Edit the suggested note and choose **Mark reviewed** or **Escalate**. Verify the audit entry and open model evaluation. The evaluation sample is separate from the simulation. No funds move.

Each simulation creates a new local run. Exiting the guide leaves that run open. New runs include payment dates and per-credit amounts and dates. Older saved runs still show their original evidence. CSV amounts are in paise, with multiple credits separated by a vertical bar in the same order as the record IDs.

## Workflow

1. Run a synthetic batch, or import a JSON object containing orders, payments and bank entries.
2. Inspect the match breakdown and expected vs linked bank credit.
3. Filter transactions, investigate evidence and record manual review or escalation.
4. Export a CSV and inspect the audit history.
5. Run the held-out evaluation from the dashboard or CLI.

## Architecture

```
Merchant orders + gateway records + bank settlements
                        |
                        v
               Input validation
                        |
                        v
             Reference-first matching
                        |
             Missing reference candidates
                        |
             Logistic regression scoring
                        |
         Unique assignment + ambiguity checks
                        |
        Exceptions + evidence + suggested review
                        |
      Dashboard / CSV / SQLite decision history
```

### Data contract

All monetary fields are integer **paise** (INR 1 = 100 paise). Dates are ISO YYYY-MM-DD.
Every order ID, payment ID and settlement ID must be unique within its source.

```json
{
  "orders": [{"order_id":"O-1","amount":100000,"date":"2026-01-01"}],
  "payments": [{"payment_id":"P-1","order_id":"O-1","amount":100000,"fee":2360,"refund":0,"date":"2026-01-01"}],
  "bank": [{"settlement_id":"S-1","reference":"P-1","amount":97640,"date":"2026-01-03"}]
}
```

Expected net = gross − recorded fees − recorded refunds. The four-day settlement rule is a demo configuration, not a claim about Razorpay settlement schedules. Exact references are resolved first. For missing references, the supervised classifier scores feasible candidates; ambiguous candidates are held for review. The system never transfers funds or changes external records.

Generate a sample file with:
```cmd
python -c "from backend.dataset import generate; import json; print(json.dumps(generate(500,42)[0]))" > sample.json
```

## Evaluation

```cmd
python -m backend.engine
python -m unittest discover -s tests -v
```

Training uses synthetic seeds 11, 12 and 13. Seed 99 is held out. Reported metrics use payment-to-settlement links, including duplicate credits. Precision = correct predicted links / predicted links; recall = correct predicted links / true links; F1 is their harmonic mean. Link accuracy measures exact per-payment settlement sets. Status accuracy measures exception classification. Inference timing excludes cold model training.

The data is generated from simplified assumptions. High synthetic metrics are not estimates of production performance. See docs/EVALUATION.md for this release's measured results and known limitations.

## Implementation status

- Working: three-source reconciliation, ML candidate scoring, synthetic data generation, exception evidence, FastAPI endpoints, responsive browser dashboard, SQLite review/audit storage, report export, held-out metrics.
- Remaining work includes authenticated hosting, real gateway adapters and independent evaluation on representative merchant data.
- This is a local prototype. No live payments, credentials, compliance guarantees or financial adjustments. Review actions record a decision only. Real data must not be exposed to an unauthenticated deployment.

## Project structure

- backend/ — data generator, matching engine and FastAPI service
- frontend/ — responsive dashboard (plain HTML/CSS/JS, served by FastAPI)
- tests/ — API and algorithm tests
- docs/ — evaluation and roadmap

The initial implementation uses a single Python server to simplify Windows setup. React, PostgreSQL and deployment can be introduced after the workflow is validated.

## Responsive layout checks

The landing page, dashboard, all six navigation views and dialogs share a responsive layout. Tables switch to labeled cards at 960 CSS pixels and below. The charts recalculate their visible groups when the viewport changes.

Optional checks from the repository root, using a temporary database:

```sh
node --test tests/chart.test.cjs
python -m pip install playwright
python -m playwright install chromium
python tests/viewport_check.py
```

The browser check exercises nine portrait, landscape and desktop sizes from 320 × 568 to 1920 × 1080. It checks horizontal overflow, the landing action and controls on all six views and both dialogs.

## Vercel deployment

Import this GitHub repository into Vercel, choose **FastAPI**, and leave the root at the repository root. Keep the default build and output settings, with Fluid compute enabled for WebSockets. The root Python entrypoint is `app.py`. No external database or model credentials are needed. Verify `/api/health` returns `"storage":"indexeddb"`, then open `/`, enter the dashboard, and try Live simulator.

To exercise the hosted entrypoint locally, install requirements and run `python -m uvicorn app:app --port 8001`. The regular `python run.py` launcher continues to use SQLite.

This is a synthetic demo, not a private finance service. Unlike SQLite mode, each browser stores its own run inputs, seeds and review notes in IndexedDB. API calls transmit these inputs to recompute results. Data is editable by the browser owner, may change when a generator is updated, and is lost if browser storage is cleared. Export a JSON snapshot for a fixed record. Browser storage is origin-specific. Shared devices share that browser profile's history. Use only synthetic data. The hosted app uses the local question classifier and limits replay requests to 4.2 million bytes, including review notes. The app makes no external model calls. Use local mode for large files or long-running simulations. Hosting usage limits and charges may apply.
