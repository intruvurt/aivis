# AiVIS Python Runtime Architecture

This document describes the service boundary between the analysis API and the ML reranker worker. It enforces a strict separation so native ML dependencies do not contaminate the lightweight analysis image.

## Services

1. analysis-api (analysis service)
   - Purpose:
     - Document parsing (PDF/DOCX/HTML)
     - NLP extraction (spaCy, textstat)
     - Citation analysis and evidence ledger preparation
     - Deduplication endpoints and worker coordination
   - Deployment:
     - Image: `python/Dockerfile`
     - Package dir: `python/`
   - Rules:
     - MUST NOT include heavy ML inference dependencies (torch, transformers, sentence-transformers, faiss, tensorflow).
     - Only lightweight, lazy-loaded NLP (spaCy) allowed for extraction and analysis.

2. reranker-service (ML inference)
   - Purpose:
     - Embedding generation
     - Semantic ranking / cross-encoder reranking
     - Transformer-based inference and GPU work
   - Deployment:
     - Image: `python/reranker/Dockerfile` (and `python/reranker/Dockerfile.gpu` for GPU builds)
     - Package dir: `python/reranker/`
   - Rules:
     - All heavy ML libraries belong here (torch, sentence-transformers, transformers, faiss, tensorflow).
     - Scale independently (CPU/GPU) from analysis-api.

## Enforcement

- A CI gate (`.github/workflows/python-service-verify.yml`) validates the analysis API image builds and runs lightweight health checks.
- Additional guard: `scripts/check-python-service-boundaries.py` fails the build if ML inference packages are present in `python/requirements.txt`.

## Rationale

Keeping the reranker separate provides:

- smaller, faster analysis image
- reduced failure surface (native wheel incompatibilities)
- independent scaling & cost control for GPU workloads
- clearer ownership for security scanning and vulnerability management

## How to add a dependency

If you believe a new dependency should be allowed in `analysis-api`, open a PR and document:

- reason for inclusion
- compatibility testing performed across target runtimes
- approval from platform owners
