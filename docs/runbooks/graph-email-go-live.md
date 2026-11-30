# Runbook: Microsoft Graph email go-live

Turns on real email (Microsoft Graph) in Production. Everything else is already live. Salesforce writes were commissioned on 19 Nov 2026.

> **Done 30 Nov 2026.** Email is live in Production: sender checkin@idsculpture.com, readiness check passed, internal test to Josh passed (2:30 PM MT), and the first client beta test went out at 2:47 PM MT (4 contacts at A to Z Recreation, 21 opportunities, all sent). `EMAIL_PROVIDER` is now two settings: `graph` for Production and the old value for Preview, which must never send real email. Keep this runbook for re-commissioning or a rollback.

**Owner:** Josh (sole approver). **Time:** about 30 minutes, plus up to 2 hours if IT has just changed permissions (Exchange caches them).
**Never:** put `GRAPH_*` or other email values in Preview or Development, in chat, or in any doc. Production only.

---

## 0. Before IT responds (done now)

- [x] The app supports Graph sending, with three outcomes (sent, failed, unknown) and no automatic re-send of an unknown.
- [x] Readiness check: Outbox → **Email readiness → Run check**. It sends nothing.
- [x] Send IT the request: `docs/runbooks/graph-it-request.md` (sent 19 Nov, PlayCore request 74383).
- [x] Choose the sending mailbox. hello@idsculpture.com is a distribution group, so the app can't send as it (IT, 30 Nov). Josh asked IT for a new **shared mailbox**, requested as `checkin@idsculpture.com` with the display name "ID Sculpture", and **no members** (30 Nov). hello@ stays a distribution group. Use the address IT confirms.

## 1. IT completes the request

IT confirms:
1. Mail.Send goes to the **existing sign-in app** (IDS Opportunity Check-In), so its current client secret serves both sign-in and sending (Josh, 19 Nov). One secret means one expiry date for both, so keep it in a calendar.
2. Mail.Send is granted **only for the sending mailbox**, with Exchange **RBAC for Applications**, and **no tenant-wide Mail.Send consent in Entra**.
3. `Test-ServicePrincipalAuthorization -Identity <app> -Resource <mailbox>` shows `Application Mail.Send` with **InScope = True** for the sending mailbox, and False for a mailbox it must not use.
4. The shared mailbox exists, and its final address (requested: `checkin@idsculpture.com`).

## 2. Add the settings (Production only)

In Vercel, under project `ids-opp-check-in` → Settings → Environment Variables, set the scope to **Production** only:

| Name | Value |
|---|---|
| `GRAPH_SENDER_MAILBOX` | the shared mailbox IT confirmed (requested: `checkin@idsculpture.com`) |

That is all. Leave `EMAIL_REPLY_TO` unset, so replies go to the sending mailbox (Josh, 30 Nov; see "Replies and bounces" below). Graph reuses the sign-in app, so the tenant, client ID and secret come from the sign-in settings already in Production: `AUTH_MICROSOFT_ENTRA_ID_ID`, `AUTH_MICROSOFT_ENTRA_ID_SECRET`, and the tenant ID inside `AUTH_MICROSOFT_ENTRA_ID_ISSUER` (`https://login.microsoftonline.com/<tenant id>/v2.0`). Do **not** add `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID` or `GRAPH_CLIENT_SECRET`: a value set there overrides the sign-in value and becomes a second copy to keep in step. If the issuer is the multi-tenant `common` form, it names no tenant, and the readiness check reports `GRAPH_TENANT_ID` missing; set it in that case only.

Leave `EMAIL_PROVIDER=mock` for now. Redeploy Production so the new values load: Deployments → latest → Redeploy.

## 3. Run the readiness check

Outbox → **Email readiness → Run check**. Expected:

- **"Token OK. The internal test send is still required."**
- Settings: all present. Sender mailbox: the one you chose.
- Token roles: **none**. That is correct with RBAC for Applications, because the permission lives in Exchange, not in the token.
  - If the card **warns that Mail.Send is tenant-wide**, stop. The app could send as any mailbox. Ask IT to remove the Entra grant, then run the check again.
- **"Not ready" / HTTP 400 or 401:** a wrong tenant, client ID or secret. Re-enter the values, redeploy, and run the check again.

## 4. Internal test send (the real path, to yourself only)

The synthetic Salesforce opportunity "IDS SYNTHETIC WRITE TEST — 2026-11-04 — NOT A REAL DEAL" has **Josh Young** as its primary contact. A campaign with only that opportunity sends exactly one invitation, to Josh.

1. In Vercel, set `EMAIL_PROVIDER=graph` (Production) and redeploy. **From now on, every launch sends real email.** No one else should launch a campaign until step 6.
2. Dashboard: refresh from Salesforce, filter for "SYNTHETIC", and select **only** that opportunity. Review the recipients: Josh Young is the only one.
3. Confirm and launch.
4. Expected:
   - the campaign page shows the invitation as **Sent**;
   - the email arrives in Josh's inbox from the sending mailbox;
   - a copy is in that mailbox's **Sent Items** (Josh has access);
   - the message headers show `spf=pass` and `dkim=pass` (Outlook: open the message → File → Properties, or View message details);
   - note how long the launch took: this is the real per-email time for `docs/runbooks/capacity.md`.
5. Open the link, complete the check-in without changing the stage (so nothing is written to Salesforce), and confirm that the campaign completes.

**If it fails:**

| What you see | Meaning | Do |
|---|---|---|
| **Failed**, "admin consent" or "scoping" (HTTP 403) | The permission is missing or not yet active | Wait up to 2 h for Exchange's cache, then ask IT to re-run `Test-ServicePrincipalAuthorization`. Use **Re-send invitation** on the campaign page. |
| **Failed**, mailbox (HTTP 404) | `GRAPH_SENDER_MAILBOX` is wrong | Fix the value, redeploy, re-send. |
| **Failed**, secret (HTTP 401) | A wrong or expired secret | Fix the value, redeploy, re-send. |
| **Send outcome unknown** | Microsoft may have accepted it | Check Sent Items **before** anything else. Then, on the campaign page, record what you found ("It was sent" or "It was not sent"). |
| Throttled (HTTP 429) | Microsoft is limiting the rate | Nothing was sent. Re-send later. Note it for the capacity check. |

## 5. Roll back at any time

Set `EMAIL_PROVIDER=mock` and redeploy Production. Email goes back to simulated immediately, and nothing else changes. `GRAPH_SENDER_MAILBOX` can stay.

## 6. After a passing test

- Record the result in the vault: a comms report and the changelog.
- Decide: either keep `EMAIL_PROVIDER=graph` for the customer pilot, or go back to `mock` until the pilot day.
- Customer pilot: choose a small first set, launch, and watch the campaign page (opens, completions, Salesforce approvals).

## Replies and bounces

The sending mailbox is only for the app, and no one needs to read it (Josh, 30 Nov). Check-in answers come through the form and are recorded in the app. The mailbox's inbox collects automatic replies (out of office), the rare customer who replies by email, and **bounces**.

The app never sees a bounce. Graph has no delivery tracking, so an email to a wrong address still shows as **Sent**, and in the app it looks the same as a contact who didn't respond. When a contact never answers, search it (Josh has access) for that address before chasing them.

## Owners to settle before the customer pilot

- Client secret expiry and rotation: who, and the expiry date in a calendar. Sign-in and email share one secret, read from `AUTH_MICROSOFT_ENTRA_ID_SECRET`, so a rotation updates that one value; redeploy, then test sign-in and run the readiness check. (If a `GRAPH_CLIENT_SECRET` was ever set, it overrides the sign-in value: update or delete it in the same redeploy.)
- Mailbox access: settled (30 Nov). IT gave **Josh only** access to the shared mailbox; keep it that way. Sent Items holds the full message, including each recipient's live check-in link, so anyone who can open the mailbox could open a customer's check-in. Josh can look up bounces himself (above). This replaces the 19 Nov plan to send from hello@idsculpture.com.

References: [RBAC for Applications](https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac) · `docs/live-integration-commissioning.md` (Graph outcomes)
