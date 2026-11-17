import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import {
  normalizeLocationSearchTerm,
  supportedLocationApostrophes,
} from "./location-corrections.ts";
import { withEffectiveActivityLocation } from "./activity-location.ts";

type DiscoveryFilters = {
  page: number;
  pageSize: number;
  q?: string;
  category?: string;
  location?: string;
  minPrice?: number;
  maxPrice?: number;
  minDuration?: number;
  maxDuration?: number;
};

type Resource = "attractions" | "activities";

function escapeLikePattern(value: string): string {
  return value.replace(/[!%_]/g, "!$&");
}

function locationMatch(expression: Prisma.Sql, pattern: string): Prisma.Sql {
  return Prisma.sql`translate(coalesce(${expression}, ''), ${supportedLocationApostrophes}, '') ILIKE ${pattern} ESCAPE '!'`;
}

export async function findPublishedContentPage(resource: Resource, filters: DiscoveryFilters) {
  const table =
    resource === "attractions" ? Prisma.raw('"attractions"') : Prisma.raw('"activities"');
  const priceColumn =
    resource === "attractions"
      ? Prisma.raw('"record"."entry_fee"')
      : Prisma.raw('"record"."price"');
  const conditions: Prisma.Sql[] = [
    Prisma.sql`"record"."status" = 'PUBLISHED'::"ContentStatus"`,
    Prisma.sql`"category"."is_active" = TRUE`,
  ];

  if (filters.q) {
    conditions.push(Prisma.sql`
      to_tsvector(
        'simple',
        coalesce("record"."name", '') || ' ' || coalesce("record"."description", '')
      ) @@ plainto_tsquery('simple', ${filters.q})
    `);
  }
  if (filters.category) {
    conditions.push(Prisma.sql`"category"."slug" = ${filters.category}`);
  }
  if (filters.location) {
    const pattern = `%${escapeLikePattern(normalizeLocationSearchTerm(filters.location))}%`;
    conditions.push(
      resource === "attractions"
        ? Prisma.sql`(
            ${locationMatch(Prisma.raw('"record"."location_name"'), pattern)}
            OR ${locationMatch(Prisma.raw('"record"."address"'), pattern)}
            OR ${locationMatch(Prisma.raw('"record"."visitor_access_information"'), pattern)}
          )`
        : Prisma.sql`(
            ${locationMatch(Prisma.raw('"record"."location_name"'), pattern)}
            OR ${locationMatch(Prisma.raw('"record"."meeting_point"'), pattern)}
            OR ${locationMatch(Prisma.raw('"venue"."location_name"'), pattern)}
            OR ${locationMatch(Prisma.raw('"venue"."address"'), pattern)}
            OR ${locationMatch(Prisma.raw('"venue"."visitor_access_information"'), pattern)}
          )`,
    );
  }
  if (filters.minPrice !== undefined) {
    conditions.push(Prisma.sql`${priceColumn} >= ${String(filters.minPrice)}::numeric`);
  }
  if (filters.maxPrice !== undefined) {
    conditions.push(Prisma.sql`${priceColumn} <= ${String(filters.maxPrice)}::numeric`);
  }
  if (resource === "activities" && filters.minDuration !== undefined) {
    conditions.push(Prisma.sql`"record"."duration_minutes" >= ${filters.minDuration}`);
  }
  if (resource === "activities" && filters.maxDuration !== undefined) {
    conditions.push(Prisma.sql`"record"."duration_minutes" <= ${filters.maxDuration}`);
  }

  const from = Prisma.sql`
    FROM ${table} AS "record"
    INNER JOIN "categories" AS "category"
      ON "category"."id" = "record"."category_id"
    ${
      resource === "activities"
        ? Prisma.sql`
      LEFT JOIN "attractions" AS "venue"
        ON "venue"."id" = "record"."attraction_id"
        AND "venue"."status" = 'PUBLISHED'::"ContentStatus"
        AND EXISTS (
          SELECT 1 FROM "categories" AS "venue_category"
          WHERE "venue_category"."id" = "venue"."category_id"
            AND "venue_category"."is_active" = TRUE
        )
    `
        : Prisma.empty
    }
  `;
  const where = Prisma.join(conditions, " AND ");
  const offset = (filters.page - 1) * filters.pageSize;
  const countQuery = Prisma.sql`
    SELECT count(*)::bigint AS "total_items"
    ${from}
    WHERE ${where}
  `;
  const pageQuery = Prisma.sql`
    SELECT "record"."id" AS "id"
    ${from}
    WHERE ${where}
    ORDER BY "record"."name" ASC, "record"."id" ASC
    LIMIT ${filters.pageSize} OFFSET ${offset}
  `;

  const [countRows, pageRows] = await Promise.all([
    prisma.$queryRaw<Array<{ total_items: bigint }>>(countQuery),
    prisma.$queryRaw<Array<{ id: string }>>(pageQuery),
  ]);
  const ids = pageRows.map((row) => row.id);
  const totalItems = Number(countRows[0]?.total_items ?? 0n);
  if (resource === "activities") {
    const items =
      ids.length === 0
        ? []
        : await prisma.activity.findMany({
            where: {
              id: { in: ids },
              status: "PUBLISHED",
              category: { isActive: true },
            },
            include: {
              category: { select: { id: true, slug: true, name: true } },
              attraction: {
                select: {
                  id: true,
                  slug: true,
                  name: true,
                  locationName: true,
                  address: true,
                  visitorAccessInformation: true,
                  status: true,
                  category: { select: { isActive: true } },
                },
              },
            },
          });
    const itemsById = new Map(items.map((item) => [item.id, withEffectiveActivityLocation(item)]));
    return {
      items: ids.flatMap((id) => {
        const item = itemsById.get(id);
        return item ? [item] : [];
      }),
      totalItems,
    };
  }

  const items =
    ids.length === 0
      ? []
      : await prisma.attraction.findMany({
          where: {
            id: { in: ids },
            status: "PUBLISHED",
            category: { isActive: true },
          },
          include: { category: { select: { id: true, slug: true, name: true } } },
        });
  const itemsById = new Map(items.map((item) => [item.id, item]));

  return {
    items: ids.flatMap((id) => {
      const item = itemsById.get(id);
      return item ? [item] : [];
    }),
    totalItems,
  };
}
