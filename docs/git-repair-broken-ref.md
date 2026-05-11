# Repairing `fatal: bad object refs/heads/main.corrupt.bak`

When `git pull` fails with:

- `fatal: bad object refs/heads/main.corrupt.bak`
- `warning: ignoring broken ref refs/heads/main.corrupt.bak`
- `did not send all necessary objects`

the local repository contains a stale or corrupted backup ref file under `.git/refs/heads/`.

## Quick fix

Before cleanup, ensure any unpushed work is backed up or no longer needed: aggressive pruning can permanently remove recovery paths for recently rewritten or unreferenced commits.

Run these commands from the repository root:

```bash
# remove the broken backup ref file
rm -f .git/refs/heads/main.corrupt.bak

# clean up dangling refs/reflog entries without immediate aggressive pruning
git gc

# update remote tracking references
git fetch --prune origin

# retry pull
git pull --tags origin main
```

## Verify cleanup

```bash
git for-each-ref --format='%(refname)' refs/heads refs/remotes | grep -E 'corrupt|bak' || echo "No corrupt backup refs found"
```

If the issue persists, validate objects with `git fsck --full` and reclone if corruption is extensive.
