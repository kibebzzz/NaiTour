import type { ErrorRequestHandler } from "express";

export const errorHandler: ErrorRequestHandler = (error, _request, response, next) => {
  void next;
  if (error instanceof SyntaxError && "body" in error) {
    response.status(400).json({
      error: { code: "INVALID_JSON", message: "Request body must contain valid JSON." },
    });
    return;
  }

  const code =
    typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
      ? error.code
      : undefined;
  if (code === "P2002") {
    response.status(409).json({
      error: { code: "CONFLICT", message: "A record with one of these values already exists." },
    });
    return;
  }
  if (code === "P2025") {
    response.status(404).json({ error: { code: "NOT_FOUND", message: "Record not found." } });
    return;
  }
  if (code === "P2003") {
    response.status(400).json({
      error: { code: "INVALID_REFERENCE", message: "A referenced record is unavailable." },
    });
    return;
  }

  console.error("Unhandled API request error.");
  response.status(500).json({
    error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected server error occurred." },
  });
};
