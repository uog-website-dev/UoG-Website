# Program and Course academic resources API

Academic resource associations reference existing CMS Documents; they do not
copy files or create another storage system. Administration routes require an
authenticated principal with `sites.update` access to the owning Organization
and an enabled Course Catalog module. Document selection and delivery also
recheck the Document module, file readiness, ownership, visibility, and
authorization.

## Administration routes

All routes below are Site-scoped under `/api/v1/sites/{site}/course-catalog/`.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `available-documents/?search={text}` | Find attachable existing Documents; search is limited to 128 characters |
| `GET` | `{programs|courses}/{owner}/resources/` | List associations and indicate unavailable/restricted references |
| `POST` | `{programs|courses}/{owner}/resources/` | Associate an existing Document |
| `PATCH` | `{programs|courses}/{owner}/resources/{resource}/` | Change title, description, type, or association visibility |
| `DELETE` | `{programs|courses}/{owner}/resources/{resource}/` | Remove only the association |
| `POST` | `{programs|courses}/{owner}/resources/reorder/` | Set the complete association order |

Example request:

```json
{
  "document_id": "d4f61f62-a1ec-4824-b5d7-6983b62288f8",
  "title": "BSc Computer Science curriculum",
  "description": "Approved curriculum document",
  "resource_type": "CURRICULUM",
  "visibility": "PUBLIC"
}
```

`resource_type` is one of `BROCHURE`, `CURRICULUM`, `SYLLABUS`,
`COURSE_OUTLINE`, or `ACADEMIC_RESOURCE`. Association visibility is `PUBLIC`
or `RESTRICTED`, and defaults to `RESTRICTED`. Supply each attached resource
exactly once to the reorder endpoint as `{"resource_ids": ["…", "…"]}`.

Local Site Documents may be selected when their file is ready and passes the
Document file validation policy. Cross-Site attachments are allowed only for a
published, public, non-login Document when the actor is authorized on that
Document's Site. Archived Documents, unsafe/unscanned file references, and
unauthorized cross-Site references are rejected.

Detaching an association leaves the shared Document and its MediaAsset intact.
If a Document is removed, the association remains as an unavailable record
with its prior identifier snapshot; Document metadata and file details are not
returned for broken links. Every attach, edit, reorder, and detach is audited.

## Public delivery

Published Program and Course detail responses may contain a `resources` array.
Draft catalog records and draft, unpublished, archived, restricted, or
otherwise ineligible Documents are omitted. An association is exposed only
when both the association and Document are publicly eligible. Each result
contains a stable association UUID, descriptive metadata, order, file
information, and a resource-scoped URL:

```text
/api/v1/sites/public/{site}/course-catalog/resources/{resource_uuid}/file/
```

PDF resources include a `preview_url` using `?inline=1`; other resources use
`download_url`. Both URLs delegate to CMS Document file delivery and stream
only the server-validated private storage object with the established safe
download headers. They never return a storage key or signed URL. Authorization
and Document state are rechecked on every request. A Document requiring login
may appear as `LOGIN_REQUIRED`, but anonymous direct downloads are denied by
the Document module; public Program visibility does not grant file access.
Responses are non-cacheable.

## Administration

Open the Program or Course editor and use **Academic documents** to search the
existing Document library, select resource type and visibility, set display
metadata, reorder, and detach associations. The editor flags missing or
unavailable Documents without exposing their file references. Choose `PUBLIC`
only when the Document itself is published and intended for public access;
the API will still enforce the Document's live policy.

Deploy the backend migration before the admin frontend:

```text
python manage.py migrate sites
```
