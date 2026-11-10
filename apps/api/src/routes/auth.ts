import { Router } from "express";
import rateLimit from "express-rate-limit";
import { Prisma } from "../generated/prisma/client.ts";
import { createAccessToken } from "../auth/token.ts";
import { hashPassword, verifyPassword } from "../auth/password.ts";
import { loginSchema, registrationSchema } from "../auth/schemas.ts";
import { toUserView } from "../auth/user-view.ts";
import { prisma } from "../db/prisma.ts";
import { authenticate } from "../middleware/authenticate.ts";

export const authRouter = Router();

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: { code: "RATE_LIMITED", message: "Too many authentication attempts. Try again later." },
  },
});

// A valid bcrypt hash keeps unknown and inactive accounts on the same comparison path as known users.
const DUMMY_PASSWORD_HASH = "$2b$12$csLvYC1oRvDSEMct8vOcgesJgIG.pbu3BBTDYZpe8Ja/EL5H2cQtC";

function validationResponse(issues: { path: PropertyKey[]; message: string }[]) {
  return {
    error: {
      code: "VALIDATION_ERROR",
      message: "Please check the submitted fields.",
      fields: issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    },
  };
}

authRouter.post("/register", authRateLimit, async (request, response) => {
  const parsed = registrationSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json(validationResponse(parsed.error.issues));
    return;
  }

  const input = parsed.data;
  const passwordHash = await hashPassword(input.password);

  try {
    const user = await prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        role: input.role,
        ...(input.role === "TOURIST"
          ? {
              touristProfile: {
                create: { displayName: input.displayName, phone: input.phone },
              },
            }
          : {
              guideProfile: {
                create: {
                  displayName: input.displayName,
                  phone: input.phone,
                  bio: input.bio,
                },
              },
            }),
      },
      include: { touristProfile: true, guideProfile: true },
    });

    const accessToken = await createAccessToken({ id: user.id, role: user.role });
    response.status(201).json({ accessToken, user: toUserView(user) });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      response.status(409).json({
        error: { code: "EMAIL_IN_USE", message: "An account with this email already exists." },
      });
      return;
    }
    throw error;
  }
});

authRouter.post("/login", authRateLimit, async (request, response) => {
  const parsed = loginSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json(validationResponse(parsed.error.issues));
    return;
  }

  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email },
    include: { touristProfile: true, guideProfile: true },
  });

  const passwordHash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
  const passwordMatches = await verifyPassword(parsed.data.password, passwordHash);

  if (!user || !user.isActive || !passwordMatches) {
    response.status(401).json({
      error: { code: "INVALID_CREDENTIALS", message: "Email or password is incorrect." },
    });
    return;
  }

  const accessToken = await createAccessToken({ id: user.id, role: user.role });
  response.status(200).json({ accessToken, user: toUserView(user) });
});

authRouter.get("/me", authenticate, async (request, response) => {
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
