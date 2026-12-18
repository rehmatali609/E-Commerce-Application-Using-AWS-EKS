<#
.SYNOPSIS
  Runs a Locust load test inside the EKS cluster against the public ALB and
  records how the HorizontalPodAutoscalers react, during the test and while
  they scale back down afterwards.
.DESCRIPTION
      .\scripts\eks-loadtest.ps1                                   # 200 users, 10 min, then 8 min cool-down
      .\scripts\eks-loadtest.ps1 -Users 100 -RunTime 5m -CoolDownMinutes 5
  Results go to docs/evidence/loadtest-<timestamp>/:
      results_stats.csv, results_stats_history.csv, results_failures.csv,
      report.html (Locust), hpa-timeline.csv (replicas and CPU every 15 s),
      pods-before.txt, pods-peak.txt, pods-after.txt, hpa-events.txt
#>
param(
    [int]$Users = 200,
    [int]$SpawnRate = 10,
    [string]$RunTime = "10m",
    [int]$CoolDownMinutes = 8,
    [string]$Namespace = "robot-shop",
    [string]$Target = ""          # default: the robot-shop Ingress (ALB) address
)
$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot
function Step([string]$Text) { Write-Host "`n==> $Text" -ForegroundColor Cyan }
function Run([string]$Exe, [string[]]$Arguments) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Exe $($Arguments -join ' ') failed (exit $LASTEXITCODE)" }
}

if (-not $Target) {
    $alb = kubectl get ingress robot-shop -n $Namespace -o jsonpath="{.status.loadBalancer.ingress[0].hostname}"
    if (-not $alb) { throw "No ALB address found on ingress robot-shop" }
    $Target = "http://$alb"
}
$out = Join-Path $repoRoot ("docs/evidence/loadtest-" + (Get-Date -Format "yyyyMMdd-HHmm"))
New-Item -ItemType Directory -Force $out | Out-Null
Write-Host "Target $Target, $Users users, spawn $SpawnRate/s, run $RunTime; results in $out"

function Save-Snapshot([string]$Name) {
    $lines = @("# $(Get-Date -Format s)")
    $lines += kubectl get hpa -n $Namespace
    $lines += ""
    $lines += kubectl get pods -n $Namespace -o wide
    $lines += ""
    $lines += kubectl top pods -n $Namespace 2>$null
    $lines += ""
    $lines += kubectl top nodes 2>$null
    [IO.File]::WriteAllLines((Join-Path $out $Name), [string[]]$lines)
}
function Add-HpaSample([string]$Phase) {
    $json = kubectl get hpa -n $Namespace -o json | ConvertFrom-Json
    $t = Get-Date -Format "yyyy-MM-ddTHH:mm:ss"
    foreach ($h in $json.items) {
        $cpu = ($h.status.currentMetrics | Where-Object { $_.resource.name -eq "cpu" }).resource.current.averageUtilization
        Add-Content -Path (Join-Path $out "hpa-timeline.csv") -Value ("{0},{1},{2},{3},{4},{5}" -f $t, $Phase, $h.metadata.name, $h.status.currentReplicas, $h.status.desiredReplicas, $cpu)
    }
}

Step "Snapshot before the test"
Set-Content -Path (Join-Path $out "hpa-timeline.csv") -Value "time,phase,hpa,current_replicas,desired_replicas,cpu_percent_of_request"
Save-Snapshot "pods-before.txt"

Step "Starting the Locust job"
kubectl delete job loadtest -n $Namespace --ignore-not-found | Out-Null
kubectl create configmap loadtest-script -n $Namespace --from-file=robot-shop.py=load-gen/robot-shop.py --dry-run=client -o yaml | kubectl apply -f - | Out-Null
$job = (Get-Content monitoring/loadtest-job.yaml -Raw).Replace("__USERS__", "$Users").Replace("__SPAWN_RATE__", "$SpawnRate").Replace("__RUN_TIME__", $RunTime).Replace("http://web:8080", $Target)
$jobFile = Join-Path $env:TEMP "loadtest-job.yaml"
[IO.File]::WriteAllText($jobFile, $job, (New-Object Text.UTF8Encoding $false))
Run kubectl @("apply", "-f", $jobFile)
Run kubectl @("wait", "--for=condition=Ready", "pod", "-l", "app=loadtest", "-n", $Namespace, "--timeout=5m")
$pod = kubectl get pod -l app=loadtest -n $Namespace -o jsonpath="{.items[0].metadata.name}"
$started = Get-Date

Step "Load running; sampling the HPAs every 15 s"
$peak = 0
while ($true) {
    Add-HpaSample "load"
    $total = (kubectl get hpa -n $Namespace -o jsonpath="{.items[*].status.currentReplicas}").Split(" ") | ForEach-Object { [int]$_ } | Measure-Object -Sum | ForEach-Object Sum
    if ($total -gt $peak) { $peak = $total; Save-Snapshot "pods-peak.txt" }
    Write-Host ("  {0:mm\:ss}  HPA replicas total {1} (peak {2})" -f ((Get-Date) - $started), $total, $peak)
    if ((kubectl logs $pod -n $Namespace --tail 50) -match "LOADTEST-DONE") { break }
    Start-Sleep 15
}

Step "Copying the Locust results"
foreach ($f in "results_stats.csv", "results_stats_history.csv", "results_failures.csv", "report.html") {
    # kubectl exec + cat instead of kubectl cp: no tar needed, no stderr noise
    $content = kubectl exec $pod -n $Namespace -- cat "/tmp/$f"
    if ($LASTEXITCODE -eq 0) { [IO.File]::WriteAllLines((Join-Path $out $f), [string[]]$content) }
}
kubectl logs $pod -n $Namespace --tail 60 | Set-Content (Join-Path $out "locust-summary.txt")

Step "Cool-down: sampling for $CoolDownMinutes minutes while the HPAs scale back"
$coolEnd = (Get-Date).AddMinutes($CoolDownMinutes)
while ((Get-Date) -lt $coolEnd) {
    Add-HpaSample "cooldown"
    Start-Sleep 15
}
Save-Snapshot "pods-after.txt"
kubectl get events -n $Namespace --field-selector involvedObject.kind=HorizontalPodAutoscaler --sort-by=.lastTimestamp |
    Set-Content (Join-Path $out "hpa-events.txt")
kubectl delete job loadtest -n $Namespace --ignore-not-found | Out-Null

Write-Host "`nDone. Peak HPA replicas: $peak. Evidence in $out" -ForegroundColor Green
