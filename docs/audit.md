# Audit history

Open **Audit** in the platform workspace for a university-wide review, or open **Audit** in a Site workspace to review one Site. The Site module controls the Site view. Turning it off leaves the underlying recording and platform oversight in place.

## Investigating a change

1. Select **Changes** to find record updates or **Access** to examine permission decisions and role changes.
2. Search by action, actor ID or record identifier. Search covers metadata only. Open **Filters** for exact action, actor, request ID, dates, or the access outcome. Dates include the entire selected day in UTC. The detail dialog displays timestamps in the browser's local time zone.
3. Open **View** to inspect before and after values or the access decision. **Trace this request** filters by request UUID. Switch tabs to correlate changes with access decisions. Some background jobs and older records have no request ID.
4. Use **Clear filters** to start a new investigation. **Refresh** reloads the current query.

The actor performed the action. The subject is the account affected by an access decision. A platform administrator acting on a Site can appear in the Site's permission history. A person's membership of several Sites never grants an administrator access to their activity on another Site.

## Permissions and evidence

Both platform and Site endpoints require `audit.logs.view` in the corresponding scope. CSV also requires `audit.logs.export`. Site endpoints require the AUDIT module. The platform scope includes events without Site attribution. The legacy authorization history endpoint also filters by the recorded target Site for scoped users.

Exports use the active tab and applied filters across all pages. Narrow results to 5,000 rows or fewer. Larger exports are refused to prevent incomplete evidence. CSV includes identifiers, timestamps, request IDs and event seals. It omits raw snapshots, IP addresses and access details. Spreadsheet formula prefixes are escaped. Each generated export records its actor, scope, category, filter names and row count. Store downloaded files in an approved restricted location.

Use metadata allowlists when adding events. The database redacts recognized sensitive keys recursively before sealing. Read-time masking also covers older records without modifying the underlying evidence. Free text can still contain personal information. Never submit raw request bodies, secrets or payment links to the writer.

## Integrity checks

Platform reviewers can run **Verify integrity** on demand. The two checks scan the complete stored change and access histories in ID order. The short seal shown in a row identifies it and does not establish integrity on its own. Verification covers the stored sequence at check time. It cannot establish that every business action was recorded, detect all removed trailing entries or replace independently protected backups.

If verification fails, preserve the original database and request identifiers, record the first affected ID and notify the security and database teams. Do not reseal or edit evidence to clear a warning. A failed verification request means the result is unknown. Coordinate retention, independently stored checkpoints, backup testing and incident procedures with the responsible teams.

## API and operations

Use `/api/v1/audit/` or `/api/v1/sites/{site_pk}/audit/` with `events/`, `access/` or `export/`. Platform routes also include `events/{event_id}/` and `integrity/`. Lists default to 25 records per page with a maximum of 100. Both lists support `q`, `from`, `to`, `actor`, `request_id` and `action`. Change history adds `module` and `entity_type`. Access history adds `outcome` with ALLOW, DENY or CHANGE. Export accepts the same filters with `kind=changes` or `kind=access`.

Apply migrations using the migration role, including audit 0004, authorization 0004 and sites 0047. The history protection migration adds insert ordering, access detail sanitization and a truncate guard. It leaves existing events unchanged. Reversing it restores the prior sanitizer and removes those additional safeguards. Restrict writes during maintenance and verify both histories afterward.

## Scheduled monitoring

Run one Celery Beat scheduler and a worker sharing the application's database and Redis cache. In platform Audit, select **Verify integrity** to see the latest scheduled results alongside the live check. Status expires after seven days. Investigate missing results or access checks older than 15 minutes and history checks older than 26 hours. Check worker logs, scheduler health and cache connectivity first.

Every five minutes the worker checks the previous ten minutes for authenticated denials grouped by actor and Site. AUDIT_DENIAL_THRESHOLD defaults to 10. A match prompts investigation and leaves permissions unchanged. Every day at 02:15 in the Celery timezone the worker verifies both histories. A mismatch withholds the archive.

Alerts go to worker logs. To enable email, configure the platform mail transport and set AUDIT_ALERT_EMAIL to one monitored mailbox. Messages omit record contents and user identifiers. Redis suppresses repeated email for the same alert category across the platform for 30 minutes. Delivery errors clear the cooldown for a later attempt. During a cache outage email may repeat.

## Protected copies and restore drills

With AUDIT_ARCHIVE_BUCKET empty, verification runs locally. To enable storage, provision an independently administered, versioned S3 bucket with Object Lock. Set AUDIT_ARCHIVE_BUCKET, AUDIT_ARCHIVE_REGION, AUDIT_ARCHIVE_KMS_KEY and an approved AUDIT_RETENTION_DAYS between 1 and 36500. Zero prevents upload. Recreate workers after changing environment settings. Provide workload credentials scoped to the audit prefix, multipart upload, retention setting and inspection, object metadata and the required KMS operations. Keep deletion and key administration separate.

Each successful daily run writes a full gzip JSON Lines snapshot of both stored histories. Protect temporary disk space and restrict access to raw historical data. The worker requests KMS encryption and compliance retention, then checks object length, version, encryption mode and retention. Compliance retention cannot be shortened by the application. Configure lifecycle expiry separately with the storage owner. Live history is never purged by these tasks.

For a drill, have infrastructure restore the database to the matching point in isolation, with application writes and jobs stopped. Retrieve the trusted object version independently. From the backend connected to this isolated database run

    python manage.py verify_audit_restore /secure/path/snapshot.jsonl.gz

The command compares every row and checks integrity without writing. Extra rows also fail the comparison. Record the object version, recovery point, counts and outcome. A comparison alone does not test recovery of the rest of the platform.
