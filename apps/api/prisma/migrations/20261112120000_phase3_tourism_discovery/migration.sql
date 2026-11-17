-- CreateEnum
CREATE TYPE "ContentStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attractions" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(160) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT NOT NULL,
    "location_name" VARCHAR(160),
    "address" VARCHAR(300),
    "category_id" UUID NOT NULL,
    "image_references" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "operating_hours" JSONB,
    "entry_fee" DECIMAL(12,2),
    "currency" CHAR(3) NOT NULL DEFAULT 'KES',
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "attractions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activities" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(160) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT NOT NULL,
    "location_name" VARCHAR(160),
    "category_id" UUID NOT NULL,
    "image_references" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "price" DECIMAL(12,2),
    "currency" CHAR(3) NOT NULL DEFAULT 'KES',
    "duration_minutes" INTEGER,
    "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");
CREATE INDEX "categories_is_active_name_idx" ON "categories"("is_active", "name");
CREATE UNIQUE INDEX "attractions_slug_key" ON "attractions"("slug");
CREATE INDEX "attractions_status_category_id_name_idx" ON "attractions"("status", "category_id", "name");
CREATE INDEX "attractions_status_location_name_idx" ON "attractions"("status", "location_name");
CREATE UNIQUE INDEX "activities_slug_key" ON "activities"("slug");
CREATE INDEX "activities_status_category_id_name_idx" ON "activities"("status", "category_id", "name");
CREATE INDEX "activities_status_location_name_idx" ON "activities"("status", "location_name");
CREATE INDEX "activities_status_duration_minutes_idx" ON "activities"("status", "duration_minutes");
CREATE INDEX "activities_status_price_idx" ON "activities"("status", "price");

-- AddForeignKey
ALTER TABLE "attractions" ADD CONSTRAINT "attractions_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "activities" ADD CONSTRAINT "activities_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
