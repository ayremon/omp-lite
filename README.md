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

You need Windows on ARM64. You do not need the official omp. In PowerShell:

```powershell
$dir = "$env:LOCALAPPDATA\omp-lite"
New-Item -ItemType Directory -Force $dir | Out-Null
curl.exe -fL -o "$dir\omp-lite.exe" https://github.com/ayremon/omp-lite/releases/latest/download/omp-lite-windows-arm64.exe
$path = [Environment]::GetEnvironmentVariable('Path', 'User')
if (($path -split ';') -notcontains $dir) { [Environment]::SetEnvironmentVariable('Path', "$path;$dir", 'User') }
```

Open a new terminal and run `omp-lite`.

The executable is not signed, so Windows may warn you if you download it with a browser. Each release includes its SHA-256 checksum.

## Update

```powershell
omp-lite update
```

omp-lite tells you at startup when there is a new release. GitHub Actions checks for a new omp every hour, and publishes omp-lite only if it builds and passes every test.

## Using it alongside omp

You can install both, and even run them at the same time. Each one updates only itself. They share settings, credentials, and sessions, so you can start a session in one and continue it in the other.

## Build it yourself

You need [Git](https://git-scm.com/download/win), [Bun](https://bun.sh) 1.5 or later, and about 2 GB of free memory.

```powershell
git clone https://github.com/ayremon/omp-lite.git
cd omp-lite
bun build.ts
```

The tested executable is written to `dist`.

## Uninstall

Delete `%LOCALAPPDATA%\omp-lite`. Your settings and sessions are in `%USERPROFILE%\.omp`, shared with omp.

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
