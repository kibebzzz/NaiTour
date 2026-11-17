# NaiTour location data corrections

This reviewed location set was checked on **2026-11-17** against official operator or National
Museums of Kenya pages. It provides neighbourhood/area names, documented roads, and access notes
only where the referenced source states them. No coordinates, street numbers, opening hours, prices,
or other visitor details are inferred here. Existing source records and content descriptions are not
changed by these corrections.

## Attraction locations and evidence

| Attraction                               | Proposed area (`locationName`) | Proposed address                                                  | Visitor access note                                                                                                                      | Supporting official source                                                                                                                                                                                                         |
| ---------------------------------------- | ------------------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nairobi National Park                    | Nairobi National Park, Nairobi | Not set                                                           | Not set; no specific visitor gate is inferred                                                                                            | [Kenya Wildlife Service park page](https://kws.go.ke/park/nairobi-national-park/)                                                                                                                                                  |
| Nairobi Safari Walk                      | Lang'ata, Nairobi              | Lang'ata Road, past Lang'ata Army Barracks                        | KWS describes access from Nyayo National Stadium via Lang'ata Road, slightly past the barracks                                           | [Kenya Wildlife Service Safari Walk page](https://kws.go.ke/park/nairobi-safari-walk/)                                                                                                                                             |
| Nairobi Animal Orphanage                 | Lang'ata, Nairobi              | Lang'ata Road, past Lang'ata Army Barracks                        | KWS describes access from Nyayo National Stadium via Lang'ata Road, just past the barracks                                               | [Kenya Wildlife Service Animal Orphanage page](https://kws.go.ke/park/nairobi-animal-orphanage/)                                                                                                                                   |
| Nairobi National Museum                  | Museum Hill, Nairobi           | Museum Hill Road                                                  | Not set                                                                                                                                  | [National Museums of Kenya museum page](https://museums.or.ke/nairobi-national-museum/) and [NMK visitor guide](https://museums.or.ke/nairobi-on-a-budget-a-practical-guide-and-itinerary-for-culture-art-and-reptile-adventures/) |
| Nairobi Gallery                          | Nairobi CBD                    | Kenyatta Avenue and Uhuru Highway roundabout, next to Nyayo House | Not set                                                                                                                                  | [National Museums of Kenya gallery page](https://museums.or.ke/nairobi-gallery/)                                                                                                                                                   |
| Karen Blixen Museum                      | Karen, Nairobi                 | Karen Road                                                        | Not set                                                                                                                                  | [National Museums of Kenya museum page](https://museums.or.ke/karen-blixen/) and [NMK Heritage Tour brochure](https://museums.or.ke/wp-content/uploads/2023/12/Heritage-Tour.pdf)                                                  |
| Nairobi Arboretum                        | Nairobi Arboretum, Nairobi     | State House Road and Arboretum Drive                              | Two entrances: the main gate near Kenya Girl Guide Headquarters via State House Road and Arboretum Drive, and a lower gate in Kileleshwa | [Nairobi Arboretum visitor information](https://nairobiarboretum.org/visitor-information/)                                                                                                                                         |
| Karura Forest                            | Northern Nairobi               | Limuru Road, Kiambu Road, UN Avenue, and Thigiri Lane             | Public gates A, C, D, E, and F have distinct road or pedestrian approaches. Gate B is service-only and closed to the public.             | [Friends of Karura Forest essential information](https://friendsofkarura.org/essential-information/)                                                                                                                               |
| Giraffe Centre                           | Lang'ata, Nairobi              | Nyumbi Road, off Duma Road                                        | Not set                                                                                                                                  | [Giraffe Centre FAQs](https://www.giraffecentre.org/faqs/)                                                                                                                                                                         |
| Sheldrick Wildlife Trust Nairobi Nursery | Nairobi National Park, Nairobi | Magadi Road                                                       | Access via the KWS Mbagathi Gate, also known as the KWS Workshop Gate                                                                    | [Sheldrick Wildlife Trust nursery visit information](https://www.sheldrickwildlifetrust.org/nursery-visit)                                                                                                                         |

The Karura and Arboretum notes distinguish the site area from the multiple visitor entrances. For
Nairobi National Park itself, no specific gate address is supplied because the available location
reference does not establish one. The two KWS facilities on Lang'ata Road use the operator's stated
road approach; this wording does not assert a separate gate name.

## Activity venue relationships

All nine imported activities are venue-based and will link to the corresponding attraction. Their
stored `locationName` and `meetingPoint` remain null so the public API can inherit the linked,
published attraction's verified area and address. The optional relation still supports future
standalone activities with their own location override.

| Activity                                                            | Linked attraction                        | Location source                                                                            |
| ------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------ |
| Nairobi National Park Game Drive                                    | Nairobi National Park                    | [KWS Nairobi National Park](https://kws.go.ke/park/nairobi-national-park/)                 |
| Nairobi Animal Orphanage Guided Education Visit                     | Nairobi Animal Orphanage                 | [KWS Nairobi Animal Orphanage](https://kws.go.ke/park/nairobi-animal-orphanage/)           |
| Nairobi Arboretum Self-Guided Tree Walk _(remains DRAFT)_           | Nairobi Arboretum                        | [Nairobi Arboretum visitor information](https://nairobiarboretum.org/visitor-information/) |
| Karura Forest Walking or Jogging                                    | Karura Forest                            | [Friends of Karura Forest](https://friendsofkarura.org/essential-information/)             |
| Karura Forest Trail Biking                                          | Karura Forest                            | [Friends of Karura Forest](https://friendsofkarura.org/essential-information/)             |
| Karura Forest Birdwatching                                          | Karura Forest                            | [Friends of Karura Forest](https://friendsofkarura.org/essential-information/)             |
| Karen Blixen Museum Guided Tour                                     | Karen Blixen Museum                      | [National Museums of Kenya](https://museums.or.ke/karen-blixen/)                           |
| Giraffe Centre Conservation Learning Visit                          | Giraffe Centre                           | [Giraffe Centre FAQs](https://www.giraffecentre.org/faqs/)                                 |
| Sheldrick Nairobi Nursery Pre-Booked Public Visit _(remains DRAFT)_ | Sheldrick Wildlife Trust Nairobi Nursery | [Sheldrick Wildlife Trust](https://www.sheldrickwildlifetrust.org/nursery-visit)           |

The activity descriptions, prices, durations, source rows, categories, statuses, publication times,
and user/profile data are outside the location correction set. No category or publication state is
changed by the test-only correction workflow.

## Implementation and safe verification

The forward-only `tourism_location_details` migration adds nullable access and meeting-point fields,
an optional `activities.attraction_id` foreign key with `ON DELETE RESTRICT`, and its index. It does
not update existing tourism rows. Activity location searches use case-insensitive parameterized
matching over the activity's own location and meeting point plus the linked published attraction's
area, address, and visitor access note. Straight, curly, modifier, and full-width apostrophes are
normalized away on both the query and stored text, so `Langata`, `Lang'ata`, and curly-apostrophe
variants match consistently.

Database-backed correction verification is isolated to the local `naitour_test` database:

```powershell
npm.cmd run db:test:status
npm.cmd run db:test:migrate
npm.cmd run db:test:locations
npm.cmd run db:test:locations
npm.cmd run test:integration
```

The correction command requires the exact imported attraction, activity, and category sets; checks
their category relationships and the test fixture's inactive-category/draft state; and runs inside a
transaction. It sets only reviewed location fields and venue links, explicitly preserves each row's
`updatedAt`, and verifies that content descriptions, prices, categories, sources, publication fields,
users, and profiles remain unchanged. Running it twice demonstrates idempotency. Test integration
fixtures are guarded to local `naitour_test` and remove only IDs created by those tests.

The development preview remains read-only and is restricted to a local `naitour_dev` target:

```powershell
npm.cmd run content:locations:preview:dev
```

It checks the expected categories, exact tourism slug sets, category relationships, approved current
publication states, and the three excluded drafts. It prints the live database IDs with current and
proposed location fields, reports whether the new columns exist, and records account/profile/source
counts. It does not apply migrations or update records.

The separate development correction command uses a fixed reviewed ID/slug plan, requires a local
`naitour_dev` URL and verifies `current_database()` before any write. Preview is read-only. Apply
requires `--apply` and the exact interactive phrase `APPLY NAITOUR_DEV LOCATION CORRECTIONS`. It
revalidates all target rows, category relationships, publication states and current location fields
inside one serializable transaction. Conditional updates must each match one row; any mismatch or
verification failure rolls back the full transaction. The operation updates only the reviewed
location and venue fields, supplies each previous `updatedAt` value explicitly, and never changes
`publishedAt`. A separate read-only verifier checks the completed state. Re-running apply after a
successful update reports zero needed updates.

After the correction utility has been tested against controlled fixtures in `naitour_test`, the
development commands are:

```powershell
npm.cmd run content:locations:apply:dev -- --preview
npm.cmd run content:locations:apply:dev -- --apply
npm.cmd run content:locations:verify:dev
```

The preview and apply command names are distinct from the test-only correction command. The apply
script is not to be run until the development preview has been reviewed and separately authorized.

The existing status/location B-tree indexes do not accelerate a `translate(...) ILIKE '%term%'`
substring predicate. With only 19 imported tourism rows, extra location indexes would add write and
migration complexity without a practical benefit, so this change adds no such index. Revisit this
using query plans and a normalized `pg_trgm` expression index if the content volume grows materially;
the existing PostgreSQL full-text search indexes are unchanged.
