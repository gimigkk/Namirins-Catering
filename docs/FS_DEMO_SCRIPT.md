# Namirims FS demo

Allow ten minutes. Use a disposable staging database, synthetic accounts, a package with multiple meals and a future delivery date. Finalizing a session affects every scheduled delivery in that session. Keep real customer data, cookies and pairing codes off screen.

## 1. Establish a live session

Follow the [owner guide](FS_OWNER_GUIDE.md) through admin login. Run `scripts/fs-acceptance.sh "$origin"`. Keep the admin shell open. In a second shell repeat the login commands with a separate cookie jar and an existing student account, changing the role check to `STUDENT`. With AE offline, use password login and skip new registrations.

Define these helpers in both shells. Paths below are relative to `/api/v1`. The SPA includes local preview actions, so verify each change by reading the API again.

```bash
get() { curl -fsS -b "$jar" "$api/$1"; }
send() {
  curl -fsS -b "$jar" -X "$1" -H 'Content-Type: application/json' \
    --data-binary "$3" "$api/$2"
}
get auth/me | jq .user.role
get packages | jq '.packages[] | {id,name,meals_included}'
```

## 2. Request and approve meals

In the student shell choose a package and submit a request. Expect `PENDING_PAYMENT` and no new deliveries yet.

```bash
read -rp 'Package ID: ' package
send POST student/subscriptions "$(jq -nc --arg id "$package" '{package_id:$id}')"
get student/dashboard | jq '{remaining_quota,deliveries}'
```

In the admin shell identify the matching request. Confirm the simulated manual payment before approval. Open `curl -N -b "$jar" "$api/admin/stream"` in a separate authenticated admin terminal to watch events.

```bash
get admin/subscriptions | jq '.subscriptions[] | {id,status,package_id}'
read -rp 'Subscription ID: ' sub
send POST "admin/subscriptions/$sub/approve" '{}'
```

## 3. Conserve the quota

In the student shell note the scheduled count and last slot. Choose a future scheduled delivery. Same-day changes close at 00:00 WIB for morning and 12:00 WIB for afternoon.

```bash
dashboard() { get student/dashboard | jq '{remaining_quota,deliveries,skip_history}'; }
dashboard
read -rp 'Delivery ID: ' delivery
send POST student/skips "$(jq -nc --arg id "$delivery" '{delivery_id:$id}')"
dashboard
send DELETE "student/skips/$delivery" '{}'
dashboard
send PATCH student/profile '{"room_detail":"Demo 12"}'
get student/dashboard | jq .profile.room_detail
```

Show the skipped slot, replacement tail and unchanged quota. Undo should restore the original slot and remove the extra tail. Look for `manifest.updated` on the stream.

## 4. Review the kitchen and inbox

- As admin, create a synthetic customer in Customers and confirm it appears in `get admin/customers`. Change today's menu in settings, reload `get admin/config` and restore the original menu.
- Open `get admin/hitl`. With a prepared pending draft, compare the message, customer, warnings and slots before approving. Disable the receipt for an offline demo. If a newer message causes 409, reload and review again. Without a fixture, show the empty queue and record approval as untested.
- In the admin shell choose a completed staging session with scheduled meals. Compare the manifest before and after finalization. Check delivered rows and the student's reduced quota. Midnight WIB processing also closes past scheduled meals.

```bash
read -rp 'Completed demo date (YYYY-MM-DD): ' day
get "admin/manifest?date=$day" | jq '.deliveries[] | {id,session,status}'
send POST admin/deliveries/finalize-session "$(jq -nc --arg date "$day" '{date:$date,session:"morning"}')"
get "admin/manifest?date=$day" | jq '.deliveries[] | {id,session,status}'
get admin/audit-logs | jq '.logs | length'
get 'admin/analytics/forecast?days=7' | jq '.rows | length'
get admin/analytics/skips | jq '.rows | length'
```

Empty analytics can mean there are no DS rows. Stop the stream with Ctrl+C and log out both accounts using the owner guide.
