import { prisma } from "../db/prisma.ts";
import {
  assertTestDatabaseName,
  nairobiActivityVenueLinks,
  nairobiAttractionLocationCorrections,
} from "../tourism/location-corrections.ts";
import { tourismContentManifest } from "./tourism-content.ts";

const expectedAttractionSlugs = nairobiAttractionLocationCorrections.map(({ slug }) => slug).sort();
const expectedActivitySlugs = nairobiActivityVenueLinks
  .map(({ activitySlug }) => activitySlug)
  .sort();
const expectedCategorySlugs = tourismContentManifest.categories.map(({ slug }) => slug).sort();
const expectedAttractionCategories = new Map(
  tourismContentManifest.attractions.map(({ slug, categorySlug }) => [slug, categorySlug]),
);
const expectedActivityCategories = new Map(
  tourismContentManifest.activities.map(({ slug, categorySlug }) => [slug, categorySlug]),
);

function assertExactSlugs(actualSlugs: string[], expectedSlugs: string[], recordType: string) {
  const actual = [...actualSlugs].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expectedSlugs)) {
    throw new Error(`Expected exactly the researched ${recordType} slugs in naitour_test.`);
  }
}

function stringifyNonLocationFields(value: unknown): string {
  const locationFields = new Set([
    "locationName",
    "address",
    "visitorAccessInformation",
    "meetingPoint",
    "attractionId",
    "attraction",
  ]);
  return JSON.stringify(value, (key, nestedValue) =>
    locationFields.has(key) ? undefined : nestedValue,
  );
}

async function assertIsolatedDatabase() {
  const rows = await prisma.$queryRaw<Array<{ database_name: string }>>`
    SELECT current_database() AS database_name
  `;
  assertTestDatabaseName(rows[0]?.database_name ?? "");
}

async function applyTestCorrections() {
  await assertIsolatedDatabase();

  return prisma.$transaction(async (transaction) => {
    const identity = await transaction.$queryRaw<Array<{ database_name: string }>>`
      SELECT current_database() AS database_name
    `;
    assertTestDatabaseName(identity[0]?.database_name ?? "");

    const [
      attractionsBefore,
      activitiesBefore,
      categoriesBefore,
      attractionSourcesBefore,
      activitySourcesBefore,
      usersBefore,
      touristProfilesBefore,
      guideProfilesBefore,
    ] = await Promise.all([
      transaction.attraction.findMany({
        orderBy: { slug: "asc" },
        select: {
          id: true,
          slug: true,
          name: true,
          description: true,
          categoryId: true,
          imageReferences: true,
          operatingHours: true,
          entryFee: true,
          currency: true,
          status: true,
          publishedAt: true,
          createdAt: true,
          updatedAt: true,
          locationName: true,
          address: true,
          visitorAccessInformation: true,
          category: { select: { slug: true } },
        },
      }),
      transaction.activity.findMany({
        orderBy: { slug: "asc" },
        select: {
          id: true,
          slug: true,
          name: true,
          description: true,
          categoryId: true,
          imageReferences: true,
          price: true,
          currency: true,
          durationMinutes: true,
          status: true,
          publishedAt: true,
          createdAt: true,
          updatedAt: true,
          locationName: true,
          meetingPoint: true,
          category: { select: { slug: true } },
          attraction: { select: { slug: true } },
        },
      }),
      transaction.category.findMany({
        orderBy: { slug: "asc" },
        select: {
          id: true,
          slug: true,
          name: true,
          description: true,
          isActive: true,
          createdAt: true,
        },
      }),
      transaction.attractionSource.findMany({
        orderBy: { id: "asc" },
        select: {
          id: true,
          attractionId: true,
          sourceUrl: true,
          publisher: true,
          verifiedAt: true,
          supportedFacts: true,
        },
      }),
      transaction.activitySource.findMany({
        orderBy: { id: "asc" },
        select: {
          id: true,
          activityId: true,
          sourceUrl: true,
          publisher: true,
          verifiedAt: true,
          supportedFacts: true,
        },
      }),
      transaction.user.findMany({
        orderBy: { id: "asc" },
        select: {
          id: true,
          role: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      transaction.touristProfile.findMany({
        orderBy: { userId: "asc" },
        select: { userId: true, displayName: true, phone: true, createdAt: true, updatedAt: true },
      }),
      transaction.guideProfile.findMany({
        orderBy: { userId: "asc" },
        select: {
          userId: true,
          displayName: true,
          bio: true,
          phone: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);

    assertExactSlugs(
      attractionsBefore.map(({ slug }) => slug),
      expectedAttractionSlugs,
      "attraction",
    );
    assertExactSlugs(
      activitiesBefore.map(({ slug }) => slug),
      expectedActivitySlugs,
      "activity",
    );
    assertExactSlugs(
      categoriesBefore.map(({ slug }) => slug),
      expectedCategorySlugs,
      "category",
    );
    if (
      categoriesBefore.some(({ isActive }) => isActive) ||
      attractionsBefore.some(({ status, publishedAt }) => status !== "DRAFT" || publishedAt) ||
      activitiesBefore.some(({ status, publishedAt }) => status !== "DRAFT" || publishedAt)
    ) {
      throw new Error("Unexpected test publication state in naitour_test; no corrections applied.");
    }

    for (const attraction of attractionsBefore) {
      if (attraction.category.slug !== expectedAttractionCategories.get(attraction.slug)) {
        throw new Error("Unexpected attraction category in naitour_test; no corrections applied.");
      }
    }
    for (const activity of activitiesBefore) {
      if (activity.category.slug !== expectedActivityCategories.get(activity.slug)) {
        throw new Error("Unexpected activity category in naitour_test; no corrections applied.");
      }
    }

    let updatedAttractions = 0;
    for (const correction of nairobiAttractionLocationCorrections) {
      const existing = attractionsBefore.find(({ slug }) => slug === correction.slug);
      if (!existing) {
        throw new Error(
          "An expected attraction is missing from naitour_test; no corrections applied.",
        );
      }
      if (
        existing?.locationName === correction.locationName &&
        existing.address === correction.address &&
        existing.visitorAccessInformation === correction.visitorAccessInformation
      ) {
        continue;
      }
      await transaction.attraction.update({
        where: { slug: correction.slug },
        data: {
          locationName: correction.locationName,
          address: correction.address,
          visitorAccessInformation: correction.visitorAccessInformation,
          updatedAt: existing.updatedAt,
        },
      });
      updatedAttractions += 1;
    }

    let updatedActivities = 0;
    for (const link of nairobiActivityVenueLinks) {
      const existing = activitiesBefore.find(({ slug }) => slug === link.activitySlug);
      if (!existing) {
        throw new Error(
          "An expected activity is missing from naitour_test; no corrections applied.",
        );
      }
      if (
        existing?.locationName === null &&
        existing.meetingPoint === null &&
        existing.attraction?.slug === link.attractionSlug
      ) {
        continue;
      }
      await transaction.activity.update({
        where: { slug: link.activitySlug },
        data: {
          locationName: null,
          meetingPoint: null,
          attraction: { connect: { slug: link.attractionSlug } },
          updatedAt: existing.updatedAt,
        },
      });
      updatedActivities += 1;
    }

    const [
      attractionsAfter,
      activitiesAfter,
      categoriesAfter,
      attractionSourcesAfter,
      activitySourcesAfter,
      usersAfter,
      touristProfilesAfter,
      guideProfilesAfter,
    ] = await Promise.all([
      transaction.attraction.findMany({
        orderBy: { slug: "asc" },
        select: {
          id: true,
          slug: true,
          name: true,
          description: true,
          categoryId: true,
          imageReferences: true,
          operatingHours: true,
          entryFee: true,
          currency: true,
          status: true,
          publishedAt: true,
          createdAt: true,
          updatedAt: true,
          locationName: true,
          address: true,
          visitorAccessInformation: true,
          category: { select: { slug: true } },
        },
      }),
      transaction.activity.findMany({
        orderBy: { slug: "asc" },
        select: {
          id: true,
          slug: true,
          name: true,
          description: true,
          categoryId: true,
          imageReferences: true,
          price: true,
          currency: true,
          durationMinutes: true,
          status: true,
          publishedAt: true,
          createdAt: true,
          updatedAt: true,
          locationName: true,
          meetingPoint: true,
          attractionId: true,
          category: { select: { slug: true } },
          attraction: { select: { slug: true } },
        },
      }),
      transaction.category.findMany({
        orderBy: { slug: "asc" },
        select: {
          id: true,
          slug: true,
          name: true,
          description: true,
          isActive: true,
          createdAt: true,
        },
      }),
      transaction.attractionSource.findMany({
        orderBy: { id: "asc" },
        select: {
          id: true,
          attractionId: true,
          sourceUrl: true,
          publisher: true,
          verifiedAt: true,
          supportedFacts: true,
        },
      }),
      transaction.activitySource.findMany({
        orderBy: { id: "asc" },
        select: {
          id: true,
          activityId: true,
          sourceUrl: true,
          publisher: true,
          verifiedAt: true,
          supportedFacts: true,
        },
      }),
      transaction.user.findMany({
        orderBy: { id: "asc" },
        select: {
          id: true,
          role: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      transaction.touristProfile.findMany({
        orderBy: { userId: "asc" },
        select: { userId: true, displayName: true, phone: true, createdAt: true, updatedAt: true },
      }),
      transaction.guideProfile.findMany({
        orderBy: { userId: "asc" },
        select: {
          userId: true,
          displayName: true,
          bio: true,
          phone: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);

    const unchangedSnapshots = [
      ["attraction core fields", attractionsBefore, attractionsAfter],
      ["activity core fields", activitiesBefore, activitiesAfter],
      ["categories", categoriesBefore, categoriesAfter],
      ["attraction source records", attractionSourcesBefore, attractionSourcesAfter],
      ["activity source records", activitySourcesBefore, activitySourcesAfter],
      ["users", usersBefore, usersAfter],
      ["tourist profiles", touristProfilesBefore, touristProfilesAfter],
      ["guide profiles", guideProfilesBefore, guideProfilesAfter],
    ] as const;
    for (const [label, before, after] of unchangedSnapshots) {
      if (stringifyNonLocationFields(before) !== stringifyNonLocationFields(after)) {
        throw new Error(
          `Location correction unexpectedly changed ${label}; transaction rolled back.`,
        );
      }
    }

    const expectedAttractions = new Map(
      nairobiAttractionLocationCorrections.map((record) => [record.slug, record]),
    );
    for (const attraction of attractionsAfter) {
      const expected = expectedAttractions.get(attraction.slug);
      if (
        !expected ||
        attraction.category.slug !== expectedAttractionCategories.get(attraction.slug) ||
        attraction.locationName !== expected.locationName ||
        attraction.address !== expected.address ||
        attraction.visitorAccessInformation !== expected.visitorAccessInformation
      ) {
        throw new Error(
          "Attraction location correction verification failed; transaction rolled back.",
        );
      }
    }

    const expectedLinks = new Map<string, string>(
      nairobiActivityVenueLinks.map((record) => [record.activitySlug, record.attractionSlug]),
    );
    for (const activity of activitiesAfter) {
      if (
        activity.category.slug !== expectedActivityCategories.get(activity.slug) ||
        activity.locationName !== null ||
        activity.meetingPoint !== null ||
        activity.attraction?.slug !== expectedLinks.get(activity.slug)
      ) {
        throw new Error("Activity venue link verification failed; transaction rolled back.");
      }
    }

    return {
      databaseName: identity[0]!.database_name,
      attractions: attractionsAfter.length,
      activities: activitiesAfter.length,
      venueLinks: activitiesAfter.filter(({ attractionId }) => attractionId !== null).length,
      updatedAttractions,
      updatedActivities,
    };
  });
}

try {
  const result = await applyTestCorrections();
  console.log(
    `Verified test-only location data in ${result.databaseName}: ${result.attractions} attractions, ${result.activities} activities, ${result.venueLinks} activity-to-attraction links; updated ${result.updatedAttractions} attraction rows and ${result.updatedActivities} activity rows.`,
  );
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message
      : "Test-only tourism location corrections failed; details withheld.",
  );
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
