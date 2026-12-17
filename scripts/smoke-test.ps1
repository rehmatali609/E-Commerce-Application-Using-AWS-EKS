<#
.SYNOPSIS
  End-to-end smoke test for Robot Shop: health of every service, then one
  complete purchase (browse, rate, add to cart, shipping, payment).
.EXAMPLE
  # from the repository root
  .\scripts\smoke-test.ps1                       # tests http://localhost:8080
  .\scripts\smoke-test.ps1 -BaseUrl http://<alb-dns-name>
#>
param([string]$BaseUrl = "http://localhost:8080")

$ErrorActionPreference = "Stop"
$script:pass = 0; $script:fail = 0

function Check([string]$Description, [scriptblock]$Test) {
    try {
        $result = & $Test
        if ($null -eq $result -or $result -eq $false -or "$result" -eq "") { throw "empty result" }
        Write-Host "PASS  $Description" -ForegroundColor Green
        $script:pass++
        return $result
    } catch {
        Write-Host "FAIL  $Description  ($($_.Exception.Message))" -ForegroundColor Red
        $script:fail++
        return $null
    }
}
function Get-Api([string]$Path)  { Invoke-RestMethod -Uri "$BaseUrl$Path" -TimeoutSec 20 }
function Post-Api([string]$Path, $Body) {
    Invoke-RestMethod -Uri "$BaseUrl$Path" -Method Post -TimeoutSec 30 `
        -ContentType "application/json" -Body ($Body | ConvertTo-Json -Depth 10)
}

Write-Host "Smoke test against $BaseUrl"
Check "web serves the home page" { (Invoke-WebRequest -Uri "$BaseUrl/" -UseBasicParsing -TimeoutSec 20).StatusCode -eq 200 } | Out-Null
foreach ($svc in "catalogue", "user", "cart", "shipping", "payment") {
    Check "$svc health" { Get-Api "/api/$svc/health" } | Out-Null
}
Check "ratings health" { Get-Api "/api/ratings/_health" } | Out-Null

# --- one complete purchase ---------------------------------------------------
$id    = Check "user service issues an anonymous id" { (Get-Api "/api/user/uniqueid").uuid }
$sku   = Check "catalogue lists products from MongoDB" { (Get-Api "/api/catalogue/products" | ForEach-Object { $_ } | Where-Object { $_.instock -gt 0 } | Select-Object -First 1).sku }
Check "ratings writes a rating to MySQL" { Invoke-RestMethod -Uri "$BaseUrl/api/ratings/api/rate/$sku/5" -Method Put -TimeoutSec 20; $true } | Out-Null
Check "ratings reads it back" { Get-Api "/api/ratings/api/fetch/$sku" } | Out-Null
Check "cart adds the item (Redis)" { Get-Api "/api/cart/add/$id/$sku/1" } | Out-Null
$code  = (Get-Api "/api/shipping/codes")[0].code
$first = (Get-Api "/api/shipping/cities/$code")[0]
$city  = Check "shipping lists cities from MySQL ($code)" { $first.uuid }
$ship  = Check "shipping calculates a cost" { Get-Api "/api/shipping/calc/$city" }
# the web UI adds the delivery location to the quote before confirming it;
# cart rejects shipping data without one, so the test does the same
if ($ship) { $ship | Add-Member -NotePropertyName location -NotePropertyValue "$code $($first.name)" -Force }
$cart  = Check "shipping is added to the cart" { Post-Api "/api/shipping/confirm/$id" $ship }
$order = Check "payment places the order (published to RabbitMQ)" { (Post-Api "/api/payment/pay/$id" $cart).orderid }
if ($order) { Write-Host "      order id: $order" }

Write-Host ""
Write-Host "Result: $script:pass passed, $script:fail failed"
if ($script:fail -gt 0) { exit 1 }
