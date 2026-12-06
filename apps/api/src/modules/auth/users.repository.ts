import { ConflictException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import type { SavedAddress, UserProfile, UserRole } from '@handmade/shared-types';
import { User, type UserDocument } from './user.schema.js';

export const USERS_REPOSITORY = Symbol('USERS_REPOSITORY');

export interface StoredUserRecord extends UserProfile {
  passwordHash: string;
}

export interface UsersRepositoryPort {
  findByEmail(email: string): Promise<StoredUserRecord | null>;
  findById(id: string): Promise<StoredUserRecord | null>;
  findAll(): Promise<UserProfile[]>;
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
    status: doc.status ?? 'active',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

@Injectable()
export class MongooseUsersRepository implements UsersRepositoryPort {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
  ) {}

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
      const { passwordHash: _p, ...profile } = toStoredRecord(doc as User & { _id: unknown });
      return profile;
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
