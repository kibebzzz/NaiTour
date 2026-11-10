export const API_VERSION = "v1" as const;

export type ApiHealth = {
  status: "ok";
  service: "naitour-api";
};
