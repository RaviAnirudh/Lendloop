# LendLoop

*Borrow what you need. Lend what you don't.*

A neighborhood tool-lending board: neighbors list tools, request them for a date
range, and get notifications and overdue reminders through n8n.

Next.js (App Router) · Clerk · Convex · n8n · TypeScript

## Local setup

You need Node.js 24 (n8n 2.50 requires it), a free Clerk account, and either
Docker or a local n8n install.

### 1. App and Convex

```sh
npm install
npx convex dev        # keep running; it writes .env.local
```

The first `convex dev` run stops until `CLERK_JWT_ISSUER_DOMAIN` is set (step 2).

### 2. Clerk

1. Create an application at clerk.com.
2. Turn on the **Convex integration** (Dashboard → Integrations → Convex).
3. Under **Sessions → Customize session token**, add these claims so Convex can
   store a display name and an email for notifications:

   ```json
   {
     "email": "{{user.primary_email_address}}",
     "name": "{{user.full_name}}",
     "given_name": "{{user.first_name}}"
   }
   ```

4. Add `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` to `.env.local`
   (see `.env.local.example`).
5. Tell Convex who issues the tokens (your Clerk Frontend API URL):

   ```sh
   npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev
   ```

### 3. Connect Convex to n8n

Copy `.env.example` to `.env`, fill in the secrets, then give Convex the same two:

```sh
npx convex env set CONVEX_TO_N8N_SECRET <value from .env>
npx convex env set N8N_TO_CONVEX_SECRET <value from .env>
npx convex env set N8N_WEBHOOK_URL http://127.0.0.1:5678/webhook/lendloop-request
npx convex env set NEIGHBORHOOD_TIMEZONE UTC
```

### 4. Start n8n

With Docker:

```sh
docker compose up -d
```

Without Docker (set `CONVEX_SITE_URL_FOR_N8N=http://127.0.0.1:3211` in `.env`):

```sh
npm install n8n@2.50.19 --prefix ../n8n-local
# PowerShell: $env:N8N_BIN="../n8n-local/node_modules/n8n/bin/n8n"
export N8N_BIN=../n8n-local/node_modules/n8n/bin/n8n
node --env-file=.env n8n/scripts/setup.mjs
node --env-file=.env $N8N_BIN start
```

Both routes import the two HMAC credentials and four workflows and publish them.
The n8n editor is at http://localhost:5678.

> **Networking.** A *cloud* Convex deployment cannot reach `localhost`. Use
> Convex's local deployment, a tunnel to n8n, or n8n Cloud. On Linux, a container
> cannot reach a Convex backend bound to `127.0.0.1`; use the npm route there.

**n8n Cloud:** create two credentials of type *Crypto* (HMAC secret) named as in
`n8n/scripts/setup.mjs`, import the four files in `n8n/workflows/`, replace
`__CONVEX_SITE_URL__` in the "Build message" node of *signed Convex request*,
reselect the credentials, sub-workflow and error workflow if n8n asks, and publish.

### 5. Run the app

```sh
npm run dev           # http://localhost:3000
```

Sign in once, then make yourself admin (this cannot be done from a browser; run it
in Git Bash or a Unix shell, since Windows PowerShell 5.1 strips the inner quotes):

```sh
npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
```

### Test accounts (no real email needed)

Clerk **development** instances accept test addresses: any email containing
`+clerk_test` is verified with the code `424242`, and nothing is sent. Each
clone uses its own Clerk app, so sign up with these once on your instance:

| Role | Email | Verification code |
| --- | --- | --- |
| Admin and lender | `alice+clerk_test@example.com` | `424242` |
| Borrower | `bob+clerk_test@example.com` | `424242` |

1. Choose **Create an account** and enter the email (not a social button). If
   asked for a password, make up your own.
2. Use a private window for the second account.
3. After Alice has signed up, make her the admin:

   ```sh
   npx convex run users:setRole '{"email":"alice+clerk_test@example.com","role":"admin"}'
   ```

4. As Alice, list a tool. As Bob, request it. As Alice, approve it and mark it
   returned.

If the code is rejected, check that test mode is enabled in the Clerk dashboard.
Test addresses are for development only, never production.

### Try the automation

- Request a tool from a second account: n8n logs a mock notification and the
  loan shows "Notification sent".
- Overdue reminders run daily at 09:00. To run now, open *LendLoop: overdue
  reminders* and choose **Execute workflow**. Loans cannot be created in the past,
  so to test, edit an approved loan's `startDate`/`endDate` in the Convex
  dashboard.

### Checks

```sh
npm test              # access rules, HMAC, idempotency, retries
npm run typecheck
```

## Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Convex client URL |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk (public) |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk server key |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex | Verifies Clerk tokens |
| `N8N_WEBHOOK_URL` | Convex | Request-notification webhook |
| `NEIGHBORHOOD_TIMEZONE` | Convex | Defines "today"; default UTC |
| `CONVEX_TO_N8N_SECRET` | Convex and `.env` | Signs webhooks |
| `N8N_TO_CONVEX_SECRET` | Convex and `.env` | Signs n8n's calls |
| `CONVEX_SITE_URL_FOR_N8N` | `.env` | Convex HTTP actions, seen from n8n |
| `N8N_ENCRYPTION_KEY` | `.env` | Encrypts n8n credentials |
| `GENERIC_TIMEZONE` | `.env` | Timezone of the daily run |

## Architecture

```
Browser ── Clerk (sign-in)
   │ JWT
   ▼
Convex ── mutation writes loan + outbox event in one transaction
   │ deliver action: signed POST (retries with backoff)
   ▼
n8n: request notification ──► claim ► send ► write back
n8n: overdue reminders (daily) ► fetch ► claim ► send ► write back
n8n: error handler ──► reports failed runs to the app
   │ all calls back go through one "signed Convex request" sub-workflow
   ▼
Convex HTTP actions (/automation/*)
```

| Path | Contents |
| --- | --- |
| `app/`, `components/` | UI; no business rules |
| `convex/tools.ts`, `loans.ts`, `users.ts`, `admin.ts` | Public functions, each authorizing itself |
| `convex/lib/` | Auth, date, HMAC and outbox helpers |
| `convex/notifications.ts` | Outbound delivery and retries |
| `convex/automation.ts`, `http.ts` | Signed endpoints and the idempotency ledger |
| `n8n/` | Workflow JSON and the import script |

## Roles and rules

| Action | Who |
| --- | --- |
| See names and categories of available tools | Anyone |
| List a tool; request someone else's | Signed in |
| Edit a listing | Its owner only |
| Delete a listing | Its owner, or an admin |
| Approve, decline, mark returned | The tool's owner only |
| Cancel before the start date | The borrower only |
| View all loans, members, failures; grant Trusted Lender | Admin |

Interpretations worth knowing:

- Admins can remove listings and view loans, but cannot edit a listing or approve
  on someone's behalf. The brief does not grant that.
- Only the owner marks a return, so a borrower cannot clear their own overdue loan.
- Deletion is soft, keeping loan history. It declines pending requests and cancels
  future bookings. An owner cannot delete a tool that is currently out; an admin
  can, and the loan stays open until returned.
- Loans are at most 30 days, booked up to 180 days ahead. An overdue tool stays
  unavailable until it is marked returned.

## Security decisions

- **Authorization lives in Convex.** Identity comes from the verified Clerk JWT,
  never from arguments. Roles live in our database, and the only way to change one
  is an internal function. Hiding UI is cosmetic.
- **HMAC-SHA256 both ways, with separate secrets**, so leaking one does not grant
  the other direction. Signatures cover a timestamp and the raw body (plus method
  and path for calls into Convex), are compared in constant time, and expire after
  five minutes. Replays inside that window are absorbed by idempotency.
- **Secrets** sit in Convex env vars and n8n's encrypted credential store.
  Workflow JSON holds only credential ids and names.
- n8n is published on `127.0.0.1` only.

## Data minimization

| Flow | What leaves Convex |
| --- | --- |
| Public page | Tool name and category. No ids, owners or descriptions |
| Signed-in board | Owner display name and trust badge; never emails, or who has a tool |
| Loans | Visible to the two parties and admins; no emails |
| Request webhook | Event id and type, recipient name and email, other party's name, tool name, dates |
| Overdue fetch | Reminder key, borrower name and email, tool name, due date, days overdue |

Admins see member emails. Mock logs mask addresses. n8n execution data does
contain names and emails and is pruned after seven days under Docker.

## Reliability

- **Outbox:** a loan change and its notification commit together. Delivery retries
  after 30 s, 2 min, 10 min, 30 min and 1 h; a cron re-queues anything stuck.
- **Idempotency:** before sending, n8n *claims* a key (`event:<id>` or
  `overdue:<loanId>:<date>`). Convex grants it once, so retries, replays and
  overlapping runs do not resend. Write-backs can be repeated safely and `sent` is
  final. One reminder per loan per day.
- **Failures are visible:** send errors are written back as `failed`, fail the
  execution, and reach the error workflow, which reports to the Admin page.
  Undelivered events are listed there with a Retry button. A failed reminder is
  picked up by the next run.

### Known limits

- Delivery is **at-least-once**. If a message is sent but its write-back fails
  through all retries, the claim lapses after 10 minutes and it may be sent again.
- If Convex itself is unreachable, the error report cannot reach the app; the
  failure shows only in n8n's executions and logs.
- n8n runs the error workflow for production executions, not manual ones.
- Notifications are logged mocks. To send real ones, replace the "Send
  notification" and "Send reminder" nodes, keeping their error outputs connected.

See [docs/production.md](docs/production.md) for what would change in production.
