import { Prisma } from "../generated/prisma/client.ts";
import { env } from "../config/env.ts";
import { prisma } from "../db/prisma.ts";
import {
  nairobiActivityVenueLinks,
  nairobiAttractionLocationCorrections,
} from "../tourism/location-corrections.ts";
import { tourismContentManifest } from "./tourism-content.ts";

const expectedCategorySlugs = tourismContentManifest.categories.map(({ slug }) => slug).sort();
const expectedAttractionSlugs = nairobiAttractionLocationCorrections.map(({ slug }) => slug).sort();
const expectedActivitySlugs = nairobiActivityVenueLinks
  .map(({ activitySlug }) => activitySlug)
  .sort();
const attractionCategoryBySlug = new Map(
  tourismContentManifest.attractions.map(({ slug, categorySlug }) => [slug, categorySlug]),
);
const activityCategoryBySlug = new Map(
  tourismContentManifest.activities.map(({ slug, categorySlug }) => [slug, categorySlug]),
);
const expectedAttractionStatus = new Map<string, string>(
  nairobiAttractionLocationCorrections.map(({ slug }) => [
    slug,
    slug === "sheldrick-wildlife-trust-nairobi-nursery" ? "DRAFT" : "PUBLISHED",
  ]),
);
const expectedActivityStatus = new Map<string, string>(
  nairobiActivityVenueLinks.map(({ activitySlug }) => [
    activitySlug,
    [
      "nairobi-arboretum-self-guided-tree-walk",
      "sheldrick-nairobi-nursery-prebooked-visit",
    ].includes(activitySlug)
      ? "DRAFT"
      : "PUBLISHED",
  ]),
);

function assertLocalDevelopmentTarget() {
  let target: URL;
  try {
    target = new URL(env.DATABASE_URL);
  } catch {
    throw new Error("DATABASE_URL is not a valid local development database URL.");
  }
  if (
    !["postgres:", "postgresql:"].includes(target.protocol) ||
    target.pathname !== "/naitour_dev" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)
  ) {
    throw new Error("Read-only location preview is restricted to local naitour_dev.");
  }
}

function assertExactSlugs(actual: string[], expected: string[], type: string) {
  if (JSON.stringify([...actual].sort()) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected ${type} slug set; no preview was produced.`);
  }
}

type CategoryRow = { id: string; slug: string; is_active: boolean };
type AttractionRow = {
  id: string;
  slug: string;
  category_slug: string;
  location_name: string | null;
  address: string | null;
  visitor_access_information: string | null;
  status: string;
  published_at: Date | null;
  updated_at: Date;
};
type ActivityRow = {
  id: string;
  slug: string;
  category_slug: string;
  location_name: string | null;
  meeting_point: string | null;
  attraction_id: string | null;
  status: string;
  published_at: Date | null;
  updated_at: Date;
};

async function createReadOnlyPreview() {
  assertLocalDevelopmentTarget();

  return prisma.$transaction(
    async (transaction) => {
      await transaction.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      const identity = await transaction.$queryRaw<Array<{ database_name: string }>>`
      SELECT current_database() AS database_name
    `;
      if (identity[0]?.database_name !== "naitour_dev") {
        throw new Error("Connected database is not naitour_dev; no preview was produced.");
      }

      const categoryRows = await transaction.$queryRaw<CategoryRow[]>`
      SELECT id, slug, is_active
      FROM categories
      ORDER BY slug
    `;
      assertExactSlugs(
        categoryRows.map(({ slug }) => slug),
        expectedCategorySlugs,
        "category",
      );
      if (categoryRows.some(({ is_active }) => !is_active)) {
        throw new Error("A reviewed category is inactive; no preview was produced.");
      }

      const columnRows = await transaction.$queryRaw<
        Array<{ table_name: string; column_name: string }>
      >`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND ((table_name = 'attractions' AND column_name = 'visitor_access_information')
          OR (table_name = 'activities' AND column_name IN ('meeting_point', 'attraction_id')))
    `;
      const availableColumns = new Set(columnRows.map(({ column_name }) => column_name));
      const locationSchemaReady =
        availableColumns.has("visitor_access_information") &&
        availableColumns.has("meeting_point") &&
        availableColumns.has("attraction_id");

      const visitorAccessColumn = availableColumns.has("visitor_access_information")
        ? Prisma.raw('a."visitor_access_information"')
        : Prisma.raw("NULL::varchar");
      const attractionRows = await transaction.$queryRaw<AttractionRow[]>(Prisma.sql`
      SELECT a.id, a.slug, c.slug AS category_slug, a.location_name, a.address,
        ${visitorAccessColumn} AS visitor_access_information,
        a.status::text AS status, a.published_at, a.updated_at
      FROM attractions AS a
      JOIN categories AS c ON c.id = a.category_id
      ORDER BY a.slug
    `);
      assertExactSlugs(
        attractionRows.map(({ slug }) => slug),
        expectedAttractionSlugs,
        "attraction",
      );

      const meetingPointColumn = availableColumns.has("meeting_point")
        ? Prisma.raw('a."meeting_point"')
        : Prisma.raw("NULL::varchar");
      const attractionIdColumn = availableColumns.has("attraction_id")
        ? Prisma.raw('a."attraction_id"')
        : Prisma.raw("NULL::uuid");
      const activityRows = await transaction.$queryRaw<ActivityRow[]>(Prisma.sql`
      SELECT a.id, a.slug, c.slug AS category_slug, a.location_name,
        ${meetingPointColumn} AS meeting_point, ${attractionIdColumn} AS attraction_id,
        a.status::text AS status, a.published_at, a.updated_at
      FROM activities AS a
      JOIN categories AS c ON c.id = a.category_id
      ORDER BY a.slug
    `);
      assertExactSlugs(
        activityRows.map(({ slug }) => slug),
        expectedActivitySlugs,
        "activity",
      );

      const attractionsBySlug = new Map(attractionRows.map((row) => [row.slug, row]));
      const activitiesBySlug = new Map(activityRows.map((row) => [row.slug, row]));
      const proposedAttractions = nairobiAttractionLocationCorrections.map((correction) => {
        const current = attractionsBySlug.get(correction.slug)!;
        if (
          current.category_slug !== attractionCategoryBySlug.get(current.slug) ||
          current.status !== expectedAttractionStatus.get(current.slug) ||
          (current.status === "PUBLISHED" && current.published_at === null) ||
          (current.status === "DRAFT" && current.published_at !== null) ||
          current.location_name !== "Nairobi" ||
          current.address !== null ||
          current.visitor_access_information !== null
        ) {
          throw new Error(`Unexpected pre-update state for attraction ${current.slug}.`);
        }
        return {
          id: current.id,
          slug: current.slug,
          category: current.category_slug,
          status: current.status,
          current: {
            locationName: current.location_name,
            address: current.address,
            visitorAccessInformation: current.visitor_access_information,
            updatedAt: current.updated_at,
          },
          proposed: {
            locationName: correction.locationName,
            address: correction.address,
            visitorAccessInformation: correction.visitorAccessInformation,
            updatedAt: "preserve existing value",
          },
        };
      });

      const proposedActivities = nairobiActivityVenueLinks.map((link) => {
        const current = activitiesBySlug.get(link.activitySlug)!;
        const venue = attractionsBySlug.get(link.attractionSlug)!;
        if (
          current.category_slug !== activityCategoryBySlug.get(current.slug) ||
          current.status !== expectedActivityStatus.get(current.slug) ||
          (current.status === "PUBLISHED" && current.published_at === null) ||
          (current.status === "DRAFT" && current.published_at !== null) ||
          current.location_name !== "Nairobi" ||
          current.meeting_point !== null ||
          current.attraction_id !== null
        ) {
          throw new Error(`Unexpected pre-update state for activity ${current.slug}.`);
        }
        return {
          id: current.id,
          slug: current.slug,
          category: current.category_slug,
          status: current.status,
          current: {
            locationName: current.location_name,
            meetingPoint: current.meeting_point,
            attractionId: current.attraction_id,
            updatedAt: current.updated_at,
          },
          proposed: {
            locationName: null,
            meetingPoint: null,
            attractionId: venue.id,
            attractionSlug: venue.slug,
            updatedAt: "preserve existing value",
          },
        };
      });

      const preservationCounts = await transaction.$queryRaw<
        Array<{
          users: number;
          tourist_profiles: number;
          guide_profiles: number;
          attraction_sources: number;
          activity_sources: number;
        }>
      >`
      SELECT
        (SELECT count(*)::int FROM users) AS users,
        (SELECT count(*)::int FROM tourist_profiles) AS tourist_profiles,
        (SELECT count(*)::int FROM guide_profiles) AS guide_profiles,
        (SELECT count(*)::int FROM attraction_sources) AS attraction_sources,
        (SELECT count(*)::int FROM activity_sources) AS activity_sources
    `;

      return {
        databaseName: identity[0]!.database_name,
        readOnly: true,
        locationSchemaReady,
        categories: categoryRows.map(({ id, slug, is_active }) => ({
          id,
          slug,
          isActive: is_active,
        })),
        attractions: proposedAttractions,
        activities: proposedActivities,
        preservedRecordCounts: preservationCounts[0],
        writesPerformed: false,
      };
    },
    { timeout: 30_000 },
  );
}

try {
  const preview = await createReadOnlyPreview();
  console.log(JSON.stringify(preview, null, 2));
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Read-only location preview failed; details withheld.",
  );
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
