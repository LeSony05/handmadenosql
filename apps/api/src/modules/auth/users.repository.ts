import { ConflictException, Injectable, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import type { SavedAddress, UserProfile, UserRole } from '@handmade/shared-types';
import { User, type UserDocument } from './user.schema.js';

export const USERS_REPOSITORY = Symbol('USERS_REPOSITORY');

export interface StoredUserRecord extends UserProfile {
  passwordHash: string;
  tokenVersion: number;
  emailVerificationTokenHash?: string;
  emailVerificationExpiresAt?: Date;
  passwordResetTokenHash?: string;
  passwordResetExpiresAt?: Date;
}

export interface StoredRefreshSession {
  jti: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt?: Date;
}

export interface UsersRepositoryPort {
  createMfaChallenge?(challenge: { challengeId: string; userId: string; codeHash: string; expiresAt: Date }): Promise<void>;
  consumeMfaChallenge?(challengeId: string, codeHash: string): Promise<string | null>;
  findByEmail(email: string): Promise<StoredUserRecord | null>;
  findById(id: string): Promise<StoredUserRecord | null>;
  findAll(): Promise<UserProfile[]>;
  updateUser(id: string, patch: Partial<Pick<StoredUserRecord, 'passwordHash' | 'emailVerified' | 'emailVerificationTokenHash' | 'emailVerificationExpiresAt' | 'passwordResetTokenHash' | 'passwordResetExpiresAt'>> & { incrementTokenVersion?: boolean }): Promise<StoredUserRecord | null>;
  consumeToken(kind: 'emailVerification' | 'passwordReset', tokenHash: string, patch: Partial<Pick<StoredUserRecord, 'passwordHash' | 'emailVerified'>>): Promise<StoredUserRecord | null>;
  createRefreshSession(session: StoredRefreshSession): Promise<void>;
  rotateRefreshSession(oldJti: string, tokenHash: string, next: StoredRefreshSession): Promise<boolean>;
  findRefreshSession(jti: string): Promise<StoredRefreshSession | null>;
  revokeRefreshSession(jti: string): Promise<void>;
  revokeAllRefreshSessions(userId: string): Promise<void>;
  listAddresses?(id: string): Promise<SavedAddress[]>;
  addAddress?(id: string, address: SavedAddress): Promise<boolean>;
  removeAddress?(id: string, addressId: string): Promise<boolean>;
  create(input: {
    fullName: string;
    email: string;
    passwordHash: string;
    phone?: string;
    role: UserRole;
  }): Promise<StoredUserRecord>;
}

function toStoredRecord(doc: User & { _id: unknown }): StoredUserRecord {
  return {
    id: String(doc._id),
    fullName: doc.fullName,
    email: doc.email,
    passwordHash: doc.passwordHash,
    phone: doc.phone,
    role: doc.role ?? 'customer',
    emailVerified: doc.emailVerified ?? false,
    tokenVersion: doc.tokenVersion ?? 0,
    emailVerificationTokenHash: doc.emailVerificationTokenHash,
    emailVerificationExpiresAt: doc.emailVerificationExpiresAt,
    passwordResetTokenHash: doc.passwordResetTokenHash,
    passwordResetExpiresAt: doc.passwordResetExpiresAt,
    status: doc.status ?? 'active',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

@Injectable()
export class MongooseUsersRepository implements UsersRepositoryPort, OnModuleInit {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
  ) {}

  private get sessions() {
    return this.userModel.db.collection<StoredRefreshSession>('auth_refresh_sessions');
  }

  private get mfaChallenges() {
    return this.userModel.db.collection<{ challengeId: string; userId: string; codeHash: string;
      expiresAt: Date; attempts: number }>('auth_mfa_challenges');
  }

  async onModuleInit(): Promise<void> {
    await Promise.all([
      this.sessions.createIndex({ jti: 1 }, { unique: true }),
      this.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      this.sessions.createIndex({ userId: 1, revokedAt: 1 }),
      this.mfaChallenges.createIndex({ challengeId: 1 }, { unique: true }),
      this.mfaChallenges.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]);
  }

  async createMfaChallenge(challenge: { challengeId: string; userId: string; codeHash: string; expiresAt: Date }): Promise<void> {
    await this.mfaChallenges.insertOne({ ...challenge, attempts: 0 });
  }

  async consumeMfaChallenge(challengeId: string, codeHash: string): Promise<string | null> {
    const attempted = await this.mfaChallenges.findOneAndUpdate({ challengeId, expiresAt: { $gt: new Date() },
      attempts: { $lt: 5 } }, { $inc: { attempts: 1 } }, { returnDocument: 'before' });
    if (!attempted || attempted.codeHash !== codeHash) return null;
    const consumed = await this.mfaChallenges.findOneAndDelete({ challengeId, codeHash });
    return consumed?.userId ?? null;
  }

  async updateUser(id: string, patch: Partial<Pick<StoredUserRecord, 'passwordHash' | 'emailVerified' | 'emailVerificationTokenHash' | 'emailVerificationExpiresAt' | 'passwordResetTokenHash' | 'passwordResetExpiresAt'>> & { incrementTokenVersion?: boolean }) {
    const { incrementTokenVersion, ...fields } = patch;
    const doc = await this.userModel.findByIdAndUpdate(id, {
      $set: fields,
      ...(incrementTokenVersion ? { $inc: { tokenVersion: 1 } } : {}),
    }, { new: true }).lean().exec();
    return doc ? toStoredRecord(doc as User & { _id: unknown }) : null;
  }

  async consumeToken(kind: 'emailVerification' | 'passwordReset', tokenHash: string, patch: Partial<Pick<StoredUserRecord, 'passwordHash' | 'emailVerified'>>) {
    const tokenField = kind === 'emailVerification' ? 'emailVerificationTokenHash' : 'passwordResetTokenHash';
    const expiryField = kind === 'emailVerification' ? 'emailVerificationExpiresAt' : 'passwordResetExpiresAt';
    const doc = await this.userModel.findOneAndUpdate({ [tokenField]: tokenHash, [expiryField]: { $gt: new Date() } }, {
      $set: patch,
      $unset: { [tokenField]: '', [expiryField]: '' },
      ...(kind === 'passwordReset' ? { $inc: { tokenVersion: 1 } } : {}),
    }, { new: true }).lean().exec();
    return doc ? toStoredRecord(doc as User & { _id: unknown }) : null;
  }

  async createRefreshSession(session: StoredRefreshSession): Promise<void> {
    await this.sessions.insertOne(session);
  }

  async findRefreshSession(jti: string): Promise<StoredRefreshSession | null> {
    return this.sessions.findOne({ jti });
  }

  async rotateRefreshSession(oldJti: string, tokenHash: string, next: StoredRefreshSession): Promise<boolean> {
    const session = await this.userModel.db.startSession();
    try {
      let rotated = false;
      await session.withTransaction(async () => {
        const updated = await this.sessions.updateOne({ jti: oldJti, tokenHash, revokedAt: { $exists: false }, expiresAt: { $gt: new Date() } }, { $set: { revokedAt: new Date() } }, { session });
        if (updated.modifiedCount !== 1) return;
        await this.sessions.insertOne(next, { session });
        rotated = true;
      });
      return rotated;
    } finally {
      await session.endSession();
    }
  }

  async revokeRefreshSession(jti: string): Promise<void> {
    await this.sessions.updateOne({ jti }, { $set: { revokedAt: new Date() } });
  }

  async revokeAllRefreshSessions(userId: string): Promise<void> {
    await this.sessions.updateMany({ userId, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });
  }

  async findByEmail(email: string): Promise<StoredUserRecord | null> {
    const doc = await this.userModel.findOne({ email: email.toLowerCase().trim() }).lean().exec();
    return doc ? toStoredRecord(doc as User & { _id: unknown }) : null;
  }

  async findById(id: string): Promise<StoredUserRecord | null> {
    const doc = await this.userModel.findById(id).lean().exec();
    return doc ? toStoredRecord(doc as User & { _id: unknown }) : null;
  }

  async findAll(): Promise<UserProfile[]> {
    const docs = await this.userModel.find().sort({ createdAt: -1 }).lean().exec();
    return docs.map((doc) => {
      const user = toStoredRecord(doc as User & { _id: unknown });
      return { id: user.id, fullName: user.fullName, email: user.email, phone: user.phone,
        role: user.role, status: user.status, emailVerified: user.emailVerified, createdAt: user.createdAt };
    });
  }

  async listAddresses(id: string) {
    const user = await this.userModel.findById(id).select('addresses').lean().exec();
    return user?.addresses ?? [];
  }

  async addAddress(id: string, address: SavedAddress) {
    const result = await this.userModel.updateOne(
      { _id: id, 'addresses.7': { $exists: false } },
      { $push: { addresses: address } },
    ).exec();
    return result.modifiedCount === 1;
  }

  async removeAddress(id: string, addressId: string) {
    const result = await this.userModel.updateOne({ _id: id }, { $pull: { addresses: { id: addressId } } }).exec();
    return result.modifiedCount === 1;
  }

  async create(input: {
    fullName: string;
    email: string;
    passwordHash: string;
    phone?: string;
    role: UserRole;
  }): Promise<StoredUserRecord> {
    try {
      const created = await this.userModel.create({
        ...input,
        email: input.email.toLowerCase().trim(),
      });
      return toStoredRecord(created.toObject() as User & { _id: unknown });
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: number }).code === 11000
      ) {
        throw new ConflictException('Email đã được sử dụng');
      }
      throw error;
    }
  }
}
