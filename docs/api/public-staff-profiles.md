# Public Staff Directory

Host-resolved public Staff endpoints:

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/v1/site-context/staff/` | Published profiles for the Host Site. `Cache-Control: private, no-store`. |
| GET | `/api/v1/site-context/staff/{slug}/` | Published profile detail. Hidden contacts are omitted from JSON. |
| GET | `/api/v1/site-context/media/{asset_id}/` | Serves approved Staff photographs (same-Site or eligible cross-Site display). |

## Privacy

`contact_visibility` flags control which photo/contact fields appear on public payloads. Private values are **absent** from the response body (not returned as `null`). Public search does not index Staff contact fields. Public staff responses are never shared-cacheable.

## Photographs

Photos must be READY images from the stewarding Site's Media Library. Clearing `photo_asset` on the profile does not delete the MediaAsset. When `photo` visibility is false or no photo is set, public UIs render a fallback avatar.
