import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import type { PublicGuideServiceListQuery } from "./public-service-schemas.ts";
import {
  toPublicGuideServiceView,
  type PublicGuideServiceRow,
} from "./public-service-serializers.ts";

type DatabasePublicServiceRow = {
  id: string;
  title: string;
  description: string;
  service_area: string | null;
  duration_minutes: number | null;
  price: string | null;
  currency: string;
  languages: string[];
  availability_description: string | null;
  attraction_id: string | null;
  attraction_slug: string | null;
  attraction_name: string | null;
  guide_user_id: string;
  guide_display_name: string;
  guide_bio: string | null;
  guide_languages: string[];
  guiding_specializations: string[];
  service_areas: string[];
  experience_summary: string | null;
  profile_photo_url: string | null;
};

const publicServiceFrom = Prisma.sql`
  FROM "guide_services" AS service
  INNER JOIN "guide_profiles" AS profile ON profile."user_id" = service."guide_user_id"
  INNER JOIN "users" AS account ON account."id" = profile."user_id"
  LEFT JOIN "attractions" AS attraction ON attraction."id" = service."attraction_id"
  LEFT JOIN "categories" AS category ON category."id" = attraction."category_id"
  LEFT JOIN "guide_profile_photo_assets" AS photo
    ON photo."guide_user_id" = profile."user_id"
    AND photo."id" = profile."public_photo_asset_id"
    AND photo."review_status" = 'APPROVED'
    AND photo."storage_key" IS NOT NULL
    AND photo."purged_at" IS NULL
`;

function publicEligibilityWhere(filters: PublicGuideServiceListQuery, serviceId?: string) {
  const conditions = [
    Prisma.sql`service."status" = 'PUBLISHED'`,
    Prisma.sql`service."published_at" IS NOT NULL`,
    Prisma.sql`service."submitted_revision" = service."revision"`,
    Prisma.sql`profile."verification_status" = 'VERIFIED'`,
    Prisma.sql`profile."verified_at" IS NOT NULL`,
    Prisma.sql`service."approved_guide_verified_at" = profile."verified_at"`,
    Prisma.sql`account."role" = 'GUIDE'`,
    Prisma.sql`account."is_active" = TRUE`,
    Prisma.sql`(service."attraction_id" IS NULL OR (attraction."status" = 'PUBLISHED' AND category."is_active" = TRUE))`,
  ];

  if (serviceId) conditions.push(Prisma.sql`service."id" = ${serviceId}::uuid`);

  if (filters.q) {
    const query = filters.q;
    conditions.push(Prisma.sql`(
      position(lower(${query}) in lower(service."title")) > 0
      OR position(lower(${query}) in lower(service."description")) > 0
      OR position(lower(${query}) in lower(coalesce(service."service_area", ''))) > 0
      OR position(lower(${query}) in lower(coalesce(attraction."name", ''))) > 0
      OR position(lower(${query}) in lower(coalesce(attraction."location_name", ''))) > 0
      OR position(lower(${query}) in lower(coalesce(attraction."address", ''))) > 0
      OR position(lower(${query}) in lower(profile."display_name")) > 0
      OR EXISTS (SELECT 1 FROM unnest(service."languages") AS language(value)
        WHERE position(lower(${query}) in lower(language.value)) > 0)
      OR EXISTS (SELECT 1 FROM unnest(profile."guiding_specializations") AS specialization(value)
        WHERE position(lower(${query}) in lower(specialization.value)) > 0)
    )`);
  }

  if (filters.language) {
    conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM unnest(service."languages") AS language(value)
      WHERE position(lower(${filters.language}) in lower(language.value)) > 0
    )`);
  }
  if (filters.serviceArea) {
    conditions.push(
      Prisma.sql`(
        position(lower(${filters.serviceArea}) in lower(coalesce(service."service_area", ''))) > 0
        OR position(lower(${filters.serviceArea}) in lower(coalesce(attraction."location_name", ''))) > 0
        OR position(lower(${filters.serviceArea}) in lower(coalesce(attraction."address", ''))) > 0
      )`,
    );
  }
  if (filters.attraction) {
    conditions.push(
      Prisma.sql`position(lower(${filters.attraction}) in lower(coalesce(attraction."name", ''))) > 0`,
    );
  }
  if (filters.attractionId) {
    conditions.push(Prisma.sql`service."attraction_id" = ${filters.attractionId}::uuid`);
  }
  if (filters.categoryId) {
    conditions.push(
      Prisma.sql`service."attraction_id" IS NOT NULL AND category."id" = ${filters.categoryId}::uuid AND category."is_active" = TRUE`,
    );
  }
  if (filters.guideId) {
    conditions.push(Prisma.sql`service."guide_user_id" = ${filters.guideId}::uuid`);
  }

  return Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`;
}

function sortClause(sort: PublicGuideServiceListQuery["sort"]) {
  switch (sort) {
    case "price-asc":
      return Prisma.sql`ORDER BY service."price" ASC NULLS LAST, lower(service."title") ASC, service."id" ASC`;
    case "price-desc":
      return Prisma.sql`ORDER BY service."price" DESC NULLS LAST, lower(service."title") ASC, service."id" ASC`;
    case "duration-asc":
      return Prisma.sql`ORDER BY service."duration_minutes" ASC NULLS LAST, lower(service."title") ASC, service."id" ASC`;
    default:
      return Prisma.sql`ORDER BY lower(service."title") ASC, service."id" ASC`;
  }
}

function toSerializerRow(row: DatabasePublicServiceRow): PublicGuideServiceRow {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    serviceArea: row.service_area,
    durationMinutes: row.duration_minutes,
    price: row.price,
    currency: row.currency,
    languages: row.languages,
    availabilityDescription: row.availability_description,
    attractionId: row.attraction_id,
    attractionSlug: row.attraction_slug,
    attractionName: row.attraction_name,
    guideUserId: row.guide_user_id,
    guideDisplayName: row.guide_display_name,
    guideBio: row.guide_bio,
    guideLanguages: row.guide_languages,
    guidingSpecializations: row.guiding_specializations,
    serviceAreas: row.service_areas,
    experienceSummary: row.experience_summary,
    profilePhotoUrl: row.profile_photo_url,
  };
}

const servicePublicSelect = Prisma.sql`
  SELECT
    service."id"::text AS id,
    service."title"::text AS title,
    service."description"::text AS description,
    service."service_area"::text AS service_area,
    service."duration_minutes" AS duration_minutes,
    service."price"::text AS price,
    service."currency"::text AS currency,
    service."languages" AS languages,
    service."availability_description"::text AS availability_description,
    attraction."id"::text AS attraction_id,
    attraction."slug"::text AS attraction_slug,
    attraction."name"::text AS attraction_name,
    profile."user_id"::text AS guide_user_id,
    profile."display_name"::text AS guide_display_name,
    profile."bio"::text AS guide_bio,
    profile."languages" AS guide_languages,
    profile."guiding_specializations" AS guiding_specializations,
    profile."service_areas" AS service_areas,
    profile."experience_summary"::text AS experience_summary,
    CASE WHEN photo."id" IS NOT NULL
      THEN '/api/v1/guides/' || profile."user_id"::text || '/profile-photo'
      ELSE NULL
    END AS profile_photo_url
`;

export async function listPublicGuideServices(filters: PublicGuideServiceListQuery) {
  const where = publicEligibilityWhere(filters);
  const offset = (filters.page - 1) * filters.pageSize;
  const [rows, countRows] = await Promise.all([
    prisma.$queryRaw<DatabasePublicServiceRow[]>(Prisma.sql`
      ${servicePublicSelect}
      ${publicServiceFrom}
      ${where}
      ${sortClause(filters.sort)}
      LIMIT ${filters.pageSize} OFFSET ${offset}
    `),
    prisma.$queryRaw<Array<{ total_items: bigint }>>(Prisma.sql`
      SELECT count(DISTINCT service."id")::bigint AS total_items
      ${publicServiceFrom}
      ${where}
    `),
  ]);
  const totalItems = Number(countRows[0]?.total_items ?? 0n);
  return {
    services: rows.flatMap((row) => {
      const service = toPublicGuideServiceView(toSerializerRow(row));
      return service ? [service] : [];
    }),
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / filters.pageSize),
    },
  };
}

export async function getPublicGuideService(serviceId: string) {
  const where = publicEligibilityWhere({ page: 1, pageSize: 1, sort: "title" }, serviceId);
  const rows = await prisma.$queryRaw<DatabasePublicServiceRow[]>(Prisma.sql`
    ${servicePublicSelect}
    ${publicServiceFrom}
    ${where}
    LIMIT 1
  `);
  const row = rows[0];
  return row ? toPublicGuideServiceView(toSerializerRow(row)) : null;
}
