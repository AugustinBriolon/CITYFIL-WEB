import { eq } from "drizzle-orm";

import type { Database } from "@/server/db/client";
import { appleAccounts, users, type AppleAccount, type User } from "@/server/db/schema";

export type AppleAccountRepository = {
  findBySubject: (subject: string) => Promise<AppleAccount | undefined>;
  findByUserId: (userId: string) => Promise<AppleAccount | undefined>;
  /**
   * Creates the user of a first sign-in, or answers the user a concurrent first sign-in with the same Apple account
   * just created: two taps never make two runners.
   */
  createWithUser: (
    profile: Pick<User, "displayName" | "avatarUrl">,
    account: Pick<AppleAccount, "subject" | "refreshTokenEncrypted">,
  ) => Promise<string>;
  /** Binds an Apple account to a runner who already has one; false when either side is already bound. */
  link: (userId: string, account: Pick<AppleAccount, "subject" | "refreshTokenEncrypted">) => Promise<boolean>;
  updateRefreshToken: (subject: string, refreshTokenEncrypted: string) => Promise<void>;
};

export function createAppleAccountRepository(database: Database): AppleAccountRepository {
  return {
    async findBySubject(subject) {
      return database.query.appleAccounts.findFirst({ where: eq(appleAccounts.subject, subject) });
    },
    async findByUserId(userId) {
      return database.query.appleAccounts.findFirst({ where: eq(appleAccounts.userId, userId) });
    },
    async createWithUser(profile, account) {
      return database.transaction(async (transaction) => {
        const [user] = await transaction.insert(users).values(profile).returning({ id: users.id });
        const [created] = await transaction
          .insert(appleAccounts)
          .values({ ...account, userId: user!.id })
          .onConflictDoNothing()
          .returning({ userId: appleAccounts.userId });
        if (created) return created.userId;
        await transaction.delete(users).where(eq(users.id, user!.id));
        const [existing] = await transaction
          .select({ userId: appleAccounts.userId })
          .from(appleAccounts)
          .where(eq(appleAccounts.subject, account.subject));
        return existing!.userId;
      });
    },
    async link(userId, account) {
      const rows = await database
        .insert(appleAccounts)
        .values({ ...account, userId })
        .onConflictDoNothing()
        .returning({ userId: appleAccounts.userId });
      return rows.length > 0;
    },
    async updateRefreshToken(subject, refreshTokenEncrypted) {
      await database.update(appleAccounts).set({ refreshTokenEncrypted }).where(eq(appleAccounts.subject, subject));
    },
  };
}
