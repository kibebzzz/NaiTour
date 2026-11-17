import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";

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
    const pattern = `%${escapeLikePattern(filters.location)}%`;
    conditions.push(
      resource === "attractions"
        ? Prisma.sql`(
            "record"."location_name" ILIKE ${pattern} ESCAPE '!'
            OR "record"."address" ILIKE ${pattern} ESCAPE '!'
          )`
        : Prisma.sql`"record"."location_name" ILIKE ${pattern} ESCAPE '!'`,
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
  const items =
    ids.length === 0
      ? []
      : resource === "attractions"
        ? await prisma.attraction.findMany({
            where: {
              id: { in: ids },
              status: "PUBLISHED",
              category: { isActive: true },
            },
            include: { category: { select: { id: true, slug: true, name: true } } },
          })
        : await prisma.activity.findMany({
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
    totalItems: Number(countRows[0]?.total_items ?? 0n),
  };
}
