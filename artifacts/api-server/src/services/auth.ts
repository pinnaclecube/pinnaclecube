import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { eq } from "drizzle-orm";
import { db, profilesTable } from "@workspace/db";
import type { SafeProfile } from "@workspace/db/schema";

const SALT_ROUNDS = 12;
const JWT_EXPIRY = "7d";

function getJwtSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET env var is not set");
  return secret;
}

export class DuplicateEmailError extends Error {
  constructor() {
    super("An account with this email already exists");
    this.name = "DuplicateEmailError";
  }
}

async function emailExists(email: string): Promise<boolean> {
  const [existing] = await db
    .select({ id: profilesTable.id })
    .from(profilesTable)
    .where(eq(profilesTable.email, email))
    .limit(1);
  return !!existing;
}

export async function createUser(
  values: typeof profilesTable.$inferInsert,
): Promise<typeof profilesTable.$inferSelect> {
  const email = values.email.toLowerCase();
  if (await emailExists(email)) {
    throw new DuplicateEmailError();
  }

  try {
    const [profile] = await db
      .insert(profilesTable)
      .values({ ...values, email })
      .returning();
    return profile;
  } catch (err) {
    const code =
      (err as { code?: string })?.code ??
      (err as { cause?: { code?: string } })?.cause?.code;
    if (code === "23505") {
      throw new DuplicateEmailError();
    }
    throw err;
  }
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, SALT_ROUNDS);
}

export async function comparePassword(
  password: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function generateToken(profile: SafeProfile): string {
  const payload = {
    sub: profile.id,
    email: profile.email,
  };
  return jwt.sign(payload, getJwtSecret(), { expiresIn: JWT_EXPIRY });
}

export function verifyToken(token: string): { sub: number; email: string } {
  return jwt.verify(token, getJwtSecret()) as { sub: number; email: string };
}

export function stripPassword<T extends { passwordHash?: string | null }>(
  profile: T,
): Omit<T, "passwordHash"> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { passwordHash: _, ...safe } = profile;
  return safe;
}
