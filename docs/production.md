# Taking LendLoop to production

**Delivery and n8n**
- Use a real provider (for example Resend or Postmark) and pass the claim key as
  its idempotency key, which closes the send-then-crash duplicate window.
- Run n8n with Postgres, queue mode and workers, behind TLS, with the editor behind
  SSO or a VPN and only the webhook path public.
- Alert out-of-band (PagerDuty, Slack) on workflow errors, and add a heartbeat
  that fires if the daily run does *not* happen. An app page nobody opens is not
  alerting.

**Security**
- Rate-limit listing and request mutations (Convex rate limiter component).
- Rotate HMAC secrets by accepting current and previous keys for a short overlap.
- Add a Content-Security-Policy. Keep secrets in a managed secret store.
- Keep an audit log of admin actions.
- Disable saving of successful n8n execution data, or redact it.

**Data and product**
- Paginate lists (they are capped today) and denormalize availability rather than
  computing it per tool.
- Verify neighborhood membership (invite codes) and support several neighborhoods.
- Delete or anonymize data when a Clerk user is deleted (Clerk webhook), and set a
  retention period for loans, events and deliveries.
- Let people choose notification channels and unsubscribe.

**Delivery pipeline**
- CI running tests, type checks and build; separate dev, staging and production
  Clerk and Convex deployments.
- Browser tests of the signed-in flows.
