import { Router } from "express";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import { getAdminOverview } from "../admin/overview.ts";

export const adminRouter = Router();

adminRouter.get("/status", authenticate, authorizeRoles("ADMIN"), (_request, response) => {
  response.status(200).json({ status: "authorized" });
});

adminRouter.get(
  "/overview",
  authenticate,
  authorizeRoles("ADMIN"),
  (_request, response, next) => {
    response.set({ "Cache-Control": "private, no-store", Pragma: "no-cache" });
    next();
  },
  async (_request, response) => {
    response.status(200).json(await getAdminOverview());
  },
);
