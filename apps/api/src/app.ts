import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.ts";
import { authRouter } from "./routes/auth.ts";
import { profileRouter } from "./routes/profile.ts";
import { adminRouter } from "./routes/admin.ts";
import { adminTourismRouter } from "./routes/admin-tourism.ts";
import { adminEntranceRouter } from "./routes/admin-entrances.ts";
import { adminGeneralLocationRouter } from "./routes/admin-general-locations.ts";
import { adminOperationsRouter } from "./routes/admin-operations.ts";
import { tourismRouter } from "./routes/tourism.ts";
import { guideRouter } from "./routes/guide.ts";
import { guidePrivateMediaRouter, publicGuidePhotoRouter } from "./routes/guide-private-media.ts";
import { adminGuideMediaRouter } from "./routes/admin-guide-media.ts";
import { adminGuideReviewRouter } from "./routes/admin-guide-review.ts";
import { adminGuideServiceRouter } from "./routes/admin-guide-services.ts";
import { publicGuideRouter } from "./routes/public-guides.ts";
import { publicGuideServiceRouter } from "./routes/public-guide-services.ts";
import { touristRequestRouter } from "./routes/tourist-requests.ts";
import { guideRequestRouter } from "./routes/guide-requests.ts";
import { touristBookingRouter } from "./routes/tourist-bookings.ts";
import { guideBookingRouter } from "./routes/guide-bookings.ts";
import { touristPaymentRouter } from "./routes/tourist-payments.ts";
import { prisma } from "./db/prisma.ts";
import { errorHandler } from "./middleware/error-handler.ts";

export const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: env.WEB_ORIGIN, credentials: true }));
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_request, response) => {
  response.status(200).json({ status: "ok", service: "naitour-api" });
});

app.get("/health/ready", async (_request, response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    response.status(200).json({ status: "ready", database: "connected" });
  } catch {
    response.status(503).json({ status: "not_ready", database: "unavailable" });
  }
});

app.use("/api/v1/auth", authRouter);
app.use("/api/v1/profile", profileRouter);
app.use("/api/v1/guides", publicGuidePhotoRouter);
app.use("/api/v1/guides", publicGuideRouter);
app.use("/api/v1/guide-services", publicGuideServiceRouter);
app.use("/api/v1/tourist", touristRequestRouter);
app.use("/api/v1/tourist", touristBookingRouter);
app.use("/api/v1/tourist", touristPaymentRouter);
app.use("/api/v1/guide", guideRouter);
app.use("/api/v1/guide", guideRequestRouter);
app.use("/api/v1/guide", guideBookingRouter);
app.use("/api/v1/guide", guidePrivateMediaRouter);
app.use("/api/v1/admin", adminRouter);
app.use("/api/v1/admin", adminOperationsRouter);
app.use("/api/v1/admin", adminGuideMediaRouter);
app.use("/api/v1/admin", adminGuideReviewRouter);
app.use("/api/v1/admin", adminGuideServiceRouter);
app.use("/api/v1/admin", adminTourismRouter);
app.use("/api/v1/admin", adminEntranceRouter);
app.use("/api/v1/admin", adminGeneralLocationRouter);
app.use("/api/v1", tourismRouter);

app.use((_request, response) => {
  response.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found." } });
});

app.use(errorHandler);
