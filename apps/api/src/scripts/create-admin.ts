import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { z } from "zod";
import { passwordSchema } from "../auth/schemas.ts";
import { hashPassword } from "../auth/password.ts";
import { prisma } from "../db/prisma.ts";

function readHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
      reject(
        new Error(
          "An interactive terminal is required to enter the administrator password safely.",
        ),
      );
      return;
    }

    stdout.write(prompt);
    const characters: string[] = [];
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
    };
    const onData = (chunk: Buffer | string) => {
      for (const character of chunk.toString()) {
        if (character === "\u0003") {
          cleanup();
          reject(new Error("Administrator setup was cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          cleanup();
          resolve(characters.join(""));
          return;
        }
        if (character === "\u007f" || character === "\b") {
          characters.pop();
          stdout.write("\b \b");
          continue;
        }
        if (character >= " ") {
          characters.push(character);
          stdout.write("*");
        }
      }
    };

    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function main() {
  const reader = createInterface({ input: stdin, output: stdout });
  const rawEmail = await reader.question("Administrator email: ");
  reader.close();

  const emailResult = z.string().trim().toLowerCase().pipe(z.email()).safeParse(rawEmail);
  if (!emailResult.success) {
    throw new Error("A valid email address is required.");
  }

  const password = await readHidden("Administrator password (input hidden): ");
  const confirmation = await readHidden("Confirm administrator password: ");
  const passwordResult = passwordSchema.safeParse(password);

  if (!passwordResult.success) {
    throw new Error("The password does not meet the configured length requirements.");
  }
  if (password !== confirmation) {
    throw new Error("The passwords did not match.");
  }

  const passwordHash = await hashPassword(password);
  await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT pg_advisory_xact_lock(741925, 1)`;
    const existingAdmins = await transaction.user.count({ where: { role: "ADMIN" } });
    if (existingAdmins > 0) {
      throw new Error("An administrator already exists; refusing bootstrap.");
    }

    await transaction.user.create({
      data: { email: emailResult.data, passwordHash, role: "ADMIN" },
    });
  });

  console.log("Initial administrator account created.");
}

try {
  await main();
} catch (error) {
  const safeMessages = new Set([
    "An interactive terminal is required to enter the administrator password safely.",
    "Administrator setup was cancelled.",
    "A valid email address is required.",
    "The password does not meet the configured length requirements.",
    "The passwords did not match.",
    "An administrator already exists; refusing bootstrap.",
  ]);
  const message =
    error instanceof Error && safeMessages.has(error.message)
      ? error.message
      : "Administrator setup failed; database details were omitted.";
  console.error(message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
