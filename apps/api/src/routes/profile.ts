import { Router } from "express";
import { profileUpdateSchema } from "../auth/schemas.ts";
import { toUserView } from "../auth/user-view.ts";
import { prisma } from "../db/prisma.ts";
import { authenticate } from "../middleware/authenticate.ts";
import { GuideApplicationError, saveGuideProfileFields } from "../guide/application-service.ts";

export const profileRouter = Router();
profileRouter.use(authenticate);

profileRouter.get("/", async (request, response) => {
  const user = await prisma.user.findUnique({
    where: { id: request.auth!.id },
    include: { touristProfile: true, guideProfile: true },
  });

  if (!user || !user.isActive) {
    response.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "Authentication is required." },
    });
    return;
  }

  response.status(200).json({ user: toUserView(user) });
});

profileRouter.patch("/", async (request, response) => {
  const parsed = profileUpdateSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Please check the submitted fields.",
        fields: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      },
    });
    return;
  }

  const user = await prisma.user.findUnique({ where: { id: request.auth!.id } });
  if (!user || !user.isActive) {
    response.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "Authentication is required." },
    });
    return;
  }

  if (user.role === "ADMIN") {
    response.status(403).json({
      error: {
        code: "PROFILE_UNAVAILABLE",
        message: "This account has no tourist or guide profile.",
      },
    });
    return;
  }

  if (user.role === "TOURIST" && parsed.data.bio !== undefined) {
    response.status(400).json({
      error: { code: "VALIDATION_ERROR", message: "Bio is only available for guide profiles." },
    });
    return;
  }

  const profileData = {
    ...(parsed.data.displayName !== undefined ? { displayName: parsed.data.displayName } : {}),
    ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
  };

  if (user.role === "TOURIST") {
    await prisma.touristProfile.update({ where: { userId: user.id }, data: profileData });
  } else {
    try {
      await saveGuideProfileFields(user.id, {
        ...profileData,
        ...(parsed.data.bio !== undefined ? { bio: parsed.data.bio } : {}),
      });
    } catch (error) {
      if (error instanceof GuideApplicationError) {
        response.status(error.status).json({
          error: {
            code: error.code,
            message: error.message,
            ...(error.fields ? { fields: error.fields } : {}),
          },
        });
        return;
      }
      throw error;
    }
  }

  const updatedUser = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    include: { touristProfile: true, guideProfile: true },
  });
  response.status(200).json({ user: toUserView(updatedUser) });
});
