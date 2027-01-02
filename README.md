# ol

A low-memory build of [omp](https://github.com/can1357/oh-my-pi), the terminal coding agent, for **Windows, macOS, and Linux**. The name is short for "omp-lite".

> [!NOTE]
> This is an unofficial project. It is not made, supported, or endorsed by the omp authors. Please do not report problems with ol to them.

It compiles omp ahead of time with [Bun](https://bun.sh) and uses a more aggressive garbage collector. In the same simulated session of 40 tool calls:

| | Memory with omp (MB) | Memory with ol (MB) | Memory | CPU time |
|---|---:|---:|---:|---:|
| Windows ARM64 | 353 | 168 | -52% | -33% |
| Linux x64 | 463 | 266 | -43% | -53% |
| Linux ARM64 | 462 | 271 | -41% | -46% |
| macOS Intel | 204 | 162 | -21% | -52% |

Memory is the total of all omp processes after the work, averaged over two runs against a fake model. Windows was measured with omp 19.9.1 on a 4 GB virtual machine, the others with omp 19.9.2 on GitHub's machines. Each system counts memory differently, so compare omp with ol, not one system with another. Macs with Apple silicon and Windows x64 have not been measured.

## Install

You do not need the official omp.

### Windows

In PowerShell:

```powershell
$dir = "$env:LOCALAPPDATA\ol"
$arch = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLower()
New-Item -ItemType Directory -Force $dir | Out-Null
curl.exe -fL -o "$dir\ol.exe" "https://github.com/ayremon/ol/releases/latest/download/ol-windows-$arch.exe"
$path = [Environment]::GetEnvironmentVariable('Path', 'User')
if (($path -split ';') -notcontains $dir) { [Environment]::SetEnvironmentVariable('Path', "$path;$dir", 'User') }
```

Open a new terminal and run `ol`.

### macOS and Linux

```sh
mkdir -p ~/.local/bin
os=$(uname -s | tr 'A-Z' 'a-z')
arch=$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/')
curl -fL -o ~/.local/bin/ol "https://github.com/ayremon/ol/releases/latest/download/ol-$os-$arch"
chmod +x ~/.local/bin/ol
```

Run `ol`. If your shell does not find it, add `~/.local/bin` to your `PATH`.

The executables are not signed by Microsoft or Apple, so Windows may warn you about them and macOS may block them if you download them with a browser. Each release includes their SHA-256 checksums.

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
git clone https://github.com/ayremon/ol.git
cd ol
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
