<#
.SYNOPSIS
  Builds all Robot Shop images, creates a single-node kind cluster, loads the
  images into it and installs the Helm chart with the local (8 GB laptop) profile.
.DESCRIPTION
  Run from the repository root in PowerShell:
      .\scripts\local-up.ps1
  Needs Docker Desktop (running), kind, kubectl and helm on PATH.
  Safe to run again: existing cluster and release are reused.
#>
param(
    [string]$ClusterName = "robot-shop",
    [string]$Namespace   = "robot-shop",
    [switch]$SkipBuild
)
$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

function Step([string]$Text) { Write-Host "`n==> $Text" -ForegroundColor Cyan }
function Run([string]$Exe, [string[]]$Arguments) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Exe $($Arguments -join ' ') failed (exit $LASTEXITCODE)" }
}

Step "Checking tools"
foreach ($tool in "docker", "kind", "kubectl", "helm") {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool is not installed or not on PATH" }
}
Run docker @("info", "--format", "{{.ServerVersion}}")

if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    Write-Host "Created .env from .env.example"
}
$envVars = @{}
Get-Content ".env" | Where-Object { $_ -match '^\s*([A-Z_]+)=(.*)$' } | ForEach-Object { $envVars[$Matches[1]] = $Matches[2].Trim() }
$repo = $envVars["REPO"]; $tag = $envVars["TAG"]

$images = "mongodb", "catalogue", "user", "cart", "mysql-db", "shipping", "ratings", "payment", "dispatch", "web"

if (-not $SkipBuild) {
    Step "Building images with docker compose (first run takes 10-20 minutes)"
    Run docker @("compose", "build")
}

Step "Creating kind cluster '$ClusterName' (if needed)"
$clusters = kind get clusters 2>$null
if ($clusters -notcontains $ClusterName) {
    Run kind @("create", "cluster", "--config", "kind/kind-config.yaml", "--name", $ClusterName, "--wait", "120s")
} else {
    Write-Host "Cluster already exists"
}
Run kubectl @("config", "use-context", "kind-$ClusterName")

Step "Loading images into the cluster"
foreach ($img in $images) {
    Run kind @("load", "docker-image", "$repo/rs-${img}:$tag", "--name", $ClusterName)
}

Step "Installing the Helm chart"
Run helm @("upgrade", "--install", "robot-shop", "./helm/robot-shop",
    "--namespace", $Namespace, "--create-namespace",
    "-f", "./helm/robot-shop/values-local.yaml",
    "--set", "image.registry=$repo", "--set", "image.tag=$tag",
    "--wait", "--timeout", "15m")

Step "Pods"
Run kubectl @("get", "pods", "-n", $Namespace, "-o", "wide")

Write-Host "`nRobot Shop is running at http://localhost:8080" -ForegroundColor Green
Write-Host "Run the smoke test with: .\scripts\smoke-test.ps1"
