# HUD Deed Research — North Carolina pilot

**Entry point**: Admin → Properties → HUD Deed Research (`/admin?tab=deed-research`).
Select a date range (default one year, maximum 366 days), optionally enter a
county, and run the search. Filter results or export the visible rows as CSV.

The read-only admin API is `POST /api/hud?action=deed-research` with the existing
Supabase administrator Bearer-token guard. Request: `{from,to,county}`, dates
ISO YYYY-MM-DD. No new secret, dependency, database migration, background job
or production write is required.

## Sources and coverage

- NC OneMap statewide parcel point service: standardized ownership, source
  document date or recorded tax-sale date, deed book/page and dataset transform
  date. It aggregates county tax datasets; its refresh date varies substantially.
- Guilford, Brunswick and Onslow direct county GIS services: additional or fresher
  county parcel details, deduplicated against statewide results.
- HUD Home Store's public NC listing feed: exact normalized address and county
  comparison; address ranges are only possible matches for review.
- Partial source failures are visible. A failed HUD feed never marks leads as
  unlisted. No candidate is promoted to a public listing or advertised as
  available based on a deed record.

These are **candidate acquisitions**, not a complete statewide recorded-deed
history. A current parcel snapshot can omit earlier transfers that have already
been conveyed onward, and tax records may lag. Original deed images, recording
dates and grantor/grantee indexes must be verified independently. A lead absent
from the public listing feed may be held, pending, sold, or never publicly listed.
No assumptions about occupancy or possession are made.

Future development: integrate county-level Register of Deeds grantee indexes
where lawfully accessible, retain historical transfer events (including later
dispositions), add a manual verified source entry for published transfers,
support the remaining counties and states via provider adapters, persist
review decisions and saved searches with admin-only RLS, and add scheduled
checks and configurable alerts after source coverage is validated.

## Verify

Run `node --test tests/deed-research.test.js` and `npm run build`. For an authenticated
preview, visit the entry point, run a one-year NC search, check the individual
source health indicators and export CSV. Confirm non-admin requests receive
401 or 403. No database write should occur.
