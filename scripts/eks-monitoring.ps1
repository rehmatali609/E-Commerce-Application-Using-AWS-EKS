<#
.SYNOPSIS
  Installs Prometheus and Grafana (kube-prometheus-stack) on the EKS cluster,
  adds the "Robot Shop on EKS" dashboard, and opens Grafana on localhost.
.DESCRIPTION
      .\scripts\eks-monitoring.ps1            # install or upgrade, then port-forward Grafana to http://localhost:3000
      .\scripts\eks-monitoring.ps1 -NoForward # install only
  Grafana allows read-only anonymous viewing; the admin password is in the
  secret monitoring/kube-prometheus-stack-grafana (key admin-password).
  Removed by .\scripts\eks-down.ps1 together with the cluster.
#>
param([switch]$NoForward)
$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot
function Step([string]$Text) { Write-Host "`n==> $Text" -ForegroundColor Cyan }
function Run([string]$Exe, [string[]]$Arguments) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Exe $($Arguments -join ' ') failed (exit $LASTEXITCODE)" }
}

Step "Installing kube-prometheus-stack (Prometheus, Grafana, kube-state-metrics, node-exporter)"
Run helm @("repo", "add", "prometheus-community", "https://prometheus-community.github.io/helm-charts", "--force-update")
Run helm @("repo", "update", "prometheus-community")
Run helm @("upgrade", "--install", "kube-prometheus-stack", "prometheus-community/kube-prometheus-stack",
    "-n", "monitoring", "--create-namespace", "-f", "monitoring/kube-prometheus-stack-values.yaml",
    "--wait", "--timeout", "10m")

Step "Adding the Robot Shop dashboard"
Run kubectl @("apply", "-f", "monitoring/robot-shop-dashboard.yaml")
Run kubectl @("get", "pods", "-n", "monitoring")

if (-not $NoForward) {
    Step "Grafana on http://localhost:3000 (dashboard: Robot Shop on EKS). Ctrl-C to stop."
    kubectl port-forward -n monitoring svc/kube-prometheus-stack-grafana 3000:80
}
