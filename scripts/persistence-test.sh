#!/usr/bin/env bash
# Persistence test: writes data to Redis (cart), MongoDB (new user) and MySQL
# (rating), deletes the three database pods, waits for Kubernetes to recreate
# them on the same volumes, and checks the data is still there.
# Usage: scripts/persistence-test.sh [base-url] [namespace]
set -euo pipefail
BASE="${1:-http://localhost:8080}"
NS="${2:-robot-shop}"
get()  { curl -fsS --max-time 20 "$BASE$1"; }

echo "1. Writing test data"
ID=$(get /api/user/uniqueid | jq -r .uuid)
SKU=$(get /api/catalogue/products | jq -r '[.[] | select(.instock > 0)][0].sku')
get "/api/cart/add/$ID/$SKU/1" > /dev/null
USERNAME="persist$RANDOM"
curl -fsS --max-time 20 -H 'Content-Type: application/json' \
  -d "{\"name\":\"$USERNAME\",\"password\":\"test-pass\",\"email\":\"$USERNAME@example.com\"}" \
  "$BASE/api/user/register" > /dev/null
curl -fsS --max-time 20 -X PUT "$BASE/api/ratings/api/rate/$SKU/4" > /dev/null
RATING_BEFORE=$(get "/api/ratings/api/fetch/$SKU" | jq -c .)
echo "   cart $ID has $SKU; user $USERNAME registered; rating $RATING_BEFORE"

echo "2. Deleting the database pods"
kubectl delete pod -n "$NS" redis-0 mongodb-0 mysql-0 --wait=true
echo "3. Waiting for them to come back"
kubectl wait -n "$NS" --for=condition=Ready pod/redis-0 pod/mongodb-0 pod/mysql-0 --timeout=300s
# give the services a moment to reconnect to the restarted databases
sleep 20

echo "4. Checking the data survived, directly in each database"
FAIL=0
k() { kubectl exec -n "$NS" "$@"; }
if [ "$(k redis-0 -- redis-cli EXISTS "$ID" | tr -d '\r')" = "1" ]; then
  echo "PASS  Redis: cart key $ID still exists"; else echo "FAIL  Redis: cart key lost"; FAIL=1; fi
USERS=$(k mongodb-0 -- mongo --quiet users --eval "db.users.countDocuments({name: '$USERNAME'})" | tr -d '\r')
if [ "$USERS" = "1" ]; then
  echo "PASS  MongoDB: user $USERNAME still stored"; else echo "FAIL  MongoDB: user lost (count=$USERS)"; FAIL=1; fi
# MySQL can report Ready a moment before it accepts logins, so retry briefly
for _ in 1 2 3 4 5 6 7 8 9 10; do
  ROWS=$(k mysql-0 -- sh -c "MYSQL_PWD=\"\$MYSQL_ROOT_PASSWORD\" mysql -h 127.0.0.1 -uroot -N -e \"SELECT COUNT(*) FROM ratings.ratings WHERE sku='$SKU'\"" 2>&1 | tr -d '\r' || true)
  [ "$ROWS" = "1" ] && break
  sleep 3
done
if [ "$ROWS" = "1" ]; then
  echo "PASS  MySQL: rating row for $SKU still stored"; else echo "FAIL  MySQL: rating row lost (rows=$ROWS)"; FAIL=1; fi

echo "5. Checking the application sees the same data (informational)"
RATING_AFTER=$(get "/api/ratings/api/fetch/$SKU" | jq -c . || echo "unavailable")
echo "   rating before restart: $RATING_BEFORE, after: $RATING_AFTER"
if get "/api/cart/cart/$ID" | jq -e --arg s "$SKU" '.items[] | select(.sku == $s)' > /dev/null; then
  echo "   cart API still returns $SKU"; else echo "   cart API did not return the cart (service may still be reconnecting)"; fi
exit $FAIL
