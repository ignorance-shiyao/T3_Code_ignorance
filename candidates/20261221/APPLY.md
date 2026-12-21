# T3 Code Web candidate snapshot

This snapshot contains the Web application changes for upstream
`v0.1.18-nightly.20261220.6517` (commit `3f4e5a218213c8885d9fe10f2c4478829385e5fc`).
The existing patch series remains unchanged in this repository. Do not apply it on top of this snapshot.
This snapshot does not alter CI, installers, release metadata, or the desktop application.

From the root of this patch repository, reconstruct and verify the source patch:

```sh
cd candidates/20261221
cat web-source.patch.gz.part-* > web-source.patch.gz
shasum -a 256 -c SHA256SUMS
gzip -dc web-source.patch.gz > web-source.patch
export PATCH_FILE="$PWD/web-source.patch"
```

Apply it to a clean worktree of the upstream repository at the exact commit above:

```sh
test "$(git rev-parse HEAD)" = 3f4e5a218213c8885d9fe10f2c4478829385e5fc
test -z "$(git status --porcelain)"
git apply --index --check "$PATCH_FILE"
git apply --index "$PATCH_FILE"
test "$(git write-tree)" = 5eb62420b0e1213945209c89616b977c5359bc9f
```
