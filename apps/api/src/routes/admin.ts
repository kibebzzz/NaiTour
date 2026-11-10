import { Router } from "express";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";

export const adminRouter = Router();

adminRouter.get("/status", authenticate, authorizeRoles("ADMIN"), (_request, response) => {
  response.status(200).json({ status: "authorized" });
});
