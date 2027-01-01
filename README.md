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

## Requirements

- Windows on ARM64. Other processors are not supported.
- The official omp, installed with its [Windows install script](https://github.com/can1357/oh-my-pi#readme).
- [Git](https://git-scm.com/download/win).
- At least 2,300 MB of free memory while building. The script checks this and stops if there is less.

Bun is downloaded for you.

## Install

```powershell
git clone https://github.com/ayremon/omp-lite.git
.\omp-lite\update.cmd
```

This updates omp, downloads its source, applies the patch, then builds and tests omp-lite. It installs `omp-lite.exe` next to `omp.exe` only if every test passes. Then run:

```powershell
omp-lite
```

Your official omp stays available as `omp`. Both share the same settings, credentials, and sessions.

## Update

Double-click `update.cmd`. It updates omp and Bun, and rebuilds omp-lite only when one of them has changed. The previous build is kept as `omp-lite.exe.old`.

Do not run `omp-lite update`: it has not been tested and might replace omp-lite with the official build.

To uninstall, delete `omp-lite.exe` and `omp-lite.exe.old` from `%LOCALAPPDATA%\omp`.

## Limitations

- Bun's ahead-of-time compiler is still experimental. Keep the official omp as a fallback.
- Old Pi extensions do not work.
- Heavy computation inside the `eval` tool is about 40 times slower.
- `omp-lite -p` and RPC mode do not get the garbage collector settings, so they save less memory.
- Local models and speech have only been checked to start.
- A new omp version can break the patch. The update then stops and leaves your installed omp-lite as it was.

## How it works

[`AGENTS.md`](AGENTS.md) explains the files, the design choices, and how to repair the patch.

## License

[MIT](LICENSE). The patch contains parts of omp's source code, which is also under the MIT license; its copyright notices are included.
