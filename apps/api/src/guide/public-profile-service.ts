import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import { toPublicGuideProfileView } from "./application-serializers.ts";
import { toPublicGuideBusinessContact } from "./contact-serializers.ts";
import type { PublicGuideListQuery } from "./public-profile-schemas.ts";

type PublicGuideRow = {
  id: string;
  display_name: string;
  bio: string | null;
  languages: string[];
  guiding_specializations: string[];
  service_areas: string[];
  experience_summary: string | null;
  verification_status: "VERIFIED";
  profile_photo_url: string | null;
  business_phone: string | null;
  whatsapp_phone: string | null;
};

function arrayFilter(
  column: "languages" | "guiding_specializations" | "service_areas",
  value?: string,
) {
  if (!value) return Prisma.empty;
  return Prisma.sql`AND EXISTS (
    SELECT 1
    FROM unnest(profile.${Prisma.raw(`"${column}"`)}) AS candidate(value)
    WHERE position(lower(${value}) in lower(candidate.value)) > 0
  )`;
}

function publicGuideFromRow(row: PublicGuideRow) {
  const businessContact = toPublicGuideBusinessContact(
    row.business_phone || row.whatsapp_phone
      ? {
          businessPhone: row.business_phone,
          whatsappPhone: row.whatsapp_phone,
          sharingEnabled: true,
          visibility: "PUBLIC",
        }
      : null,
  );
  const profile = toPublicGuideProfileView(
    {
      userId: row.id,
      displayName: row.display_name,
      bio: row.bio,
      languages: row.languages,
      guidingSpecializations: row.guiding_specializations,
      serviceAreas: row.service_areas,
      experienceSummary: row.experience_summary,
      verificationStatus: row.verification_status,
    },
    row.profile_photo_url,
    businessContact,
  );
  return profile;
}

function guideQueryWhere(filters: PublicGuideListQuery) {
  const query = filters.q;
  return Prisma.sql`
    WHERE profile."verification_status" = 'VERIFIED'
      AND account."role" = 'GUIDE'
      AND account."is_active" = TRUE
      ${
        query
          ? Prisma.sql`AND (
        position(lower(${query}) in lower(coalesce(profile."display_name", ''))) > 0
        OR position(lower(${query}) in lower(coalesce(profile."bio", ''))) > 0
        OR position(lower(${query}) in lower(coalesce(profile."experience_summary", ''))) > 0
        OR EXISTS (SELECT 1 FROM unnest(profile."languages") AS candidate(value) WHERE position(lower(${query}) in lower(candidate.value)) > 0)
        OR EXISTS (SELECT 1 FROM unnest(profile."guiding_specializations") AS candidate(value) WHERE position(lower(${query}) in lower(candidate.value)) > 0)
        OR EXISTS (SELECT 1 FROM unnest(profile."service_areas") AS candidate(value) WHERE position(lower(${query}) in lower(candidate.value)) > 0)
      )`
          : Prisma.empty
      }
      ${arrayFilter("languages", filters.language)}
      ${arrayFilter("guiding_specializations", filters.specialization)}
      ${arrayFilter("service_areas", filters.serviceArea)}
  `;
}

const publicGuideFrom = Prisma.sql`
  FROM "guide_profiles" AS profile
  INNER JOIN "users" AS account ON account."id" = profile."user_id"
  LEFT JOIN "guide_profile_photo_assets" AS photo
    ON photo."guide_user_id" = profile."user_id"
    AND photo."id" = profile."public_photo_asset_id"
    AND photo."review_status" = 'APPROVED'
    AND photo."storage_key" IS NOT NULL
    AND photo."purged_at" IS NULL
  LEFT JOIN "guide_business_contacts" AS contact
    ON contact."guide_user_id" = profile."user_id"
    AND contact."sharing_enabled" = TRUE
    AND contact."visibility" = 'PUBLIC'
    AND profile."verified_at" IS NOT NULL
`;

export async function listPublicGuides(filters: PublicGuideListQuery) {
  const where = guideQueryWhere(filters);
  const offset = (filters.page - 1) * filters.pageSize;
  const [rows, countRows] = await Promise.all([
    prisma.$queryRaw<PublicGuideRow[]>(Prisma.sql`
      SELECT
        profile."user_id"::text AS id,
        profile."display_name"::text AS display_name,
        profile."bio"::text AS bio,
        profile."languages" AS languages,
        profile."guiding_specializations" AS guiding_specializations,
        profile."service_areas" AS service_areas,
        profile."experience_summary"::text AS experience_summary,
        profile."verification_status"::text AS verification_status,
        CASE WHEN photo."id" IS NOT NULL
          THEN '/api/v1/guides/' || profile."user_id"::text || '/profile-photo'
          ELSE NULL
        END AS profile_photo_url,
        contact."business_phone"::text AS business_phone,
        contact."whatsapp_phone"::text AS whatsapp_phone
      ${publicGuideFrom}
      ${where}
      ORDER BY lower(profile."display_name") ASC, profile."user_id" ASC
      LIMIT ${filters.pageSize} OFFSET ${offset}
    `),
    prisma.$queryRaw<Array<{ total_items: bigint }>>(Prisma.sql`
      SELECT count(*)::bigint AS total_items
      ${publicGuideFrom}
      ${where}
    `),
  ]);
  const totalItems = Number(countRows[0]?.total_items ?? 0n);
  return {
    guides: rows.flatMap((row) => {
      const guide = publicGuideFromRow(row);
      return guide ? [guide] : [];
    }),
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / filters.pageSize),
    },
  };
}

export async function getPublicGuide(guideUserId: string) {
  const rows = await prisma.$queryRaw<PublicGuideRow[]>(Prisma.sql`
    SELECT
      profile."user_id"::text AS id,
      profile."display_name"::text AS display_name,
      profile."bio"::text AS bio,
      profile."languages" AS languages,
      profile."guiding_specializations" AS guiding_specializations,
      profile."service_areas" AS service_areas,
      profile."experience_summary"::text AS experience_summary,
      profile."verification_status"::text AS verification_status,
      CASE WHEN photo."id" IS NOT NULL
        THEN '/api/v1/guides/' || profile."user_id"::text || '/profile-photo'
        ELSE NULL
      END AS profile_photo_url,
      contact."business_phone"::text AS business_phone,
      contact."whatsapp_phone"::text AS whatsapp_phone
    ${publicGuideFrom}
    WHERE profile."user_id" = ${guideUserId}::uuid
      AND profile."verification_status" = 'VERIFIED'
      AND account."role" = 'GUIDE'
      AND account."is_active" = TRUE
    LIMIT 1
  `);
  const row = rows[0];
  return row ? publicGuideFromRow(row) : null;
}
