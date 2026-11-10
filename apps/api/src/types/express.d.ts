import type { TokenPrincipal } from "../auth/token.ts";

declare global {
  namespace Express {
    interface Request {
      auth?: TokenPrincipal;
    }
  }
}

export {};
