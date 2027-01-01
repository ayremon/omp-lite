# Updates omp and Bun, then rebuilds omp-lite when either one changed.
# omp-lite.exe and bun.exe are replaced only if the build and all tests succeed.
# bun.exe is downloaded when missing. If a new Bun fails, the current one is used.
#   -NoUpdate  skip "omp update"
#   -Force     rebuild even if everything is already up to date
param([switch]$NoUpdate, [switch]$Force)
$ErrorActionPreference = 'Stop'

$InstallDir = Join-Path $env:LOCALAPPDATA 'omp'
$Omp = Join-Path $InstallDir 'omp.exe'
$Lite = Join-Path $InstallDir 'omp-lite.exe'
$Bun = Join-Path $PSScriptRoot 'bun.exe'
$BunReleases = 'https://github.com/oven-sh/bun/releases'
$BunAsset = 'bun-windows-aarch64'
$Patch = Get-ChildItem $PSScriptRoot -Filter 'omp-lite-*.patch' | Sort-Object LastWriteTime | Select-Object -Last 1
$Work = Join-Path $env:TEMP 'omp-lite-build'
$Src = Join-Path $Work 'src'
$NewBun = Join-Path $Work "$BunAsset\bun.exe"
$Tar = Join-Path $env:SystemRoot 'System32\tar.exe'
# Building omp 19.9.2 peaked at about 2000 MB. Running out can crash the Windows desktop, not just the build.
$MinFreeMemoryMB = 2300

function Invoke-Step([string]$What, [scriptblock]$Command) {
    Write-Host "== $What"
    & $Command
    if ($LASTEXITCODE -ne 0) { throw "Step failed: $What (exit code $LASTEXITCODE). omp-lite was not changed." }
}
function Remove-Work {
    # The tested build's daemon outlives its session by a few seconds and holds files here.
    Get-Process omp-lite -ErrorAction SilentlyContinue | Where-Object Path -like "$Work\*" | Wait-Process -Timeout 30 -ErrorAction SilentlyContinue
    # rd handles node_modules paths that Remove-Item rejects as too long.
    if (Test-Path $Work) { cmd /c rd /s /q "$Work" }
    if (Test-Path $Work) { throw "Could not delete $Work" }
}
function Get-LatestBunVersion {
    # /latest redirects to the newest stable release; unlike the GitHub API it has no hourly limit.
    $url = curl.exe -fsS --max-time 30 -o NUL -w '%{redirect_url}' "$BunReleases/latest"
    if ($LASTEXITCODE -eq 0 -and $url -match '/bun-v(\d+\.\d+\.\d+)$') { $Matches[1] }
}
function Save-NewBun([string]$BunVersion) {
    $base = "$BunReleases/download/bun-v$BunVersion"
    $zip = Join-Path $Work "$BunAsset.zip"
    $sums = Join-Path $Work 'SHASUMS256.txt'
    Invoke-Step "Downloading Bun $BunVersion" { curl.exe -fsSL -o $zip "$base/$BunAsset.zip" }
    Invoke-Step 'Downloading Bun checksums' { curl.exe -fsSL -o $sums "$base/SHASUMS256.txt" }
    $line = Select-String -Path $sums -Pattern "^([0-9a-f]{64})\s+\*?$BunAsset\.zip$"
    if (-not $line -or $line.Matches[0].Groups[1].Value -ne (Get-FileHash $zip -Algorithm SHA256).Hash) { throw "Bun $BunVersion failed checksum verification." }
    Invoke-Step 'Extracting Bun' { & $Tar -xf $zip -C $Work }
}
# Builds and tests omp-lite with the given Bun, in its own folder so that attempts do not collide.
function Build-Lite([string]$BunExe, [string]$OutDir) {
    $built = Join-Path $OutDir 'omp-lite.exe'
    New-Item -ItemType Directory $OutDir, "$OutDir\home" | Out-Null
    # Build scripts start "bun" by name.
    $env:Path = "$(Split-Path $BunExe);$($savedEnv['Path'])"
    Set-Location $Src
    Invoke-Step 'Installing dependencies' { & $BunExe install --frozen-lockfile }
    Invoke-Step 'Generating dashboard' { & $BunExe run gen:stats }
    Set-Location "$Src\packages\coding-agent"
    Invoke-Step 'Compiling omp-lite' { & $BunExe scripts/build-lowmem.ts $built | Tee-Object "$OutDir\build.log" | Select-String '^success=' }

    # Tests run in a throwaway profile, never the user's.
    $env:USERPROFILE = $env:HOME = "$OutDir\home"
    $builtVersion = (& $built --version) -replace '^omp/', ''
    if ($builtVersion -ne $version) { throw "The compiled executable reports version '$builtVersion' instead of $version. omp-lite was not changed." }
    Invoke-Step 'Running smoke test' { & $built --smoke-test }
    Invoke-Step 'Checking tools, eval, and secrets' { & $BunExe "$PSScriptRoot\check.ts" $built "$OutDir\check" }
}

if (-not $Patch) { throw "No omp-lite-*.patch file in $PSScriptRoot" }
$savedLocation = Get-Location
$savedEnv = @{}
foreach ($name in 'Path', 'USERPROFILE', 'HOME', 'BUN_OPTIONS', 'BUN_INSTALL_CACHE_DIR') { $savedEnv[$name] = [Environment]::GetEnvironmentVariable($name) }
try {
    # An omp shell injects a Bun preload that compiled executables reject.
    $env:BUN_OPTIONS = $null
    # Keep downloads in the work folder so they are deleted with it.
    $env:BUN_INSTALL_CACHE_DIR = Join-Path $Work 'cache'

    if (-not $NoUpdate) { Invoke-Step 'Updating omp' { & $Omp update } }
    $version = (& $Omp --version) -replace '^omp/', ''
    if ($version -notmatch '^\d+\.\d+\.\d+') { throw "Unrecognized omp version: $version" }
    $current = if (Test-Path $Lite) { (& $Lite --version) -replace '^omp/', '' } else { 'not installed' }

    Write-Host '== Checking Bun'
    $bunVersion = if (Test-Path $Bun) { & $Bun --version }
    $latestBun = Get-LatestBunVersion
    if (-not $latestBun) {
        if (-not $bunVersion) { throw 'bun.exe is missing and the latest Bun version could not be determined. Check your connection and try again.' }
        Write-Warning "Could not check for a new Bun. Using $bunVersion."
    }
    $bunIsNew = $latestBun -and (-not $bunVersion -or [version]$latestBun -gt [version]$bunVersion)
    Write-Host "omp: $version, omp-lite: $current"
    Write-Host "Bun: $(if ($bunVersion) { $bunVersion } else { 'missing' }), latest stable: $(if ($latestBun) { $latestBun } else { 'unknown' })"
    $liteIsCurrent = $current -eq $version -and -not $Force
    if ($liteIsCurrent -and -not $bunIsNew) { Write-Host 'omp-lite is already up to date.'; return }

    # Free commit, not free RAM: without a page file, allocations fail once commit runs out.
    $freeMB = [int]((Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory / 1KB)
    if ($freeMB -lt $MinFreeMemoryMB) { throw "Not enough free memory to build safely: $freeMB MB available, $MinFreeMemoryMB MB needed. Close omp sessions and other programs, or add memory, then try again. omp-lite was not changed." }
    Remove-Work
    New-Item -ItemType Directory $Work | Out-Null
    Invoke-Step 'Downloading source' { git -c core.longpaths=true -c advice.detachedHead=false clone --quiet --depth 1 -b "v$version" https://github.com/can1357/oh-my-pi.git $Src }
    Set-Location $Src
    Invoke-Step "Applying $($Patch.Name)" { git apply $Patch.FullName }
    $package = 'pi-natives-win32-arm64'
    Invoke-Step 'Downloading native addon' { curl.exe -fsSL -o "$Work\native.tgz" "https://registry.npmjs.org/@oh-my-pi/$package/-/$package-$version.tgz" }
    Invoke-Step 'Extracting native addon' { & $Tar -xzf "$Work\native.tgz" -C $Work }
    Copy-Item "$Work\package\pi_natives.win32-arm64.node" "$Src\packages\natives\native\"

    $built = $null
    if ($bunIsNew) {
        try {
            Save-NewBun $latestBun
            Build-Lite $NewBun "$Work\new-bun"
            $built = "$Work\new-bun\omp-lite.exe"
        }
        catch {
            if (-not $bunVersion) { throw }
            Write-Warning "Bun $latestBun did not work, keeping $bunVersion. Reason: $_"
            $bunIsNew = $false
        }
    }
    if (-not $built -and -not $liteIsCurrent) {
        Build-Lite $Bun "$Work\current-bun"
        $built = "$Work\current-bun\omp-lite.exe"
    }

    if ($built) {
        if (Test-Path "$Lite.old") {
            try { Remove-Item "$Lite.old" }
            catch { throw 'omp-lite.exe.old is still in use. Close any omp-lite sessions opened before the last update, then try again. omp-lite was not changed.' }
        }
        # A running exe cannot be overwritten, but it can be renamed.
        if (Test-Path $Lite) { Move-Item $Lite "$Lite.old" }
        Copy-Item $built $Lite
        if ($bunIsNew) { Copy-Item -Force $NewBun $Bun; $bunVersion = $latestBun }
        Write-Host "Done: installed omp-lite $version, built with Bun $bunVersion."
        if (Test-Path "$Lite.old") { Write-Host 'The previous version was kept as omp-lite.exe.old' }
    }
    else { Write-Host "omp-lite $version was left unchanged." }
}
finally {
    foreach ($name in $savedEnv.Keys) { [Environment]::SetEnvironmentVariable($name, $savedEnv[$name]) }
    Set-Location $savedLocation
}
Remove-Work
