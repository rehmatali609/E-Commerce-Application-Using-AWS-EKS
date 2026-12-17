<#
.SYNOPSIS
  Removes everything scripts/eks-up.ps1 created, so AWS stops charging.
.DESCRIPTION
  Order matters: the Helm releases are removed first so the AWS Load Balancer
  Controller deletes the ALB and the EBS volumes are released; then eksctl
  deletes the node group, the cluster and its VPC.
      .\scripts\eks-down.ps1                # keeps ECR images, CodeBuild project and S3 bucket (near-zero cost)
      .\scripts\eks-down.ps1 -All           # also deletes those
#>
param(
    [string]$Region      = "ap-southeast-2",
    [string]$ClusterName = "robot-shop",
    [string]$Namespace   = "robot-shop",
    [switch]$All
)
$ErrorActionPreference = "Continue"
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot
$env:AWS_REGION = $Region; $env:AWS_DEFAULT_REGION = $Region
function Step([string]$Text) { Write-Host "`n==> $Text" -ForegroundColor Cyan }

$account = (aws sts get-caller-identity --query Account --output text)
if ($LASTEXITCODE -ne 0) { throw "AWS CLI is not signed in. Run: aws login --region $Region" }

aws eks describe-cluster --name $ClusterName 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) {
    aws eks update-kubeconfig --name $ClusterName --region $Region | Out-Null
    Step "Removing the Robot Shop release (deletes the ALB and the EBS volumes)"
    helm uninstall robot-shop -n $Namespace --wait --timeout 10m
    kubectl delete pvc --all -n $Namespace --wait=true --timeout=5m
    Write-Host "Waiting 60 s for the load balancer controller to delete the ALB"
    Start-Sleep 60
    helm uninstall aws-load-balancer-controller -n kube-system
    helm uninstall metrics-server -n kube-system

    Step "Deleting the EKS cluster, node group and VPC (about 10-15 minutes)"
    eksctl delete cluster -f aws/eks/cluster.yaml --disable-nodegroup-eviction --wait
} else {
    Write-Host "Cluster $ClusterName not found; nothing to delete there"
}

if ($All) {
    Step "Deleting ECR repositories, CodeBuild project, build role and S3 bucket"
    foreach ($img in "mongodb", "catalogue", "user", "cart", "mysql-db", "shipping", "ratings", "payment", "dispatch", "web") {
        aws ecr delete-repository --repository-name "robot-shop/rs-$img" --force 2>$null | Out-Null
    }
    aws codebuild delete-project --name robot-shop-images 2>$null | Out-Null
    aws iam delete-role-policy --role-name robot-shop-codebuild --policy-name robot-shop-build 2>$null
    aws iam delete-role --role-name robot-shop-codebuild 2>$null
    aws s3 rb "s3://robot-shop-build-$account-$Region" --force 2>$null
}

Step "Leftover load balancers tagged project=robot-shop (should be none)"
aws resourcegroupstaggingapi get-resources --tag-filters Key=project,Values=robot-shop `
    --resource-type-filters elasticloadbalancing:loadbalancer --query "ResourceTagMappingList[].ResourceARN" --output text
Write-Host "`nDone." -ForegroundColor Green
