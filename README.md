# omp-lite

A low-memory build of [omp](https://github.com/can1357/oh-my-pi), the terminal coding agent, for **Windows on ARM64**.

> [!NOTE]
> This is an unofficial project. It is not made, supported, or endorsed by the omp authors. Please do not report omp-lite problems to them.

It compiles omp ahead of time with [Bun](https://bun.sh) and uses a more aggressive garbage collector. In the same simulated session of 40 tool calls:

| | omp | omp-lite | Change |
|---|---:|---:|---:|
| Memory when idle (MB) | 241 | 135 | -44% |
| Peak memory (MB) | 403 | 173 | -57% |
| Memory after the work (MB) | 353 | 168 | -52% |
| CPU time (s) | 6.59 | 4.41 | -33% |

Measured with omp 19.9.1 on one 4 GB Windows 11 virtual machine, two runs each, against a fake model. Memory is the private working set of all omp processes. The session took about 14 seconds with both.

## Install

You need Windows on ARM64 and the official omp, installed with its [Windows install script](https://github.com/can1357/oh-my-pi#readme).

Close omp-lite if it is running, then download the [latest release](https://github.com/ayremon/omp-lite/releases/latest) next to `omp.exe`:

```powershell
curl.exe -fL -o "$env:LOCALAPPDATA\omp\omp-lite.exe" https://github.com/ayremon/omp-lite/releases/latest/download/omp-lite-windows-arm64.exe
```

Then run `omp-lite`. Your official omp stays available as `omp`. Both share the same settings, credentials, and sessions.

**To update**, run the same command again. GitHub Actions checks for a new omp once a day, and publishes omp-lite only if it builds and passes every test. Ignore the `omp update` notice inside omp-lite: that command, and `omp-lite update`, update only the official omp.

The executable is not signed, so Windows may warn you if you download it with a browser. Each release includes its SHA-256 checksum.

## Build it yourself

You also need [Git](https://git-scm.com/download/win) and at least 2,300 MB of free memory. Bun is downloaded for you.

```powershell
git clone https://github.com/ayremon/omp-lite.git
.\omp-lite\update.cmd
```

This updates omp, then builds, tests, and installs omp-lite. The previous build is kept as `omp-lite.exe.old`. Double-click `update.cmd` to update later: it rebuilds only when omp or Bun has changed.

## Uninstall

Delete `omp-lite.exe` and `omp-lite.exe.old` from `%LOCALAPPDATA%\omp`.

## Limitations

- Bun's ahead-of-time compiler is still experimental. Keep the official omp as a fallback.
- Old Pi extensions do not work.
- Heavy computation inside the `eval` tool is about 40 times slower.
- `omp-lite -p` and RPC mode do not get the garbage collector settings, so they save less memory.
- Local models and speech have only been checked to start.
- A new omp version can break the patch. No new omp-lite is then published until the patch is repaired.

## How it works

[`AGENTS.md`](AGENTS.md) explains the files, the design choices, and how to repair the patch.

## License

[MIT](LICENSE). The patch contains parts of omp's source code, which is also under the MIT license; its copyright notices are included.
