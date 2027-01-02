# omp-lite

A low-memory build of [omp](https://github.com/can1357/oh-my-pi), the terminal coding agent, for **Windows, macOS, and Linux**. Its command is `ol`.

> [!NOTE]
> This is an unofficial project. It is not made, supported, or endorsed by the omp authors. Please do not report problems with omp-lite to them.

It compiles omp ahead of time with [Bun](https://bun.sh) and uses a more aggressive garbage collector. In the same simulated session of 40 tool calls:

| | Memory with omp (MB) | Memory with ol (MB) | Memory | CPU time |
|---|---:|---:|---:|---:|
| Windows ARM64 | 353 | 168 | -52% | -33% |
| Linux x64 | 463 | 266 | -43% | -53% |
| Linux ARM64 | 462 | 271 | -41% | -46% |
| macOS Intel | 204 | 162 | -21% | -52% |

Memory is the total of all omp processes after the work, averaged over two runs against a fake model. Windows was measured with omp 19.9.1 on a 4 GB virtual machine, the others with omp 19.9.2 on GitHub's machines. Each system counts memory differently, so compare omp with ol, not one system with another. Macs with Apple silicon and Windows x64 have not been measured.

## Install

Windows, in PowerShell:

```powershell
irm https://ayremon.github.io/omp-lite/install.ps1 | iex
```

macOS and Linux:

```sh
curl -fsSL https://ayremon.github.io/omp-lite/install.sh | sh
```

Then run `ol`. You do not need the official omp.

The script picks the build for your computer, verifies its checksum, makes sure that it starts, and adds it to your `PATH`. It installs to `%LOCALAPPDATA%\ol` on Windows and to `~/.local/bin` elsewhere, and needs no administrator rights. Run it again at any time to reinstall.

The executables are not signed by Microsoft or Apple. If you download one from the releases with a browser instead, Windows may warn you about it and macOS may block it.

## Update

```sh
ol update
```

ol tells you at startup when there is a new release. GitHub Actions checks for a new omp every hour, and publishes ol only if it builds and passes every test on all six systems.

## Using it alongside omp

You can install both, and even run them at the same time. Each one updates only itself. They share settings, credentials, and sessions, so you can start a session in one and continue it in the other.

omp's own help and messages still say `omp`. Type `ol` instead: `omp plugin list` becomes `ol plugin list`.

## Build it yourself

You need [Git](https://git-scm.com), [Bun](https://bun.sh) 1.5 or later, and about 2 GB of free memory.

```sh
git clone https://github.com/ayremon/omp-lite.git
cd omp-lite
bun build.ts
```

The tested executable for your system is written to `dist`.

## Uninstall

Delete `%LOCALAPPDATA%\ol` on Windows, or `~/.local/bin/ol` elsewhere. Your settings and sessions are in the `.omp` folder of your home folder, shared with omp.

## Limitations

- Bun's ahead-of-time compiler is still experimental. Keep the official omp as a fallback.
- Old Pi extensions do not work.
- Alpine and other Linux systems based on musl are not supported.
- Heavy computation inside the `eval` tool is about 40 times slower.
- When another program runs ol without a terminal, as in scripts or RPC mode, it does not get the garbage collector settings and saves less memory. On Windows, neither does `ol -p`.
- Local models and speech have only been checked to start.
- A new omp version can break the patch. No new version of ol is then published until the patch is repaired.

## How it works

[`AGENTS.md`](AGENTS.md) explains the files, the design choices, and how to repair the patch.

## License

[MIT](LICENSE). The patch contains parts of omp's source code, which is also under the MIT license; its copyright notices are included.
