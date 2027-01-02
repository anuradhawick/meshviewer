# Windows PowerShell 5.1 and PowerShell 7. Install for the current user.
param(
    [string]$Version = 'latest',
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'Programs'),
    [switch]$Uninstall
)

# Keep preferences and helper variables local when run via Invoke-Expression.
& {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    $arch = $env:PROCESSOR_ARCHITEW6432
    if (!$arch) { $arch = $env:PROCESSOR_ARCHITECTURE }
    if ($env:OS -ne 'Windows_NT' -or $arch -ne 'AMD64') {
        throw 'Mesh Viewer for Windows requires x86_64.'
    }

    $parent = [IO.Path]::GetFullPath($InstallDir)
    $app = Join-Path $parent 'MeshViewer'
    $exe = Join-Path $app 'MeshViewer.exe'
    $marker = Join-Path $app '.meshviewer-installer'
    $shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'Mesh Viewer.lnk'
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($shortcut)
    $ownsLink = (Test-Path -LiteralPath $shortcut) -and $link.TargetPath -eq $exe
    if (Test-Path -LiteralPath $app) {
        $item = Get-Item -LiteralPath $app -Force
        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            !(Test-Path -LiteralPath $marker -PathType Leaf)) {
            throw "Refusing to change an unmanaged installation at $app."
        }
    }
    if ($Uninstall) {
        if (Test-Path -LiteralPath $app) { Remove-Item -LiteralPath $app -Recurse -Force }
        if ($ownsLink) { Remove-Item -LiteralPath $shortcut -Force }
        Write-Host 'Mesh Viewer removed. Preferences kept.'
        return
    }
    if ((Test-Path -LiteralPath $shortcut) -and !$ownsLink) {
        throw "Another installation owns $shortcut."
    }

    $repo = 'anuradhawick/meshviewer'
    $release = $Version
    $stage = $null
    $previousProtocol = [Net.ServicePointManager]::SecurityProtocol
    try {
        [Net.ServicePointManager]::SecurityProtocol = $previousProtocol -bor [Net.SecurityProtocolType]::Tls12
        if ($release -eq 'latest') {
            $release = (Invoke-RestMethod -UseBasicParsing -Uri "https://api.github.com/repos/$repo/releases/latest").tag_name
        }
        $release = $release -replace '^v', ''
        if ($release -notmatch '^[0-9]+\.[0-9]+\.[0-9]+\z') { throw 'Expected a version such as 0.1.5.' }
        $asset = "MeshViewer-$release-windows-x64.zip"
        $url = "https://github.com/$repo/releases/download/v$release"
        $stage = Join-Path $parent ('.meshviewer-' + [Guid]::NewGuid().ToString('N'))
        $backup = Join-Path $stage 'previous'
        $archive = Join-Path $stage $asset
        $checksums = Join-Path $stage 'SHA256SUMS'
        [IO.Directory]::CreateDirectory($stage) | Out-Null
        Write-Host "Downloading Mesh Viewer $release..."
        Invoke-WebRequest -UseBasicParsing -Uri "$url/SHA256SUMS" -OutFile $checksums
        $hashes = @(Get-Content -LiteralPath $checksums | ForEach-Object {
            if ($_ -match '^([0-9a-f]{64})\s+\*?(?:\./)?(.+)$' -and $Matches[2] -ceq $asset) {
                $Matches[1]
            }
        })
        if ($hashes.Count -ne 1) { throw "Expected one checksum for $asset." }
        Invoke-WebRequest -UseBasicParsing -Uri "$url/$asset" -OutFile $archive
        if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $hashes[0]) {
            throw 'SHA-256 verification failed.'
        }

        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $zip = [IO.Compression.ZipFile]::OpenRead($archive)
        try {
            foreach ($entry in $zip.Entries) {
                $path = $entry.FullName.Replace('\', '/')
                if (!$path.StartsWith('MeshViewer/') -or $path -match ':|(^|/)\.\.(/|$)') {
                    throw 'Unexpected archive path.'
                }
            }
        } finally { $zip.Dispose() }
        [IO.Compression.ZipFile]::ExtractToDirectory($archive, $stage)
        $payload = Join-Path $stage 'MeshViewer'
        foreach ($file in 'MeshViewer.exe', 'nsh/app.json', 'nsh/bundle.nshc') {
            if (!(Test-Path -LiteralPath (Join-Path $payload $file) -PathType Leaf)) {
                throw "Missing $file."
            }
        }
        [IO.File]::WriteAllText((Join-Path $payload '.meshviewer-installer'), $release)
        if (Test-Path -LiteralPath $app) {
            try { [IO.Directory]::Move($app, $backup) }
            catch { throw "Close Mesh Viewer and retry. $($_.Exception.Message)" }
        }
        try {
            [IO.Directory]::Move($payload, $app)
            $link.TargetPath = $exe
            $link.WorkingDirectory = $app
            $link.IconLocation = "$exe,0"
            $link.Save()
        } catch {
            if (!(Test-Path -LiteralPath $payload)) { [IO.Directory]::Move($app, $payload) }
            if (Test-Path -LiteralPath $backup) { [IO.Directory]::Move($backup, $app) }
            throw
        }
        if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Recurse -Force }
        Write-Host "Installed $app. Open Mesh Viewer from the Start menu."
    } finally {
        [Net.ServicePointManager]::SecurityProtocol = $previousProtocol
        if ($stage -and (Test-Path -LiteralPath $stage)) {
            if (Test-Path -LiteralPath $backup) { Write-Warning "Previous installation retained at $backup" }
            else { Remove-Item -LiteralPath $stage -Recurse -Force }
        }
    }
}
