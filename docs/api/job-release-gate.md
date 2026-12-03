# Job Notice Board — Release Gate (P0-JOB-014)

Consolidated release validation for University Main and pilot College/Department Sites before production rollout of `JOB_NOTICE_BOARD`.

## Scope

- Dependencies: `P0-JOB-001` … `P0-JOB-013`
- Branch: `P0-JOB-014`
- Ops seed: `python manage.py seed_job_pilot --site-code <CODE> --publish --replace`

## Pilot topology

| Site | Role |
| --- | --- |
| University Main (`is_main=True`) | Read-only aggregation of eligible child Sites |
| Pilot College A | Primary admin-to-public rehearsal Site |
| Pilot College B | Isolation / IDOR neighbor |
| Computing Department Site | Descendant Organization Site eligible for Main aggregation |

Lifecycle coverage per seed Site: **draft**, **upcoming**, **open**, **closed**, **cancelled**, **archived**.

## Gate summary

| Area | Gate |
| --- | --- |
| Tenancy | College A never sees College B private admin data; public Host scope enforced |
| Aggregation | Main returns each eligible vacancy once |
| Publication | Create → classify → publish → notices → close/cancel → public browse |
| Apply UX | Instructions + external HTTPS Apply only; no applicant/CV endpoints |
| Documents / notices | Publication and ACL rules from JOB-006/007 |
| Discovery | Search, filters, A–Z, menus (`jobs`), Loop Grid widgets, overview CSV |
| Security | IDOR/BOLA, XSS, module disable, security matrix |
| Accessibility | Automated landmark/keyboard Vitest coverage (WCAG 2.1 AA target) |
| Performance | Representative-load smoke (bounded SQL + latency) |
| Recovery | Module disable + cache headers + infra backup checklist |

## Evidence pack

See [`docs/qa/P0-JOB-014/`](../qa/P0-JOB-014/README.md).
