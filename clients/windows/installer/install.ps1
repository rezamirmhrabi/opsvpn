<#
  OpsVPN for Windows - installer.
  Run from the extracted package (right-click -> Run with PowerShell), or:
      powershell -ExecutionPolicy Bypass -File install.ps1
  Installs the app and the OpsVPN service to Program Files (only administrators can
  change files there, which the service relies on), registers the service, and adds
  Start menu entries. WireGuard and OpenVPN are installed with winget if missing.
#>
param([switch]$Quiet)
$ErrorActionPreference = 'Stop'

# Elevate
$id = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not ([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
    if ($Quiet) { $argList += '-Quiet' }
    Start-Process powershell.exe -Verb RunAs -ArgumentList $argList
    exit
}

$src = Join-Path $PSScriptRoot 'app'
$dest = Join-Path $env:ProgramFiles 'OpsVPN'
if (-not (Test-Path (Join-Path $src 'OpsVPN.exe'))) { throw "The 'app' folder is missing next to install.ps1." }

Write-Host 'Stopping OpsVPN...'
Get-Process OpsVPN -ErrorAction SilentlyContinue | Stop-Process -Force
if (Get-Service OpsVPN -ErrorAction SilentlyContinue) {
    Stop-Service OpsVPN -Force -ErrorAction SilentlyContinue
    & sc.exe delete OpsVPN | Out-Null
    Start-Sleep -Seconds 2
}

Write-Host "Copying files to $dest..."
New-Item -ItemType Directory -Force -Path $dest | Out-Null
& robocopy.exe $src $dest /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying failed (robocopy $LASTEXITCODE)" }
Copy-Item (Join-Path $PSScriptRoot 'uninstall.ps1') $dest -Force
# Program Files already allows writes only to administrators; reset in case the folder existed with other rights.
& icacls.exe $dest /reset /T /C /Q | Out-Null

Write-Host 'Registering the OpsVPN service...'
$svc = Join-Path $dest 'OpsVPN.Service.exe'
& sc.exe create OpsVPN binPath= "`"$svc`"" start= auto obj= LocalSystem DisplayName= "OpsVPN" | Out-Null
& sc.exe description OpsVPN "Creates and controls OpsVPN connections." | Out-Null
& sc.exe failure OpsVPN reset= 86400 actions= restart/3000/restart/5000/restart/30000 | Out-Null
& sc.exe sidtype OpsVPN unrestricted | Out-Null
Start-Service OpsVPN

function Install-WithWinget($wingetId, $exePath, $name) {
    if (Test-Path $exePath) { return }
    $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
    if ($winget) {
        Write-Host "Installing $name..."
        & winget.exe install --id $wingetId --exact --silent --accept-package-agreements --accept-source-agreements | Out-Null
    }
    if (-not (Test-Path $exePath)) { Write-Warning "$name is not installed. Install it to use this protocol." }
}
Install-WithWinget 'WireGuard.WireGuard' (Join-Path $env:ProgramFiles 'WireGuard\wireguard.exe') 'WireGuard'
if (-not (Test-Path (Join-Path $dest 'tools\openvpn\openvpn.exe'))) {
    Install-WithWinget 'OpenVPNTechnologies.OpenVPN' (Join-Path $env:ProgramFiles 'OpenVPN\bin\openvpn.exe') 'OpenVPN'
}

Write-Host 'Adding shortcuts...'
$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('CommonStartMenu')) 'Programs\OpsVPN.lnk'))
$lnk.TargetPath = Join-Path $dest 'OpsVPN.exe'
$lnk.WorkingDirectory = $dest
$lnk.Save()

$key = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\OpsVPN'
New-Item -Path $key -Force | Out-Null
$version = (Get-Item (Join-Path $dest 'OpsVPN.exe')).VersionInfo.ProductVersion
Set-ItemProperty $key -Name DisplayName -Value 'OpsVPN'
Set-ItemProperty $key -Name DisplayVersion -Value $version
Set-ItemProperty $key -Name Publisher -Value 'OpsVPN'
Set-ItemProperty $key -Name DisplayIcon -Value (Join-Path $dest 'OpsVPN.exe')
Set-ItemProperty $key -Name InstallLocation -Value $dest
Set-ItemProperty $key -Name UninstallString -Value "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$dest\uninstall.ps1`""
Set-ItemProperty $key -Name NoModify -Value 1 -Type DWord

Write-Host 'OpsVPN is installed.' -ForegroundColor Green
if (-not $Quiet) { Start-Process (Join-Path $dest 'OpsVPN.exe') -WorkingDirectory $dest }
