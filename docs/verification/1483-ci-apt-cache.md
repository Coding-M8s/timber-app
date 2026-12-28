# CI keeps the downloaded apt packages in the Actions cache (issue 1483)

The `webkit` and `desktop` jobs install through `.github/actions/apt-install`.

Run on Linux x64 with Bun 1.4.5:

- `bun run test tests/release-workflow.test.ts tests/apt-install-action.test.ts`:
  27 pass, 0 fail. The second file runs the action's shell against stand-ins
  for `sudo` and `apt-get`, not against apt.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues in 5 changed
  files.

apt 2.8.4 itself, as root in an `ubuntu:24.04` Docker container, after
`apt-get update` and `mkdir -p /tmp/apt-debs/partial`:

```sh
apt-get install --print-uris -qq -y --no-install-recommends -o Dir::Cache::archives=/tmp/apt-debs xvfb
apt-get install -qq -y --no-install-recommends -o Dir::Cache::archives=/tmp/apt-debs -o APT::Keep-Downloaded-Packages=true xvfb
apt-get remove -qq -y --autoremove xvfb
chmod 644 /tmp/apt-debs/*.deb
chown 1001:1001 /tmp/apt-debs/*.deb
apt-get install -y --no-install-recommends -o Dir::Cache::archives=/tmp/apt-debs xvfb
```

- The first printed one `'uri' file size hash` line for each package.
- The second left the 61 `.deb` files in the folder.
- The last printed `Need to get 0 B/58.5 MB of archives.`

In the same image, with the package `hello`, the reviewer saw apt download a
truncated cached file again, and not one of the right size with changed bytes,
which `dpkg` then failed on.

In CI, pull request 1499, run 52359271440, the first with the action. The
step time covers `apt-get update`, restoring, installing, and saving.

| Job | Cache | apt | Step |
| --- | --- | --- | --- |
| webkit (1/3) | none found | `Need to get 43.9 MB`, fetched in 1 s | 19 s |
| webkit (2/3) | none found | `Need to get 43.9 MB`, fetched in 1 s | 17 s |
| webkit (3/3) | exact key, saved by 2/3 | `Need to get 0 B/43.9 MB` | 32 s |
| desktop | partial, the webkit set | `Need to get 113 kB/43.4 MB`, then saved | 28 s |

The mirror was fast during this run, so the cache saved no time: webkit (3/3)
spent 13 s in `apt-get update`, against 6 s in webkit (1/3). On `main` before
the change, the last four green runs' install steps took 12 s to 46 s.

The next run of the same pull request, 52360306095, had a warm cache in all
four jobs:

| Job | Cache | apt | Step |
| --- | --- | --- | --- |
| webkit (1/3) | exact key | `Need to get 0 B/43.9 MB` | 20 s |
| webkit (2/3) | exact key | `Need to get 0 B/43.9 MB` | 39 s |
| webkit (3/3) | exact key | `Need to get 0 B/43.9 MB` | 18 s |
| desktop | exact key | `Need to get 0 B/43.4 MB` | 15 s |

Not tried: a newer package version in CI (the webkit set restored by `desktop`
is the nearest case), a run on a slow mirror, Windows, macOS, the full suite
locally.
