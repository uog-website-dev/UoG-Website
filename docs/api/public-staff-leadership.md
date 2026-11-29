# Public Staff leadership listings

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/v1/site-context/leadership/` | Current public leadership for the Host Site. `Cache-Control: private, no-store`. |

Optional query parameter:

- `organization` — Organization id **within** Host Site scope. Out-of-scope ids return an empty list (they do not widen scope).

## Eligibility

Each result requires all of:

1. Staff Directory module active for the Host Site
2. Assignment `is_public` and currently effective (date window)
3. Published canonical Staff profile that is publicly eligible for the Site (active public affiliation in Site scope)
4. Assignment Organization inside trusted Site Organization scope

Expired and private assignments are omitted. Cards include photo (when publicly visible), role title, organization, and `staff_profile.profile_path` for the canonical public profile.

## Public UI

The public web app renders `/leadership` with Site Appearance branding. Organization-filtered views use `?organization={id}`.
