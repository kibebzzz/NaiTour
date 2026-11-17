import type { Prisma, PrismaClient } from "../generated/prisma/client.ts";
import { parseTourismContentManifest, tourismContentManifest } from "./tourism-content.ts";

type ImportTransaction = Prisma.TransactionClient;
type ImportDatabase = Pick<PrismaClient, "$transaction">;

export type ImportConflict = {
  type: "category" | "attraction" | "activity";
  slug: string;
  reason: string;
};

export type TourismImportSummary = {
  dryRun: boolean;
  categories: { created: number; existing: number };
  attractions: { created: number; existing: number };
  activities: { created: number; existing: number };
  sources: { created: number; planned: number };
  conflicts: ImportConflict[];
};

export class TourismImportConflictError extends Error {
  constructor() {
    super("An existing category slug has a different name; no import records were written.");
    this.name = "TourismImportConflictError";
  }
}

function sourceData(
  sources: { url: string; publisher: string; verifiedAt: string; supportedFacts: string[] }[],
) {
  return sources.map((source) => ({
    sourceUrl: source.url,
    publisher: source.publisher,
    verifiedAt: new Date(`${source.verifiedAt}T00:00:00.000Z`),
    supportedFacts: source.supportedFacts,
  }));
}

async function findAttraction(
  transaction: ImportTransaction,
  slug: string,
): Promise<{ id: string; name: string } | null> {
  return transaction.attraction.findUnique({ where: { slug }, select: { id: true, name: true } });
}

async function findActivity(
  transaction: ImportTransaction,
  slug: string,
): Promise<{ id: string; name: string } | null> {
  return transaction.activity.findUnique({ where: { slug }, select: { id: true, name: true } });
}

export async function importTourismContent(
  database: ImportDatabase,
  options: { apply: boolean; manifest?: unknown },
): Promise<TourismImportSummary> {
  const manifest = parseTourismContentManifest(options.manifest ?? tourismContentManifest);

  return database.$transaction(async (transaction) => {
    const summary: TourismImportSummary = {
      dryRun: !options.apply,
      categories: { created: 0, existing: 0 },
      attractions: { created: 0, existing: 0 },
      activities: { created: 0, existing: 0 },
      sources: { created: 0, planned: 0 },
      conflicts: [],
    };

    const existingCategories = new Map<
      string,
      { id: string; name: string; isActive: boolean } | null
    >();
    for (const category of manifest.categories) {
      const existing = await transaction.category.findUnique({
        where: { slug: category.slug },
        select: { id: true, name: true, isActive: true },
      });
      existingCategories.set(category.slug, existing);
      if (existing) {
        summary.categories.existing += 1;
        if (existing.name !== category.name) {
          summary.conflicts.push({
            type: "category",
            slug: category.slug,
            reason: "Existing category name differs from the manifest.",
          });
        }
      } else {
        summary.categories.created += 1;
      }
    }

    const existingAttractions = new Map<string, { id: string; name: string } | null>();
    for (const attraction of manifest.attractions) {
      const existing = await findAttraction(transaction, attraction.slug);
      existingAttractions.set(attraction.slug, existing);
      if (existing) {
        summary.attractions.existing += 1;
        if (existing.name !== attraction.name) {
          summary.conflicts.push({
            type: "attraction",
            slug: attraction.slug,
            reason: "Existing attraction name differs; it will be left unchanged.",
          });
        }
      } else {
        summary.attractions.created += 1;
        summary.sources.planned += attraction.sources.length;
      }
    }

    const existingActivities = new Map<string, { id: string; name: string } | null>();
    for (const activity of manifest.activities) {
      const existing = await findActivity(transaction, activity.slug);
      existingActivities.set(activity.slug, existing);
      if (existing) {
        summary.activities.existing += 1;
        if (existing.name !== activity.name) {
          summary.conflicts.push({
            type: "activity",
            slug: activity.slug,
            reason: "Existing activity name differs; it will be left unchanged.",
          });
        }
      } else {
        summary.activities.created += 1;
        summary.sources.planned += activity.sources.length;
      }
    }

    if (!options.apply) return summary;
    if (summary.conflicts.some((conflict) => conflict.type === "category")) {
      throw new TourismImportConflictError();
    }

    const categoryIds = new Map<string, string>();
    for (const category of manifest.categories) {
      const existing = existingCategories.get(category.slug);
      const row =
        existing ??
        (await transaction.category.create({
          data: {
            slug: category.slug,
            name: category.name,
            ...(category.description ? { description: category.description } : {}),
            isActive: false,
          },
          select: { id: true },
        }));
      categoryIds.set(category.slug, row.id);
    }

    for (const attraction of manifest.attractions) {
      if (existingAttractions.get(attraction.slug)) continue;
      const row = await transaction.attraction.create({
        data: {
          slug: attraction.slug,
          name: attraction.name,
          description: attraction.description,
          ...(attraction.locationName ? { locationName: attraction.locationName } : {}),
          categoryId: categoryIds.get(attraction.categorySlug)!,
          status: "DRAFT",
          publishedAt: null,
        },
        select: { id: true },
      });
      await transaction.attractionSource.createMany({
        data: sourceData(attraction.sources).map((source) => ({ ...source, attractionId: row.id })),
      });
      summary.sources.created += attraction.sources.length;
    }

    for (const activity of manifest.activities) {
      if (existingActivities.get(activity.slug)) continue;
      const row = await transaction.activity.create({
        data: {
          slug: activity.slug,
          name: activity.name,
          description: activity.description,
          ...(activity.locationName ? { locationName: activity.locationName } : {}),
          categoryId: categoryIds.get(activity.categorySlug)!,
          status: "DRAFT",
          publishedAt: null,
        },
        select: { id: true },
      });
      await transaction.activitySource.createMany({
        data: sourceData(activity.sources).map((source) => ({ ...source, activityId: row.id })),
      });
      summary.sources.created += activity.sources.length;
    }

    return summary;
  });
}
