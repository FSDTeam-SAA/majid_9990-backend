import bcrypt from 'bcrypt';
import { model, Schema } from 'mongoose';
import config from '../../config/config';
import { IUser, UserModel } from './user.interface';

const userSchema = new Schema<IUser>(
      {
            firstName: {
                  type: String,
                  required: true,
            },
            lastName: {
                  type: String,
                  default: '',
            },
            email: {
                  type: String,
                  required: true,
                  unique: true,
                  trim: true,
                  lowercase: true,
            },
            phone: {
                  type: String,
            },
            password: {
                  type: String,
                  required: true,
            },
            balance: {
                  type: Number,
                  default: 0,
                  min: 0,
            },
            street: {
                  type: String,
            },
            location: {
                  type: String,
            },
            postalCode: {
                  type: String,
            },
            dateOfBirth: {
                  type: Date,
            },
            role: {
                  type: String,
                  enum: ['user', 'admin', 'shopkeeper', 'staff'],
                  default: 'user',
            },
            image: {
                  public_id: {
                        type: String,
                  },
                  url: {
                        type: String,
                  },
            },
            isVerified: {
                  type: Boolean,
                  default: false,
            },
            shopName: { type: String, default: '' },
            shopAddress: { type: String, default: '' },
            whatsappNumber: { type: String, default: '' },
            googleReviewPageUrl: { type: String, default: '' },
            wageType: {
                  type: String,
                  enum: ['per-day', 'per-hour'],
            },
            wageAmount: {
                  type: Number,
                  min: 0,
            },
            workingDays: {
                  type: [String],
                  default: [],
            },
            weekendDays: {
                  type: [String],
                  default: [],
            },
            idVerificationStatus: {
                  type: String,
                  enum: ['pending', 'verified', 'rejected'],
                  default: 'pending',
            },
            idNumber: {
                  type: String,
                  default: '',
            },
            shopkeeperId: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  default: null,
            },
            shopId: {
                  type: Schema.Types.ObjectId,
                  ref: 'Shop',
                  default: null,
            },
            totalReviews: { type: Number, default: 0 },
            averageRating: { type: Number, default: 0 },
            currency: {
                  type: String,
                  default: 'GBP',
                  uppercase: true,
            },
            logoSettings: {
                  zoom: { type: Number, default: 1 },
                  x: { type: Number, default: 0 },
                  y: { type: Number, default: 0 },
                  fit: {
                        type: String,
                        enum: ['contain', 'cover', 'fill', 'none'],
                        default: 'contain',
                  },
                  rotation: { type: Number, default: 0 },
                  backgroundColor: { type: String, default: 'transparent' },
            },
            invoiceTemplate: {
                  type: String,
                  default: 'default',
                  trim: true,
            },
            otp: { type: String, default: null },
            otpExpires: { type: Date, default: null },
            resetPasswordOtp: { type: String, default: null },
            resetPasswordOtpExpires: { type: Date, default: null },
            ryftAccountId: { type: String, default: null },
            ryftAccountStatus: {
                  type: String,
                  enum: ['not_created', 'pending', 'verified', 'enabled', 'rejected'],
                  default: 'not_created',
            },
            ryftPayoutsEnabled: { type: Boolean, default: false },
            ryftDetailsSubmitted: { type: Boolean, default: false },
            ryftOnboardingUrl: { type: String, default: null },
            ryftAccountCurrency: { type: String, default: 'GBP' },
            twoFactorEnabled: { type: Boolean, default: false },
            twoFactorMethod: {
                  type: String,
                  enum: ['authenticator', 'email', 'sms'],
                  default: 'email',
            },
            twoFactorSecret: { type: String, default: null },
            twoFactorEmailVerified: { type: Boolean, default: false },
            twoFactorPhoneVerified: { type: Boolean, default: false },
            twoFactorChallenge: {
                  codeHash: { type: String, default: null },
                  salt: { type: String, default: null },
                  method: { type: String, default: null },
                  destination: { type: String, default: null },
                  expiresAt: { type: Date, default: null },
                  attempts: { type: Number, default: 0 },
            },
            staffPin: {
                  type: String,
                  select: false,
                  default: null,
            },
            cashAuthFailedAttempts: {
                  type: Number,
                  default: 0,
                  select: false,
            },
            cashAuthLockedUntil: {
                  type: Date,
                  default: null,
                  select: false,
            },
            staffId: {
                  type: String,
                  sparse: true,
                  unique: true,
                  trim: true,
            },
            jobRole: {
                  type: String,
                  default: 'Sales Executive',
            },
            assignedShopId: {
                  type: Schema.Types.ObjectId,
                  ref: 'Shop',
                  default: null,
            },
            areaManagerId: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  default: null,
            },
            hourlyWage: {
                  type: Number,
                  default: 12,
                  min: 0,
            },
            leaveAllowanceHours: {
                  type: Number,
                  default: 160,
                  min: 0,
            },
            usedLeaveHours: {
                  type: Number,
                  default: 0,
                  min: 0,
            },
            bookedLeaveHours: {
                  type: Number,
                  default: 0,
                  min: 0,
            },
            referenceFaceUrl: {
                  type: String,
                  default: null,
            },
            referenceFaceUrls: {
                  type: [String],
                  default: [],
            },
            referenceFaceEnrolledAt: {
                  type: Date,
                  default: null,
            },
            webAuthnCredentials: [
                  {
                        credentialId: { type: String, required: true },
                        publicKey: { type: String, required: true },
                        counter: { type: Number, default: 0 },
                        transports: { type: [String], default: [] },
                        createdAt: { type: Date, default: Date.now },
                  },
            ],
      },
      {
            timestamps: true,
            versionKey: false,
      }
);

userSchema.index({ ryftAccountId: 1 });

userSchema.pre('save', async function (next) {
      if (!this.isModified('password')) {
            return next();
      }

      // Prevent re-hashing if password is already a valid bcrypt hash
      if (typeof this.password === 'string' && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(this.password)) {
            return next();
      }

      this.password = await bcrypt.hash(this.password, Number(config.bcryptSaltRounds));
      next();
});

userSchema.post('save', function (doc, next) {
      next();
});

userSchema.statics.isPasswordMatch = async function (password: string, hashedPassword: string) {
      return await bcrypt.compare(password, hashedPassword);
};

userSchema.statics.isUserExistByEmail = async function (email: string): Promise<IUser | null> {
      const normalizedEmail = (email || '').trim().toLowerCase();
      return await User.findOne({
            $or: [
                  { email: normalizedEmail },
                  { email: { $regex: new RegExp(`^${normalizedEmail}$`, 'i') } }
            ]
      });
};

userSchema.statics.isUserExistById = async function (_id: string): Promise<IUser | null> {
      return await User.findOne({ _id });
};

userSchema.statics.isOTPVerified = async function (_id: string): Promise<boolean> {
      const user = await User.findOne({ _id });
      if (!user) return false;
      return user.isVerified;
};

export const User = model<IUser, UserModel>('User', userSchema);
