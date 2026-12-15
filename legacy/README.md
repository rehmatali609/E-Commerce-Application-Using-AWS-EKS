# Legacy material (kept for history, not used)

These folders come from the upstream Instana Robot Shop project or from earlier
attempts in this repository. They are **not used** by the current deployment and
are kept only so the project history stays complete.

| Folder | What it was |
| --- | --- |
| `AKS/`, `GKE/`, `K8s/` | Upstream Helm charts for Azure, Google Cloud and generic Kubernetes |
| `EKS-helm-incomplete/` | The previous EKS chart. It has no `values.yaml` and no `web`/`user` templates, so `helm template` fails with `nil pointer evaluating interface {}.enabled` |
| `DCOS/`, `OpenShift/`, `Swarm/` | Upstream manifests for other orchestrators |
| `Kubernetes/`, `fluentd/`, `Docker-Compose/`, `fluentd-root/` | Upstream Fluentd logging setup (the root `Dockerfile` built Fluentd, not the shop) |
| `workflows-inactive/` | Earlier GitHub Actions files. They sat outside `.github/workflows/`, targeted `master`, and needed a self-hosted runner, so they never ran |

The maintained deployment lives in `helm/robot-shop/`.
