import cors from "cors";
import express from "express";
import { env } from "./config/env.ts";

export const app = express();

app.disable("x-powered-by");
app.use(cors({ origin: env.WEB_ORIGIN }));
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_request, response) => {
  response.status(200).json({ status: "ok", service: "naitour-api" });
});
