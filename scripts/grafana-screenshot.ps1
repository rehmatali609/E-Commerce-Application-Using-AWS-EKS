<#
.SYNOPSIS
  Saves a PNG of a Grafana dashboard with headless Chrome (or Edge), for the
  evidence folder. Needs Grafana on http://localhost:3000 (eks-monitoring.ps1
  port-forwards it) and anonymous viewing (enabled in the monitoring values).
.EXAMPLE
  .\scripts\grafana-screenshot.ps1 -Out docs\evidence\grafana-robot-shop.png -From now-45m
#>
param(
    [Parameter(Mandatory)] [string]$Out,
    [string]$Dashboard = "robot-shop",
    [string]$From = "now-30m",
    [string]$To = "now",
    [int]$Width = 1600,
    [int]$Height = 1300
)
$ErrorActionPreference = "Stop"
$browser = @("C:\Program Files\Google\Chrome\Application\chrome.exe",
             "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) { throw "Chrome or Edge not found" }
$url = "http://localhost:3000/d/${Dashboard}?orgId=1&from=$From&to=$To&kiosk&theme=light"
$outPath = [IO.Path]::GetFullPath($Out)
$profileDir = Join-Path $env:TEMP "grafana-shot-profile"
$ErrorActionPreference = "Continue"   # Chrome logs harmless warnings to stderr
& $browser --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$profileDir" `
    --window-size="$Width,$Height" --force-device-scale-factor=2 --virtual-time-budget=20000 `
    --screenshot="$outPath" $url 2>$null | Out-Null
Start-Sleep 2
$ErrorActionPreference = "Stop"
if (-not (Test-Path $outPath)) { throw "No screenshot written" }
Write-Host "Saved $outPath"
