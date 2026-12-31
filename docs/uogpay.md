# UoGPay

UoGPay is the University of Gondar's online payment portal. It is a site module (`PAYMENTS`), like Events and Who's Who. A site shows it at `/uogpay` once the module is turned on. Old `/pay` links (including QR codes on receipts printed before the move) redirect permanently to the same page under `/uogpay`.

## How a payment works

1. The customer picks a service, enters their full name and any reference the service asks for (for example an application ID), reviews the details and chooses a payment method.
2. The browser makes two random values: an idempotency key and a private access key. The server stores only a SHA-256 hash of the access key. If the same request is sent twice, the server returns the same payment and does not create a second one. A replay needs the same access key, service, method and normalized customer details.
3. The customer pays through the method they chose:
   - **Online (Telebirr, Chapa, SantimPay or any other installed gateway):** The payment method screen shows the amount and payer details together. One payment action opens the gateway directly. Connected apps use the selected method immediately. Resume reopens an existing checkout only on explicit request. Viewing status, returning from the provider or refreshing never starts a payment. If a provider request times out before a link is returned, the page displays a confirmation notice instead and prevents a second attempt. After payment, the gateway returns the customer to `/uogpay/payments/<order>#r=<signed return grant>`. That page confirms the payment with the provider and, once it is paid, shows the receipt with the site logo, site name, receipt number and QR code. The signed grant allows read-only status and receipt access until 15 minutes after payment or checkout expiry, whichever comes first. The browser removes the fragment and keeps the grant in session storage. Older query-string links are retired. The grant cannot start, cancel or change a payment. Use the originating browser with its original payment key to recover the payment. The private access key stays in the browser.
   - **Transfer (CBE, other bank):** the customer pays the account shown on screen, then types in the provider's transaction reference. The payment moves to *Awaiting verification*.
4. A payment becomes **Paid** only through one of these paths:
   - A gateway notification that passes the gateway's authentication (signature or signed token), followed by a server-side query of the order that confirms it is completed and that the amount and currency match.
   - The reconciliation job or an admin "Re-check", which runs the same server-side query.
   - A finance officer checking the transfer on the bank statement and choosing **Verify**. This is audited.

   The browser coming back from the provider never changes the status.
5. When the payment is marked Paid, the server issues a receipt number (`UOG-<year>-<000001>`) from a locked counter, plus a random verification token. The customer can print the receipt, save it as a PDF or download it as an image.

The statuses are Pending, Awaiting verification, Paid, Failed, Expired and Cancelled. An online checkout expires after `UOGPAY_CHECKOUT_TTL_MINUTES` (120 by default), and only after the provider has been asked and still reports the order unpaid. If that query fails, the order stays pending so a later confirmation can still issue the receipt. A bank transfer stays open until the customer reports the reference, cancels, or the finance office closes it.

Once online checkout has been opened, the customer cannot cancel that order. Finance verifies bank transfers only. An online payment is confirmed by the provider query, including a re-check after the order has expired or been cancelled. The platform refuses a mode change while an online checkout is still open.

## Receipt verification

The QR code on each receipt links to `/uogpay/verify/<token>`. The token is random, holds no personal data, and cannot be guessed from the receipt number.

Each receipt also prints a 12-character verification code, such as `7KQ4-M2XR-9PDA`, for people who would rather type than scan:

- The code uses Crockford base32 (60 random bits), and the public lookup is throttled, so codes cannot be guessed.
- Case, spaces and dashes don't matter, and O, I and L are read as 0, 1 and 1.
- Receipts issued before this feature got codes in migration `cms.0121`.

On `/uogpay/verify` a visitor can type the code or paste the link. Where the browser supports `BarcodeDetector` (Chrome and Edge on Android, for example), they can also scan the QR code with the device camera. Other browsers tell the visitor to use the phone's camera app, which opens the verification link directly.

A successful check, by token or by code, shows:

- whether the receipt is genuine,
- the receipt number and status,
- the payer's name, masked (for example "Abebe K."),
- the service category, service name, amount, payment method and date paid.

It never shows the phone number, email or reference.

## Safeguards

- **Duplicate payments:**
  - A reference that is already paid, or already in progress, for a service cannot start a new payment.
  - A provider transaction reference can be used for only one payment.
  - A late or repeated callback does not issue a second receipt.
  - If a second payment for the same reference still gets through, it is flagged as a duplicate in admin and in the reports.
- **Amount checks:** Settlement requires the matching merchant order, a nonempty provider transaction reference (up to 80 characters), an exact finite amount and matching currency. Missing, malformed or mismatched confirmation data leaves the order unsettled. Check REJECTED_RESULT and AMOUNT_MISMATCH in the transaction history and reconcile with the provider before taking action.
- **Customer access:** a payment is opened with the private access key, sent in the `X-UoGPay-Key` header. The key is kept in this browser and in the "private link" (`#k=…`), which the customer can copy. The link's fragment never reaches the server. A gateway return may also open the status and receipt with the return token in `X-UoGPay-Return`.
- **Rate limits:** checkout is limited to 12 requests a minute and lookups to 60 a minute, counted per site and per visitor address. Behind nginx the visitor address is taken from `X-Real-IP`.
- **Audit trail:**
  - Changes to the catalogue, verify, reject, notes and CSV exports are written to the platform audit log (`UOGPAY_*` actions).
  - Each payment also keeps its own history of events, which cannot be edited.
- **CSV export:** values that start with `=`, `+`, `-` or `@` are neutralised so a spreadsheet does not run them as formulas.

## Roles

| Role | Can do |
| --- | --- |
| UoGPay Finance Officer (`payments-officer`) | View payments and reports; verify, reject or re-check payments; add notes |
| UoGPay Administrator (`payments-administrator`) | All of the above, plus manage categories, services and payment methods |
| Site administrator (`sites.update`) | Everything |

Both roles are site-scoped. Assign them under **Access control**.

## Platform settings (do this first)

A platform administrator (the `platform.sites.manage_registry` permission) sets how UoGPay runs on every site in **Settings → UoGPay**. **A site cannot turn UoGPay on until these settings are saved.** The block applies to site-level enabling and to bulk operations, which report it as `payments_setup_required`.

| Mode | What it does |
| --- | --- |
| **Live** | Real online payments. At least one gateway must be complete: Telebirr needs all eight fields (https URLs, and keys that parse as RSA), Chapa needs a private key and a webhook secret, SantimPay needs a merchant ID, an ES256 private key and SantimPay's callback public key. A half-entered gateway is refused. |
| **Test mode** | Online checkout is simulated, so a site can be tried end to end. |
| **Bank transfers only** | Online checkout is switched off, and sites take bank transfers that finance checks. |

In test mode:

- The checkout opens a test page at `/uogpay/test-checkout/<order>`, where the tester chooses success, failure or cancel.
- Every test payment is stored with `is_test`, and its receipt number is `TEST-<order>`. Test payments never use the official receipt sequence.
- Receipts carry a red "TEST RECEIPT · NOT A REAL PAYMENT" band and watermark, and verification reports "Test receipt: not a real payment".
- Test payments are left out of reports and marked in the CSV export.
- Real gateway notifications are refused (HTTP 503, so the gateway may retry once the platform is live again).

A simulated checkout is used only for orders created in test mode, and a real gateway only settles orders created for its current environment (`PaymentGateway.settles`): a test order never reaches a live adapter. The platform will not change mode while an online checkout is still open. Test mode marks bank transfers as tests as well, so they do not receive an official receipt or enter the paid totals.

A gateway sandbox can be used while the platform is live: a Chapa **test** key, SantimPay's **Sandbox** environment, or Telebirr's sandbox API host `developerportal.ethiotelebirr.et`. Those payments are marked as tests and receive a `TEST-` receipt. Switch to the live key or environment only after that check. The platform will not change a gateway's environment while one of its checkouts is still open. A Chapa key whose prefix (`CHAPA_TEST_`, `CHAPA_LIVE_`) contradicts the chosen environment is refused, and a test-prefixed key always marks payments as tests.

Settings are stored in `PayPlatformConfig`:

- Telebirr and Chapa use dedicated columns. Every other gateway is stored in `gateway_settings` (`{CODE: {field: value}}`), described by the adapter's `settings_fields`, and the screen renders its form from that description.
- The Telebirr app secret and private key, the Chapa private key and webhook secret, and every secret gateway field are encrypted at rest (Fernet, keyed from `SECRET_KEY`) and never returned by any API. The screen only shows whether each is set, and leaving a field blank keeps the saved value.
- Every change is audited as `UOGPAY_PLATFORM_SETTINGS_UPDATED`, with secrets recorded only as a short fingerprint.
- **Test connection** checks the saved live credentials of every complete gateway and creates no payment.

Until settings are saved, complete `UOGPAY_TELEBIRR_*` environment variables (below) still count as a live configuration, so existing deployments keep working. Once settings are saved, they take precedence over the environment.

API: `GET`/`PUT /api/v1/uogpay/platform-settings/`, `POST /api/v1/uogpay/platform-settings/test/`.

## Connected systems

The shareable guide for the other system’s administrator is [UoGPay integration guide](uogpay-integration.md).

Students can pay on UoGPay directly, or another system such as the student information system can start the payment. A platform administrator adds that system under **Settings → UoGPay → Connected systems**.

Creating a connected system shows these values once:

- App code
- API key
- Callback secret
- The service list, create-payment and payment-status addresses

Use **Copy integration details** or **Share** for setup instructions. Deliver the API key and callback secret separately through a secure vault using the individual copy controls. Before registering the system, collect the application name, the UoGPay site, a public HTTPS callback URL, an optional return URL, and a technical contact. The other system does not supply the price. The API key is stored only as a hash. The callback secret is encrypted. Neither value is shown again. **Edit** updates the name, callback URL and return URL. Each registration belongs to one Site permanently. Register a separate key for each system and environment. **Rotate API key** issues a new key and stops the old one. **Rotate callback secret** changes only the signing secret. Coordinate replacement with the receiving team before confirming either rotation. **Delete** removes a system that has no payments. A system with payments on record can be disabled, not deleted.

The other system then:

1. Calls `GET /api/v1/uogpay/integrations/services/` with `Authorization: Bearer <api key>`.
2. Calls `POST /api/v1/uogpay/integrations/payments/` with the service slug or code, the student's full name, the application reference, and an idempotency key. The price comes from the UoGPay service. A different amount is refused.
3. Sends the student to the returned `checkout_url`. The student chooses a payment method on UoGPay and pays there.
4. Receives a signed `POST` on the callback URL when the payment is paid, waiting for verification, failed, expired or cancelled. Verify `X-UoGPay-Signature` as `sha256=` plus the HMAC-SHA256 of `<timestamp>.<raw body>` using the callback secret and the `X-UoGPay-Timestamp` header. Accept a repeated delivery of the same result.
5. May also call `GET /api/v1/uogpay/integrations/payments/<merchant_reference>/` for the current status.

The callback URL and the return URL must be public `https` addresses. While the server is in debug mode, `http://localhost` is also allowed. The shop order service is not offered to connected systems. After payment, UoGPay offers the student a link back to the return URL.

### Access, renewal and monitoring

Under **Settings ? UoGPay ? Connected systems**, select a Site, environment and one or more services. Only enable **All eligible services** if the system also needs services added in the future. The same restriction applies to catalogue reads and new payment requests. Removing all selections during editing blocks new charges. Existing transaction status and callback delivery remain available for reconciliation.

Create separate registrations for sandbox and production. Each gets its own key, callback secret, permissions and history. The platform still runs one mode at a time. Sandbox creation requires Test mode. Production creation requires Live or Bank transfers only. A pending transaction retains its test flag through method selection. Never switch the shared production platform to Test for another team's integration test. Use a separate test deployment for simultaneous testing.

Migration 0133 preserves the existing catalogue grant, assigns existing registrations to sandbox when the stored mode is MOCK and to production otherwise, and starts a 180-day expiry period. Review those grants before release. Rolling back to 0132 drops expiry, scope and environment restrictions, so suspend integrations before rollback and restore their policies before reopening access.

Keys expire 180 days after creation or API key rotation. The connected systems screen displays a renewal warning during the last 30 days. Use **Rotate API key** and replace the server-side credential immediately. Rotating a callback secret does not extend API access. Expiry stops new API requests while pending result notifications continue.

Each system card counts payments created in the past 30 days by current status, including the number whose latest callback was delivered. Unresolved callback failures cover all dates. **Callback history** shows ten transactions at a time with their delivery timelines. Refresh to see worker updates. A manual retry queues the latest payment status only for an enabled integration with a failed callback. A two-minute cooldown applies per transaction. It starts a new delivery cycle with up to eight attempts. The worker claims each delivery before sending. The scheduler recovers abandoned claims after two minutes. The receiving system must deduplicate repeat deliveries.

### Server integration checklist

Apply CMS migrations through `0133_uogpay_integration_policy` and deploy Django, Celery worker, scheduler and both web apps together. Use an active Site with a primary domain, UoGPay enabled and at least one configured payment method. Each key can charge only the public services granted to its registration. The shop order service is excluded. Integration requests are limited to 60 a minute for each API key. Disable the system to suspend API access and callback delivery. Check outstanding payments by status after re-enabling.

Keep both credentials in your server secret store. Never log the Authorization header, callback secret or checkout URL. Dismiss the one-time credentials after storing them. Reopen **Integration instructions** on the system card for the endpoint paths.

Example request body for `POST /api/v1/uogpay/integrations/payments/`

```json
{
  "service": "application-fee",
  "customer_name": "Example Student",
  "customer_reference": "APP-2026-0142",
  "idempotency_key": "admissions-2026-0142"
}
```

A new request returns 201. Retry an uncertain outcome with the same 8 to 64 character key and identical payer and service details to receive 200 and the same checkout. A conflicting reuse returns 400. Invalid or revoked keys return 401. Status requests for another system's transaction return 404. Preserve the full checkout URL including its fragment when redirecting.

Use a public HTTPS callback endpoint with no redirects. Local HTTP is limited to localhost in debug mode. Verify `X-UoGPay-Signature` against `sha256=` followed by the hex HMAC-SHA256 of the timestamp header, a literal dot and the original raw request bytes, using the callback secret. Compare in constant time, reject stale timestamps and process repeated notifications idempotently. Return 2xx after recording a result. Treat a browser return as navigation only. Match reference, service, amount and currency against your records and verify current status before fulfilling. Only `PAID` with `is_test=false` counts for live fulfillment.

## Turning UoGPay on for a site

1. Make sure the platform settings above are saved, then enable the **UoGPay** module for the site on the platform admin's module page.
2. In site admin, go to **UoGPay → Categories** and add categories, then go to **Services** and add services with their prices, requirements and instructions.
3. Go to **UoGPay → Payment methods** and set up the methods:
   - A transfer method needs the account name, the account number and instructions before it can be activated.
   - Telebirr or Chapa can be activated only once that provider's settings are complete. The admin page lists any settings that are missing.
4. Reconciliation runs every 5 minutes from Celery beat (`cms.uogpay_reconcile`). The same work can be run by hand:

   ```sh
   python manage.py uogpay_reconcile
   ```

   This re-queries pending online orders and expires an overdue checkout only after the provider still reports it unpaid. Report dates and CSV times use East Africa Time.

## Going live with Telebirr

The adapter is in `backend/apps/cms/pay_gateways/telebirr.py`. Enter the credentials in **Settings → UoGPay** (preferred), or set them as backend environment variables. The environment variables apply only until platform settings are saved. Never commit their values.

| Setting (environment variable) | Value |
| --- | --- |
| `UOGPAY_TELEBIRR_BASE_URL` | Telebirr API gateway base URL, which must use https. Sandbox: `https://developerportal.ethiotelebirr.et:38443/apiaccess/payment/gateway`. Production: `https://superapp.ethiomobilemoney.et:38443/apiaccess/payment/gateway` |
| `UOGPAY_TELEBIRR_WEB_CHECKOUT_URL` | Telebirr web checkout page URL. Sandbox: `https://developerportal.ethiotelebirr.et:38443/payment/web/paygate`. Production: `https://superapp.ethiomobilemoney.et:38443/payment/web/paygate` |
| `UOGPAY_TELEBIRR_FABRIC_APP_ID` | Fabric App ID (sent as `X-APP-Key`) |
| `UOGPAY_TELEBIRR_APP_SECRET` | Fabric App secret |
| `UOGPAY_TELEBIRR_MERCHANT_APP_ID` | Merchant App ID |
| `UOGPAY_TELEBIRR_SHORT_CODE` | Merchant short code |
| `UOGPAY_TELEBIRR_PRIVATE_KEY` | The university's RSA private key, used to sign requests (PEM, escaped PEM or bare base64) |
| `UOGPAY_TELEBIRR_PUBLIC_KEY` | Telebirr's RSA public key, used to verify callbacks |
| `UOGPAY_TELEBIRR_SIGN_PADDING` | `PSS` (default) or `PKCS1` |
| `UOGPAY_PUBLIC_CALLBACK_ORIGIN` | Public https origin of the API. The notify URL is `<origin>/api/v1/uogpay/callbacks/telebirr/` |
| `UOGPAY_PUBLIC_RETURN_ORIGIN` | Public https origin of the customer site, used when the checkout request itself is only http. Chapa sends the payer back only to an https receipt URL. |

Before going live:

1. **Merchant onboarding:** complete merchant onboarding with Ethio Telecom and get the sandbox credentials.
2. **Specification:** Ethio Telecom publishes the H5 C2B web checkout guide at `https://developer.ethiotelecom.et/docs/`. The adapter follows that guide: token, preOrder, signed checkout URL, queryOrder, and a signed notify. Request signing uses RSA-PSS, which the official guide calls `SHA256withRSAandMGF1`.
3. **Sandbox check:** sandbox credentials and Telebirr's public key come from the developer portal after login. The public key is required because sandbox preOrder and query replies are signed. Confirm each of the following and correct the adapter if any of them differ:
   - the endpoint paths (`/payment/v1/token`, `/payment/v1/merchant/preOrder`, `/payment/v1/merchant/queryOrder`),
   - the field names,
   - the signing-string rules,
   - the padding,
   - the `trade_status` values (`WAIT_PAY`, `PAYING`, `PAY_SUCCESS`, `PAY_FAILED`, `ORDER_CLOSED`).
4. **Callback reachability:** make sure the callback URL can be reached from Telebirr's network. If they require it, allow-list their source IPs.
5. **End-to-end test:** with a small real amount, confirm all of the following:
   - a completed payment produces a receipt,
   - a cancelled payment is shown as cancelled,
   - a repeated callback creates no second receipt.

## Going live with Chapa

Chapa is collected with hosted checkout on `https://api.chapa.global`. The dashboard page for B2B transfers sends money out and is not used for UoGPay.

1. In the Chapa dashboard, open **Settings → API Keys** and copy the private key. Start with the test key.
2. In **Settings → UoGPay**, choose **Live**, set **Chapa key environment** to **Test key**, and paste the private key and the webhook secret. Leave a field blank later to keep the saved value.
3. In the Chapa dashboard, add a payment webhook for `<public https origin>/api/v1/uogpay/callbacks/chapa/` and choose **Chapa Signature**. The settings screen shows this URL once the public callback origin is saved.
4. On the site, add a Chapa payment method and turn it on. The customer is sent to the `checkout_url` returned by `POST /v2/payments/hosted`. Chapa accepts only an https `return_url`, so a local http site needs `UOGPAY_PUBLIC_RETURN_ORIGIN` set to the public https address of that site. After the Chapa receipt, the customer returns to the UoGPay receipt page.
5. UoGPay marks the order paid only after the webhook signature matches the raw body and `GET /v2/payments/{merchant_reference}/verify` returns `data.status` `SUCCESS` with the same currency and merchant reference. The verified amount must equal the order. When Chapa reports the customer service fee separately and `amount` is the order plus that fee, UoGPay settles the order amount. The browser return does not mark the order paid.
6. After a test payment produces a TEST receipt, replace the key with the live private key and set the environment to **Live key**.

Amounts are sent to Chapa in cents. `250.00` ETB is `25000`. The merchant reference is the UoGPay order number, which is at most 20 characters. The service name is sent as the checkout description and stored as the payment reason. Chapa's hosted checkout shows that service name. The university receipt is the UoGPay receipt, which prints the service category and service name.

Chapa refunds are available in the adapter (`ChapaGateway.refund`, `POST /v2/refunds`) but are not yet offered in the admin screens.

## Going live with SantimPay

The adapter is `backend/apps/cms/pay_gateways/santimpay.py`, written against SantimPay's gateway documentation (<https://santimpay.com/docs/gateway/>). Requests are authenticated with an ES256 (P-256) JWT signed by the merchant's private key; SantimPay keeps only the public key.

1. Generate a key pair: `openssl ecparam -name prime256v1 -genkey -noout -out santimpay.pem`, then `openssl ec -in santimpay.pem -pubout`. Register the public key with SantimPay and keep the private key out of git.
2. In **Settings → UoGPay**, choose **Live**. In the SantimPay section, choose **Sandbox**, then enter the merchant ID, the private key and SantimPay's **callback signing public key** (Developers → Callback signing key). Save the **public callback origin**: SantimPay only calls a public `https` notify URL.
3. On the site, add a SantimPay payment method and turn it on.
4. UoGPay marks an order paid only after a callback whose `Signed-Token` verifies with the callback key (ES256 only, `merId` must match), followed by `fetch-transaction-status` returning `COMPLETED` with the same currency and order id. The verified amount must equal the order. When SantimPay reports the merchant commission separately and `totalAmount` equals the order while `amount` is the order minus that commission, UoGPay settles the order amount. SantimPay does not retry callbacks, so the status page and the reconcile job keep querying.
5. After a sandbox payment produces a TEST receipt, switch the environment to **Live**.

The minimum amount is 5.00. SantimPay's refund endpoint is disabled, so refunds are not offered.

## Adding another gateway

Gateways are pluggable: one adapter module plus one entry in `UOGPAY_GATEWAYS` (`backend/config/settings.py`). See [HOW_TO_ADD_A_GATEWAY.md](HOW_TO_ADD_A_GATEWAY.md). Notifications for every gateway arrive at `/api/v1/uogpay/callbacks/<code in lower case>/`.

## CBE and other banks

CBE does not publish a merchant API, so CBE and other banks use the transfer flow: the customer transfers the money and finance verifies it. If CBE provides API documentation and credentials, add a gateway adapter for it as described in [HOW_TO_ADD_A_GATEWAY.md](HOW_TO_ADD_A_GATEWAY.md).

## Checkout integrity and deployment

Deploy the payment code together with the Site payment module migration, CMS model imports, Site administration and public API routes, gateway settings, callback URLs, Celery task and beat schedule. Include the preceding CMS and Sites migrations through CMS 0126. Rebuild the backend and workers with the pinned Segno dependency and the public Telebirr sandbox intermediate certificate. Reload Nginx after validating its configuration. The main access log omits query strings and referrers. Check the migration graph in a clean checkout before deployment.

1. Pause new checkouts and drain running payment jobs. Back up the database using the normal infrastructure procedure.
2. Run `python manage.py migrate --plan` and `python manage.py migrate` with the migration role. CMS 0125 adds method snapshots, an initiation timestamp and an indexed reconciliation schedule. Allow for the existing transaction backfill and index build.
3. Restart Django and the Celery worker and scheduler together. Verify the public catalogue, staff settings, callback routing and a sandbox checkout through receipt verification. Check `python manage.py uogpay_reconcile` and the next scheduled run.
4. Rehearse rollback only on a disposable database. Reversing to CMS 0124 drops snapshot and scheduling fields. Prefer a forward fix after new orders exist. Never restore a payment database without reconciling intervening provider activity.

New orders freeze the payment method label, flow, description, account and instructions. Existing orders use method details available at migration time. Historical edits cannot be reconstructed from the live method. Finance should review outstanding orders for methods whose banking instructions changed before migration.

A checkout start claims the order for two minutes before gateway I/O. Overlapping starts are refused. After an ambiguous failure, further starts and cancellation are blocked. The reconciliation job queries the provider after two minutes even without a checkout URL. Escalate persistent unknown results to finance for provider verification. The original merchant reference is reused. Check gateway-specific duplicate handling during sandbox acceptance.

Every five minutes the worker selects due, pending online orders with a checkout URL, an uncertain start or an elapsed payment window. Each claimed order moves to the back of the queue before network I/O. Offline transfers stay in the finance workflow. An incomplete or mismatched confirmation cannot issue a receipt or establish that an opened order is unpaid. Investigate repeated errors, reference mismatches and overdue pending orders with the provider.
