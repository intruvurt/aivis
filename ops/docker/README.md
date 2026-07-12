Docker artifacts moved here to make Docker optional for local development.

How we organized it:

- `Dockerfile` — main image used by CI / optional deployments
- `docker-compose.yml` — local composition for full-stack runs (Postgres, Redis, workers)
- `workers/*/Dockerfile` — individual worker images

If you do local development without Docker, use the npm scripts and `npm run prepare-local`.

To run Docker (optional):

```bash
# build using canonical Dockerfile location (run from repo root)
docker build -f ops/docker/Dockerfile -t aivis:local .

# start stack using canonical compose
docker compose -f ops/docker/docker-compose.full.yml up
```
