# omp-lite

A low-memory build of [omp](https://github.com/can1357/oh-my-pi) for Windows ARM64: compiled ahead of time by Bun, with a more aggressive garbage collector. Everything works as in omp except old Pi extensions. It is installed next to the official build as `%LOCALAPPDATA%\omp\omp-lite.exe` and shares its settings, credentials, and sessions.

## Files

- `update.cmd`: what the user double-clicks. Runs the script below, then pauses.
- `update-omp-lite.ps1`: updates omp and Bun, builds, tests, installs. Agents run this one; `update.cmd` waits for a key.
  - `-NoUpdate` skips `omp update`. `-Force` rebuilds even if nothing changed.
- `omp-lite-v<version>.patch`: all changes to omp's source. The version is the one it was made for; it is also tried on later ones.
- `check.ts`: runs a built executable against a fake model and checks the real tools, `eval`, secret hiding, and subagents. The smoke test misses failures in these.
- `bun.exe`: downloaded by the script, ignored by git (over GitHub's 100 MB limit).
- `.github/workflows/build.yml`: once a day, builds the latest omp on GitHub with the same script, and publishes it as release `v<omp version>`. Versions already released are skipped; to rebuild one, delete its release and tag, then run the workflow with that version. Only the `publish` job may write to the repo, because the build runs third-party code.

## Rules

- Prefer building on GitHub: `gh workflow run build.yml`. It publishes the result if all tests pass.
- **Local builds can crash the machine.** One build needs about 2 GB of free commit, and Windows without a page file has none to spare: a build next to a test session once took down the desktop. Never run two builds at once, never build while a test session is open, and never lower `$MinFreeMemoryMB` to get past the check.
- **Never test on the installed copy.** Point `LOCALAPPDATA` at a scratch folder holding `omp\omp.exe` and `omp\omp-lite.exe`, then run the script with `-NoUpdate -Force`. The user's own sessions may be running from the real folder.
- Stop every process you start, by path. An interactive omp-lite is three processes, and its daemon outlives it.
- omp-lite stops with `--preload can't be used` when started from a shell inside omp. Clear `BUN_OPTIONS` first, in PowerShell: `$env:BUN_OPTIONS = $null`.
- Keep exactly one patch file, with LF line endings. `.gitattributes` protects it.
- File names, comments, and messages are in American English.

## When the patch no longer applies

1. Clone the new omp tag to a scratch folder and run `git apply --reject <patch>`.
2. Fix the rejected hunks by hand, then delete the `.rej` files.
3. Run `git add -N packages/coding-agent/scripts/build-lowmem.ts`, then `git diff --binary --output=omp-lite-v<new version>.patch`. Do not use `>` in Windows PowerShell: it writes UTF-16, which git rejects.
4. Replace the old patch file, then test as described above.

Keep the patch small. It changes one omp file, `restart-supervisor.ts`, and adds `build-lowmem.ts`. Every other omp file it touches is another way for an update to break it.

## Why it is built this way

- The garbage collector settings are environment variables that JavaScriptCore reads before any JavaScript runs, so omp's restart supervisor sets them for its child. They do not apply to `omp-lite -p` or RPC mode, which have no supervisor.
- `functionSource: true` is required by the browser tools, and `aotAllowCodeFromDisk: true` by `eval`.
- The legacy Pi extension plugin is left out because it crashes Bun 1.5.0's AOT compiler. Old Pi extensions do not work.
- Heavy computation inside `eval` is about 40 times slower than in omp: there is no JIT.

Measured on omp 19.9.1, private memory of all processes, same 40-tool-call session:

| | omp | omp-lite |
|---|---:|---:|
| Idle (MB) | 241 | 135 |
| Peak (MB) | 403 | 173 |
| After work (MB) | 353 | 168 |
| CPU (s) | 6.59 | 4.41 |

Already tried, no useful gain: `--smol` alone, blocking code from strings, leaving out function source, mimalloc purge and commit settings, non-concurrent GC, `BUN_GARBAGE_COLLECTOR_LEVEL`. Not tried: `--aot-order`, whose recording step only works on Linux.
