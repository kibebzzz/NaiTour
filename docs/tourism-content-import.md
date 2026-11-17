# NaiTour initial tourism content import

This Phase 3.5 import is a repeatable, additive Prisma workflow. It is designed to be tested on the
local `naitour_test` database before any development-database import is considered.

## Imported data model

- Seven reusable `Category` rows cover wildlife and conservation, parks and nature, museums and
  heritage, art and architecture, gardens and urban nature, outdoor activities, and guided tours
  and learning. New categories are created with `isActive: false`.
- Ten `Attraction` and nine `Activity` rows are in the checked-in manifest at
  `apps/api/src/scripts/tourism-content.ts`. Every row references one of those category slugs and
  at least one source record.
- Imported attractions and activities are explicitly `DRAFT`, with `publishedAt` set to null.
- Optional fees, prices, opening hours, durations, coordinates, and images are omitted. Prisma and
  PostgreSQL defaults leave image-reference arrays empty and monetary values unset.

The source tables retain one or more source rows per content row: HTTPS URL, publisher,
verification date, and the supported facts. A unique constraint prevents the same URL being attached
twice to one record. Foreign keys prevent orphan sources. The migrations only create the source
tables, indexes, foreign keys and checks, then remove empty-array column defaults so source facts
must be supplied. They contain no table or column drops, row updates, deletes, truncates, or resets,
and change no existing records. They do not touch users, profiles, or administrator records.

The current content schema has no latitude/longitude fields. Image references also lack licensing
and attribution metadata; the import therefore adds no images. `operatingHours` is an optional JSON
value and monetary fields are optional `Decimal(12,2)` values, but this import deliberately leaves
them unset unless a future reviewed manifest supplies verified data. Coordinates, image rights and
more structured schedules should be handled in their appropriate later work.

## Research review

The official or operator sources below were checked on **2026-11-17**. The manifest records that
date on every source row and lists which facts the page supports. Draft content is not an assurance
that a site is open at a particular time. Re-check visitor terms with each operator before
publication.

| Publisher                            | Source                                                                                       | Records supported                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Kenya Wildlife Service               | [Nairobi National Park](https://kws.go.ke/park/nairobi-national-park/)                       | Nairobi National Park and the game-drive activity listing                           |
| Kenya Wildlife Service               | [Conservation and education hubs](https://kws.go.ke/conservation-education-hubs/)            | Nairobi Safari Walk identity                                                        |
| Kenya Wildlife Service               | [Nairobi Animal Orphanage](https://kws.go.ke/park/nairobi-animal-orphanage/)                 | Orphanage, its conservation/education role, and guided educational visits           |
| National Museums of Kenya            | [Nairobi National Museum](https://museums.or.ke/nairobi-national-museum/)                    | Museum identity and gallery themes                                                  |
| National Museums of Kenya            | [Nairobi Gallery](https://museums.or.ke/nairobi-gallery/)                                    | Gallery location, Murumbi collections and local art                                 |
| National Museums of Kenya            | [Karen Blixen Museum](https://museums.or.ke/karen-blixen/)                                   | Museum identity, Nairobi location and guided-tour offering                          |
| The Nairobi Arboretum                | [Environmental education](https://nairobiarboretum.org/environmental-education/)             | Arboretum and self-guided tree-trail information                                    |
| Friends of Karura Forest             | [Forest activities](https://friendsofkarura.org/forest-activities/)                          | Karura and the currently listed walking/jogging, biking and birdwatching activities |
| African Fund for Endangered Wildlife | [Giraffe Centre visitor FAQs](https://www.giraffecentre.org/faqs/)                           | Giraffe Centre identity, Nairobi location and visitor-learning description          |
| Sheldrick Wildlife Trust             | [Nairobi Nursery visiting information](https://www.sheldrickwildlifetrust.org/nursery-visit) | Nursery identity and confirmed advance-booking restrictions                         |

The current manifest intentionally excludes Bomas of Kenya and Nairobi Railway Museum because the
reviewed material did not establish current visitor arrangements well enough for a publishable
record. It also excludes Ngong Hills Forest from this Nairobi-only set, Karura eco-tours because
the accessible operator information did not confirm current arrangements, and Nairobi National
Park nature-walk/birdwatching listings because this import did not independently confirm their
current visitor conditions. These can be researched again later.

## Safe commands on Windows

Run from the repository root in PowerShell. The import command requires an explicit target, reads
`TEST_DATABASE_URL` only from ignored `apps/api/.env.test` for `--target test`, verifies localhost
and the exact database name, and confirms the connected database name before reading or writing.
It does not print the URL or credentials. Dry-run is read-only; `--apply` creates only missing rows.

```powershell
npm.cmd run db:test:status
npm.cmd run db:test:migrate
npm.cmd run content:import -- --target test --dry-run
npm.cmd run content:import -- --target test --apply
npm.cmd run content:import -- --target test --apply
npm.cmd run test:integration
```

The second apply should report zero created categories, attractions, activities, or sources. Existing
slugs are skipped without changing their content or provenance. A category slug with a different
name aborts the transaction; a content slug with a different name is reported and left unchanged.
Database uniqueness constraints cover concurrent duplicate attempts. The import transaction does
not delete or clean up content.

The runner has a separate `dev` target guarded by the exact local `naitour_dev` database check and
an additional `--confirm-naitour-dev` flag. **Do not use that target as part of the Phase 3.5 test
run.** Development-database migration or import requires a separate review and explicit approval.

## Review and publication

The ADMIN-only attraction and activity list endpoints return source URLs, publishers, verification
dates and supported facts. Review drafts and source rows before changing anything. This phase does
not automatically activate categories or publish records. After review, an administrator may
activate the relevant category through `PATCH /api/v1/admin/categories/:id`, then publish an
approved attraction or activity through its existing `PATCH` endpoint. Public discovery continues
to hide draft records and records assigned to inactive categories.
