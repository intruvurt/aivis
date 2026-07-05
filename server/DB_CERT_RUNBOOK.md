Securely mounting DATABASE_CA_CERT (short runbook)

Purpose

- Provide secure patterns for mounting a TLS CA bundle into containers or k8s pods so the server can validate Postgres TLS.

Recommended env vars

- `DATABASE_URL` — Use the full connection string without credentials in plain text when possible; prefer managed secrets.
- `DATABASE_CA_CERT` — PEM-encoded CA certificate contents (mounted as a file or provided via secret). If empty, the system will refuse to connect in production unless `DB_ALLOW_INSECURE_TLS=true` is explicitly set (not recommended).
- `DB_ALLOW_INSECURE_TLS` — Only for debugging. Do NOT set in production.

Kubernetes (recommended)

1. Create a TLS secret from your CA file (one-time):

```bash
kubectl create secret generic aivis-db-ca --from-file=ca.crt=/path/to/pg-ca.pem -n my-namespace
```

2. Mount secret as a file into the pod and set env pointing to the path:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: aivis-server
spec:
  template:
    spec:
      containers:
        - name: server
          image: ghcr.io/your/org/aivis-server:latest
          env:
            - name: DATABASE_CA_CERT_PATH
              value: /etc/ssl/certs/pg-ca.pem
            - name: DATABASE_URL
              valueFrom:
                secretKeyRef:
                  name: aivis-db-conn
                  key: database_url
          volumeMounts:
            - name: db-ca
              mountPath: /etc/ssl/certs/pg-ca.pem
              subPath: ca.crt
      volumes:
        - name: db-ca
          secret:
            secretName: aivis-db-ca
```

3. In your container, set `DATABASE_CA_CERT` to the file contents or point the runtime to use `DATABASE_CA_CERT_PATH`. Example entrypoint (bash):

```bash
export DATABASE_CA_CERT="$(cat /etc/ssl/certs/pg-ca.pem)"
node ./dist/index.js
```

Docker Compose (dev/edge)

- Create a `.env` file that references Docker secrets (avoid embedding PEM inline in code). For local testing only:

```yaml
services:
  server:
    image: ghcr.io/your/org/aivis-server:latest
    environment:
      - DATABASE_URL=${DATABASE_URL}
      - DATABASE_CA_CERT_PATH=/run/secrets/pg-ca.pem
    secrets:
      - pg-ca
secrets:
  pg-ca:
    file: ./secrets/pg-ca.pem
```

Notes & best practices

- Prefer mounting the CA as a file via k8s Secret or Docker secret and read it into `DATABASE_CA_CERT` at process start. Avoid storing PEM text in plain environment variables in production logs or SSM parameters without encryption.
- Rotate CA secrets by replacing the secret and performing a rolling restart of the deployment.
- Do not set `DB_ALLOW_INSECURE_TLS=true` in production; it's only for debugging short-lived test environments.
- Ensure your process drops privileges and that secret volumes are readable only by the service account.

Troubleshooting

- If TLS validation fails, check that the CA used to sign the Postgres server certificate is present and that hostnames match the certificate SANs.
- For ephemeral CI runners, inject the CA as a secret file at runtime and set `DATABASE_CA_CERT_PATH` accordingly.
