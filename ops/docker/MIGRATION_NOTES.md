Moved Docker artifacts into `ops/docker/` to make Docker optional for developers.

What changed:

- `docker-compose.yml` moved to `ops/docker/docker-compose.yml` (trimmed copy)
- Dockerfiles for workers copied under `ops/docker/workers/*`
- Top-level `Dockerfile` remains at repo root for CI — a lightweight placeholder added under `ops/docker/Dockerfile`.
- Added `ops/docker/README.md` with instructions.

Why:

- Some developers (local) cannot run Docker reliably. The repository now keeps Docker artifacts for CI/ops but makes Docker optional for day-to-day development.

If you want to fully restore the original docker-compose.yml, see Git history or the transcript.
