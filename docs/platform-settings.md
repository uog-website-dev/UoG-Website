# Platform settings

A platform administrator opens **Settings** in the administration console. The same permission that manages the module registry (`platform.sites.manage_registry`) is required.

Saved secrets are encrypted and never shown again. Leave a secret field blank to keep the current value.

## Email

Platform mail can be sent through SMTP or through a Microsoft 365 mailbox.

SMTP needs the host, port, and sender address. STARTTLS on port 587 is the usual choice. Username and password are optional when the server does not require authentication.

Microsoft 365 mail needs the university tenant, an application ID, a client secret, and a sender mailbox. The application needs the **Mail.Send** application permission and admin consent. **Send test message** delivers a short message to the signed-in administrator.

Sign-in messages, including password reset, are sent through SMTP. Save the SMTP host and sender address before turning password reset on.

## Microsoft 365 sign-in

Turn on **Allow sign-in with University of Gondar Microsoft 365 accounts** only after the tenant, application ID, and client secret are saved.

In Microsoft Entra, register the redirect URI shown on the Microsoft 365 section:

`{public Keycloak address}/realms/uog/broker/microsoft/endpoint`

Use the university tenant ID or domain. The values `common`, `organizations`, and `consumers` are refused, so personal Microsoft accounts cannot use this sign-in.

Microsoft sign-in links an account that already exists on the platform. It does not create a new account. The allowed email domain records the university domain expected for those accounts. The tenant restriction is what keeps other Microsoft tenants out.

## Sign-in and security

Failed sign-in protection stays on. The administrator sets how many failed attempts are allowed (3 to 20) and how long the lockout lasts.

An unused sign-in session ends after the idle time, from 15 to 720 minutes.

**Require two-factor authentication** makes every person set up an authenticator app at the next sign-in. When it is off, two-factor authentication stays optional for accounts that already set it up.

These rules are applied to the identity service when the settings are saved. If that service cannot be updated, the save is refused.

## UoGPay

Payment mode, gateway credentials, and connected systems are under **Settings → UoGPay**. See [UoGPay](uogpay.md).

## API

`GET` and `PUT /api/v1/platform/settings/`, and `POST /api/v1/platform/settings/test/`.
