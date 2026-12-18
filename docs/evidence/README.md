# Monitoring, autoscaling and load-test evidence (Amazon EKS)

Recorded on 18 December 2026 on the live EKS cluster `robot-shop` in
ap-southeast-2 (2 × c7i-flex.large nodes, 2 vCPU / 4 GiB each), through the
public Application Load Balancer.

## What was set up

| Part | Where | Notes |
| --- | --- | --- |
| Prometheus, Grafana, kube-state-metrics, node-exporter | `monitoring/kube-prometheus-stack-values.yaml`, installed by `scripts/eks-monitoring.ps1` | No extra AWS resources: Prometheus keeps 2 days on an emptyDir, Grafana is reached with `kubectl port-forward` (no second load balancer). |
| "Robot Shop on EKS" Grafana dashboard | `monitoring/robot-shop-dashboard.yaml` | CPU as % of request (what the HPA sees), HPA current/desired replicas, memory, network, node CPU/memory, restarts. |
| HorizontalPodAutoscalers | `helm/robot-shop/templates/hpa.yaml`, values in `values.yaml` and `values-eks.yaml` | web, catalogue, user, cart, payment (1–4 replicas, 50 % CPU); shipping (1–3, 70 %) and ratings (1–3, 60 %) added after run 1. Scale-down waits 2 minutes. metrics-server provides the CPU numbers. |
| Locust load test inside the cluster | `monitoring/loadtest-job.yaml`, `load-gen/robot-shop.py`, run by `scripts/eks-loadtest.ps1` | Each virtual user logs in, browses, rates, adds to cart, gets a shipping quote and pays. |
| Screenshots | `scripts/screenshot.mjs` | Headless Chrome through the DevTools protocol, no npm packages. |

## Results

All three runs: 200 virtual users, 10/s spawn rate, 10 minutes, against the ALB.

| | Run 1: baseline | Run 2: + shipping/ratings HPA | Run 3: realistic UI flow |
| --- | --- | --- | --- |
| Requests | 26,850 | 28,123 | **83,660** |
| Failed requests | 1,680 (6.3 %) | 1,267 (4.5 %) | **0 (0 %)** |
| Throughput | 44.8 req/s | 47.0 req/s | **139.5 req/s** |
| Median response | 6 ms | 9 ms | 10 ms |
| 95th percentile | 30,000 ms | 9,400 ms | 3,100 ms |
| Completed orders (`/api/payment/pay`) | n/a (per-user URLs) | 337 | **4,403** |
| Peak HPA replicas (all services) | 5 (nothing scaled) | 9 | **13** |

### Run 1: baseline (`run-1-baseline/`)

Every failure was in **shipping** (HTTP 502/504 from `/api/shipping/*`).
shipping had no autoscaler and sat at its 1-CPU limit (about 1,000 % of its
100m request; see `grafana/robot-shop-runs-1-2.png`), restarting several times,
while the five autoscaled services stayed under 20 % CPU and never scaled.

### Run 2: shipping and ratings autoscaled (`run-2-shipping-autoscaling/`)

shipping scaled 1 → 3 within about a minute and the 95th percentile fell from
30 s to 9.4 s, but shipping still failed 4.5 % of requests and the node running
it reached 100 % CPU. The cause was in the load script, not the shop:
`robot-shop.py` downloaded the **complete city list** of a random country
(`/api/shipping/cities/{code}`), up to 215,938 rows for Russia (948,833 rows in
total). The web UI never calls that endpoint; it uses the type-ahead
`/api/shipping/match/{code}/{text}`.

### Run 3: realistic UI flow (`run-3-realistic-ui-flow/`)

`robot-shop.py` now does what the UI does (types three letters and picks from
the autocomplete list) and groups URLs with ids into one statistics row each.
Result: **0 failures in 83,660 requests at three times the throughput.**

Autoscaling timeline (`hpa-timeline.csv`, from Prometheus, UTC):

* 14:06:40 load starts.
* 14:07:45 shipping, cart, catalogue and payment scale to 2–3 replicas; ratings follows at 14:08:00. Peak 13 replicas at 14:13:45.
* 14:16:40 load stops.
* 14:19:15–14:20:00 every service is back to 1 replica (the 2-minute scale-down window plus HPA sync).

shipping is still the slowest service (median 3 s on `/match`, which runs a
`LIKE 'abc%'` over a country's cities), and it is the obvious next step: a
composite index on `(country_code, city)` or a cache.

## Files

* `grafana/robot-shop-runs-1-2.png`: runs 1 and 2 on the Robot Shop dashboard (shipping at ~1,000 % CPU, 1 → 3 replicas in run 2, node at 100 %).
* `grafana/robot-shop-run-3.png`: run 3 (13 running pods, HPAs up to 2–3 and back to 1).
* `grafana/k8s-namespace-workloads-run-3.png`, `grafana/k8s-cluster-run-3.png`: built-in kube-prometheus dashboards for run 3.
* `run-*/results_stats.csv`, `results_stats_history.csv`, `results_failures.csv`: Locust statistics (run 3's are in `locust-summary.txt`; the run outlived its pod).
* `run-*/hpa-timeline.csv`: replicas and CPU % of request per HPA every 15 s.
* `run-*/pods-before.txt`, `pods-peak.txt`, `pods-after.txt`: `kubectl get hpa/pods` and `kubectl top` snapshots.
* `run-2-shipping-autoscaling/report.html`: Locust's HTML report.

## Reproduce

```powershell
.\scripts\eks-monitoring.ps1              # Prometheus + Grafana, then Grafana on http://localhost:3000
.\scripts\eks-loadtest.ps1                # 200 users, 10 min, 8 min cool-down; writes docs\evidence\loadtest-<time>\
```
