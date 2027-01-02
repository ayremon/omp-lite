# omp-lite

A low-memory build of [omp](https://github.com/can1357/oh-my-pi) for Windows ARM64: compiled ahead of time by Bun, with a more aggressive garbage collector. Everything works as in omp except old Pi extensions. It does not need omp, but must also work next to it without conflicts.

GitHub Actions builds and publishes it. Users run `omp-lite update`, which downloads the latest release of this repo.

## Files

- `omp-lite-v<version>.patch`: all changes to omp's source. The version is the one it was made for; it is also tried on later ones.
- `build.ts`: downloads omp, applies the patch, compiles, tests, and writes the executable to `dist/`. `bun build.ts [omp version]`, default the latest.
- `check.ts`: runs a built executable against a fake model and checks the real tools, `eval`, secret hiding, and subagents. The smoke test misses failures in these.
- `check-update.ts`: runs `omp-lite update` against fake releases. It must replace only itself, never the official omp.
- `check-restart.ts`: opens a real session on Windows and checks the parent process, its memory, and `/restart`.
- `.github/workflows/build.yml`: every hour, builds the latest omp and publishes it as release `v<omp version>` with a `manifest.json`, which `omp-lite update` reads.
  - Versions already released are skipped. To rebuild one, delete its release and tag, then run the workflow with that version. Installed copies see no new version then: they need `omp-lite update --force`.
  - On other branches it only builds and tests: `gh workflow run build.yml --ref <branch>`.
  - When a release fails, it opens an issue assigned to the owner, or updates the one already open. It closes the issue after the next success.
  - After a failure, scheduled runs wait 6 hours before trying the same commit again. Pushing a fix ends the wait.
  - Only the `publish` job may write to the repo's contents, because the build runs third-party code.

## Rules

- **Test on GitHub, on a branch.** Merge to `main` only what passes there: `main` publishes to every user.
- **Local builds can crash a small machine.** One needs about 2 GB of free commit, and Windows without a page file has none to spare: a build next to a test session once took down a 4 GB desktop. Never run two builds at once.
- **Never test on an installed copy.** The user's own sessions may be running from it.
- Stop every process you start, by path. An interactive omp-lite is three processes, and its daemon outlives it.
- omp-lite stops with `--preload can't be used` when started from a shell inside omp. Clear `BUN_OPTIONS` first, in PowerShell: `$env:BUN_OPTIONS = $null`.
- Keep exactly one patch file, with LF line endings. `.gitattributes` protects it.
- File names, comments, and messages are in American English.

## When the patch no longer applies

1. Clone the new omp tag to a scratch folder with `-c core.autocrlf=false`, and run `git apply --reject <patch>`.
2. Fix the rejected hunks by hand, then delete the `.rej` files.
3. Run `git add -N .`, then `git diff --binary --output=omp-lite-v<new version>.patch`. Do not use `>` in Windows PowerShell: it writes UTF-16, which git rejects.
4. Replace the old patch file, then test on a branch.

Keep the patch small: every omp file it touches is another way for an omp release to break it. It changes:

- `restart-supervisor.ts`: sets the garbage collector variables. JavaScriptCore reads them before any JavaScript runs, so the supervisor sets them for its child. `omp-lite -p`, RPC mode, and other systems have no supervisor, so they do not get them.
- `lite-entry.ts`, new: the entry point. It starts that supervisor before the program is loaded, so the parent process stays small. It handles only plain launches, `-c`, and `-r`; `cli.ts` still starts a supervisor for the rest.
- `build-service.ts` and the new `lite-releases.ts`: look for updates in this repo's releases. `OMP_LITE_RELEASES_URL` replaces the address.
- `update-cli.ts`: updates the running executable. omp updates the `omp` it finds on PATH, which would overwrite the official one.
- `update-notice.tsx`: says `omp-lite update`.
- `dirs.ts`: keeps update state in `~/.omp/update-lite`. With a shared folder, each would report the other's updates as its own.
- `build-lowmem.ts`, new: the compiler options.

Do not rename `APP_NAME`: omp also uses it to check versions and to name downloads.

## Why it is built this way

- `functionSource: true` is required by the browser tools, and `aotAllowCodeFromDisk: true` by `eval`.
- The legacy Pi extension plugin is left out because it crashes Bun 1.5.0's AOT compiler. Old Pi extensions do not work.
- Heavy computation inside `eval` is about 40 times slower than in omp: there is no JIT.
- Settings, credentials, sessions, and the background daemon are shared with omp on purpose. omp supports different versions sharing them: the newest one takes over the daemon.

Measured on omp 19.9.1, private memory of all processes, same 40-tool-call session:

| | omp | omp-lite |
|---|---:|---:|
| Idle (MB) | 241 | 135 |
| Peak (MB) | 403 | 173 |
| After work (MB) | 353 | 168 |
| CPU (s) | 6.59 | 4.41 |

The supervisor on Windows, omp-lite 19.9.2: 18.7 MB private and 95 MB committed when `cli.ts` starts it, 4.7 MB and 52 MB when `lite-entry.ts` does. It cannot be removed: omp needs it for `/restart`, because Windows cannot replace a running process. A native launcher in C would use about 1 MB, but needs a second file.

Already tried, no useful gain: the garbage collector settings on the background daemon (0.2 MB), `--smol` alone, blocking code from strings, leaving out function source, mimalloc purge and commit settings, non-concurrent GC, `BUN_GARBAGE_COLLECTOR_LEVEL`. Setting the variables from JavaScript has no effect. Never pass them on to programs that omp starts: Bun exits if it does not know one. Not tried: `--aot-order`, whose recording step only works on Linux.
