import bcrypt from 'bcrypt';
import { StatusCodes } from 'http-status-codes';
import mongoose, { Types } from 'mongoose';
import config from '../../config/config';
import AppError from '../../errors/AppError';
import { deleteFromCloudinary, uploadToCloudinary } from '../../utils/cloudinary';
import sendEmail from '../../utils/sendEmail';
import { createToken } from '../../utils/tokenGenerate';
import verificationCodeTemplate from '../../utils/verificationCodeTemplate';
import { createNotification } from '../socket/notification.service';
import { getUserBalanceHistory } from '../payment/balanceTransaction.service';
import { IUser } from './user.interface';
import { User } from './user.model';

type ShopkeeperContact = Pick<
      IUser,
      'firstName' | 'lastName' | 'email' | 'phone' | 'shopName' | 'shopAddress' | 'whatsappNumber'
>;

const registerUser = async (payload: IUser) => {
      if (!payload.role) {
            throw new AppError('You have to select a role ', StatusCodes.BAD_REQUEST);
      }

      const errors = [];

      if (payload.role === 'shopkeeper') {
            if (!payload.shopName) errors.push('Shop name is required for shopkeeper account.');
            if (!payload.shopAddress) errors.push('Shop address is required for shopkeeper account.');
            if (!payload.whatsappNumber) errors.push('WhatsApp number is required for shopkeeper account.');
      }

      if (payload.role === 'staff' && !payload.shopkeeperId) {
            errors.push('Shopkeeper ID is required for staff account.');
      }

      if (errors.length) {
            throw new Error(errors.join(' '));
      }

      // Validate shopkeeperId for staff
      if (payload.role === 'staff' && payload.shopkeeperId) {
            const shopkeeper = await User.findById(payload.shopkeeperId);
            if (!shopkeeper) {
                  throw new AppError('Shopkeeper not found', StatusCodes.NOT_FOUND);
            }
            if (shopkeeper.role !== 'shopkeeper') {
                  throw new AppError('The provided ID is not a shopkeeper', StatusCodes.BAD_REQUEST);
            }
            if (!shopkeeper.isVerified) {
                  throw new AppError('Shopkeeper account is not verified', StatusCodes.BAD_REQUEST);
            }
      }

      const existingUser = await User.isUserExistByEmail(payload.email);
      if (existingUser && existingUser.isVerified) {
            throw new AppError('User already exists', StatusCodes.CONFLICT);
      }

      // Password check
      if (payload.password.length < 6) {
            throw new AppError('Password must be at least 6 characters long', StatusCodes.BAD_REQUEST);
      }

      // Strip protected fields from registration payload so new accounts always start with balance 0
      const {
            balance: _ignoredBalance,
            isVerified: _ignoredVerified,
            otp: _ignoredOtp,
            otpExpires: _ignoredOtpExpires,
            ...safePayload
      } = payload as any;

      let result: IUser;

      if (payload.role === 'staff') {
            // Staff is auto-verified, no OTP needed
            if (existingUser && !existingUser.isVerified) {
                  result = (await User.findOneAndUpdate(
                        { email: existingUser.email },
                        { isVerified: true, shopkeeperId: payload.shopkeeperId },
                        { new: true }
                  )) as IUser;
            } else {
                  result = await User.create({
                        ...safePayload,
                        balance: 0,
                        isVerified: true,
                  });
            }

            // Notify the shopkeeper
            await createNotification({
                  to: new mongoose.Types.ObjectId(payload.shopkeeperId as string),
                  message: `${result.firstName} ${result.lastName} has been added as a staff member.`,
                  type: 'REGISTRATION',
                  title: 'New Staff Added',
                  id: new mongoose.Types.ObjectId(result._id),
            });
      } else {
            const otp = Math.floor(100000 + Math.random() * 900000).toString();
            const hashedOtp = await bcrypt.hash(otp, 10);
            const otpExpires = new Date(Date.now() + 5 * 60 * 1000);

            if (existingUser && !existingUser.isVerified) {
                  result = (await User.findOneAndUpdate(
                        { email: existingUser.email },
                        { otp: hashedOtp, otpExpires },
                        { new: true }
                  )) as IUser;
            } else {
                  result = await User.create({
                        ...safePayload,
                        balance: 0,
                        otp: hashedOtp,
                        otpExpires,
                        isVerified: false,
                  });
            }

            // Send email
            await sendEmail({
                  to: result.email,
                  subject: 'Verify your email',
                  html: verificationCodeTemplate(otp),
            });

            const roleText =
                  payload.role === 'user' ? 'customer' : payload.role === 'shopkeeper' ? 'shopkeeper' : payload.role;

            const admin = await User.findOne({ role: 'admin' });
            if (admin) {
                  await createNotification({
                        to: new mongoose.Types.ObjectId(admin._id as string),
                        message: `${result.firstName} ${result.lastName} just joined your platform as a ${roleText}.`,
                        type: 'REGISTRATION',
                        title: 'New User Registered',
                        id: new mongoose.Types.ObjectId(result._id as string),
                  });
            }
      }

      // JWT payload
      const JwtToken: Record<string, unknown> = {
            userId: result._id,
            email: result.email,
            role: result.role,
      };

      if (result.role === 'staff' && result.shopkeeperId) {
            JwtToken.shopkeeperId = result.shopkeeperId;
      }

      const accessToken = createToken(JwtToken, config.JWT_SECRET as string, config.JWT_EXPIRES_IN as string);

      const refreshToken = createToken(
            JwtToken,
            config.refreshTokenSecret as string,
            config.jwtRefreshTokenExpiresIn as string
      );

      return {
            accessToken,
            refreshToken,
            user: {
                  _id: result._id,
                  firstName: result.firstName,
                  lastName: result.lastName,
                  email: result.email,
                  role: result.role,
                  shopkeeperId: result.role === 'staff' ? result.shopkeeperId : undefined,
            },
      };
};

const verifyEmail = async (email: string, payload: string) => {
      const { otp }: any = payload;
      if (!otp) throw new Error('OTP is required');

      const existingUser = await User.findOne({ email });
      if (!existingUser) throw new AppError('No account found with the provided credentials.', StatusCodes.NOT_FOUND);

      if (!existingUser.otp || !existingUser.otpExpires) {
            throw new AppError('OTP not requested or expired', StatusCodes.BAD_REQUEST);
      }

      if (existingUser.otpExpires < new Date()) {
            throw new AppError('OTP has expired', StatusCodes.BAD_REQUEST);
      }

      if (existingUser.isVerified === true) {
            throw new AppError('User already verified', StatusCodes.CONFLICT);
      }

      const isOtpMatched = await bcrypt.compare(otp.toString(), existingUser.otp);
      if (!isOtpMatched) throw new AppError('Invalid OTP', StatusCodes.BAD_REQUEST);

      const result = await User.findOneAndUpdate(
            { email },
            {
                  isVerified: true,
                  $unset: { otp: '', otpExpires: '' },
            },
            { new: true }
      ).select('username email role');
      return result;
};

const resendOtpCode = async (email: string) => {
      const existingUser = await User.findOne({ email });
      if (!existingUser) throw new AppError('No account found with the provided credentials.', StatusCodes.NOT_FOUND);

      if (existingUser.isVerified === true) {
            throw new AppError('User already verified', StatusCodes.CONFLICT);
      }

      const otp = Math.floor(100000 + Math.random() * 900000).toString();
      const hashedOtp = await bcrypt.hash(otp, 10);
      const otpExpires = new Date(Date.now() + 5 * 60 * 1000);

      const result = await User.findOneAndUpdate(
            { email },
            {
                  otp: hashedOtp,
                  otpExpires,
            },
            { new: true }
      ).select('username email role');

      await sendEmail({
            to: existingUser.email,
            subject: 'Verify your email',
            html: verificationCodeTemplate(otp),
      });
      return result;
};

const getAllUsers = async () => {
      const result = await User.find()
            .populate('shopId', 'shopName shopAddress')
            .select(
                  'username firstName lastName email phone role image isVerified balance wageType wageAmount workingDays weekendDays idVerificationStatus idNumber shopId shopkeeperId createdAt updatedAt'
            );
      return result;
};

const getAdminId = async () => {
      const admin = await User.findOne({ role: 'admin' }).select('_id');
      return admin;
};

const getMyProfile = async (email: string) => {
      const existingUser = await User.findOne({ email }).select('_id');
      if (!existingUser) throw new AppError('No account found with the provided credentials.', StatusCodes.NOT_FOUND);

      const doc = await User.findOne({ email })
            .select('+staffPin -password -otp -otpExpires -resetPasswordOtp -resetPasswordOtpExpires')
            .lean();
      if (!doc) return null;
      const { staffPin, ...rest } = doc as any;
      return {
            ...rest,
            hasPin: Boolean(staffPin),
      };
};

const getShopkeeperContact = async (shopkeeperId: string): Promise<ShopkeeperContact> => {
      if (!Types.ObjectId.isValid(shopkeeperId)) {
            throw new AppError('Shopkeeper not found', StatusCodes.NOT_FOUND);
      }

      const shopkeeper = await User.findOne({
            _id: shopkeeperId,
            role: 'shopkeeper',
            isVerified: true,
      })
            .select('firstName lastName email phone shopName shopAddress whatsappNumber')
            .lean();

      if (!shopkeeper) {
            throw new AppError('Shopkeeper not found', StatusCodes.NOT_FOUND);
      }

      return shopkeeper;
};

const updateUserProfile = async (payload: any, email: string, file: any) => {
      const user = await User.findOne({ email }).select('image');
      if (!user) throw new AppError('No account found with the provided credentials.', StatusCodes.NOT_FOUND);

      // eslint-disable-next-line prefer-const
      let {
            balance: _ignoredBalance,
            role: _ignoredRole,
            isVerified: _ignoredVerified,
            password: _ignoredPassword,
            otp: _ignoredOtp,
            otpExpires: _ignoredOtpExpires,
            resetPasswordOtp: _ignoredResetOtp,
            resetPasswordOtpExpires: _ignoredResetOtpExpires,
            ...updateData
      }: any = { ...payload };
      let oldImagePublicId: string | undefined;

      if (typeof updateData.logoSettings === 'string') {
            try {
                  updateData.logoSettings = JSON.parse(updateData.logoSettings);
            } catch {
                  // ignore JSON parse error
            }
      }

      if (file) {
            const uploadResult = await uploadToCloudinary(file.path);
            oldImagePublicId = user.image?.public_id;

            updateData.image = {
                  public_id: uploadResult!.public_id,
                  url: uploadResult!.secure_url,
            };
      }

      const result = await User.findOneAndUpdate({ email }, updateData, {
            new: true,
      }).select('-password -otp -otpExpires -resetPasswordOtp -resetPasswordOtpExpires');

      if (file && oldImagePublicId) {
            await deleteFromCloudinary(oldImagePublicId);
      }

      return result;
};

const deleteUserFromDB = async (userId: string) => {
      const user = await User.findById(userId);
      if (!user) throw new AppError('User not found', StatusCodes.NOT_FOUND);

      const result = await User.findByIdAndDelete(userId);
      return result;
};

const resolveUploadedFacePhoto = async (photoUrl: string): Promise<{ url: string; publicId: string }> => {
      const trimmed = String(photoUrl || '').trim();
      if (!trimmed) return { url: '', publicId: '' };
      if (trimmed.startsWith('data:image')) {
            try {
                  const { v2: cloudinary } = await import('cloudinary');
                  const uploadResult = await cloudinary.uploader.upload(trimmed, {
                        folder: 'staff_reference_faces',
                        resource_type: 'image',
                  });
                  return {
                        url: uploadResult.secure_url,
                        publicId: uploadResult.public_id,
                  };
            } catch {
                  // Fall back to clean data URI when Cloudinary is unavailable locally
                  return { url: trimmed, publicId: '' };
            }
      }
      return { url: trimmed, publicId: '' };
};

const createStaff = async (payload: {
      firstName: string;
      lastName: string;
      email: string;
      password: string;
      phone?: string;
      shopkeeperId: string;
      shopId?: string;
      wageType?: 'per-day' | 'per-hour';
      wageAmount?: number;
      workingDays?: string[];
      weekendDays?: string[];
      idVerificationStatus?: 'pending' | 'verified' | 'rejected';
      idNumber?: string;
      staffId?: string;
      pin?: string;
      jobRole?: string;
      street?: string;
      location?: string;
      postalCode?: string;
      referenceFaceUrl?: string;
      referenceFaceUrls?: string[];
}) => {
      const {
            firstName,
            lastName,
            email,
            password,
            phone,
            shopkeeperId,
            shopId,
            wageType,
            wageAmount,
            workingDays,
            weekendDays,
            idVerificationStatus,
            idNumber,
            staffId,
            pin,
            jobRole,
            street,
            location,
            postalCode,
            referenceFaceUrl,
            referenceFaceUrls,
      } = payload;

      if (!shopkeeperId) {
            throw new AppError('Shopkeeper ID is required', StatusCodes.BAD_REQUEST);
      }

      const shopkeeper = await User.findById(shopkeeperId);
      if (!shopkeeper) {
            throw new AppError('Shopkeeper not found', StatusCodes.NOT_FOUND);
      }
      if (shopkeeper.role !== 'shopkeeper') {
            throw new AppError('The provided ID is not a shopkeeper', StatusCodes.BAD_REQUEST);
      }

      const existingUser = await User.isUserExistByEmail(email);
      if (existingUser) {
            throw new AppError('A user with this email already exists', StatusCodes.CONFLICT);
      }

      if (password.length < 6) {
            throw new AppError('Password must be at least 6 characters long', StatusCodes.BAD_REQUEST);
      }

      const generatedStaffId =
            staffId || (payload as any).staffId || `STF-${Math.floor(1000 + Math.random() * 9000)}`;

      let staffPin: string | null = null;
      if (pin && /^\d{4,6}$/.test(pin)) {
            staffPin = await bcrypt.hash(pin, 10);
      }

      const rawFaceInputs = [
            ...(referenceFaceUrl ? [referenceFaceUrl] : []),
            ...(Array.isArray(referenceFaceUrls) ? referenceFaceUrls : []),
      ].filter((u) => typeof u === 'string' && u.trim().length > 0);

      const resolvedFaces = await Promise.all(
            Array.from(new Set(rawFaceInputs)).slice(0, 3).map((u) => resolveUploadedFacePhoto(u))
      );
      const validFaceUrls = resolvedFaces.map((f) => f.url).filter(Boolean);
      const primaryFace = resolvedFaces.find((f) => Boolean(f.url));
      const enrolledAt = validFaceUrls.length > 0 ? new Date() : undefined;

      const result = await User.create({
            firstName,
            lastName,
            email,
            password,
            phone,
            role: 'staff',
            staffId: generatedStaffId,
            staffPin,
            jobRole: jobRole || 'Sales Executive',
            street,
            location,
            postalCode,
            referenceFaceUrl: primaryFace?.url || null,
            referenceFaceUrls: validFaceUrls,
            referenceFaceEnrolledAt: enrolledAt,
            ...(primaryFace?.url
                  ? {
                          image: {
                                public_id: primaryFace.publicId || '',
                                url: primaryFace.url,
                          },
                    }
                  : {}),
            shopkeeperId: new Types.ObjectId(shopkeeperId),
            shopId: shopId && Types.ObjectId.isValid(shopId) ? new Types.ObjectId(shopId) : null,
            assignedShopId: shopId && Types.ObjectId.isValid(shopId) ? new Types.ObjectId(shopId) : null,
            isVerified: true,
            wageType,
            wageAmount,
            hourlyWage: wageAmount ? Number(wageAmount) : 12,
            leaveAllowanceHours: 160,
            usedLeaveHours: 0,
            bookedLeaveHours: 0,
            workingDays,
            weekendDays,
            idVerificationStatus,
            idNumber,
      });

      await createNotification({
            to: new mongoose.Types.ObjectId(shopkeeperId),
            message: `${result.firstName} ${result.lastName} has been added as a staff member.`,
            type: 'REGISTRATION',
            title: 'New Staff Added',
            id: new mongoose.Types.ObjectId(result._id),
      });

      return await User.findById(result._id)
            .populate('shopId', 'shopName shopAddress')
            .select('-password -otp -otpExpires -resetPasswordOtp -resetPasswordOtpExpires');
};

const getAllStaffByShopkeeper = async (shopkeeperId: string) => {
      if (!Types.ObjectId.isValid(shopkeeperId)) {
            throw new AppError('Invalid shopkeeper ID', StatusCodes.BAD_REQUEST);
      }

      const result = await User.find({
            role: 'staff',
            shopkeeperId: new Types.ObjectId(shopkeeperId),
      })
            .populate('shopId', 'shopName shopAddress')
            .select('-password -otp -otpExpires -resetPasswordOtp -resetPasswordOtpExpires');

      return result;
};

const getMyShopkeeperData = async (userId: string) => {
      const user = await User.findById(userId);
      if (!user) {
            throw new AppError('User not found', StatusCodes.NOT_FOUND);
      }
      if (user.role !== 'staff') {
            throw new AppError('Only staff members can access this', StatusCodes.FORBIDDEN);
      }

      const shopkeeper = await User.findById(user.shopkeeperId).select(
            '-password -otp -otpExpires -resetPasswordOtp -resetPasswordOtpExpires'
      );
      if (!shopkeeper) {
            throw new AppError('Associated shopkeeper not found', StatusCodes.NOT_FOUND);
      }

      return shopkeeper;
};

const getAllShopkeepers = async (query: any) => {
      const { page = 1, limit = 10, search, minRating, maxRating } = query;
      const skip = (Number(page) - 1) * Number(limit);
      const filter: any = { role: 'shopkeeper' };

      //  Rating filter (directly on user)
      if (minRating || maxRating) {
            filter.averageRating = {};

            if (minRating) filter.averageRating.$gte = Number(minRating);
            if (maxRating) filter.averageRating.$lte = Number(maxRating);
      }

      // Search (on user fields, since no shop model exists)
      if (search) {
            filter.$or = [
                  { shopName: { $regex: search, $options: 'i' } },
                  { shopAddress: { $regex: search, $options: 'i' } },
            ];
      }

      const data = await User.find(filter)
            .select('shopName shopAddress totalReviews averageRating')
            .skip(skip)
            .limit(Number(limit))
            .sort({ createdAt: -1 });

      const total = await User.countDocuments(filter);

      return {
            data,
            meta: {
                  total,
                  page: Number(page),
                  limit: Number(limit),
                  totalPage: Math.ceil(total / limit),
            },
      };
};

      const getBalanceHistory = async (userId: string, query: any) => {
      return await getUserBalanceHistory(userId, query);
};

const adminUpdateUser = async (userId: string, payload: any) => {
      const user = await User.findById(userId);
      if (!user) throw new AppError('User not found', StatusCodes.NOT_FOUND);

      const updateData: any = { ...payload };

      if (payload.password) {
            updateData.password = await bcrypt.hash(payload.password, Number(config.bcryptSaltRounds));
      }

      const result = await User.findByIdAndUpdate(userId, updateData, { new: true }).select(
            '-password -otp -otpExpires -resetPasswordOtp -resetPasswordOtpExpires'
      );
      return result;
};

const getStaffSessionMembers = async (shopkeeperId: string) => {
      if (!Types.ObjectId.isValid(shopkeeperId)) {
            throw new AppError('Invalid shopkeeper ID', StatusCodes.BAD_REQUEST);
      }

      const staffList = await User.find({
            role: 'staff',
            shopkeeperId: new Types.ObjectId(shopkeeperId),
      }).select('+staffPin firstName lastName email jobRole role');

      return staffList.map((member) => ({
            id: member._id.toString(),
            name: `${member.firstName || ''} ${member.lastName || ''}`.trim() || member.email,
            hasPin: Boolean(member.staffPin),
            jobRole: (member as any).jobRole || 'Sales Executive',
            role: member.role,
      }));
};

const setStaffPin = async (
      shopkeeperId: string,
      staffId: string,
      pin: string
) => {
      if (!pin || !/^\d{4}$/.test(pin)) {
            throw new AppError('Enter exactly four PIN digits.', StatusCodes.BAD_REQUEST);
      }

      if (!Types.ObjectId.isValid(staffId)) {
            throw new AppError('Invalid staff ID', StatusCodes.BAD_REQUEST);
      }

      const owner = await User.findById(shopkeeperId);
      if (!owner) {
            throw new AppError('Owner not found', StatusCodes.NOT_FOUND);
      }

      const isCallerAdmin = owner.role === 'admin' || owner.role === 'super_admin';
      const isSettingOwnOwnerPin = String(staffId) === String(shopkeeperId);

      let targetUser = null;
      if (isSettingOwnOwnerPin) {
            targetUser = owner;
      } else {
            const staffQuery: Record<string, unknown> = {
                  _id: new Types.ObjectId(staffId),
                  role: 'staff',
            };
            if (!isCallerAdmin) {
                  staffQuery.shopkeeperId = new Types.ObjectId(shopkeeperId);
            }
            targetUser = await User.findOne(staffQuery);
      }

      if (!targetUser) {
            throw new AppError('Staff member not found for this shop', StatusCodes.NOT_FOUND);
      }

      const hashedPin = await bcrypt.hash(pin, 10);
      targetUser.staffPin = hashedPin;
      await targetUser.save();

      return { success: true };
};

const switchStaffSession = async (
      shopkeeperId: string,
      staffId: string,
      pin: string
) => {
      if (!pin || !/^\d{4}$/.test(pin)) {
            throw new AppError('Enter exactly four PIN digits.', StatusCodes.BAD_REQUEST);
      }

      if (!Types.ObjectId.isValid(staffId)) {
            throw new AppError('Invalid staff ID', StatusCodes.BAD_REQUEST);
      }

      const staff = await User.findOne({
            _id: new Types.ObjectId(staffId),
            role: 'staff',
            shopkeeperId: new Types.ObjectId(shopkeeperId),
      }).select('+staffPin firstName lastName email role jobRole shopkeeperId');

      if (!staff) {
            throw new AppError('Staff member not found for this shop', StatusCodes.NOT_FOUND);
      }

      if (!staff.staffPin) {
            throw new AppError('PIN is not set for this staff member. Please set PIN first.', StatusCodes.BAD_REQUEST);
      }

      const isPinValid = await bcrypt.compare(pin, staff.staffPin);
      if (!isPinValid) {
            throw new AppError('Wrong PIN entered. Please try again.', StatusCodes.BAD_REQUEST);
      }

      const tokenPayload = {
            _id: staff._id,
            email: staff.email,
            role: staff.role,
            jobRole: (staff as any).jobRole || 'Sales Executive',
            shopkeeperId: staff.shopkeeperId,
      };

      const token = createToken(
            tokenPayload,
            config.JWT_SECRET as string,
            config.JWT_EXPIRES_IN as string
      );

      const staffName = `${staff.firstName || ''} ${staff.lastName || ''}`.trim() || staff.email;

      return {
            token,
            id: staff._id.toString(),
            name: staffName,
            role: staff.role,
            jobRole: (staff as any).jobRole || 'Sales Executive',
      };
};

const returnToOwnerSession = async (
      shopkeeperId: string,
      password: string
) => {
      const owner = await User.findById(shopkeeperId);
      if (!owner) {
            throw new AppError('Owner not found', StatusCodes.NOT_FOUND);
      }

      const isPasswordMatch = await bcrypt.compare(password, owner.password);
      if (!isPasswordMatch) {
            throw new AppError('Invalid owner password.', StatusCodes.FORBIDDEN);
      }

      return { success: true };
};

const updateStaffReferenceFace = async (staffId: string, file?: any, photoUrl?: string) => {
      if (!Types.ObjectId.isValid(staffId)) {
            throw new AppError('Invalid staff ID', StatusCodes.BAD_REQUEST);
      }

      const staff = await User.findById(staffId);
      if (!staff) {
            throw new AppError('Staff member not found', StatusCodes.NOT_FOUND);
      }

      let finalUrl = '';
      let publicId = '';

      if (file) {
            const uploadResult = await uploadToCloudinary(file.path);
            if (uploadResult) {
                  finalUrl = uploadResult.secure_url;
                  publicId = uploadResult.public_id;
            }
      } else if (photoUrl) {
            const uploaded = await resolveUploadedFacePhoto(photoUrl);
            finalUrl = uploaded.url;
            publicId = uploaded.publicId;
      }

      if (!finalUrl) {
            throw new AppError('No photo or image file provided', StatusCodes.BAD_REQUEST);
      }

      staff.referenceFaceUrl = finalUrl;
      const prevUrls = Array.isArray((staff as any).referenceFaceUrls)
            ? ((staff as any).referenceFaceUrls as string[])
            : [];
      (staff as any).referenceFaceUrls = [
            finalUrl,
            ...prevUrls.filter((u) => u && u !== finalUrl),
      ].slice(0, 3);
      staff.referenceFaceEnrolledAt = new Date();
      if (publicId) {
            staff.image = { public_id: publicId, url: finalUrl };
      } else if (!staff.image?.url) {
            staff.image = { public_id: '', url: finalUrl };
      }
      await staff.save();

      return {
            staffId: staff._id,
            fullName: `${staff.firstName} ${staff.lastName || ''}`.trim(),
            referenceFaceUrl: staff.referenceFaceUrl,
            referenceFaceEnrolledAt: staff.referenceFaceEnrolledAt,
      };
};

const userService = {
      registerUser,
      verifyEmail,
      resendOtpCode,
      getAllUsers,
      getMyProfile,
      getShopkeeperContact,
      updateUserProfile,
      getAdminId,
      deleteUserFromDB,
      getAllShopkeepers,
      getBalanceHistory,
      createStaff,
      getAllStaffByShopkeeper,
      getMyShopkeeperData,
      adminUpdateUser,
      getStaffSessionMembers,
      setStaffPin,
      switchStaffSession,
      returnToOwnerSession,
      updateStaffReferenceFace,
};

export default userService;
