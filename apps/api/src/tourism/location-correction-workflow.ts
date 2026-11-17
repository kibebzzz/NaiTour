import { Prisma } from "../generated/prisma/client.ts";
import {
  nairobiActivityVenueLinks,
  nairobiAttractionLocationCorrections,
} from "./location-corrections.ts";
import { tourismContentManifest } from "../scripts/tourism-content.ts";

export type LocationContentStatus = "DRAFT" | "PUBLISHED";

export class SafeLocationCorrectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SafeLocationCorrectionError";
  }
}

export const developmentConfirmationPhrase = "APPLY NAITOUR_DEV LOCATION CORRECTIONS";

export function isDevelopmentConfirmationAccepted(answer: string): boolean {
  return answer === developmentConfirmationPhrase;
}

export type LocationCorrectionPlan = {
  databaseName: "naitour_dev" | "naitour_test";
  requireExactDatabaseContent: boolean;
  categories: Array<{ id: string; slug: string; isActive: boolean }>;
  attractions: Array<{
    id: string;
    slug: string;
    categorySlug: string;
    status: LocationContentStatus;
    locationName: string;
    address: string | null;
    visitorAccessInformation: string | null;
  }>;
  activities: Array<{
    id: string;
    slug: string;
    categorySlug: string;
    status: LocationContentStatus;
    attractionId: string;
    attractionSlug: string;
  }>;
};

const developmentCategoryIds: Record<string, string> = {
  "art-architecture": "ef0c4d37-9a72-4388-b1ee-1d022f125182",
  "gardens-urban-nature": "634c593c-658a-4324-b260-a01f52b354bf",
  "guided-tours-learning": "0014ab52-47e7-48ae-a91a-f8d00b041612",
  "museums-heritage": "06bddebf-2961-423c-9dc8-383d68e975a9",
  "outdoor-activities": "fe9a85bc-55e6-4c5b-8c61-9b80c781a936",
  "parks-nature": "194873c9-a644-4e75-9358-445e1a145f2e",
  "wildlife-conservation": "2d2d6d4a-13d7-4c04-a080-2dc8eebf117e",
};

const developmentAttractionIds: Record<string, string> = {
  "nairobi-national-park": "0dfaa768-f2db-4d3b-9b0c-812966e210af",
  "nairobi-safari-walk": "41419e3e-eebc-4c7b-aad6-e8b571ce8188",
  "nairobi-animal-orphanage": "b4abb9e7-1081-4f63-8aad-79abcd7d3cad",
  "nairobi-national-museum": "497dbc27-0742-4703-92e5-fd3d6d7af9eb",
  "nairobi-gallery": "4b8551b0-e08f-4712-8a66-967a240853f4",
  "karen-blixen-museum": "25a86f57-26b9-431e-8d4a-5c0c27694ac8",
  "nairobi-arboretum": "bf03fa36-feb9-45b8-be88-78b3a915fcff",
  "karura-forest": "b13a3688-0e2b-400a-bc5f-22277ab832ac",
  "giraffe-centre": "f5c89a10-09e2-4315-869f-43392215ad56",
  "sheldrick-wildlife-trust-nairobi-nursery": "df3bf5a5-1abd-4c2c-a0fd-c9b4eb8f837b",
};

const developmentActivityIds: Record<string, string> = {
  "nairobi-national-park-game-drive": "bd9eb025-99e1-4e53-8d47-4a0e84cd3cbe",
  "nairobi-animal-orphanage-guided-education-visit": "3d04af36-34d6-4eaf-b530-a21ee9172883",
  "nairobi-arboretum-self-guided-tree-walk": "3cbb9af4-add2-454a-8ca8-eb7268ce7657",
  "karura-forest-walking-jogging": "6374aadf-4657-46ee-ba8d-864068a7e6ec",
  "karura-forest-trail-biking": "88a7feca-cf89-4370-b59e-061c8f303818",
  "karura-forest-birdwatching": "f4781283-4995-402b-b7f7-14f53897a140",
  "karen-blixen-museum-guided-tour": "a83da60a-b733-4098-a438-1831db167468",
  "giraffe-centre-conservation-learning-visit": "ffa690c3-42ce-4203-ba8d-90d05d7fded8",
  "sheldrick-nairobi-nursery-prebooked-visit": "9af0661f-83fb-44ff-8f71-1b42349833ca",
};

const attractionCategoryBySlug = new Map(
  tourismContentManifest.attractions.map(({ slug, categorySlug }) => [slug, categorySlug]),
);
const activityCategoryBySlug = new Map(
  tourismContentManifest.activities.map(({ slug, categorySlug }) => [slug, categorySlug]),
);
const developmentDraftAttractions = new Set(["sheldrick-wildlife-trust-nairobi-nursery"]);
const developmentDraftActivities = new Set([
  "nairobi-arboretum-self-guided-tree-walk",
  "sheldrick-nairobi-nursery-prebooked-visit",
]);

export const developmentLocationCorrectionPlan: LocationCorrectionPlan = {
  databaseName: "naitour_dev",
  requireExactDatabaseContent: true,
  categories: Object.entries(developmentCategoryIds).map(([slug, id]) => ({
    id,
    slug,
    isActive: true,
  })),
  attractions: nairobiAttractionLocationCorrections.map((correction) => ({
    id: developmentAttractionIds[correction.slug]!,
    slug: correction.slug,
    categorySlug: attractionCategoryBySlug.get(correction.slug)!,
    status: developmentDraftAttractions.has(correction.slug) ? "DRAFT" : "PUBLISHED",
    locationName: correction.locationName,
    address: correction.address,
    visitorAccessInformation: correction.visitorAccessInformation,
  })),
  activities: nairobiActivityVenueLinks.map((link) => ({
    id: developmentActivityIds[link.activitySlug]!,
    slug: link.activitySlug,
    categorySlug: activityCategoryBySlug.get(link.activitySlug)!,
    status: developmentDraftActivities.has(link.activitySlug) ? "DRAFT" : "PUBLISHED",
    attractionId: developmentAttractionIds[link.attractionSlug]!,
    attractionSlug: link.attractionSlug,
  })),
};

const categorySelect = {
  id: true,
  slug: true,
  name: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CategorySelect;

const attractionSelect = {
  id: true,
  slug: true,
  name: true,
  description: true,
  locationName: true,
  address: true,
  visitorAccessInformation: true,
  categoryId: true,
  imageReferences: true,
  operatingHours: true,
  entryFee: true,
  currency: true,
  status: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { slug: true } },
} satisfies Prisma.AttractionSelect;

const activitySelect = {
  id: true,
  slug: true,
  name: true,
  description: true,
  locationName: true,
  meetingPoint: true,
  attractionId: true,
  categoryId: true,
  imageReferences: true,
  price: true,
  currency: true,
  durationMinutes: true,
  status: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { slug: true } },
  attraction: { select: { slug: true } },
} satisfies Prisma.ActivitySelect;

type CategoryRow = Prisma.CategoryGetPayload<{ select: typeof categorySelect }>;
type AttractionRow = Prisma.AttractionGetPayload<{ select: typeof attractionSelect }>;
type ActivityRow = Prisma.ActivityGetPayload<{ select: typeof activitySelect }>;

type DatabaseSnapshot = {
  categories: CategoryRow[];
  attractions: AttractionRow[];
  activities: ActivityRow[];
  attractionSources: unknown[];
  activitySources: unknown[];
  users: unknown[];
  touristProfiles: unknown[];
  guideProfiles: unknown[];
};

function assertUnique(values: string[], label: string): void {
  if (new Set(values).size !== values.length) {
    throw new SafeLocationCorrectionError(`Correction plan contains duplicate ${label}.`);
  }
}

export function assertLocalDevelopmentDatabaseUrl(databaseUrl: string): void {
  let target: URL;
  try {
    target = new URL(databaseUrl);
  } catch {
    throw new SafeLocationCorrectionError(
      "DATABASE_URL is not a valid local development database URL.",
    );
  }
  if (
    !["postgres:", "postgresql:"].includes(target.protocol) ||
    target.pathname !== "/naitour_dev" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)
  ) {
    throw new SafeLocationCorrectionError(
      "Development location updates are restricted to local naitour_dev.",
    );
  }
}

export function validateCorrectionPlan(plan: LocationCorrectionPlan): void {
  assertUnique(
    plan.categories.map(({ slug }) => slug),
    "category slugs",
  );
  assertUnique(
    plan.categories.map(({ id }) => id),
    "category IDs",
  );
  assertUnique(
    plan.attractions.map(({ slug }) => slug),
    "attraction slugs",
  );
  assertUnique(
    plan.attractions.map(({ id }) => id),
    "attraction IDs",
  );
  assertUnique(
    plan.activities.map(({ slug }) => slug),
    "activity slugs",
  );
  assertUnique(
    plan.activities.map(({ id }) => id),
    "activity IDs",
  );

  const categoryIds = new Map(plan.categories.map(({ slug, id }) => [slug, id]));
  const attractionIds = new Map(plan.attractions.map(({ slug, id }) => [slug, id]));
  if (
    plan.categories.length === 0 ||
    plan.attractions.length === 0 ||
    plan.activities.length === 0 ||
    plan.attractions.some((row) => !categoryIds.has(row.categorySlug)) ||
    plan.activities.some(
      (row) =>
        !categoryIds.has(row.categorySlug) ||
        attractionIds.get(row.attractionSlug) !== row.attractionId,
    )
  ) {
    throw new SafeLocationCorrectionError(
      "Correction plan has incomplete category or venue relationships.",
    );
  }
}

async function readDatabaseName(transaction: Prisma.TransactionClient): Promise<string> {
  const rows = await transaction.$queryRaw<Array<{ database_name: string }>>`
    SELECT current_database() AS database_name
  `;
  return rows[0]?.database_name ?? "";
}

async function readSnapshot(
  transaction: Prisma.TransactionClient,
  plan: LocationCorrectionPlan,
): Promise<DatabaseSnapshot> {
  const categoryIds = plan.categories.map(({ id }) => id);
  const attractionIds = plan.attractions.map(({ id }) => id);
  const activityIds = plan.activities.map(({ id }) => id);
  const [
    categories,
    attractions,
    activities,
    attractionSources,
    activitySources,
    users,
    touristProfiles,
    guideProfiles,
  ] = await Promise.all([
    transaction.category.findMany({
      where: plan.requireExactDatabaseContent ? {} : { id: { in: categoryIds } },
      orderBy: { slug: "asc" },
      select: categorySelect,
    }),
    transaction.attraction.findMany({
      where: plan.requireExactDatabaseContent ? {} : { id: { in: attractionIds } },
      orderBy: { slug: "asc" },
      select: attractionSelect,
    }),
    transaction.activity.findMany({
      where: plan.requireExactDatabaseContent ? {} : { id: { in: activityIds } },
      orderBy: { slug: "asc" },
      select: activitySelect,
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
        createdAt: true,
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
        createdAt: true,
      },
    }),
    transaction.user.findMany({
      orderBy: { id: "asc" },
      select: { id: true, role: true, isActive: true, createdAt: true, updatedAt: true },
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

  return {
    categories,
    attractions,
    activities,
    attractionSources,
    activitySources,
    users,
    touristProfiles,
    guideProfiles,
  };
}

function assertExactRows<T extends { id: string; slug: string }>(
  actual: T[],
  expected: Array<{ id: string; slug: string }>,
  label: string,
): void {
  if (
    actual.length !== expected.length ||
    expected.some((entry) => !actual.some((row) => row.id === entry.id && row.slug === entry.slug))
  ) {
    throw new SafeLocationCorrectionError(
      `Unexpected ${label} IDs or slugs; no location changes were committed.`,
    );
  }
}

function assertStatusAndPublicationTime(
  status: string,
  publishedAt: Date | null,
  expectedStatus: LocationContentStatus,
  slug: string,
): void {
  if (
    status !== expectedStatus ||
    (expectedStatus === "PUBLISHED" && publishedAt === null) ||
    (expectedStatus === "DRAFT" && publishedAt !== null)
  ) {
    throw new SafeLocationCorrectionError(
      `Unexpected publication state for ${slug}; no location changes were committed.`,
    );
  }
}

function attractionIsBaseline(row: AttractionRow): boolean {
  return (
    row.locationName === "Nairobi" && row.address === null && row.visitorAccessInformation === null
  );
}

function attractionIsCorrected(
  row: AttractionRow,
  planRow: LocationCorrectionPlan["attractions"][number],
): boolean {
  return (
    row.locationName === planRow.locationName &&
    row.address === planRow.address &&
    row.visitorAccessInformation === planRow.visitorAccessInformation
  );
}

function activityIsBaseline(row: ActivityRow): boolean {
  return row.locationName === "Nairobi" && row.meetingPoint === null && row.attractionId === null;
}

function activityIsCorrected(
  row: ActivityRow,
  planRow: LocationCorrectionPlan["activities"][number],
): boolean {
  return (
    row.locationName === null &&
    row.meetingPoint === null &&
    row.attractionId === planRow.attractionId
  );
}

function omitApprovedLocationFields(value: unknown): string {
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

function statusCounts(rows: Array<{ status: string }>) {
  return rows.reduce(
    (counts, row) => {
      counts[row.status] = (counts[row.status] ?? 0) + 1;
      return counts;
    },
    {} as Record<string, number>,
  );
}

function validateSnapshot(
  snapshot: DatabaseSnapshot,
  plan: LocationCorrectionPlan,
  requireApplied: boolean,
): { attractionPending: string[]; activityPending: string[] } {
  validateCorrectionPlan(plan);
  assertExactRows(snapshot.categories, plan.categories, "category");
  assertExactRows(snapshot.attractions, plan.attractions, "attraction");
  assertExactRows(snapshot.activities, plan.activities, "activity");

  const categoryBySlug = new Map(snapshot.categories.map((row) => [row.slug, row]));
  for (const expected of plan.categories) {
    const actual = categoryBySlug.get(expected.slug);
    if (!actual || actual.id !== expected.id || actual.isActive !== expected.isActive) {
      throw new SafeLocationCorrectionError(
        `Unexpected category state for ${expected.slug}; no location changes were committed.`,
      );
    }
  }

  const attractionBySlug = new Map(snapshot.attractions.map((row) => [row.slug, row]));
  const attractionPending: string[] = [];
  for (const expected of plan.attractions) {
    const actual = attractionBySlug.get(expected.slug)!;
    assertStatusAndPublicationTime(
      actual.status,
      actual.publishedAt,
      expected.status,
      expected.slug,
    );
    if (
      actual.category.slug !== expected.categorySlug ||
      actual.categoryId !== categoryBySlug.get(expected.categorySlug)?.id
    ) {
      throw new SafeLocationCorrectionError(
        `Unexpected category relationship for attraction ${expected.slug}.`,
      );
    }
    if (attractionIsCorrected(actual, expected)) continue;
    if (!attractionIsBaseline(actual) || requireApplied) {
      throw new SafeLocationCorrectionError(
        `Unexpected location fields for attraction ${expected.slug}; no changes committed.`,
      );
    }
    attractionPending.push(expected.slug);
  }

  const activityBySlug = new Map(snapshot.activities.map((row) => [row.slug, row]));
  const activityPending: string[] = [];
  for (const expected of plan.activities) {
    const actual = activityBySlug.get(expected.slug)!;
    assertStatusAndPublicationTime(
      actual.status,
      actual.publishedAt,
      expected.status,
      expected.slug,
    );
    if (
      actual.category.slug !== expected.categorySlug ||
      actual.categoryId !== categoryBySlug.get(expected.categorySlug)?.id ||
      attractionBySlug.get(expected.attractionSlug)?.id !== expected.attractionId
    ) {
      throw new SafeLocationCorrectionError(
        `Unexpected category or venue relationship for activity ${expected.slug}.`,
      );
    }
    if (activityIsCorrected(actual, expected)) continue;
    if (!activityIsBaseline(actual) || requireApplied) {
      throw new SafeLocationCorrectionError(
        `Unexpected location fields for activity ${expected.slug}; no changes committed.`,
      );
    }
    activityPending.push(expected.slug);
  }

  return { attractionPending, activityPending };
}

export async function previewLocationCorrectionPlan(
  transaction: Prisma.TransactionClient,
  plan: LocationCorrectionPlan,
) {
  const databaseName = await readDatabaseName(transaction);
  if (databaseName !== plan.databaseName) {
    throw new SafeLocationCorrectionError(
      `Connected database is not ${plan.databaseName}; no location changes were made.`,
    );
  }
  const snapshot = await readSnapshot(transaction, plan);
  const pending = validateSnapshot(snapshot, plan, false);
  const pendingAttractions = new Set(pending.attractionPending);
  const pendingActivities = new Set(pending.activityPending);
  const attractionsBySlug = new Map(snapshot.attractions.map((row) => [row.slug, row]));
  const activitiesBySlug = new Map(snapshot.activities.map((row) => [row.slug, row]));
  return {
    databaseName,
    readOnly: true,
    categories: snapshot.categories.map(({ id, slug, isActive }) => ({ id, slug, isActive })),
    attractions: plan.attractions.map((entry) => ({
      id: entry.id,
      slug: entry.slug,
      categorySlug: entry.categorySlug,
      status: entry.status,
      currentState: pendingAttractions.has(entry.slug) ? "reviewed baseline" : "already corrected",
      current: {
        locationName: attractionsBySlug.get(entry.slug)!.locationName,
        address: attractionsBySlug.get(entry.slug)!.address,
        visitorAccessInformation: attractionsBySlug.get(entry.slug)!.visitorAccessInformation,
      },
      proposed: {
        locationName: entry.locationName,
        address: entry.address,
        visitorAccessInformation: entry.visitorAccessInformation,
      },
    })),
    activities: plan.activities.map((entry) => ({
      id: entry.id,
      slug: entry.slug,
      categorySlug: entry.categorySlug,
      status: entry.status,
      currentState: pendingActivities.has(entry.slug) ? "reviewed baseline" : "already corrected",
      current: {
        locationName: activitiesBySlug.get(entry.slug)!.locationName,
        meetingPoint: activitiesBySlug.get(entry.slug)!.meetingPoint,
        attractionId: activitiesBySlug.get(entry.slug)!.attractionId,
        attractionSlug: activitiesBySlug.get(entry.slug)!.attraction?.slug ?? null,
      },
      proposed: {
        locationName: null,
        meetingPoint: null,
        attractionId: entry.attractionId,
        attractionSlug: entry.attractionSlug,
      },
    })),
    updateCounts: {
      attractions: pending.attractionPending.length,
      activities: pending.activityPending.length,
    },
    currentCounts: {
      categories: snapshot.categories.length,
      activeCategories: snapshot.categories.filter(({ isActive }) => isActive).length,
      attractionStatuses: statusCounts(snapshot.attractions),
      activityStatuses: statusCounts(snapshot.activities),
      users: snapshot.users.length,
      touristProfiles: snapshot.touristProfiles.length,
      guideProfiles: snapshot.guideProfiles.length,
      attractionSources: snapshot.attractionSources.length,
      activitySources: snapshot.activitySources.length,
    },
    writesPerformed: false,
  };
}

export async function applyLocationCorrectionPlan(
  transaction: Prisma.TransactionClient,
  plan: LocationCorrectionPlan,
) {
  const databaseName = await readDatabaseName(transaction);
  if (databaseName !== plan.databaseName) {
    throw new SafeLocationCorrectionError(
      `Connected database is not ${plan.databaseName}; no location changes were made.`,
    );
  }
  const before = await readSnapshot(transaction, plan);
  const pending = validateSnapshot(before, plan, false);
  const pendingAttractions = new Set(pending.attractionPending);
  const pendingActivities = new Set(pending.activityPending);
  const categoriesBySlug = new Map(before.categories.map((row) => [row.slug, row]));
  const attractionsBySlug = new Map(before.attractions.map((row) => [row.slug, row]));
  const activitiesBySlug = new Map(before.activities.map((row) => [row.slug, row]));

  for (const expected of plan.attractions) {
    if (!pendingAttractions.has(expected.slug)) continue;
    const current = attractionsBySlug.get(expected.slug)!;
    const result = await transaction.attraction.updateMany({
      where: {
        id: expected.id,
        slug: expected.slug,
        categoryId: categoriesBySlug.get(expected.categorySlug)!.id,
        status: expected.status,
        publishedAt: current.publishedAt,
        updatedAt: current.updatedAt,
        locationName: current.locationName,
        address: current.address,
        visitorAccessInformation: current.visitorAccessInformation,
      },
      data: {
        locationName: expected.locationName,
        address: expected.address,
        visitorAccessInformation: expected.visitorAccessInformation,
        updatedAt: current.updatedAt,
      },
    });
    if (result.count !== 1) {
      throw new SafeLocationCorrectionError(
        `Conditional update failed for attraction ${expected.slug}; transaction rolled back.`,
      );
    }
  }

  for (const expected of plan.activities) {
    if (!pendingActivities.has(expected.slug)) continue;
    const current = activitiesBySlug.get(expected.slug)!;
    const result = await transaction.activity.updateMany({
      where: {
        id: expected.id,
        slug: expected.slug,
        categoryId: categoriesBySlug.get(expected.categorySlug)!.id,
        status: expected.status,
        publishedAt: current.publishedAt,
        updatedAt: current.updatedAt,
        locationName: current.locationName,
        meetingPoint: current.meetingPoint,
        attractionId: current.attractionId,
      },
      data: {
        locationName: null,
        meetingPoint: null,
        attractionId: expected.attractionId,
        updatedAt: current.updatedAt,
      },
    });
    if (result.count !== 1) {
      throw new SafeLocationCorrectionError(
        `Conditional update failed for activity ${expected.slug}; transaction rolled back.`,
      );
    }
  }

  const after = await readSnapshot(transaction, plan);
  validateSnapshot(after, plan, true);
  const immutableSnapshots: Array<[string, unknown, unknown]> = [
    ["content fields outside the approved location set", before.attractions, after.attractions],
    ["activity fields outside the approved location set", before.activities, after.activities],
    ["categories", before.categories, after.categories],
    ["attraction sources", before.attractionSources, after.attractionSources],
    ["activity sources", before.activitySources, after.activitySources],
    ["user accounts", before.users, after.users],
    ["tourist profiles", before.touristProfiles, after.touristProfiles],
    ["guide profiles", before.guideProfiles, after.guideProfiles],
  ];
  for (const [label, previous, current] of immutableSnapshots) {
    if (omitApprovedLocationFields(previous) !== omitApprovedLocationFields(current)) {
      throw new SafeLocationCorrectionError(
        `Unexpected change to ${label}; transaction rolled back.`,
      );
    }
  }

  return {
    databaseName,
    updatedAttractions: pending.attractionPending.length,
    updatedActivities: pending.activityPending.length,
    categories: after.categories.length,
    activeCategories: after.categories.filter(({ isActive }) => isActive).length,
    attractionStatuses: statusCounts(after.attractions),
    activityStatuses: statusCounts(after.activities),
    excludedDraftAttractions: plan.attractions
      .filter(({ status }) => status === "DRAFT")
      .map(({ slug }) => slug),
    excludedDraftActivities: plan.activities
      .filter(({ status }) => status === "DRAFT")
      .map(({ slug }) => slug),
    publishedAtAndUpdatedAtPreserved: true,
    sourcesAccountsAndProfilesPreserved: true,
  };
}

export async function verifyLocationCorrectionPlan(
  transaction: Prisma.TransactionClient,
  plan: LocationCorrectionPlan,
) {
  const databaseName = await readDatabaseName(transaction);
  if (databaseName !== plan.databaseName) {
    throw new SafeLocationCorrectionError(
      `Connected database is not ${plan.databaseName}; verification stopped.`,
    );
  }
  const snapshot = await readSnapshot(transaction, plan);
  validateSnapshot(snapshot, plan, true);
  return {
    databaseName,
    verified: true,
    activeCategories: snapshot.categories.filter(({ isActive }) => isActive).length,
    categories: snapshot.categories.length,
    attractionStatuses: statusCounts(snapshot.attractions),
    activityStatuses: statusCounts(snapshot.activities),
    venueLinks: snapshot.activities.filter(({ attractionId }) => attractionId !== null).length,
    excludedDraftAttractions: plan.attractions
      .filter(({ status }) => status === "DRAFT")
      .map(({ slug }) => slug),
    excludedDraftActivities: plan.activities
      .filter(({ status }) => status === "DRAFT")
      .map(({ slug }) => slug),
    writesPerformed: false,
  };
}

validateCorrectionPlan(developmentLocationCorrectionPlan);
