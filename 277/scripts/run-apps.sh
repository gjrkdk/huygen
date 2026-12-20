#!/bin/bash
cd /home/worker/work/huygen/277/apps/web
export DATABASE_URL=postgres://postgres@127.0.0.1:54377/huygen NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 SIGN_UP=open HOSTED=true EMAIL_TRANSPORT=fake EMAIL_FAKE_OUTBOX=<scratchpad>/outbox EMAIL_FROM=huygen@example.com BETTER_AUTH_SECRET=local-verify-secret SIGN_UP_ATTEMPTS_PER_HOUR=1000
node <scratchpad>/fake-stripe.mjs &
BETTER_AUTH_URL=http://localhost:3611 PORT=3611 STRIPE_SECRET_KEY=sk_test_local STRIPE_WEBHOOK_SECRET=whsec_local STRIPE_PRICE_MONTHLY=price_monthly STRIPE_PRICE_YEARLY=price_yearly NODE_OPTIONS="--require <scratchpad>/redirect.cjs" npx next start -p 3611 &
BETTER_AUTH_URL=http://localhost:3612 PORT=3612 npx next start -p 3612 &
wait
