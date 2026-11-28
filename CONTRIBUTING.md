# Contributing to Gemini Enterprise Organization Usage & Token Pools Dashboard

Thank you for contributing to this open-source project!

## Privacy & Security Principles (Non-Negotiable)
1. **Zero Prompt or Reply Exposure:** Never extract, log, persist, or render raw user prompts (`query.text`), AI responses (`serviceTextReply`), document snippets, or connector payload bodies.
2. **Parameterize All BigQuery SQL:** Never interpolate unvalidated user input into SQL strings. Always use `bigquery.ScalarQueryParameter` and strict allowlist regex validation.
3. **Least-Privilege IAM Only:** Never add write or admin Discovery Engine permissions to the runtime Service Account.
4. **Zero Customer / Personal Identifiers:** Never commit project IDs, organization IDs, billing account IDs, domains, service URLs, or personal emails.

## Local Development Setup

### Backend
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
pytest -v
uvicorn backend.main:app --reload --port 8080
```

### Frontend
```bash
cd frontend
npm install
npm run build
npm run dev
```

## Pull Request Checklist
- `pytest -v` passes with all unit and security tests green.
- `cd frontend && npm run build` completes cleanly with zero errors.
- No secrets, `.env` files, or environment-specific GCP identifiers are present in the diff.
