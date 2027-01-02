# Installs the latest ol for the current user, or replaces the installed one.
# irm https://ayremon.github.io/omp-lite/install.ps1 | iex
#
# Only ASCII here: Windows PowerShell misreads other characters in a downloaded script.
& {
	$ErrorActionPreference = 'Stop'
	$releases = if ($env:OL_RELEASES_URL) { $env:OL_RELEASES_URL } else { 'https://github.com/ayremon/omp-lite/releases' }
	$dir = "$env:LOCALAPPDATA\ol"
	$exe = "$dir\ol.exe"
	$new = "$dir\ol.new.exe"
	$bunOptions = $env:BUN_OPTIONS

	function Done($text) {
		Write-Host "  $([char]0x221A) " -ForegroundColor Green -NoNewline
		Write-Host $text
	}

	Write-Host @'

         _
    ___ | |
   / _ \| |
  | (_) | |
   \___/|_|

'@ -ForegroundColor Cyan
	Write-Host "  omp-lite: omp with less memory`n" -ForegroundColor DarkGray

	try {
		$arch = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLower()
		$name = "ol-windows-$arch.exe"
		try { $manifest = Invoke-RestMethod "$releases/latest/download/manifest.json" }
		catch { throw "Could not reach GitHub. Check your connection and try again. ($($_.Exception.Message))" }
		$version = $manifest.version
		$file = $manifest.files.$name
		if (-not $file) { throw "ol $version has no build for this computer ($name)." }
		$size = [math]::Round($file.size / 1MB)
		Done "Found ol $version for Windows $arch"

		New-Item -ItemType Directory -Force $dir | Out-Null
		$free = (New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($dir))).AvailableFreeSpace
		if ($free -lt $file.size * 1.1) { throw "Not enough disk space: ol needs $size MB and $([math]::Round($free / 1MB)) MB are free." }

		Write-Host "`n  Downloading $size MB" -ForegroundColor Cyan
		# curl.exe is part of Windows. Invoke-WebRequest is about 20 times slower in Windows PowerShell, because of its progress bar.
		curl.exe -fL --progress-bar --retry 3 --connect-timeout 20 -o $new "$releases/download/v$version/$name"
		if ($LASTEXITCODE -ne 0) { throw "The download failed (curl error $LASTEXITCODE). Please try again." }
		Write-Host
		if ((Get-FileHash $new -Algorithm SHA256).Hash -ne $file.sha256) { throw 'The downloaded file is damaged: its checksum is wrong. Please try again.' }
		Done 'Checksum is correct'

		# omp sets this for its own commands, and ol does not start with it.
		$env:BUN_OPTIONS = $null
		& $new --version | Out-Null
		if ($LASTEXITCODE -ne 0) { throw "ol does not start on this computer (exit code $LASTEXITCODE)." }
		Done 'ol starts on this computer'

		if (Test-Path $exe) {
			# A running executable cannot be overwritten, only renamed. "ol update" deletes files with this kind of name.
			$old = "$exe.$([DateTimeOffset]::Now.ToUnixTimeMilliseconds()).$PID.0.bak"
			Move-Item $exe $old
			try { Move-Item $new $exe } catch { Move-Item $old $exe; throw }
			Remove-Item $old -ErrorAction SilentlyContinue
		} else {
			Move-Item $new $exe
		}
		Done "Installed in $dir"

		$path = [Environment]::GetEnvironmentVariable('Path', 'User')
		if (($path -split ';') -notcontains $dir) {
			[Environment]::SetEnvironmentVariable('Path', (@($path, $dir) -ne '' -join ';'), 'User')
			Done 'Added to your PATH'
		}
		if (($env:Path -split ';') -notcontains $dir) { $env:Path += ";$dir" }

		Write-Host "`n  Ready! Start it with: " -NoNewline
		Write-Host "ol`n" -ForegroundColor Cyan
	} catch {
		Write-Host "`n  x $($_.Exception.Message)" -ForegroundColor Red
		Write-Host "  Nothing was installed or changed.`n" -ForegroundColor DarkGray
		# Not "exit": it would close the user's terminal.
		$global:LASTEXITCODE = 1
	} finally {
		# Also runs after Ctrl+C.
		Remove-Item $new -ErrorAction SilentlyContinue
		$env:BUN_OPTIONS = $bunOptions
	}
}
