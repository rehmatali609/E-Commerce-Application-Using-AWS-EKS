#!/usr/bin/env bash
# End-to-end smoke test: health of every service, then one complete purchase
# (browse, add to cart, shipping, payment) through the web front end.
# Usage: scripts/smoke-test.sh [base-url]     (default http://localhost:8080)
# Needs: curl, jq. Exit code 0 = every check passed.
set -uo pipefail
BASE="${1:-http://localhost:8080}"
PASS=0; FAIL=0

check() {   # check <description> <command...>
  local desc="$1"; shift
  if out=$("$@" 2>&1); then
    echo "PASS  $desc"; PASS=$((PASS+1))
  else
    echo "FAIL  $desc"; echo "      $out" | head -c 400; echo; FAIL=$((FAIL+1))
  fi
}
get()  { curl -fsS --max-time 20 "$BASE$1"; }
post() { curl -fsS --max-time 30 -H 'Content-Type: application/json' -d "$2" "$BASE$1"; }

echo "Smoke test against $BASE"
check "web serves the home page"      get /
check "catalogue health"              get /api/catalogue/health
check "user health"                   get /api/user/health
check "cart health"                   get /api/cart/health
check "shipping health"               get /api/shipping/health
check "payment health"                get /api/payment/health
check "ratings health"                get /api/ratings/_health

# --- one complete purchase ---------------------------------------------------
ID=$(get /api/user/uniqueid | jq -r .uuid)
check "user service issues an anonymous id ($ID)" test -n "$ID" -a "$ID" != null
SKU=$(get /api/catalogue/products | jq -r '[.[] | select(.instock > 0)][0].sku')
check "catalogue lists products from MongoDB (first: $SKU)" test -n "$SKU" -a "$SKU" != null
check "ratings writes a rating to MySQL" curl -fsS --max-time 20 -X PUT "$BASE/api/ratings/api/rate/$SKU/5"
check "ratings reads it back"          get "/api/ratings/api/fetch/$SKU"
check "cart adds the item (Redis)"    get "/api/cart/add/$ID/$SKU/1"
CODE=$(get /api/shipping/codes | jq -r '.[0].code')
CITIES=$(get "/api/shipping/cities/$CODE")
CITY=$(echo "$CITIES" | jq -r '.[0].uuid')
CITY_NAME=$(echo "$CITIES" | jq -r '.[0].name')
check "shipping lists cities from MySQL ($CODE)" test -n "$CITY" -a "$CITY" != null
# the web UI adds the delivery location to the quote before confirming it;
# cart rejects shipping data without one, so the test does the same
SHIP=$(get "/api/shipping/calc/$CITY" | jq -c --arg loc "$CODE $CITY_NAME" '. + {location: $loc}')
check "shipping calculates a cost"    test -n "$SHIP"
CART=$(post "/api/shipping/confirm/$ID" "$SHIP")
check "shipping is added to the cart" test -n "$CART"
ORDER=$(post "/api/payment/pay/$ID" "$CART" | jq -r .orderid)
check "payment places order $ORDER (published to RabbitMQ)" test -n "$ORDER" -a "$ORDER" != null

echo
echo "Result: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
