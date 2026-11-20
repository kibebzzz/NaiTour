import type { Prisma } from "../generated/prisma/client.ts";

type FullUserWithProfiles = Prisma.UserGetPayload<{
  include: { touristProfile: true; guideProfile: true };
}>;

export type UserWithProfiles = Pick<
  FullUserWithProfiles,
  "id" | "email" | "role" | "createdAt" | "touristProfile" | "guideProfile"
>;

export function toUserView(user: UserWithProfiles) {
  const profile =
    user.role === "TOURIST"
      ? user.touristProfile
      : user.role === "GUIDE"
        ? user.guideProfile
        : null;

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    profile: profile
      ? {
          displayName: profile.displayName,
          phone: profile.phone,
          ...(user.role === "GUIDE" ? { bio: user.guideProfile?.bio ?? null } : {}),
        }
      : null,
    createdAt: user.createdAt.toISOString(),
  };
}
