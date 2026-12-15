# AWS configuration

Status: **prepared, not yet applied.** The AWS account is temporarily unavailable,
so none of these files has been used against AWS yet.

| File | Purpose |
| --- | --- |
| `eks/cluster.yaml` | eksctl definition: 2 x t3.medium, no NAT gateway, OIDC, EBS CSI driver, IRSA role for the Load Balancer Controller |
| `iam/aws-load-balancer-controller-iam-policy.json` | Official IAM policy for the AWS Load Balancer Controller (v2.11, from the previous deployment) |
| `iam/github-oidc-trust-policy.json` | Trust policy: only GitHub Actions runs on `main` of this repository may assume the deploy role |
| `iam/github-deploy-policy.json` | Least-privilege permissions for that role: push to `robot-shop/*` ECR repositories and describe the one cluster |

Replace `<ACCOUNT_ID>` locally before use; never commit a real account ID.
Kubernetes permissions for the role are granted with an EKS access entry
limited to the `robot-shop` namespace (documented in Phase 5).
