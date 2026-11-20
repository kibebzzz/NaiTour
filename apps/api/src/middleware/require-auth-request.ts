import type { RequestHandler } from "express";
import { env } from "../config/env.ts";

const expectedOrigin = new URL(env.WEB_ORIGIN).origin;

export const requireAuthRequest: RequestHandler = (request, response, next) => {
  const origin = request.get("origin");
  const contentType = request.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  const requestMarker = request.get("x-naitour-request");

  if (origin !== expectedOrigin || contentType !== "application/json" || requestMarker !== "1") {
    response.status(403).json({
      error: { code: "CSRF_REJECTED", message: "The authentication request was rejected." },
    });
    return;
  }

  next();
};
