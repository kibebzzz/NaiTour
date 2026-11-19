import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";

export type RawPublicMapLocation = {
  id: string;
  location_type: "VERIFIED_ENTRANCE" | "GENERAL_ATTRACTION_POINT";
  identifier: string | null;
  name: string;
  latitude: number;
  longitude: number;
  visitor_access_notes: string | null;
  accuracy_meters: number | null;
  source_url: string | null;
  publisher: string | null;
  source_checked_at: string | null;
  verified_at: string | null;
  attraction_id: string;
  attraction_slug: string;
  attraction_name: string;
  location_name: string | null;
  category_slug: string;
  category_name: string;
};

const publicLocations = Prisma.sql`
  WITH public_locations AS (
    SELECT
      entrance."id"::text AS id,
      'VERIFIED_ENTRANCE'::text AS location_type,
      entrance."identifier"::text AS identifier,
      entrance."name"::text AS name,
      entrance."latitude"::double precision AS latitude,
      entrance."longitude"::double precision AS longitude,
      entrance."visitor_access_notes"::text AS visitor_access_notes,
      entrance."accuracy_meters" AS accuracy_meters,
      NULL::text AS source_url,
      NULL::text AS publisher,
      NULL::text AS source_checked_at,
      entrance."verified_at"::text AS verified_at,
      attraction."id"::text AS attraction_id,
      attraction."slug"::text AS attraction_slug,
      attraction."name"::text AS attraction_name,
      attraction."location_name"::text AS location_name,
      category."slug"::text AS category_slug,
      category."name"::text AS category_name
    FROM "attraction_entrances" AS entrance
    JOIN "attractions" AS attraction ON attraction."id" = entrance."attraction_id"
    JOIN "categories" AS category ON category."id" = attraction."category_id"
    WHERE entrance."verification_status" = 'VERIFIED'
      AND attraction."status" = 'PUBLISHED'
      AND category."is_active" = TRUE

    UNION ALL

    SELECT
      general_location."id"::text AS id,
      general_location."location_type"::text AS location_type,
      NULL::text AS identifier,
      'Approximate attraction point'::text AS name,
      general_location."latitude"::double precision AS latitude,
      general_location."longitude"::double precision AS longitude,
      NULL::text AS visitor_access_notes,
      general_location."accuracy_meters" AS accuracy_meters,
      general_location."source_url"::text AS source_url,
      general_location."publisher"::text AS publisher,
      general_location."source_checked_at"::text AS source_checked_at,
      NULL::text AS verified_at,
      attraction."id"::text AS attraction_id,
      attraction."slug"::text AS attraction_slug,
      attraction."name"::text AS attraction_name,
      attraction."location_name"::text AS location_name,
      category."slug"::text AS category_slug,
      category."name"::text AS category_name
    FROM "attraction_general_locations" AS general_location
    JOIN "attractions" AS attraction ON attraction."id" = general_location."attraction_id"
    JOIN "categories" AS category ON category."id" = attraction."category_id"
    WHERE general_location."is_active" = TRUE
      AND attraction."status" = 'PUBLISHED'
      AND category."is_active" = TRUE
      AND NOT EXISTS (
        SELECT 1
        FROM "attraction_entrances" AS verified_entrance
        WHERE verified_entrance."attraction_id" = attraction."id"
          AND verified_entrance."verification_status" = 'VERIFIED'
      )
  )
`;

function mapLocationFilter(options: {
  category?: string;
  south?: number;
  west?: number;
  north?: number;
  east?: number;
}) {
  const { category, south, west, north, east } = options;
  return Prisma.sql`
    WHERE (${category ?? null}::text IS NULL OR category_slug = ${category ?? null})
      AND (${south ?? null}::double precision IS NULL OR latitude >= ${south ?? null})
      AND (${west ?? null}::double precision IS NULL OR longitude >= ${west ?? null})
      AND (${north ?? null}::double precision IS NULL OR latitude <= ${north ?? null})
      AND (${east ?? null}::double precision IS NULL OR longitude <= ${east ?? null})
  `;
}

export async function findPublicMapLocationPage(options: {
  category?: string;
  page: number;
  pageSize: number;
  south?: number;
  west?: number;
  north?: number;
  east?: number;
}): Promise<{ items: RawPublicMapLocation[]; totalItems: number }> {
  const filter = mapLocationFilter(options);
  const offset = (options.page - 1) * options.pageSize;
  const [items, countRows] = await Promise.all([
    prisma.$queryRaw<RawPublicMapLocation[]>(Prisma.sql`
      ${publicLocations}
      SELECT * FROM public_locations
      ${filter}
      ORDER BY attraction_name ASC, location_type ASC, identifier ASC NULLS LAST, id ASC
      LIMIT ${options.pageSize} OFFSET ${offset}
    `),
    prisma.$queryRaw<Array<{ total_items: bigint }>>(Prisma.sql`
      ${publicLocations}
      SELECT COUNT(*) AS total_items FROM public_locations
      ${filter}
    `),
  ]);
  return { items, totalItems: Number(countRows[0]?.total_items ?? 0n) };
}
