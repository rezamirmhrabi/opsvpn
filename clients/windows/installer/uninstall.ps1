<# OpsVPN for Windows - uninstaller (also removes the kill-switch firewall rules). #>
$ErrorActionPreference = 'Continue'
$id = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not ([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Start-Process powershell.exe -Verb RunAs -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
    exit
}
$dest = Join-Path $env:ProgramFiles 'OpsVPN'
Get-Process OpsVPN -ErrorAction SilentlyContinue | Stop-Process -Force
Stop-Service OpsVPN -Force -ErrorAction SilentlyContinue
& sc.exe delete OpsVPN | Out-Null
& netsh.exe advfirewall firewall delete rule name=all group=OpsVPN | Out-Null
$wg = Join-Path $env:ProgramFiles 'WireGuard\wireguard.exe'
if (Test-Path $wg) { & $wg /uninstalltunnelservice OpsVPN 2>$null }
& rasdial.exe "OpsVPN IKEv2" /DISCONNECT 2>$null | Out-Null
Get-VpnConnection -AllUserConnection -Name 'OpsVPN IKEv2' -ErrorAction SilentlyContinue | Remove-VpnConnection -AllUserConnection -Force
Remove-Item (Join-Path ([Environment]::GetFolderPath('CommonStartMenu')) 'Programs\OpsVPN.lnk') -ErrorAction SilentlyContinue
Remove-Item 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\OpsVPN' -Recurse -ErrorAction SilentlyContinue
Remove-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name OpsVPN -ErrorAction SilentlyContinue
Remove-Item (Join-Path $env:ProgramData 'OpsVPN') -Recurse -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1
Remove-Item $dest -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'OpsVPN has been removed.' -ForegroundColor Green
