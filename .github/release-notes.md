The Timber app, an early release: every repository, worktree, agent, and terminal in
one window. [What it does and first steps](https://github.com/Coding-M8s/timber-app#readme).

**Linux x64** (Ubuntu 24.04, Debian 13, Fedora 43, Arch, or as new):

```bash
curl -fsSL https://github.com/Coding-M8s/timber-app/releases/latest/download/install.sh | sh
```

**Windows x64:** download `win-x64-Timber-Setup.zip` below, extract all of it,
and run `Timber-Setup.exe`. It is not signed yet, so Windows is expected to
say "Windows protected your PC". Choose "More info", then "Run anyway".

**Already installed?** The app downloads this version by itself and offers
"Restart to update". Updating is new in this release and has not been tried from
one release to the next. The `stable-*` files are for that; you do not need
them.

The builds are not signed yet. The Linux command checks its
download against `SHA256SUMS.txt`; for Windows, compare
`Get-FileHash win-x64-Timber-Setup.zip` with its line there.

You need Git. Timber comes with the app. More about installing, checking the
download, and removing it: [Linux](https://github.com/Coding-M8s/timber-app/blob/main/docs/install-linux.md),
[Windows](https://github.com/Coding-M8s/timber-app/blob/main/docs/install-windows.md).
Something wrong? [Tell us](https://github.com/Coding-M8s/timber-app/issues/new/choose).
