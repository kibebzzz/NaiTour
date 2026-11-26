import { randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { chmod, mkdir, open, realpath, rm, unlink } from "node:fs/promises";
import { homedir, platform } from "node:os";
import { dirname, isAbsolute, posix, relative, resolve, sep, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { env } from "../config/env.ts";
import { VERIFICATION_DOCUMENT_MAX_BYTES } from "./private-media.ts";

const storageKeySchema = z.string().regex(/^[a-f0-9]{64}$/);
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../");
const publicRoots = [
  resolve(repositoryRoot, "apps/web/public"),
  resolve(repositoryRoot, "apps/web/dist"),
  resolve(repositoryRoot, "apps/api/public"),
];

export class PrivateStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PrivateStorageError";
  }
}

const privateStorageIoErrorCodes = new Set([
  "EACCES",
  "EEXIST",
  "EIO",
  "EMFILE",
  "ENFILE",
  "ENOENT",
  "ENOSPC",
  "ENOTDIR",
  "EPERM",
  "EROFS",
]);

/** Recognizes storage failures without exposing filesystem paths or OS error details to callers. */
export function isPrivateStorageFailure(error: unknown): boolean {
  if (error instanceof PrivateStorageError) return true;
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  return typeof error.code === "string" && privateStorageIoErrorCodes.has(error.code);
}

function isWithinDirectory(directory: string, candidate: string): boolean {
  const pathFromDirectory = relative(resolve(directory), resolve(candidate));
  return (
    pathFromDirectory === "" ||
    (pathFromDirectory !== ".." &&
      !pathFromDirectory.startsWith(`..${sep}`) &&
      !isAbsolute(pathFromDirectory))
  );
}

function pathsOverlap(left: string, right: string): boolean {
  return isWithinDirectory(left, right) || isWithinDirectory(right, left);
}

export function createPrivateStorageKey(): string {
  return randomBytes(32).toString("hex");
}

export function defaultPrivateStorageRoot(options?: {
  platformName?: NodeJS.Platform;
  homeDirectory?: string;
  localAppData?: string;
  xdgDataHome?: string;
}): string {
  const platformName = options?.platformName ?? platform();
  const homeDirectory = options?.homeDirectory ?? homedir();
  const pathApi = platformName === "win32" ? win32 : posix;

  if (platformName === "win32") {
    const base =
      options?.localAppData && pathApi.isAbsolute(options.localAppData)
        ? options.localAppData
        : pathApi.join(homeDirectory, "AppData", "Local");
    return pathApi.join(base, "NaiTour", "private-media");
  }

  if (platformName === "darwin") {
    return pathApi.join(
      homeDirectory,
      "Library",
      "Application Support",
      "NaiTour",
      "private-media",
    );
  }

  const xdgBase =
    options?.xdgDataHome && pathApi.isAbsolute(options.xdgDataHome)
      ? options.xdgDataHome
      : pathApi.join(homeDirectory, ".local", "share");
  return pathApi.join(xdgBase, "naitour", "private-media");
}

export function resolvePrivateStorageRoot(
  configuredRoot = env.PRIVATE_STORAGE_ROOT,
  options?: Parameters<typeof defaultPrivateStorageRoot>[0],
): string {
  if (!configuredRoot) return defaultPrivateStorageRoot(options);
  if (!isAbsolute(configuredRoot)) {
    throw new PrivateStorageError("Configured private storage root must be an absolute path.");
  }
  return resolve(configuredRoot);
}

export function assertPrivateStorageRoot(
  root: string,
  options?: { repositoryDirectory?: string; publicDirectories?: string[] },
): string {
  if (!isAbsolute(root)) {
    throw new PrivateStorageError("Private storage root must be an absolute path.");
  }

  const normalizedRoot = resolve(root);
  const protectedDirectories = [
    options?.repositoryDirectory ?? repositoryRoot,
    ...(options?.publicDirectories ?? publicRoots),
  ];
  if (protectedDirectories.some((directory) => pathsOverlap(directory, normalizedRoot))) {
    throw new PrivateStorageError(
      "Private storage root must be outside the repository and public web directories.",
    );
  }
  return normalizedRoot;
}

export function resolvePrivateStoragePath(root: string, storageKey: string): string {
  const parsedKey = storageKeySchema.safeParse(storageKey);
  if (!parsedKey.success) throw new PrivateStorageError("Invalid private storage key.");

  const normalizedRoot = assertPrivateStorageRoot(root);
  const filePath = resolve(normalizedRoot, parsedKey.data);
  if (!isWithinDirectory(normalizedRoot, filePath) || dirname(filePath) !== normalizedRoot) {
    throw new PrivateStorageError("Private storage key escaped its storage root.");
  }
  return filePath;
}

export interface PrivateStorage {
  writeObject(
    source: Readable,
    maxBytes: number,
  ): Promise<{ storageKey: string; byteSize: number }>;
  openReadStream(storageKey: string): Promise<Readable>;
  deleteObject(storageKey: string): Promise<void>;
}

export class LocalPrivateStorage implements PrivateStorage {
  readonly root: string;
  readonly repositoryDirectory: string;
  readonly publicDirectories: string[];

  constructor(
    options: {
      root?: string;
      repositoryDirectory?: string;
      publicDirectories?: string[];
    } = {},
  ) {
    this.repositoryDirectory = resolve(options.repositoryDirectory ?? repositoryRoot);
    this.publicDirectories = (options.publicDirectories ?? publicRoots).map((path) =>
      resolve(path),
    );
    this.root = assertPrivateStorageRoot(options.root ?? resolvePrivateStorageRoot(), {
      repositoryDirectory: this.repositoryDirectory,
      publicDirectories: this.publicDirectories,
    });
  }

  private async ensureRoot(): Promise<string> {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const canonicalRoot = await realpath(this.root);
    assertPrivateStorageRoot(canonicalRoot, {
      repositoryDirectory: this.repositoryDirectory,
      publicDirectories: this.publicDirectories,
    });
    if (process.platform !== "win32") await chmod(canonicalRoot, 0o700);
    return canonicalRoot;
  }

  async writeObject(
    source: Readable,
    maxBytes: number,
  ): Promise<{ storageKey: string; byteSize: number }> {
    if (
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 1 ||
      maxBytes > VERIFICATION_DOCUMENT_MAX_BYTES
    ) {
      throw new PrivateStorageError("Invalid private media size limit.");
    }

    const root = await this.ensureRoot();
    const storageKey = createPrivateStorageKey();
    const filePath = resolvePrivateStoragePath(root, storageKey);
    const handle = await open(filePath, "wx", 0o600);
    let byteSize = 0;
    const limit = new Transform({
      transform(chunk: Buffer | Uint8Array | string, _encoding, callback) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        byteSize += bytes.byteLength;
        if (byteSize > maxBytes) {
          callback(new PrivateStorageError("Private media exceeds its configured size limit."));
          return;
        }
        callback(null, bytes);
      },
    });

    try {
      await pipeline(source, limit, handle.createWriteStream({ autoClose: true }));
      if (byteSize < 1) throw new PrivateStorageError("Private media cannot be empty.");
      return { storageKey, byteSize };
    } catch (error) {
      await handle.close().catch(() => undefined);
      await rm(filePath, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  async openReadStream(storageKey: string) {
    const root = await this.ensureRoot();
    const filePath = resolvePrivateStoragePath(root, storageKey);
    const flags =
      process.platform === "win32" ? "r" : fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW;
    const handle = await open(filePath, flags);
    try {
      const fileInfo = await handle.stat();
      if (!fileInfo.isFile()) {
        throw new PrivateStorageError("Private media object is not a regular file.");
      }
      return handle.createReadStream({ autoClose: true });
    } catch (error) {
      await handle.close().catch(() => undefined);
      throw error;
    }
  }

  async deleteObject(storageKey: string): Promise<void> {
    const root = await this.ensureRoot();
    const filePath = resolvePrivateStoragePath(root, storageKey);
    try {
      await unlink(filePath);
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        return;
      }
      throw error;
    }
  }
}
