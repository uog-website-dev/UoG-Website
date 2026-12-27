# UoGPay

UoGPay is the University of Gondar's online payment portal. It is a site module (`PAYMENTS`), like Events and Who's Who. A site shows it at `/uogpay` once the module is turned on. Old `/pay` links (including QR codes on receipts printed before the move) redirect permanently to the same page under `/uogpay`.

## How a payment works

1. The customer picks a service, enters their full name and any reference the service asks for (for example an application ID), reviews the details and chooses a payment method.
2. The browser makes two random values: an idempotency key and a private access key. The server stores only a SHA-256 hash of the access key. If the same request is sent twice, the server returns the same payment and does not create a second one. A replay needs the same access key.
3. The customer pays through the method they chose:
   - **Online (Telebirr, Chapa, SantimPay or any other installed gateway):** the server creates the order with the gateway and sends the customer to the gateway's checkout page.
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
- the service, amount, payment method and date paid.

It never shows the phone number, email or reference.

## Safeguards

- **Duplicate payments:**
  - A reference that is already paid, or already in progress, for a service cannot start a new payment.
  - A provider transaction reference can be used for only one payment.
  - A late or repeated callback does not issue a second receipt.
  - If a second payment for the same reference still gets through, it is flagged as a duplicate in admin and in the reports.
- **Amount checks:** Settlement requires the matching merchant order, a nonempty provider transaction reference (up to 80 characters), an exact finite amount and matching currency. Missing, malformed or mismatched confirmation data leaves the order unsettled. Check REJECTED_RESULT and AMOUNT_MISMATCH in the transaction history and reconcile with the provider before taking action.
- **Customer access:** a payment is opened with the private access key, sent in the `X-UoGPay-Key` header. The key is kept in this browser and in the "private link" (`#k=…`), which the customer can copy. The link's fragment never reaches the server.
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

A platform administrator (the `platform.sites.manage_registry` permission) sets how UoGPay runs on every site in **Modules → UoGPay settings**. **A site cannot turn UoGPay on until these settings are saved.** The block applies to site-level enabling and to bulk operations, which report it as `payments_setup_required`.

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

A gateway sandbox can be used while the platform is live: a Chapa **test** key, or SantimPay's **Sandbox** environment. Those payments are marked as tests and receive a `TEST-` receipt. Switch to the live key or environment only after that check. The platform will not change a gateway's environment while one of its checkouts is still open. A Chapa key whose prefix (`CHAPA_TEST_`, `CHAPA_LIVE_`) contradicts the chosen environment is refused, and a test-prefixed key always marks payments as tests.

Settings are stored in `PayPlatformConfig`:

- Telebirr and Chapa use dedicated columns. Every other gateway is stored in `gateway_settings` (`{CODE: {field: value}}`), described by the adapter's `settings_fields`, and the screen renders its form from that description.
- The Telebirr app secret and private key, the Chapa private key and webhook secret, and every secret gateway field are encrypted at rest (Fernet, keyed from `SECRET_KEY`) and never returned by any API. The screen only shows whether each is set, and leaving a field blank keeps the saved value.
- Every change is audited as `UOGPAY_PLATFORM_SETTINGS_UPDATED`, with secrets recorded only as a short fingerprint.
- **Test connection** checks the saved live credentials of every complete gateway and creates no payment.

Until settings are saved, complete `UOGPAY_TELEBIRR_*` environment variables (below) still count as a live configuration, so existing deployments keep working. Once settings are saved, they take precedence over the environment.

API: `GET`/`PUT /api/v1/uogpay/platform-settings/`, `POST /api/v1/uogpay/platform-settings/test/`.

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

The adapter is in `backend/apps/cms/pay_gateways/telebirr.py`. Enter the credentials in **Modules → UoGPay settings** (preferred), or set them as backend environment variables. The environment variables apply only until platform settings are saved. Never commit their values.

| Setting (environment variable) | Value |
| --- | --- |
| `UOGPAY_TELEBIRR_BASE_URL` | Telebirr API gateway base URL, which must use https (sandbox first, then production) |
| `UOGPAY_TELEBIRR_WEB_CHECKOUT_URL` | Telebirr web checkout page URL |
| `UOGPAY_TELEBIRR_FABRIC_APP_ID` | Fabric App ID (sent as `X-APP-Key`) |
| `UOGPAY_TELEBIRR_APP_SECRET` | Fabric App secret |
| `UOGPAY_TELEBIRR_MERCHANT_APP_ID` | Merchant App ID |
| `UOGPAY_TELEBIRR_SHORT_CODE` | Merchant short code |
| `UOGPAY_TELEBIRR_PRIVATE_KEY` | The university's RSA private key, used to sign requests (PEM, escaped PEM or bare base64) |
| `UOGPAY_TELEBIRR_PUBLIC_KEY` | Telebirr's RSA public key, used to verify callbacks |
| `UOGPAY_TELEBIRR_SIGN_PADDING` | `PSS` (default) or `PKCS1` |
| `UOGPAY_PUBLIC_CALLBACK_ORIGIN` | Public https origin of the API. The notify URL is `<origin>/api/v1/uogpay/callbacks/telebirr/` |

Before going live:

1. **Merchant onboarding:** complete merchant onboarding with Ethio Telecom and get the sandbox credentials.
2. **Specification:** get Ethio Telecom's official integration specification. This adapter was written from public third-party integrations, because the official document is not public:
   - github.com/MelakuDemeke/telebirr-js
   - pkg.go.dev/github.com/Robotech-Org/GolangTelebirrIntegration
   - packagist bekambeyene/telebirr
   - github.com/tsenatz/TapBirr
3. **Sandbox check:** in the sandbox, confirm each of the following and correct the adapter if any of them differ:
   - the endpoint paths (`/payment/v1/token`, `/payment/v1/merchant/preOrder`, `/payment/v1/merchant/queryOrder`),
   - the field names,
   - the signing-string rules,
   - the padding,
   - the `trade_status` values.
4. **Callback reachability:** make sure the callback URL can be reached from Telebirr's network. If they require it, allow-list their source IPs.
5. **End-to-end test:** with a small real amount, confirm all of the following:
   - a completed payment produces a receipt,
   - a cancelled payment is shown as cancelled,
   - a repeated callback creates no second receipt.

## Going live with Chapa

Chapa is collected with hosted checkout on `https://api.chapa.global`. The dashboard page for B2B transfers sends money out and is not used for UoGPay.

1. In the Chapa dashboard, open **Settings → API Keys** and copy the private key. Start with the test key.
2. In **Modules → UoGPay settings**, choose **Live**, set **Chapa key environment** to **Test key**, and paste the private key and the webhook secret. Leave a field blank later to keep the saved value.
3. In the Chapa dashboard, add a payment webhook for `<public https origin>/api/v1/uogpay/callbacks/chapa/` and choose **Chapa Signature**. The settings screen shows this URL once the public callback origin is saved.
4. On the site, add a Chapa payment method and turn it on. The customer is sent to the `checkout_url` returned by `POST /v2/payments/hosted`.
5. UoGPay marks the order paid only after the webhook signature matches the raw body and `GET /v2/payments/{merchant_reference}/verify` returns `data.status` `SUCCESS` with the same amount, currency and merchant reference. The browser return does not mark the order paid.
6. After a test payment produces a TEST receipt, replace the key with the live private key and set the environment to **Live key**.

Amounts are sent to Chapa in cents. `250.00` ETB is `25000`. The merchant reference is the UoGPay order number, which is at most 20 characters.

Chapa refunds are available in the adapter (`ChapaGateway.refund`, `POST /v2/refunds`) but are not yet offered in the admin screens.

## Going live with SantimPay

The adapter is `backend/apps/cms/pay_gateways/santimpay.py`, written against SantimPay's gateway documentation (<https://santimpay.com/docs/gateway/>). Requests are authenticated with an ES256 (P-256) JWT signed by the merchant's private key; SantimPay keeps only the public key.

1. Generate a key pair: `openssl ecparam -name prime256v1 -genkey -noout -out santimpay.pem`, then `openssl ec -in santimpay.pem -pubout`. Register the public key with SantimPay and keep the private key out of git.
2. In **Modules → UoGPay settings**, choose **Live**. In the SantimPay section, choose **Sandbox**, then enter the merchant ID, the private key and SantimPay's **callback signing public key** (Developers → Callback signing key). Save the **public callback origin**: SantimPay only calls a public `https` notify URL.
3. On the site, add a SantimPay payment method and turn it on.
4. UoGPay marks an order paid only after a callback whose `Signed-Token` verifies with the callback key (ES256 only, `merId` must match), followed by `fetch-transaction-status` returning `COMPLETED` with the same amount, currency and order id. SantimPay does not retry callbacks, so the status page and the reconcile job keep querying.
5. After a sandbox payment produces a TEST receipt, switch the environment to **Live**.

The minimum amount is 5.00. SantimPay's refund endpoint is disabled, so refunds are not offered.

## Adding another gateway

Gateways are pluggable: one adapter module plus one entry in `UOGPAY_GATEWAYS` (`backend/config/settings.py`). See [HOW_TO_ADD_A_GATEWAY.md](HOW_TO_ADD_A_GATEWAY.md). Notifications for every gateway arrive at `/api/v1/uogpay/callbacks/<code in lower case>/`.

## CBE and other banks

CBE does not publish a merchant API, so CBE and other banks use the transfer flow: the customer transfers the money and finance verifies it. If CBE provides API documentation and credentials, add a gateway adapter for it as described in [HOW_TO_ADD_A_GATEWAY.md](HOW_TO_ADD_A_GATEWAY.md).
