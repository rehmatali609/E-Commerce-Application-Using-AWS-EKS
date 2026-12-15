<#
.SYNOPSIS
  Deletes the local kind cluster (and with it every pod and volume).
  Run from the repository root:  .\scripts\local-down.ps1
#>
param([string]$ClusterName = "robot-shop")
kind delete cluster --name $ClusterName
