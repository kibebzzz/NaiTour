import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import {
  LocalPrivateStorage,
  PrivateStorageError,
  assertPrivateStorageRoot,
  createPrivateStorageKey,
  defaultPrivateStorageRoot,
  isPrivateStorageFailure,
  resolvePrivateStorageRoot,
  resolvePrivateStoragePath,
} from "./private-storage.ts";

const temporaryRoots: string[] = [];

async function makeTemporaryRoot() {
  const root = await mkdtemp(join(tmpdir(), "naitour-private-media-test-"));
  temporaryRoots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe("local private storage foundation", () => {
  it("uses platform data directories outside the repository by default", () => {
    expect(
      defaultPrivateStorageRoot({
        platformName: "win32",
        homeDirectory: "C:\\Users\\Guide",
        localAppData: "C:\\Users\\Guide\\AppData\\Local",
      }),
    ).toBe("C:\\Users\\Guide\\AppData\\Local\\NaiTour\\private-media");
    expect(
      defaultPrivateStorageRoot({
        platformName: "linux",
        homeDirectory: "/home/guide",
        xdgDataHome: "/home/guide/.local/share",
      }),
    ).toBe("/home/guide/.local/share/naitour/private-media");
    expect(() => resolvePrivateStorageRoot("relative/private-media")).toThrow(PrivateStorageError);
  });

  it("recognizes storage failures without requiring sensitive OS error messages", () => {
    expect(isPrivateStorageFailure(new PrivateStorageError("synthetic storage failure"))).toBe(
      true,
    );
    expect(
      isPrivateStorageFailure(
        Object.assign(new Error("synthetic permission error"), {
          code: "EACCES",
        }),
      ),
    ).toBe(true);
    expect(
      isPrivateStorageFailure(Object.assign(new Error("unrelated error"), { code: "EINVAL" })),
    ).toBe(false);
  });

  it("rejects storage roots in or overlapping the repository and public directories", async () => {
    const root = await makeTemporaryRoot();
    const repository = join(root, "project");
    const publicDirectory = join(repository, "apps", "web", "public");

    expect(() =>
      assertPrivateStorageRoot(join(repository, "private"), { repositoryDirectory: repository }),
    ).toThrow(PrivateStorageError);
    expect(() => assertPrivateStorageRoot(root, { repositoryDirectory: repository })).toThrow(
      PrivateStorageError,
    );
    expect(() =>
      assertPrivateStorageRoot(join(repository, "apps", "web", "public", "media"), {
        repositoryDirectory: join(root, "different-repository"),
        publicDirectories: [publicDirectory],
      }),
    ).toThrow(PrivateStorageError);
    expect(
      assertPrivateStorageRoot(join(root, "private"), { repositoryDirectory: repository }),
    ).toBe(join(root, "private"));
  });

  it("generates opaque keys and rejects traversal paths and client file names", async () => {
    const root = await makeTemporaryRoot();
    const storage = new LocalPrivateStorage({ root: join(root, "private") });
    const key = createPrivateStorageKey();

    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(resolvePrivateStoragePath(storage.root, key)).toBe(join(storage.root, key));
    expect(() => resolvePrivateStoragePath(storage.root, "../../public/id.pdf")).toThrow(
      PrivateStorageError,
    );
    expect(() => resolvePrivateStoragePath(storage.root, "C:\\temp\\id.pdf")).toThrow(
      PrivateStorageError,
    );
  });

  it("writes synthetic bytes privately and deletes an object idempotently", async () => {
    const root = await makeTemporaryRoot();
    const storage = new LocalPrivateStorage({ root: join(root, "private") });
    const stored = await storage.writeObject(
      Readable.from([Buffer.from("synthetic fixture")]),
      1024,
    );
    const filePath = resolvePrivateStoragePath(storage.root, stored.storageKey);

    expect(stored.byteSize).toBe(Buffer.byteLength("synthetic fixture"));
    expect(await readFile(filePath, "utf8")).toBe("synthetic fixture");
    if (process.platform !== "win32") {
      expect((await stat(filePath)).mode & 0o777).toBe(0o600);
    }

    await storage.deleteObject(stored.storageKey);
    await storage.deleteObject(stored.storageKey);
    expect(await readdir(storage.root)).toEqual([]);
  });

  it("cleans up a partial object after size-limit failure", async () => {
    const root = await makeTemporaryRoot();
    const storage = new LocalPrivateStorage({ root: join(root, "private") });

    await expect(
      storage.writeObject(Readable.from([Buffer.from("synthetic oversized fixture")]), 4),
    ).rejects.toThrow("size limit");
    expect(await readdir(storage.root)).toEqual([]);
  });
});
