<#
.SYNOPSIS
  Deploys Robot Shop to Amazon EKS end to end: cluster, ECR repositories,
  image build in AWS CodeBuild, AWS Load Balancer Controller, metrics-server
  and the Helm chart. Prints the public ALB address at the end.
.DESCRIPTION
  Run from the repository root in PowerShell after signing the AWS CLI in
  (for example with "aws login"):
      .\scripts\eks-up.ps1
  Needs aws, eksctl, kubectl, helm and git on PATH. Docker is NOT needed:
  images are built by CodeBuild from the committed HEAD of this repository.
  Safe to run again: every step reuses what already exists.
  Tear everything down with .\scripts\eks-down.ps1
#>
param(
    [string]$Region      = "ap-southeast-2",
    [string]$ClusterName = "robot-shop",
    [string]$Namespace   = "robot-shop",
    [switch]$SkipBuild,
    [string]$ImageTag = ""        # with -SkipBuild: deploy images already in ECR with this tag
)
$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot
$env:AWS_REGION = $Region; $env:AWS_DEFAULT_REGION = $Region

function Step([string]$Text) { Write-Host "`n==> $Text" -ForegroundColor Cyan }
function Run([string]$Exe, [string[]]$Arguments) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Exe $($Arguments -join ' ') failed (exit $LASTEXITCODE)" }
}
function Try-Aws([string[]]$Arguments) {
    # Runs an AWS CLI call whose failure means "does not exist"; returns $true on success.
    $old = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    & aws @Arguments 2>$null | Out-Null; $ok = ($LASTEXITCODE -eq 0)
    $ErrorActionPreference = $old; return $ok
}
function Write-Json([string]$Path, $Object) {
    [IO.File]::WriteAllText($Path, ($Object | ConvertTo-Json -Depth 10), (New-Object Text.UTF8Encoding $false))
}

Step "Checking tools and AWS identity"
foreach ($tool in "aws", "eksctl", "kubectl", "helm", "git") {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool is not installed or not on PATH" }
}
$account = (aws sts get-caller-identity --query Account --output text)
if ($LASTEXITCODE -ne 0) { throw "AWS CLI is not signed in. Run: aws login --region $Region" }
$tag = if ($ImageTag) { $ImageTag } else { (git rev-parse --short=12 HEAD) }
$registry = "$account.dkr.ecr.$Region.amazonaws.com/robot-shop"
Write-Host "Account $account, region $Region, image tag $tag"
$tmp = Join-Path $env:TEMP "robot-shop-eks"; New-Item -ItemType Directory -Force $tmp | Out-Null

Step "Creating EKS cluster '$ClusterName' (first run takes 15-20 minutes)"
if (Try-Aws @("eks", "describe-cluster", "--name", $ClusterName)) {
    Write-Host "Cluster already exists"
} else {
    Run eksctl @("create", "cluster", "-f", "aws/eks/cluster.yaml")
}
Run aws @("eks", "update-kubeconfig", "--name", $ClusterName, "--region", $Region)
# A cluster whose first creation was interrupted can lack add-ons (the EBS CSI
# driver is needed for the gp3 volumes); create any that are missing.
if ((aws eks list-addons --cluster-name $ClusterName --query "addons" --output text) -notmatch "aws-ebs-csi-driver") {
    Run eksctl @("create", "addon", "-f", "aws/eks/cluster.yaml")
}

Step "Creating ECR repositories"
$images = "mongodb", "catalogue", "user", "cart", "mysql-db", "shipping", "ratings", "payment", "dispatch", "web"
foreach ($img in $images) {
    $name = "robot-shop/rs-$img"
    if (-not (Try-Aws @("ecr", "describe-repositories", "--repository-names", $name))) {
        Run aws @("ecr", "create-repository", "--repository-name", $name,
            "--image-scanning-configuration", "scanOnPush=true", "--tags", "Key=project,Value=robot-shop",
            "--query", "repository.repositoryUri", "--output", "text")
    }
}

if (-not $SkipBuild) {
    Step "Building images in AWS CodeBuild from commit $tag"
    $bucket = "robot-shop-build-$account-$Region"
    if (-not (Try-Aws @("s3api", "head-bucket", "--bucket", $bucket))) {
        Run aws @("s3api", "create-bucket", "--bucket", $bucket,
            "--create-bucket-configuration", "LocationConstraint=$Region")
        Run aws @("s3api", "put-public-access-block", "--bucket", $bucket, "--public-access-block-configuration",
            "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true")
    }
    $zip = Join-Path $tmp "source.zip"
    # autocrlf=false keeps LF line endings: Windows CRLF breaks the shell scripts inside the images
    Run git @("-c", "core.autocrlf=false", "archive","--format=zip", "-o", $zip, "HEAD")
    Run aws @("s3", "cp", $zip, "s3://$bucket/source.zip", "--only-show-errors")

    $roleName = "robot-shop-codebuild"
    if (-not (Try-Aws @("iam", "get-role", "--role-name", $roleName))) {
        Write-Json "$tmp\cb-trust.json" @{ Version = "2012-10-17"; Statement = @(@{
            Effect = "Allow"; Principal = @{ Service = "codebuild.amazonaws.com" }; Action = "sts:AssumeRole" }) }
        Run aws @("iam", "create-role", "--role-name", $roleName,
            "--assume-role-policy-document", "file://$tmp\cb-trust.json", "--query", "Role.Arn", "--output", "text")
        Start-Sleep 10   # IAM is eventually consistent
    }
    Write-Json "$tmp\cb-policy.json" @{ Version = "2012-10-17"; Statement = @(
        @{ Effect = "Allow"; Action = @("logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents")
           Resource = "arn:aws:logs:${Region}:${account}:log-group:/aws/codebuild/robot-shop-images*" },
        @{ Effect = "Allow"; Action = @("s3:GetObject", "s3:GetObjectVersion"); Resource = "arn:aws:s3:::$bucket/*" },
        @{ Effect = "Allow"; Action = "ecr:GetAuthorizationToken"; Resource = "*" },
        @{ Effect = "Allow"; Action = @("ecr:BatchCheckLayerAvailability", "ecr:InitiateLayerUpload",
             "ecr:UploadLayerPart", "ecr:CompleteLayerUpload", "ecr:PutImage", "ecr:BatchGetImage")
           Resource = "arn:aws:ecr:${Region}:${account}:repository/robot-shop/*" }) }
    Run aws @("iam", "put-role-policy", "--role-name", $roleName, "--policy-name", "robot-shop-build",
        "--policy-document", "file://$tmp\cb-policy.json")
    Start-Sleep 15   # let the policy change reach IAM before CodeBuild assumes the role
    $roleArn = "arn:aws:iam::${account}:role/$roleName"

    $project = "robot-shop-images"
    $source = "type=S3,location=$bucket/source.zip,buildspec=aws/codebuild/buildspec.yml"
    $environment = "type=LINUX_CONTAINER,image=aws/codebuild/amazonlinux-x86_64-standard:5.0,computeType=BUILD_GENERAL1_MEDIUM,privilegedMode=true"
    if ((aws codebuild batch-get-projects --names $project --query "length(projects)" --output text) -eq "0") {
        Run aws @("codebuild", "create-project", "--name", $project, "--source", $source,
            "--artifacts", "type=NO_ARTIFACTS", "--environment", $environment,
            "--service-role", $roleArn, "--timeout-in-minutes", "60", "--tags", "key=project,value=robot-shop",
            "--query", "project.arn", "--output", "text")
    }
    $buildId = (aws codebuild start-build --project-name $project --query "build.id" --output text `
        --environment-variables-override "name=REGISTRY,value=$registry" "name=TAG,value=$tag")
    if ($LASTEXITCODE -ne 0) { throw "Could not start the CodeBuild build" }
    Write-Host "Build $buildId started; waiting (about 10-15 minutes)"
    do {
        Start-Sleep 30
        $status = (aws codebuild batch-get-builds --ids $buildId --query "builds[0].[buildStatus,currentPhase]" --output text)
        Write-Host "  $status"
    } while ($status -match "IN_PROGRESS")
    if ($status -notmatch "^SUCCEEDED") {
        throw "Image build failed. Logs: aws logs tail /aws/codebuild/$project --since 1h"
    }
}

Step "Installing the AWS Load Balancer Controller"
$vpcId = (aws eks describe-cluster --name $ClusterName --query "cluster.resourcesVpcConfig.vpcId" --output text)
Run helm @("repo", "add", "eks", "https://aws.github.io/eks-charts", "--force-update")
Run helm @("repo", "add", "metrics-server", "https://kubernetes-sigs.github.io/metrics-server/", "--force-update")
Run helm @("repo", "update", "eks", "metrics-server")
Run helm @("upgrade", "--install", "aws-load-balancer-controller", "eks/aws-load-balancer-controller",
    "-n", "kube-system", "--set", "clusterName=$ClusterName", "--set", "region=$Region", "--set", "vpcId=$vpcId",
    "--set", "serviceAccount.create=false", "--set", "serviceAccount.name=aws-load-balancer-controller",
    "--wait", "--timeout", "5m")

Step "Installing metrics-server (for the HorizontalPodAutoscalers)"
Run helm @("upgrade", "--install", "metrics-server", "metrics-server/metrics-server",
    "-n", "kube-system", "--wait", "--timeout", "5m")

Step "Installing the Robot Shop Helm chart"
Run helm @("upgrade", "--install", "robot-shop", "./helm/robot-shop",
    "--namespace", $Namespace, "--create-namespace",
    "-f", "./helm/robot-shop/values-eks.yaml",
    "--set", "image.registry=$registry", "--set", "image.tag=$tag",
    "--wait", "--timeout", "15m")
Run kubectl @("get", "pods", "-n", $Namespace, "-o", "wide")

Step "Waiting for the public Application Load Balancer"
$hostName = ""
for ($i = 0; $i -lt 40 -and -not $hostName; $i++) {
    $hostName = (kubectl get ingress robot-shop -n $Namespace -o jsonpath="{.status.loadBalancer.ingress[0].hostname}")
    if (-not $hostName) { Start-Sleep 15 }
}
if (-not $hostName) { throw "The ALB did not get an address; check: kubectl describe ingress robot-shop -n $Namespace" }
for ($i = 0; $i -lt 30; $i++) {
    try { Invoke-WebRequest "http://$hostName/" -UseBasicParsing -TimeoutSec 10 | Out-Null; break } catch { Start-Sleep 10 }
}
Write-Host "`nRobot Shop is live at http://$hostName" -ForegroundColor Green
Write-Host "Run the smoke test with: .\scripts\smoke-test.ps1 -BaseUrl http://$hostName"
Write-Host "Tear down (stops all charges) with: .\scripts\eks-down.ps1"
