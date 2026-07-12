Moved Docker artifacts into `ops/docker/` to make Docker optional for developers.

What changed:

 - `docker-compose.yml` moved to `ops/docker/docker-compose.yml` (full canonical copy restored to `ops/docker/docker-compose.full.yml`; a trimmed convenience compose remains at `ops/docker/docker-compose.yml` for quick examples)
 - Dockerfiles for workers copied under `ops/docker/workers/*`
 - The canonical `Dockerfile` has been moved to `ops/docker/Dockerfile` and root-level `Dockerfile` removed. CI configs were updated to point to the new path.
 - Added `ops/docker/README.md` with instructions.

Why:

- Some developers (local) cannot run Docker reliably. The repository now keeps Docker artifacts for CI/ops but makes Docker optional for day-to-day development.

If you want to fully restore the original docker-compose.yml, see Git history or the transcript.
