# Running the hosted version

How the hosted Huygen runs on one server, from an empty server to restoring a backup onto a fresh one. Self hosters do not need any of this: [docs/self-hosting.md](../../docs/self-hosting.md) is their guide.

The server runs the image and `compose.yaml` that self hosters get, plus `deploy/hosted/compose.yaml`, which adds Caddy for https, sets `SIGN_UP=open`, `HOSTED=true` and `EMAIL_DAILY_LIMIT=50`, runs the version in `HUYGEN_VERSION` and publishes only ports 80 and 443. Port 3000 and Postgres stay inside Docker.

| File                     | What it does                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| `compose.yaml`           | The hosted additions on top of the root `compose.yaml`                                           |
| `Caddyfile`              | Serves `HUYGEN_DOMAIN` with a certificate from Let's Encrypt and passes requests on to Huygen    |
| `setup.sh`               | Sets up a fresh Ubuntu LTS server; safe to run again, and changes nothing the second time        |
| `backup.sh`              | Dumps the database to `/var/backups/huygen` and S3; run every night by `huygen-backup.timer`      |
| `update.sh <version>`    | Backs up, then runs a new version and waits until it is healthy                                  |
| `.env.example`           | The app settings, in `/opt/huygen/.env`                                                          |
| `server.env.example`     | The settings of the scripts, in `/etc/huygen/server.env`                                         |

Both scripts that can fail on their own, the backup and the update, send a message to Telegram when they do.

## What you need first

- A Hetzner Cloud project `huygen` with your SSH key added to it.
- The AWS account `huygen`, with the S3 bucket and the IAM user from [Backups in S3](#backups-in-s3) and SES from [Mail through SES](#mail-through-ses).
- A Telegram bot and chat, from [Telegram](#telegram).
- A live Stripe account for Bold Innovations BV with Managed Payments, from [Billing through Stripe](#billing-through-stripe). The server runs without it, and then has no plans.
- The Google Cloud project and the Microsoft Entra app from [Google and Microsoft](#google-and-microsoft), for signing in with them and the suggested hours from their calendars. The server runs without them, and then shows no Google or Microsoft buttons.
- The GitHub App from [GitHub](#github), for signing in with GitHub and connecting it for suggested hours. The server runs without it, and then shows no GitHub buttons.
- The Linear OAuth application from [Linear](#linear), for connecting Linear for suggested hours. The server runs without it, and then shows no button to connect Linear.
- A domain name for the server. The hosted version runs on `huygen.boldinnovations.io`, an A record in the `boldinnovations.io` zone that points at the IPv4 address of the server. Use a real name rather than a wildcard DNS service such as `<ip>.sslip.io`: KPN Veilig Browsen and other network and mail filters block sslip.io, so people on those networks could not open Huygen or the links in its emails.
- The image on GHCR set to public (GitHub, the package `huygen`, Package settings, Change visibility), so the server pulls it without a token.
- A deploy key pair for the deploy workflow:

  ```sh
  ssh-keygen -t ed25519 -N '' -C huygen-deploy -f huygen-deploy
  ```

  `huygen-deploy.pub` goes on the server, `huygen-deploy` into the repository secrets of the deploy workflow.

Keep a copy of `/opt/huygen/.env` and `/etc/huygen/server.env` in the password manager once they are filled in. A restore needs the same `BETTER_AUTH_SECRET` and `POSTGRES_PASSWORD`.

## Set up a fresh server

1. In Hetzner Cloud, create a CX23 server (a CAX11 when the CX23 cannot be ordered) with the newest Ubuntu LTS, an IPv4 address and your SSH key. Optionally attach a Hetzner Cloud Firewall that lets in TCP 22, 80 and 443; it filters before the server does.
2. Sign in and fetch the repository at the version to run:

   ```sh
   ssh root@<ip>
   git clone https://github.com/gjrkdk/huygen.git /opt/huygen
   git -C /opt/huygen checkout --detach v<version>
   ```

   The repository must stay owned by root: the user `deploy` runs `update.sh` from it as root, and `setup.sh` refuses to run when anyone else can write to it.
3. Run the setup script:

   ```sh
   /opt/huygen/deploy/hosted/setup.sh
   ```

   It installs Docker from Docker's own packages, the AWS CLI, `ufw` and unattended upgrades; lets in only TCP 22, 80 and 443; turns off password sign in over SSH; creates the user `deploy`, which may only run `update.sh`; schedules the nightly backup; and makes `/opt/huygen/.env` with a new `BETTER_AUTH_SECRET` and `POSTGRES_PASSWORD` and `/etc/huygen/server.env` from their examples. It refuses to turn off passwords when there is no SSH key to sign in with. Every change prints a line that starts with `changed:`; a run that has nothing to do prints `Nothing to change.`
4. Point the A record of `huygen.boldinnovations.io` at the IPv4 address of the server, and wait until `dig +short huygen.boldinnovations.io` answers that address: Caddy asks Let's Encrypt for a certificate only for a name that already points at the server.
5. Fill in the two files, as in [Variables and secrets](#variables-and-secrets).
6. Run `setup.sh` again, so it lets the deploy key in.
7. Deploy the first version, as in [Deploy](#deploy).
8. Open `https://huygen.boldinnovations.io`, check that `https://huygen.boldinnovations.io/health` answers 200, and sign up to see that the confirmation email arrives.

Docker updates its packages only when you run `apt upgrade`; unattended upgrades install the security updates of Ubuntu itself. Docker opens the ports it publishes past `ufw`, which is why the hosted compose file publishes only 80 and 443.

## Variables and secrets

`/opt/huygen/.env`, the app settings, readable by root only:

| Variable                               | Value                                                                                  |
| -------------------------------------- | -------------------------------------------------------------------------------------- |
| `COMPOSE_FILE`, `COMPOSE_PROJECT_NAME` | Leave as they are, so `docker compose` in `/opt/huygen` uses both compose files        |
| `HUYGEN_VERSION`                       | Set by `update.sh`; the version that runs                                              |
| `HUYGEN_DOMAIN`                        | `huygen.boldinnovations.io`, the name whose A record points at the server              |
| `BETTER_AUTH_SECRET`                   | Made by `setup.sh`; never change it, or everyone is signed out                         |
| `POSTGRES_PASSWORD`                    | Made by `setup.sh`; Postgres takes it on its first start                               |
| `EMAIL_TRANSPORT`, `SMTP_HOST`, `SMTP_PORT` | `smtp`, `email-smtp.eu-central-1.amazonaws.com` and `587`, as in the example      |
| `EMAIL_FROM`                           | An address on the sending subdomain from [Mail through SES](#mail-through-ses)         |
| `SMTP_USER`, `SMTP_PASSWORD`           | The SMTP credentials of SES                                                            |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | The live secret key and the webhook signing secret from [Billing through Stripe](#billing-through-stripe) |
| `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_YEARLY` | The ids of the monthly and yearly prices, from the same section                  |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The OAuth client of the Google Cloud project from [Google and Microsoft](#google-and-microsoft) |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | The Entra app and its client secret, from the same section                   |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_APP_SLUG` | The GitHub App, its client secret and the last part of its address, from [GitHub](#github) |
| `LINEAR_CLIENT_ID`, `LINEAR_CLIENT_SECRET` | The Linear OAuth application and its client secret, from [Linear](#linear) |

`BETTER_AUTH_URL` is `https://` followed by `HUYGEN_DOMAIN`; `deploy/hosted/compose.yaml` sets it, with `SIGN_UP`, `HOSTED` and `EMAIL_DAILY_LIMIT`, and those win over `.env`. Any other variable of [`.env.example`](../../.env.example) in the repository root, such as Peppol, can be added. Apply a change with `docker compose up -d` in `/opt/huygen`.

`/etc/huygen/server.env`, the settings of the scripts, readable by root only:

| Variable                                     | Value                                                                  |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| `DEPLOY_SSH_PUBLIC_KEY`                      | The contents of `huygen-deploy.pub`, in double quotes                  |
| `BACKUP_BUCKET`                              | The name of the backup bucket                                          |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | The access key of the IAM user `huygen-backup`                         |
| `AWS_DEFAULT_REGION`                         | `eu-central-1`                                                         |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`     | The bot and chat that get a message when a backup or an update fails   |

The deploy and health workflows read repository secrets and variables, listed under [Workflows](#workflows).

## Backups in S3

Run these once with an administrator of the AWS account `huygen`, on your own machine. Choose a bucket name that is free worldwide, such as `huygen-backups-<something>`:

```sh
bucket=huygen-backups-<something>
aws s3api create-bucket --bucket "$bucket" --region eu-central-1 \
  --create-bucket-configuration LocationConstraint=eu-central-1
aws s3api put-public-access-block --bucket "$bucket" --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
aws s3api put-bucket-encryption --bucket "$bucket" --server-side-encryption-configuration \
  '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"},"BucketKeyEnabled":true}]}'
aws s3api put-bucket-versioning --bucket "$bucket" --versioning-configuration Status=Enabled
aws s3api put-bucket-lifecycle-configuration --bucket "$bucket" --lifecycle-configuration \
  '{"Rules":[{"ID":"keep-30-days","Status":"Enabled","Filter":{},"Expiration":{"Days":30},"NoncurrentVersionExpiration":{"NoncurrentDays":7},"AbortIncompleteMultipartUpload":{"DaysAfterInitiation":1}},{"ID":"remove-delete-markers","Status":"Enabled","Filter":{},"Expiration":{"ExpiredObjectDeleteMarker":true}}]}'
```

Every backup is encrypted at rest and expires 30 days after it was made; S3 then keeps it as an earlier version for 7 more days before it is gone. Versioning is there because putting an object can also overwrite one: with it, a server that writes over an existing backup only adds a version, and the original stays.

The server writes with an IAM user that may only put objects in that bucket, so a server that is broken into cannot read, list or delete backups:

```sh
aws iam create-user --user-name huygen-backup
aws iam put-user-policy --user-name huygen-backup --policy-name put-backups --policy-document \
  "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"s3:PutObject\",\"Resource\":\"arn:aws:s3:::$bucket/*\"}]}"
aws iam create-access-key --user-name huygen-backup
```

Put the bucket name, the `AccessKeyId` and the `SecretAccessKey` in `/etc/huygen/server.env`.

Until the first version is deployed there is nothing to back up, and the backup says so without a message to Telegram. The timer runs `backup.sh` every night at about 02:30 UTC, and on the next start when the server was off then. To run it now and read how it went:

```sh
systemctl start huygen-backup
journalctl -u huygen-backup
```

A backup is named `nightly-<time>.dump`, or `before-<version>-<time>.dump` when `update.sh` made it, in the bucket and in `/var/backups/huygen` on the server. The server keeps its own copies for 7 days.

## Mail through SES

In the AWS account `huygen`, region eu-central-1:

1. Create a domain identity for a sending subdomain of boldinnovations.io, such as `huygen.boldinnovations.io`, with Easy DKIM (RSA 2048):

   ```sh
   aws sesv2 create-email-identity --region eu-central-1 --email-identity huygen.boldinnovations.io
   ```

   Add the three CNAME records it answers with to the DNS of boldinnovations.io, and wait until the identity shows as verified. Add a DMARC record for the subdomain too, such as `_dmarc.huygen.boldinnovations.io TXT "v=DMARC1; p=none"`.
2. In the SES console, SMTP settings, create SMTP credentials. They are an IAM user with a user name and a password for SMTP; put them in `SMTP_USER` and `SMTP_PASSWORD` in `/opt/huygen/.env`, and set `EMAIL_FROM` to an address on the subdomain, such as `huygen@huygen.boldinnovations.io`.
3. Request production access in the SES console, Account dashboard. Until AWS grants it, SES only sends to verified addresses, so a sign up by anyone else gets no confirmation email.

## Billing through Stripe

The hosted version sells the paid plan through Stripe Managed Payments: Link, a company of Stripe, sells the subscription as merchant of record and collects and files the taxes in every country. Billing only exists when the four `STRIPE_` variables in `/opt/huygen/.env` are set; with none of them the server runs without plans, and with only some of them Huygen refuses to start. Do this once, in live mode, with the owner of the Stripe account. Try the same steps in a sandbox first if anything has changed in Stripe.

### The account

1. Complete the Stripe account for Bold Innovations BV in live mode: the business details with the KvK number and VAT number, the representative and their identity check, and the bank account for payouts. Stripe shows what is missing under Settings, Business.
2. Enable Managed Payments in the Dashboard and accept its terms, as in [Stripe's guide](https://docs.stripe.com/payments/managed-payments). Stripe checks that the business and the product are eligible; wait until it is enabled before going on.
3. Under Settings, Business, Public details, set the name customers see to Huygen, the support email and `https://huygen.boldinnovations.io` as the website, with the terms at `https://huygen.boldinnovations.io/legal/en/terms` and the privacy statement at `https://huygen.boldinnovations.io/legal/en/privacy`.

### The product and the prices

One product with the tax code for software as a service for business use, `txcd_10103001`, and two prices per member, each in USD with a EUR option and exclusive of tax. Run these on your own machine with the secret key of the live account:

```sh
key=sk_live_...
product=$(curl -s https://api.stripe.com/v1/products -u "$key:" \
  -d name=Huygen -d tax_code=txcd_10103001 | jq -r .id)
curl -s https://api.stripe.com/v1/prices -u "$key:" -d product="$product" \
  -d currency=usd -d unit_amount=900 -d tax_behavior=exclusive -d "recurring[interval]=month" \
  -d "currency_options[eur][unit_amount]=900" -d "currency_options[eur][tax_behavior]=exclusive" \
  -d lookup_key=huygen-monthly | jq -r .id
curl -s https://api.stripe.com/v1/prices -u "$key:" -d product="$product" \
  -d currency=usd -d unit_amount=9000 -d tax_behavior=exclusive -d "recurring[interval]=year" \
  -d "currency_options[eur][unit_amount]=9000" -d "currency_options[eur][tax_behavior]=exclusive" \
  -d lookup_key=huygen-yearly | jq -r .id
```

The two ids they print, `price_...`, are `STRIPE_PRICE_MONTHLY` and `STRIPE_PRICE_YEARLY`. Stripe picks USD or EUR by where the buyer is, and adaptive pricing shows other currencies at checkout; leave it on under Settings, Payments, Adaptive pricing. A price cannot be changed afterwards: for a new price, make a new one, put its id in `.env` and archive the old one.

### The webhook

Under Developers, Webhooks, add an endpoint:

- URL: `https://huygen.boldinnovations.io/webhooks/stripe`
- Events: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted` and `invoice.payment_failed`

Its signing secret, `whsec_...`, is `STRIPE_WEBHOOK_SECRET`. Huygen answers 400 to an event with a wrong signature and handles every event once, so Stripe may send one again without harm.

### The customer portal

Under Settings, Billing, Customer portal, in live mode:

- Payment methods: customers can update them.
- Subscriptions: customers can switch plans between the monthly and the yearly price of the Huygen product, with prorations, and cannot change the quantity: the number of members decides it. Set "Trial update behavior" to continue the trial (`trial_update_behavior: continue_trial`). With the default, end the trial, an owner who paid during the free access and switches between monthly and yearly loses the remaining free days and pays at once; with continue the trial, the switch keeps the free access until it ends.
- Cancellations: customers can cancel, at the end of the billing period.
- Invoice history: shown.

Save it as the default configuration: Huygen opens the portal with it.

### Failed payments

Under Settings, Billing, Subscriptions and emails, Manage failed payments:

- Retries: Smart Retries, for up to 2 weeks.
- After the last try fails: cancel the subscription. The workspace then falls back to the free plan. Also mark the unpaid invoice uncollectible after the subscription is cancelled (the same setting, "If all retries for a payment fail"), otherwise it stays open in the customer portal with "Pay now" although the workspace is already on the free plan.
- Emails: send customers an email when a payment fails, with a link to the customer portal.

### The keys on the server

Put the four variables in `/opt/huygen/.env` on the server, with the secret key of the live account under Developers, API keys:

```sh
STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_MONTHLY=price_...
STRIPE_PRICE_YEARLY=price_...
```

Apply them with `docker compose up -d` in `/opt/huygen`, and keep a copy in the password manager with the rest of `.env`. Check it: sign up with a new account, open the plan page in the settings and see the days of free access left; pay with a real card for one member, see the paid plan; open the portal, cancel and refund the payment from the Stripe Dashboard.

## Google and Microsoft

The hosted version signs people in with Google and Microsoft and reads their calendars through a Google Cloud project and a Microsoft Entra app of Bold Innovations BV. The app does all the rest; these are the steps only the maintainer can take, once. [Google and Microsoft](../../docs/self-hosting.md#google-and-microsoft) in the self hosting guide has the screens and the scopes; the redirect addresses here start with `https://huygen.boldinnovations.io`.

### The Google Cloud project

1. Create the project `huygen` in the Google Cloud organisation of Bold Innovations BV, and follow the self hosting guide for the Google Calendar API, the branding, the scopes and the OAuth client. Choose the user type External. Branding needs the home page `https://huygen.boldinnovations.io`, the privacy statement `https://huygen.boldinnovations.io/legal/en/privacy` and the terms `https://huygen.boldinnovations.io/legal/en/terms`, and `boldinnovations.io` as an authorised domain, verified in Google Search Console by the owner of the domain.
2. Put the client ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `/opt/huygen/.env`, apply them with `docker compose up -d`, and sign in and connect a calendar with a test account to check it.
3. Publish the app under Audience, then request the verification of the calendar scope under Verification Center. Google wants a demo video, unlisted on YouTube, that shows the consent screen with the app name and the scope in the address bar, connecting the calendar from the profile, the suggestions on the time page, approving one, and disconnecting; and a written reason for `calendar.events.owned.readonly`: Huygen reads the user's own events to suggest them as hours, stores no events, and only when the user opens the time page. Answer Google's emails until it is verified, which takes up to about 10 days. A sensitive scope needs no security assessment.
4. Until Google has verified it, people see Google's screen for an unverified app and at most 100 accounts can connect a calendar. Signing in with Google works for everyone from the start.

### The Microsoft Entra app

1. In the Entra tenant of Bold Innovations BV, register the app as in the self hosting guide, for work, school and personal accounts. Under Branding & properties, set the home page, the privacy statement and the terms of service to the same addresses as for Google.
2. Put the Application (client) ID and the value of a client secret in `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`, apply them and check them with a personal account and a work account. Put the expiry date of the secret in the calendar and make a new one before it.
3. Get publisher verification, so the consent screen shows Bold Innovations BV as a verified publisher and organisations that allow consent only for verified publishers let their users connect. Enrol Bold Innovations BV in the Microsoft AI Cloud Partner Program to get a Partner ID (the MPN ID), with an email address on `boldinnovations.io` as the contact, and finish its verification of the business. Then add the Partner ID under Branding & properties, Publisher verification. The tenant needs a verified custom domain `boldinnovations.io`, and the app's publisher domain must be that domain.

## GitHub

The hosted version signs people in with GitHub, and connects it for suggested hours, through a GitHub App of Bold Innovations BV. Only the maintainer can register it, once:

1. On the GitHub organization of Bold Innovations BV, register the app as in [Sign in with GitHub](../../docs/self-hosting.md#sign-in-with-github) in the self hosting guide, with `https://huygen.boldinnovations.io/api/auth/callback/github` as the callback URL, the homepage `https://huygen.boldinnovations.io`, and "Any account" as where it can be installed.
2. Put its Client ID and the value of a client secret in `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, apply them and check signing up, signing in and linking GitHub from the profile with a real account.
3. For suggested hours, follow [Connect GitHub for suggested hours](../../docs/self-hosting.md#connect-github-for-suggested-hours): add `https://huygen.boldinnovations.io/api/auth/callback/github-activity` as a second callback URL, set the repository permissions, and put the app's slug in `GITHUB_APP_SLUG`. Apply it, and check with a real account that the profile connects GitHub, lists where the app is installed, and disconnects, after which GitHub no longer accepts the token.

## Linear

The hosted version connects Linear for suggested hours through an OAuth application of Bold Innovations BV. Only the maintainer can register it, once:

1. In a Linear workspace kept for managing the application, because every admin of that workspace can change it, register the application as in [Connect Linear for suggested hours](../../docs/self-hosting.md#connect-linear-for-suggested-hours) in the self hosting guide, with `https://huygen.boldinnovations.io/api/auth/callback/linear-activity` as the callback URL and public on, so people in other workspaces can connect.
2. Put its client ID and client secret in `LINEAR_CLIENT_ID` and `LINEAR_CLIENT_SECRET` and apply them. Check with a real account in another workspace that the profile connects Linear, that the time page suggests hours from it, and that disconnecting removes Huygen from the authorized applications in that person's Linear settings.

## Telegram

1. Talk to @BotFather in Telegram, send `/newbot` and follow the questions. The token it answers with is `TELEGRAM_BOT_TOKEN`.
2. Send the new bot a message from the account or group that should get the messages, then open `https://api.telegram.org/bot<token>/getUpdates`. The `chat.id` in the answer is `TELEGRAM_CHAT_ID`.

## Deploy

The hosted server runs a version, never `latest` or `edge`. A release deploys itself through the deploy workflow, which connects as `deploy` and gives the version as its only command:

```sh
ssh -i huygen-deploy deploy@<ip> 0.2.0
```

That runs `update.sh 0.2.0` as root, and nothing else: the key of `deploy` runs only that command, without a terminal or forwarding. On the server, as root, the same is:

```sh
/opt/huygen/deploy/hosted/update.sh 0.2.0
```

`update.sh` backs up the database first, checks out the tag `v0.2.0` of the repository, pulls the image `0.2.0` and the newest Postgres 18 and Caddy 2, sets `HUYGEN_VERSION`, starts it and waits up to five minutes until it is healthy. When any step fails it sends a message to Telegram that names the step and stops. A version that is not a plain version number, such as `v0.2.0` or `latest`, is refused with exit code 2 before anything happens. Migrations only go forward, so it never goes back to the old version by itself: the backup it made is there for a manual restore, as below.

## Workflows

Two GitHub Actions workflows run the hosted version. Set these in the repository settings, under Secrets and variables, Actions.

| Name                 | Kind     | Used by | Value                                                                                   |
| -------------------- | -------- | ------- | --------------------------------------------------------------------------------------- |
| `DEPLOY_HOST`        | secret   | Deploy  | The address of the server, such as `203.0.113.10`                                       |
| `DEPLOY_SSH_KEY`     | secret   | Deploy  | The contents of `huygen-deploy`, the private deploy key                                 |
| `DEPLOY_KNOWN_HOSTS` | secret   | Deploy  | The output of `ssh-keyscan -t ed25519 <ip>`, run from a machine you trust               |
| `HUYGEN_URL`         | variable | Health  | The address of the hosted version, `https://huygen.boldinnovations.io`                  |
| `TELEGRAM_BOT_TOKEN` | secret   | Health  | The token of the Telegram bot                                                           |
| `TELEGRAM_CHAT_ID`   | secret   | Health  | The chat that gets the message                                                          |

**Deploy** (`deploy.yml`) starts when the publish workflow has pushed a version tag, and when a release is published by hand. A release made by the publish workflow itself does not start other workflows, so the publish workflow starts Deploy directly after it has made the release. Deploy only runs for a tag such as `v0.2.0`; any other release is skipped. It waits up to 30 minutes until the image `ghcr.io/gjrkdk/huygen:<version>` exists, then runs `ssh deploy@<DEPLOY_HOST> <version>`. To deploy by hand, run the workflow from the Actions tab and give a published version, such as `0.2.0`.

**Health** (`health.yml`) runs every 10 minutes, and by hand from the Actions tab. It requests `<HUYGEN_URL>/health`. When that fails it waits a minute and requests it again; only when the second request fails too does it send a message to Telegram and fail. One failed request sends nothing. GitHub may start a scheduled run a few minutes late. After moving to a new address, update `HUYGEN_URL` here.

`test-check-health.sh` tests the health check against a local server; CI runs it.

## Restore a backup

The server cannot read the bucket, so fetch a backup from S3 on your own machine, with an administrator of the AWS account:

```sh
aws s3 ls "s3://$bucket/"
aws s3 cp "s3://$bucket/nightly-<time>.dump" huygen.dump
```

### After a failed update, on the same server

Use the `before-<version>-<time>.dump` that `update.sh` left in `/var/backups/huygen`, and the version that ran before. The new version may have run some of its migrations, so drop the database and restore into an empty one, rather than restoring over it:

```sh
cd /opt/huygen
git checkout --detach v<old version>
sed -i 's/^HUYGEN_VERSION=.*/HUYGEN_VERSION=<old version>/' .env
docker compose stop huygen
docker compose exec -T postgres dropdb --username=huygen --force huygen
docker compose exec -T postgres createdb --username=huygen huygen
docker compose exec -T postgres pg_restore --username=huygen --dbname=huygen --no-owner < /var/backups/huygen/before-<version>-<time>.dump
docker compose up -d --wait
```

The role `huygen_app` belongs to the Postgres server, not to the database, so it survives the drop.

### Onto a fresh server

1. Set up the new server as in [Set up a fresh server](#set-up-a-fresh-server), steps 1 to 3, and check out the version that made the backup, or a newer one.
2. Put the saved `/opt/huygen/.env` and `/etc/huygen/server.env` back in place of the ones `setup.sh` made, so `BETTER_AUTH_SECRET` and `POSTGRES_PASSWORD` are the same as before. Set `HUYGEN_VERSION` to the version you checked out. When the server has a new address, point the A record of `huygen.boldinnovations.io` at it and wait until `dig` answers the new address; `HUYGEN_DOMAIN` stays the same. Run `setup.sh` again, so it lets the deploy key in.
3. Copy the backup to the server:

   ```sh
   scp huygen.dump root@<new ip>:/root/huygen.dump
   ```

4. Start only Postgres, create the role that Huygen's migrations make, which belongs to the Postgres server and is not in the dump, and restore:

   ```sh
   cd /opt/huygen
   docker compose up -d --wait postgres
   docker compose exec -T postgres psql --username=huygen --dbname=huygen --command="create role huygen_app nologin"
   docker compose exec -T postgres pg_restore --username=huygen --dbname=huygen --clean --if-exists --no-owner < /root/huygen.dump
   docker compose up -d --wait
   ```

5. Open the address, sign in with an existing account and check that its clients, hours and invoices are there.
6. With a new address, update the host and known hosts secrets of the deploy workflow and the address the health check watches. Links in emails sent before the move point at the old address and stop working.
