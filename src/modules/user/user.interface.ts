import { Model, Types } from 'mongoose';

export interface IUser {
      _id: string;
      firstName: string;
      lastName?: string;
      email: string;
      phone: string;
      password: string;
      balance?: number;
      street: string;
      location: string;
      postalCode: string;
      dateOfBirth: Date;
      role: string;
      image: {
            public_id: string;
            url: string;
      };
      isVerified: boolean;
      otp?: string | null;
      otpExpires?: Date | null;
      resetPasswordOtp?: string | null;
      resetPasswordOtpExpires?: Date | null;
      shopName?: string;
      shopAddress?: string;
      whatsappNumber?: string;
      googleReviewPageUrl?: string;
      wageType?: 'per-day' | 'per-hour' | string;
      wageAmount?: number;
      workingDays?: string[];
      weekendDays?: string[];
      idVerificationStatus?: 'pending' | 'verified' | 'rejected' | string;
      idNumber?: string;
      jobRole?: string;
      totalReviews?: number;
      averageRating?: number;
      shopkeeperId?: Types.ObjectId | string;
      shopId?: Types.ObjectId | string;
      currency?: string;
      logoSettings?: {
            zoom?: number;
            x?: number;
            y?: number;
            fit?: 'contain' | 'cover' | 'fill' | 'none';
            rotation?: number;
            backgroundColor?: string;
      };
      invoiceTemplate?: string;
      ryftAccountId?: string;
      ryftAccountStatus?: 'not_created' | 'pending' | 'verified' | 'enabled' | string;
      ryftPayoutsEnabled?: boolean;
      ryftDetailsSubmitted?: boolean;
      ryftOnboardingUrl?: string;
      ryftAccountCurrency?: string;
      twoFactorEnabled?: boolean;
      twoFactorMethod?: 'authenticator' | 'email' | 'sms';
      twoFactorSecret?: string | null;
      twoFactorEmailVerified?: boolean;
      twoFactorPhoneVerified?: boolean;
      twoFactorChallenge?: {
            codeHash?: string | null;
            salt?: string | null;
            method?: string;
            destination?: string;
            expiresAt?: Date | null;
            attempts?: number;
      };
      staffPin?: string;
      cashAuthFailedAttempts?: number;
      cashAuthLockedUntil?: Date | null;
      staffId?: string;
      assignedShopId?: Types.ObjectId | string;
      areaManagerId?: Types.ObjectId | string;
      hourlyWage?: number;
      leaveAllowanceHours?: number;
      usedLeaveHours?: number;
      bookedLeaveHours?: number;
      referenceFaceUrl?: string;
      referenceFaceUrls?: string[];
      referenceFaceEnrolledAt?: Date;
      webAuthnCredentials?: {
            credentialId: string;
            publicKey: string;
            counter: number;
            transports?: string[];
            createdAt?: Date;
      }[];
      createdAt?: Date;
      updatedAt?: Date;
}

export interface UserModel extends Model<IUser> {
      isPasswordMatch(password: string, hashedPassword: string): Promise<boolean>;
      isUserExistByEmail(email: string): Promise<IUser | null>;
      isUserExistById(_id: string): Promise<IUser | null>;
      isOTPVerified(_id: string): Promise<boolean>;
}
