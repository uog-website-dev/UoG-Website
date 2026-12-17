# P0-COURSE-017 security review

## Result

The existing Catalog authorization, public projection, Document access, rich-text sanitation, audit and Site-aware cache controls satisfy the story's acceptance criteria based on code review and the automated regression suites below.

## Verification

Command run from `backend/`:

```text
pytest apps/sites/tests/test_course_catalog.py apps/sites/tests/test_course_catalog_resources.py apps/sites/tests/test_public_course_catalog_directory.py -q
```

Result: all three suites passed. Django emitted only the existing warning that `backend/staticfiles/` is absent in the test environment.

Coverage includes Site Administrator isolation; unauthorized Organization scope and denial audit; foreign Course assignment rejection; curriculum scope and immutable publication; draft and restricted Document direct-link denial; Site-scoped resource management; public draft-data omission; Host/cache isolation; and strict query/input validation.

Permission details and the University Main versus College Site boundary are documented in [`course-catalog-security.md`](../../course-catalog-security.md).
