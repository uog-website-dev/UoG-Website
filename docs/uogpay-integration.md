# UoGPay integration guide

This guide is for the administrator of another University system that needs to start a UoGPay payment. Students can still pay directly on UoGPay. The other system starts the payment, sends the payer to UoGPay, and receives the result.

UoGPay owns the price. The other system sends the service, the payer, and a reference. It does not set the amount.

Replace `https://<uogpay-host>` with the address supplied by the University of Gondar.

## What to send UoGPay before registration

A platform administrator registers the system under **Settings → UoGPay → Connected systems**. Send these details first:

| Item | Required | Notes |
| --- | --- | --- |
| Application name | Yes | The name shown on the connected-system record |
| UoGPay site | Yes | The site whose services and prices will be charged |
| Services to charge | Yes | For example the application fee. UoGPay returns the current list after registration |
| Callback URL | Yes, to receive results automatically | Public `https` address. It must accept `POST`, return a 2xx status, and not redirect |
| Return URL | No | Where the payer can go after payment |
| Technical contact | Yes | The person who will store the credentials and implement the calls |

Do not send a price, a payment-gateway password, or a card or bank credential. UoGPay collects the payment.

## Choose the environment and permissions

Request a separate registration for each Site and environment. Provide the service slugs needed. The catalogue lists only permitted active services. A key cannot start payments in another environment. Coordinate sandbox testing with the operator of the test deployment.

API keys expire after 180 days. Arrange renewal with the platform administrator during the final 30 days. Rotation invalidates the previous key immediately. Keep callback signing secrets separate. A failed callback may be replayed by an administrator. Deduplicate by payment reference and status and reconcile against current status.

## What UoGPay returns once

After registration, UoGPay shows these values once:

- App code
- API key
- Callback secret
- Service list, create-payment, and payment-status addresses

Save credentials individually in a secure vault. Shared setup instructions omit both secrets. They are not shown again. The API key and callback secret must stay on the server. Do not put them in a browser, a mobile app, a log, or a support ticket.

If a value is lost, ask UoGPay to rotate it. A new API key stops the previous key at once. A new callback secret changes the signature used for later callbacks.

## Authentication

Send the API key on every integration request:

```http
Authorization: Bearer <API key>
```

`X-UoGPay-App-Key: <API key>` is also accepted. If both are sent, the dedicated header is used.

Integration requests are limited to 60 a minute for each API key. A missing, invalid, disabled, or rotated key returns `401`.

## Payment flow

1. List the services this key may charge.
2. Create a payment with the service, the payer’s full name, the application reference, and an idempotency key.
3. Send the payer to the returned `checkout_url`. Keep the full URL, including the `#k=` fragment.
4. The payer chooses a payment method on UoGPay and pays there.
5. UoGPay posts a signed result to the callback URL.
6. Confirm the result with the status API before releasing the service.

A browser return is navigation only. It does not prove payment.

## List services

```http
GET https://<uogpay-host>/api/v1/uogpay/integrations/services/
Authorization: Bearer <API key>
```

```json
{
  "results": [
    {
      "code": "APPFEE",
      "slug": "application-fee",
      "name": "Application Fee",
      "category": "Admissions",
      "amount": "250.00",
      "currency": "ETB",
      "reference_label": "Application ID",
      "reference_required": true
    }
  ]
}
```

Use `slug` or `code` as `service` when creating a payment. The shop order service is not offered to connected systems. Show the payer the amount returned here if the other system displays a fee. Do not send that amount back as the charge, unless it is sent only as a check. If `amount` is included and does not match the UoGPay price, the request is refused.

## Start a payment

```http
POST https://<uogpay-host>/api/v1/uogpay/integrations/payments/
Authorization: Bearer <API key>
Content-Type: application/json
```

```json
{
  "service": "application-fee",
  "customer_name": "Abebe Kebede",
  "customer_reference": "APP-2026-0142",
  "idempotency_key": "admissions-2026-0142"
}
```

| Field | Required | Rules |
| --- | --- | --- |
| `service` | Yes | Service slug or code from the service list |
| `customer_name` | Yes | Full name, at least two words |
| `customer_reference` | When the service requires it | Application or student reference, up to 80 characters |
| `idempotency_key` | Yes | 8 to 64 characters. Unique for this payment attempt |
| `customer_email` | No | Payer email |
| `customer_phone` | No | 9 to 16 characters, digits and spaces, optional leading `+` |
| `amount` | No | Omit it. UoGPay uses the service price |

A new payment returns `201`:

```json
{
  "merchant_reference": "UOG-EXAMPLE-REF",
  "status": "PENDING",
  "status_label": "Awaiting payment",
  "service": "application-fee",
  "service_code": "APPFEE",
  "service_name": "Application Fee",
  "amount": "250.00",
  "currency": "ETB",
  "customer_name": "Abebe Kebede",
  "customer_reference": "APP-2026-0142",
  "receipt_number": "",
  "paid_at": null,
  "expires_at": "2026-12-29T12:00:00+00:00",
  "is_test": false,
  "return_url": "https://admissions.example.edu/apply/return",
  "checkout_url": "https://<uogpay-host>/uogpay/payments/UOG-EXAMPLE-REF#k=<checkout-key>"
}
```

`merchant_reference` is assigned by UoGPay. Store it with the application. `amount` is the UoGPay service price.

### Retries

If the create call times out, retry with the same idempotency key and the same service, name, reference, email, and phone. A matching retry returns `200` and the same payment, including the checkout URL.

A reused key with different details returns `400`. Use a new idempotency key only when starting a different payment.

A reference that is already paid, or already in progress, for the same service cannot start another payment.

## Checkout

Redirect the payer to `checkout_url` unchanged. The `#k=` fragment is the payer’s checkout key. It is not the API key.

The payer chooses a payment method on UoGPay. After payment, UoGPay can offer a link back to the registered return URL.

## Check payment status

```http
GET https://<uogpay-host>/api/v1/uogpay/integrations/payments/<merchant_reference>/
Authorization: Bearer <API key>
```

The response uses the same fields as create, without `checkout_url`. A reference that belongs to another connected system returns `404`.

| Status | Meaning | Release the service? |
| --- | --- | --- |
| `PENDING` | Waiting for payment | No |
| `AWAITING_VERIFICATION` | A transfer was reported and is waiting for finance review | No |
| `PAID` | Payment confirmed | Yes, only when `is_test` is `false` for a live payment |
| `FAILED` | Payment failed | No |
| `EXPIRED` | Checkout expired | No |
| `CANCELLED` | Payment cancelled | No |

Match `merchant_reference`, `customer_reference`, `service`, `amount`, and `currency` with the record in the other system before fulfilling.

## Callback

When a payment becomes paid, awaiting verification, failed, expired, or cancelled, UoGPay sends:

```http
POST <callback URL>
Content-Type: application/json
X-UoGPay-App: <app code>
X-UoGPay-Timestamp: <unix timestamp>
X-UoGPay-Signature: sha256=<hex digest>
```

```json
{
  "event": "payment.paid",
  "app": "admissions",
  "merchant_reference": "UOG-EXAMPLE-REF",
  "status": "PAID",
  "service": "application-fee",
  "service_code": "APPFEE",
  "service_name": "Application Fee",
  "customer_reference": "APP-2026-0142",
  "amount": "250.00",
  "currency": "ETB",
  "receipt_number": "UOG-2026-000001",
  "paid_at": "2026-12-29T10:15:00+00:00",
  "is_test": false
}
```

Verify the signature against the raw request body, before parsing JSON:

1. Read `X-UoGPay-Timestamp` and the original body bytes.
2. Compute HMAC-SHA256 of `<timestamp>.<raw body>` with the callback secret.
3. Compare `sha256=` plus that hex digest with `X-UoGPay-Signature` in constant time.
4. Reject a missing, invalid, or stale timestamp.
5. Process a repeated delivery of the same result as the same event.
6. Return `2xx` only after the result is recorded.

Example verification:

```python
import hashlib
import hmac

def valid_callback(secret: str, timestamp: str, body: bytes, signature: str) -> bool:
    digest = hmac.new(secret.encode(), timestamp.encode() + b"." + body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(signature, f"sha256={digest}")
```

UoGPay retries a failed callback. The callback endpoint must be public HTTPS, must not redirect, and must not require a browser login. While the UoGPay server is in debug mode, `http://localhost` is also allowed.

A callback is a notice. Confirm the current status with the status API before fulfilling, and treat only `PAID` with `is_test=false` as a live completed payment.

## Errors

| Status | When |
| --- | --- |
| `400` | Invalid details, a price that does not match the service, a reused reference, or an idempotency key reused with different details |
| `401` | Missing, invalid, disabled, or rotated API key |
| `404` | Payment reference not found for this connected system |
| `429` | More than 60 integration requests in a minute for this API key |

## Integrating system checklist

- Store the API key and callback secret on the server.
- List services and use the slug or code returned by UoGPay.
- Create the payment without sending a price.
- Keep one idempotency key for each payment attempt and reuse it on retry.
- Redirect to the full `checkout_url`, including `#k=`.
- Verify every callback signature against the raw body.
- Check status, amount, currency, and reference before releasing the service.
- Fulfill a live payment only when status is `PAID` and `is_test` is `false`.
- Do not log the API key, callback secret, or checkout URL.
