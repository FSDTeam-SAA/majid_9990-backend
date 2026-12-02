import crypto from 'crypto';
import { StatusCodes } from 'http-status-codes';
import { Types } from 'mongoose';
import AppError from '../../errors/AppError';
import { companyName } from '../../lib/globalType';
import sendEmail from '../../utils/sendEmail';
import { User } from '../user/user.model';
import { Shop } from '../shop/shop.model';
import { Customer } from '../customer/customer.model';
import { OneTimeCodeUtil } from '../security/security.utils';
import { decryptSecretText, encryptSecretText } from '../../utils/passcodeCrypto';
import {
      IApproveConsentPayload,
      IConsent,
      ICreateConsentPayload,
      IVerifyConsentPayload,
} from './consent.interface';
import { Consent } from './consent.model';

const CODE_EXPIRY_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 45;
const MAX_VERIFICATION_ATTEMPTS = 5;

const findConsentByIdentifier = async (identifier: string) => {
      return Consent.findOne({
            $or: [
                  { _id: Types.ObjectId.isValid(identifier) ? new Types.ObjectId(identifier) : undefined },
                  { secureToken: identifier },
                  { reference: identifier },
            ].filter(Boolean),
      });
};

const generateReference = async (): Promise<string> => {
      let reference = '';
      let isUnique = false;
      let counter = 0;
      while (!isUnique && counter < 10) {
            counter++;
            const rand = crypto.randomInt(10000, 99999);
            reference = `CN-${rand}`;
            const existing = await Consent.findOne({ reference });
            if (!existing) isUnique = true;
      }
      return reference || `CN-${Date.now().toString().slice(-5)}`;
};

const maskEmail = (email?: string): string => {
      if (!email || !email.includes('@')) return '';
      const [name, domain] = email.split('@');
      if (name.length <= 2) return `${name[0] || ''}••••@${domain}`;
      return `${name[0]}••••@${domain}`;
};

const maskPhone = (phone?: string): string => {
      if (!phone) return '';
      const digits = phone.replace(/\D/g, '');
      const tail = digits.length >= 4 ? digits.slice(-4) : digits;
      return `•••• ${tail}`;
};

const maskDestination = (channel: string, email?: string, phone?: string): string => {
      if (channel === 'both') {
            return [maskEmail(email), maskPhone(phone)].filter(Boolean).join(' & ') || 'your contact';
      }
      if (channel === 'sms' && phone) {
            return maskPhone(phone);
      }
      if (email && email.includes('@')) {
            return maskEmail(email);
      }
      if (phone) {
            return maskPhone(phone);
      }
      return 'your contact';
};

const buildConsentEmailHtml = ({
      shopName,
      customerName,
      code,
      secureLink,
      itemName,
      agreedValue,
      currency,
      paymentMethod,
}: {
      shopName: string;
      customerName: string;
      code: string;
      secureLink: string;
      itemName: string;
      agreedValue: number;
      currency: string;
      paymentMethod: string;
}): string => {
      return `
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>Customer Consent - ${shopName}</title>
</head>
<body style="margin:0; padding:0; background-color:#0f172a; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color:#f8fafc;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px;">
    <tr>
      <td align="center">
        <table width="560" cellpadding="0" cellspacing="0" style="background:#1e293b; border-radius:18px; border:1px solid #334155; overflow:hidden; box-shadow:0 12px 32px rgba(0,0,0,0.35);">
          <tr>
            <td style="padding:28px 32px; background:linear-gradient(135deg, #1e293b, #0f172a); border-bottom:1px solid #334155;">
              <div style="font-size:12px; font-weight:700; color:#10b981; letter-spacing:1px; text-transform:uppercase;">Customer Consent Request</div>
              <h1 style="margin:6px 0 0 0; font-size:22px; color:#ffffff; font-weight:800;">${shopName}</h1>
              <p style="margin:4px 0 0 0; font-size:12px; color:#94a3b8;">Powered by ${companyName || 'imoscan'}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px 0; font-size:15px; color:#e2e8f0;">
                Hello <strong>${customerName}</strong>,
              </p>
              <p style="margin:0 0 24px 0; font-size:14px; line-height:1.6; color:#94a3b8;">
                Please review and approve your sale or trade-in transaction with <strong>${shopName}</strong>. Enter the 6-digit code below to confirm and agree to terms.
              </p>

              <!-- Code Box -->
              <div style="background:#0f172a; border:1.5px dashed #10b981; border-radius:14px; padding:22px; text-align:center; margin-bottom:26px;">
                <div style="font-size:12px; font-weight:700; color:#94a3b8; text-transform:uppercase; letter-spacing:0.8px; margin-bottom:8px;">Your Verification Code</div>
                <div style="font-size:32px; font-weight:800; letter-spacing:8px; color:#10b981; font-family:monospace;">${code}</div>
                <div style="font-size:12px; color:#64748b; margin-top:8px;">Valid for 15 minutes</div>
              </div>

              <!-- Transaction Summary -->
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a; border-radius:12px; border:1px solid #334155; margin-bottom:26px;">
                <tr>
                  <td style="padding:12px 16px; border-bottom:1px solid #1e293b; font-size:13px; color:#94a3b8;">Item</td>
                  <td style="padding:12px 16px; border-bottom:1px solid #1e293b; font-size:13px; color:#ffffff; font-weight:700; text-align:right;">${itemName}</td>
                </tr>
                <tr>
                  <td style="padding:12px 16px; border-bottom:1px solid #1e293b; font-size:13px; color:#94a3b8;">Agreed value</td>
                  <td style="padding:12px 16px; border-bottom:1px solid #1e293b; font-size:13px; color:#10b981; font-weight:700; text-align:right;">${currency} ${agreedValue.toFixed(2)}</td>
                </tr>
                <tr>
                  <td style="padding:12px 16px; font-size:13px; color:#94a3b8;">Payment</td>
                  <td style="padding:12px 16px; font-size:13px; color:#ffffff; font-weight:700; text-align:right;">${paymentMethod}</td>
                </tr>
              </table>

              <!-- Action Link -->
              <div style="text-align:center; margin-bottom:20px;">
                <a href="${secureLink}" style="display:inline-block; background:#10b981; color:#0f172a; font-size:15px; font-weight:800; text-decoration:none; padding:14px 28px; border-radius:12px;">
                  Open Consent & Agree
                </a>
              </div>

              <p style="font-size:12px; line-height:1.5; color:#64748b; margin:0; text-align:center;">
                If the button does not work, visit: <br/>
                <a href="${secureLink}" style="color:#10b981; word-break:break-all;">${secureLink}</a>
              </p>

              <div style="margin:26px 0; border-top:1px solid #334155;"></div>

              <div style="background:#0f172a; border-radius:10px; padding:12px 16px; border:1px solid #1e293b; font-size:12px; color:#94a3b8; line-height:1.5;">
                <strong style="color:#e2e8f0;">Privacy notice:</strong> We collect your ID image, contact details and device details for this transaction. Your original ID image is scheduled for deletion automatically within 28 days.
              </div>
            </td>
          </tr>
          <tr>
            <td style="background:#0f172a; padding:16px 32px; text-align:center; border-top:1px solid #334155;">
              <p style="margin:0; font-size:11px; color:#64748b;">
                © ${new Date().getFullYear()} ${shopName} • Powered by ${companyName || 'imoscan'}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;
};

const createConsent = async (userId: string, payload: ICreateConsentPayload) => {
      const {
            customerName,
            customerEmail,
            customerPhone,
            itemName,
            lineItemsSummary,
            agreedValue,
            currency = 'GBP',
            paymentMethod = 'Cash',
            channel = 'email',
            sendEmailNow = true,
            draftInvoiceId,
            termsVersion: requestedTermsVersion,
      } = payload;

      if (!customerName || !customerName.trim()) {
            throw new AppError('Customer name is required', StatusCodes.BAD_REQUEST);
      }
      if (!itemName || !itemName.trim()) {
            throw new AppError('Item name is required', StatusCodes.BAD_REQUEST);
      }
      if (typeof agreedValue !== 'number' || agreedValue < 0) {
            throw new AppError('Valid agreed value is required', StatusCodes.BAD_REQUEST);
      }
      if ((channel === 'email' || channel === 'both') && (!customerEmail || !customerEmail.trim())) {
            throw new AppError('Customer email is required for email consent', StatusCodes.BAD_REQUEST);
      }
      if ((channel === 'sms' || channel === 'both') && (!customerPhone || !customerPhone.trim())) {
            throw new AppError('Customer phone is required for SMS consent', StatusCodes.BAD_REQUEST);
      }

      const shopkeeper = await User.findById(userId);
      if (!shopkeeper) {
            throw new AppError('User not found', StatusCodes.NOT_FOUND);
      }

      let shop = null;
      if (payload.shopId && Types.ObjectId.isValid(payload.shopId)) {
            shop = await Shop.findById(payload.shopId);
      }
      if (!shop) {
            shop = await Shop.findOne({ shopkeeperId: shopkeeper._id, isDefault: true });
      }

      const shopName =
            shop?.shopName ||
            shopkeeper.shopName ||
            [shopkeeper.firstName, shopkeeper.lastName].filter(Boolean).join(' ') ||
            'Mobile Kit Distribution';
      const activeTermsVersion =
            requestedTermsVersion || shop?.purchaseTerms?.version || '2026-12-01';
      const activeTermsBullets =
            shop?.purchaseTerms?.bullets && shop.purchaseTerms.bullets.length > 0
                  ? shop.purchaseTerms.bullets
                  : [
                          'I own this item and can sell it',
                          'I agree my ID can be photographed and kept for the legal record period',
                          "I accept the shop's purchase terms",
                    ];

      // Replace any previous unapproved challenge for the same draft invoice
      if (draftInvoiceId && Types.ObjectId.isValid(draftInvoiceId)) {
            await Consent.updateMany(
                  {
                        draftInvoiceId: new Types.ObjectId(draftInvoiceId),
                        status: { $in: ['pending', 'customer_accepted', 'verified'] },
                  },
                  { $set: { status: 'expired' } }
            );
      }

      // 6-digit code, salted hash, and AES-GCM encrypted reveal code for post-acceptance reveal
      const rawCode = OneTimeCodeUtil.generateCode();
      const codeSalt = OneTimeCodeUtil.newSalt();
      const codeHash = OneTimeCodeUtil.hash(rawCode, codeSalt);
      const revealCodeEnc = encryptSecretText(rawCode);
      const secureToken = crypto.randomBytes(24).toString('hex');
      const reference = await generateReference();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + CODE_EXPIRY_MINUTES * 60 * 1000);
      const resendCooldownUntil = new Date(now.getTime() + RESEND_COOLDOWN_SECONDS * 1000);

      const frontendUrl = process.env.FRONTEND_URL || 'https://imoscan.com';
      const secureLink = `${frontendUrl}/customer/consent/${secureToken}`;

      let emailSent = false;
      let emailError = '';
      const shouldSendEmail =
            Boolean(sendEmailNow) && (channel === 'email' || channel === 'both') && Boolean(customerEmail?.trim());

      if (shouldSendEmail && customerEmail) {
            try {
                  const emailRes = await sendEmail({
                        to: customerEmail.trim(),
                        subject: `Confirm your sale or trade-in with ${shopName}`,
                        html: buildConsentEmailHtml({
                              shopName,
                              customerName: customerName.trim(),
                              code: rawCode,
                              secureLink,
                              itemName: itemName.trim(),
                              agreedValue,
                              currency,
                              paymentMethod: paymentMethod.trim(),
                        }),
                        fromName: shopName,
                  });
                  emailSent = Boolean(emailRes.success);
                  if (!emailRes.success) {
                        emailError = emailRes.error || 'Failed to dispatch email';
                  }
            } catch (err: any) {
                  emailError = err.message || 'Error sending email';
            }
      }

      const smsRequested = channel === 'sms' || channel === 'both';
      const deliveryStatus = {
            email: shouldSendEmail ? (emailSent ? ('sent' as const) : ('failed' as const)) : ('skipped' as const),
            sms: smsRequested ? ('queued' as const) : ('skipped' as const),
      };

      const consent = await Consent.create({
            shopkeeperId: shopkeeper._id,
            shopId: shop?._id || null,
            customerId:
                  payload.customerId && Types.ObjectId.isValid(payload.customerId)
                        ? new Types.ObjectId(payload.customerId)
                        : null,
            draftInvoiceId:
                  draftInvoiceId && Types.ObjectId.isValid(draftInvoiceId)
                        ? new Types.ObjectId(draftInvoiceId)
                        : null,
            reference,
            codeHash,
            codeSalt,
            revealCodeEnc,
            secureToken,
            customerName: customerName.trim(),
            customerEmail: customerEmail?.trim().toLowerCase() || '',
            customerPhone: customerPhone?.trim() || '',
            itemName: itemName.trim(),
            lineItemsSummary: Array.isArray(lineItemsSummary) ? lineItemsSummary : [],
            agreedValue,
            currency,
            paymentMethod: paymentMethod.trim(),
            channel,
            deliveryStatus,
            status: 'pending',
            verificationAttempts: 0,
            expiresAt,
            lastSentAt: now,
            resendCooldownUntil,
            termsVersion: activeTermsVersion,
            termsSnapshot: {
                  quickTermsUrl: `${frontendUrl}/terms-conditions`,
                  fullTermsUrl: `${frontendUrl}/terms-conditions`,
                  termsVersion: activeTermsVersion,
                  bullets: activeTermsBullets,
                  privacyNoticeSummary:
                        'We collect your ID image, contact details and device details for this transaction. Original ID image is deleted within 28 days.',
            },
      });

      const copyMessage = `Hi ${customerName.trim()}, please review and agree to your sale or trade-in with ${shopName}.\n\nOpen: ${secureLink}\nYour 6-digit code will appear after you tap "I agree". Share that code with the shop staff.`;

      return {
            consentId: consent._id.toString(),
            draftInvoiceId: consent.draftInvoiceId?.toString() || null,
            reference: consent.reference,
            secureToken: consent.secureToken,
            secureLink,
            maskedDestination: maskDestination(channel, customerEmail, customerPhone),
            expiresAt: consent.expiresAt,
            resendCooldownUntil: consent.resendCooldownUntil,
            termsVersion: consent.termsVersion,
            copyMessage,
            emailSent,
            emailError: emailError || undefined,
            deliveryStatus,
            status: consent.status,
            customerName: consent.customerName,
            itemName: consent.itemName,
            lineItemsSummary: consent.lineItemsSummary,
            agreedValue: consent.agreedValue,
            currency: consent.currency,
            paymentMethod: consent.paymentMethod,
            shopName,
            allowsCapture: false,
      };
};

const getConsentByToken = async (secureToken: string) => {
      if (!secureToken) {
            throw new AppError('Secure token is required', StatusCodes.BAD_REQUEST);
      }

      const consent = await Consent.findOne({ secureToken }).populate(
            'shopkeeperId',
            'firstName lastName shopName shopAddress email phone image'
      );
      if (!consent) {
            throw new AppError('Consent request not found or link has expired', StatusCodes.NOT_FOUND);
      }

      let shop = null;
      if (consent.shopId) {
            shop = await Shop.findById(consent.shopId).lean();
      }
      const shopkeeper: any = consent.shopkeeperId;
      const shopName =
            shop?.shopName ||
            shopkeeper?.shopName ||
            [shopkeeper?.firstName, shopkeeper?.lastName].filter(Boolean).join(' ') ||
            'Mobile Kit Distribution';
      const shopLogo = shop?.image?.url || shopkeeper?.image?.url || null;

      const isExpired =
            (consent.status === 'pending' || consent.status === 'customer_accepted') &&
            new Date() > consent.expiresAt;
      if (isExpired && consent.status !== 'expired') {
            consent.status = 'expired';
            await consent.save();
      }

      let revealCode: string | undefined;
      if (
            (consent.status === 'customer_accepted' || consent.status === 'approved') &&
            consent.revealCodeEnc
      ) {
            try {
                  revealCode = decryptSecretText(consent.revealCodeEnc);
            } catch {
                  revealCode = undefined;
            }
      }

      return {
            id: consent._id.toString(),
            draftInvoiceId: consent.draftInvoiceId?.toString() || null,
            reference: consent.reference,
            secureToken: consent.secureToken,
            customerName: consent.customerName,
            customerEmail: consent.customerEmail,
            customerPhone: consent.customerPhone,
            itemName: consent.itemName,
            lineItemsSummary: consent.lineItemsSummary || [],
            agreedValue: consent.agreedValue,
            currency: consent.currency,
            paymentMethod: consent.paymentMethod,
            channel: consent.channel,
            deliveryStatus: consent.deliveryStatus,
            status: consent.status,
            shopName,
            shopLogo,
            expiresAt: consent.expiresAt,
            resendCooldownUntil: consent.resendCooldownUntil,
            customerAcceptedAt: consent.customerAcceptedAt,
            verifiedAt: consent.verifiedAt,
            approvedAt: consent.approvedAt,
            termsVersion: consent.termsVersion,
            termsSnapshot: consent.termsSnapshot,
            idImageDeleteAfter: consent.idImageDeleteAfter,
            revealCode,
            allowsCapture: consent.status === 'approved',
      };
};

const getConsentById = async (id: string, userId?: string) => {
      const consent = await Consent.findById(id);
      if (!consent) {
            throw new AppError('Consent not found', StatusCodes.NOT_FOUND);
      }

      let shopName = 'Mobile Kit Distribution';
      if (consent.shopId) {
            const shop = await Shop.findById(consent.shopId).lean();
            if (shop?.shopName) shopName = shop.shopName;
      }
      if (shopName === 'Mobile Kit Distribution' && consent.shopkeeperId) {
            const user = await User.findById(consent.shopkeeperId).lean();
            if (user?.shopName) shopName = user.shopName;
      }

      return {
            id: consent._id.toString(),
            draftInvoiceId: consent.draftInvoiceId?.toString() || null,
            reference: consent.reference,
            secureToken: consent.secureToken,
            customerName: consent.customerName,
            customerEmail: consent.customerEmail,
            customerPhone: consent.customerPhone,
            itemName: consent.itemName,
            lineItemsSummary: consent.lineItemsSummary || [],
            agreedValue: consent.agreedValue,
            currency: consent.currency,
            paymentMethod: consent.paymentMethod,
            channel: consent.channel,
            deliveryStatus: consent.deliveryStatus,
            status: consent.status,
            shopName,
            expiresAt: consent.expiresAt,
            resendCooldownUntil: consent.resendCooldownUntil,
            customerAcceptedAt: consent.customerAcceptedAt,
            verifiedAt: consent.verifiedAt,
            approvedAt: consent.approvedAt,
            termsVersion: consent.termsVersion,
            termsSnapshot: consent.termsSnapshot,
            deviceMetadata: consent.deviceMetadata,
            idImageDeleteAfter: consent.idImageDeleteAfter,
            allowsCapture: consent.status === 'approved',
      };
};

const verifyConsentCode = async (identifier: string, payload: IVerifyConsentPayload) => {
      const { code, draftInvoiceId, agreedValue, termsVersion } = payload;
      if (!code || code.trim().length !== 6) {
            throw new AppError('Please enter a 6-digit verification code', StatusCodes.BAD_REQUEST);
      }

      const consent = await findConsentByIdentifier(identifier);

      if (!consent) {
            throw new AppError('Consent request not found', StatusCodes.NOT_FOUND);
      }

      if (consent.status === 'approved') {
            return {
                  verified: true,
                  approved: true,
                  allowsCapture: true,
                  status: consent.status,
                  reference: consent.reference,
                  verifiedAt: consent.verifiedAt,
                  approvedAt: consent.approvedAt,
                  termsVersion: consent.termsVersion,
                  message: 'Consent is already approved',
                  consent,
            };
      }

      if (consent.status === 'declined') {
            throw new AppError('This consent request was declined', StatusCodes.BAD_REQUEST);
      }

      if (consent.status === 'expired' || new Date() > consent.expiresAt) {
            consent.status = 'expired';
            await consent.save();
            throw new AppError('The verification code has expired. Please request a new code.', StatusCodes.BAD_REQUEST);
      }

      if (draftInvoiceId && consent.draftInvoiceId && String(consent.draftInvoiceId) !== String(draftInvoiceId)) {
            throw new AppError('This consent challenge does not match the active invoice draft.', StatusCodes.BAD_REQUEST);
      }

      if (typeof agreedValue === 'number' && Math.abs(Number(agreedValue) - Number(consent.agreedValue)) > 0.01) {
            throw new AppError('The invoice total changed after consent was requested. Please resend consent.', StatusCodes.CONFLICT);
      }

      if (termsVersion && consent.termsVersion && String(termsVersion) !== String(consent.termsVersion)) {
            throw new AppError('Shop purchase terms changed since consent was sent. Please resend consent.', StatusCodes.CONFLICT);
      }

      if (consent.verificationAttempts >= MAX_VERIFICATION_ATTEMPTS) {
            consent.status = 'expired';
            await consent.save();
            throw new AppError('Too many failed attempts. Code has been invalidated.', StatusCodes.BAD_REQUEST);
      }

      const isValid = OneTimeCodeUtil.matches(code.trim(), consent.codeSalt, consent.codeHash);
      if (!isValid) {
            consent.verificationAttempts += 1;
            await consent.save();
            const remaining = MAX_VERIFICATION_ATTEMPTS - consent.verificationAttempts;
            throw new AppError(
                  remaining > 0 ? `Incorrect code. ${remaining} attempts remaining.` : 'Too many failed attempts. Code has been invalidated.',
                  StatusCodes.BAD_REQUEST
            );
      }

      const now = new Date();
      consent.verifiedAt = now;

      // Screen 06 flow: if the customer already accepted the terms before sharing the code,
      // verifying the code here completes acceptance and unlocks ID capture.
      if (consent.status === 'customer_accepted') {
            consent.status = 'approved';
            consent.approvedAt = consent.customerAcceptedAt || now;
            consent.idImageDeleteAfter = new Date(Date.now() + 28 * 24 * 60 * 60 * 1000);
            await consent.save();

            return {
                  verified: true,
                  approved: true,
                  allowsCapture: true,
                  status: consent.status,
                  reference: consent.reference,
                  secureToken: consent.secureToken,
                  verifiedAt: consent.verifiedAt,
                  approvedAt: consent.approvedAt,
                  termsVersion: consent.termsVersion,
                  idImageDeleteAfter: consent.idImageDeleteAfter,
                  message: 'Consent verified and ID capture unlocked',
            };
      }

      consent.status = 'verified';
      await consent.save();

      return {
            verified: true,
            approved: false,
            allowsCapture: false,
            status: consent.status,
            reference: consent.reference,
            secureToken: consent.secureToken,
            verifiedAt: consent.verifiedAt,
            termsVersion: consent.termsVersion,
            message: 'Code verified successfully',
      };
};

const approveConsent = async (identifier: string, payload: IApproveConsentPayload) => {
      const { confirmAge18, confirmOwnership, confirmTermsAgreed, deviceMetadata } = payload;

      if (!confirmAge18 || !confirmOwnership || !confirmTermsAgreed) {
            throw new AppError(
                  'All declarations (Age 18+, ownership/right to sell, and Terms agreement) must be confirmed.',
                  StatusCodes.BAD_REQUEST
            );
      }

      const consent = await findConsentByIdentifier(identifier);

      if (!consent) {
            throw new AppError('Consent request not found', StatusCodes.NOT_FOUND);
      }

      if (consent.status === 'declined') {
            throw new AppError('This consent request was declined.', StatusCodes.BAD_REQUEST);
      }

      if (consent.status === 'expired' || (consent.status === 'pending' && new Date() > consent.expiresAt)) {
            consent.status = 'expired';
            await consent.save();
            throw new AppError('This consent link has expired. Ask the shop to send a new link.', StatusCodes.BAD_REQUEST);
      }

      const now = new Date();
      if (deviceMetadata) consent.deviceMetadata = deviceMetadata;
      consent.termsSnapshot = {
            ...consent.termsSnapshot,
            confirmAge18: Boolean(confirmAge18),
            confirmOwnership: Boolean(confirmOwnership),
            confirmTermsAgreed: Boolean(confirmTermsAgreed),
      };

      // Screen 06 customer-first acceptance flow: customer reads terms & taps "I agree",
      // which records customer acceptance and reveals the 6-digit code to tell shop staff.
      if (consent.status === 'pending' || consent.status === 'customer_accepted') {
            consent.status = 'customer_accepted';
            consent.customerAcceptedAt = consent.customerAcceptedAt || now;
            await consent.save();

            let revealCode: string | undefined;
            if (consent.revealCodeEnc) {
                  try {
                        revealCode = decryptSecretText(consent.revealCodeEnc);
                  } catch {
                        revealCode = undefined;
                  }
            }

            return {
                  approved: false,
                  customerAccepted: true,
                  status: consent.status,
                  reference: consent.reference,
                  customerAcceptedAt: consent.customerAcceptedAt,
                  termsVersion: consent.termsVersion,
                  revealCode,
                  allowsCapture: false,
                  message: 'Agreement recorded. Show your 6-digit code to the shop to verify.',
            };
      }

      // Legacy verified -> approved completion
      const idImageDeleteAfter = new Date(Date.now() + 28 * 24 * 60 * 60 * 1000); // 28 days
      consent.status = 'approved';
      consent.approvedAt = now;
      consent.idImageDeleteAfter = idImageDeleteAfter;
      await consent.save();

      return {
            approved: true,
            customerAccepted: true,
            allowsCapture: true,
            status: consent.status,
            reference: consent.reference,
            approvedAt: consent.approvedAt,
            idImageDeleteAfter: consent.idImageDeleteAfter,
            message: 'Consent approved successfully. Handset scanning and ID capture unlocked.',
      };
};

const declineConsent = async (identifier: string) => {
      const consent = await findConsentByIdentifier(identifier);

      if (!consent) {
            throw new AppError('Consent request not found', StatusCodes.NOT_FOUND);
      }

      consent.status = 'declined';
      consent.declinedAt = new Date();
      await consent.save();

      return {
            declined: true,
            status: consent.status,
            reference: consent.reference,
            message: 'Consent declined',
      };
};

const resendConsentCode = async (
      identifier: string,
      _userId?: string,
      payload?: { customerEmail?: string; customerPhone?: string; channel?: 'email' | 'sms' | 'both' | 'copy' }
) => {
      const consent = await findConsentByIdentifier(identifier);

      if (!consent) {
            throw new AppError('Consent request not found', StatusCodes.NOT_FOUND);
      }

      const nextEmail = payload?.customerEmail !== undefined ? payload.customerEmail.trim().toLowerCase() : consent.customerEmail;
      const nextPhone = payload?.customerPhone !== undefined ? payload.customerPhone.trim() : consent.customerPhone;
      const nextChannel = payload?.channel || consent.channel;
      const contactChanged =
            (payload?.customerEmail !== undefined && nextEmail !== (consent.customerEmail || '')) ||
            (payload?.customerPhone !== undefined && nextPhone !== (consent.customerPhone || '')) ||
            (payload?.channel !== undefined && nextChannel !== consent.channel);

      // Cooldown check unless staff updated contact details (which replaces the challenge immediately)
      if (!contactChanged && consent.resendCooldownUntil && new Date() < consent.resendCooldownUntil) {
            const waitSecs = Math.ceil((consent.resendCooldownUntil.getTime() - Date.now()) / 1000);
            throw new AppError(`Please wait ${waitSecs}s before resending the link and code.`, StatusCodes.TOO_MANY_REQUESTS);
      }

      const rawCode = OneTimeCodeUtil.generateCode();
      const codeSalt = OneTimeCodeUtil.newSalt();
      const codeHash = OneTimeCodeUtil.hash(rawCode, codeSalt);
      const revealCodeEnc = encryptSecretText(rawCode);
      const secureToken = crypto.randomBytes(24).toString('hex');
      const now = new Date();
      const expiresAt = new Date(now.getTime() + CODE_EXPIRY_MINUTES * 60 * 1000);
      const resendCooldownUntil = new Date(now.getTime() + RESEND_COOLDOWN_SECONDS * 1000);

      consent.customerEmail = nextEmail || '';
      consent.customerPhone = nextPhone || '';
      consent.channel = nextChannel;
      consent.codeSalt = codeSalt;
      consent.codeHash = codeHash;
      consent.revealCodeEnc = revealCodeEnc;
      consent.secureToken = secureToken;
      consent.expiresAt = expiresAt;
      consent.lastSentAt = now;
      consent.resendCooldownUntil = resendCooldownUntil;
      consent.verificationAttempts = 0;
      consent.customerAcceptedAt = null;
      consent.verifiedAt = null;
      consent.approvedAt = null;
      consent.status = 'pending';

      let shopName = 'Mobile Kit Distribution';
      if (consent.shopId) {
            const shop = await Shop.findById(consent.shopId).lean();
            if (shop?.shopName) shopName = shop.shopName;
      }

      const frontendUrl = process.env.FRONTEND_URL || 'https://imoscan.com';
      const secureLink = `${frontendUrl}/customer/consent/${consent.secureToken}`;

      let emailSent = false;
      const shouldSendEmail = (consent.channel === 'email' || consent.channel === 'both') && Boolean(consent.customerEmail);
      if (shouldSendEmail && consent.customerEmail) {
            try {
                  const res = await sendEmail({
                        to: consent.customerEmail,
                        subject: `New Link: Confirm your sale or trade-in with ${shopName}`,
                        html: buildConsentEmailHtml({
                              shopName,
                              customerName: consent.customerName,
                              code: rawCode,
                              secureLink,
                              itemName: consent.itemName,
                              agreedValue: consent.agreedValue,
                              currency: consent.currency || 'GBP',
                              paymentMethod: consent.paymentMethod,
                        }),
                        fromName: shopName,
                  });
                  emailSent = Boolean(res.success);
            } catch (err) {
                  console.error('Failed to resend consent email:', err);
            }
      }

      consent.deliveryStatus = {
            email: shouldSendEmail ? (emailSent ? 'sent' : 'failed') : 'skipped',
            sms: consent.channel === 'sms' || consent.channel === 'both' ? 'queued' : 'skipped',
      };
      await consent.save();

      return {
            success: true,
            reference: consent.reference,
            secureToken: consent.secureToken,
            secureLink,
            emailSent,
            deliveryStatus: consent.deliveryStatus,
            expiresAt,
            resendCooldownUntil,
            maskedDestination: maskDestination(consent.channel, consent.customerEmail, consent.customerPhone),
      };
};

const listConsentsByShopkeeper = async (shopkeeperId: string) => {
      const consents = await Consent.find({ shopkeeperId }).sort({ createdAt: -1 }).limit(100).lean();
      return consents.map((c) => ({
            id: c._id.toString(),
            reference: c.reference,
            customerName: c.customerName,
            customerEmail: c.customerEmail,
            customerPhone: c.customerPhone,
            itemName: c.itemName,
            agreedValue: c.agreedValue,
            currency: c.currency,
            paymentMethod: c.paymentMethod,
            channel: c.channel,
            status: c.status,
            createdAt: c.createdAt,
            approvedAt: c.approvedAt,
            allowsCapture: c.status === 'approved',
      }));
};

export const consentService = {
      createConsent,
      getConsentByToken,
      getConsentById,
      verifyConsentCode,
      approveConsent,
      declineConsent,
      resendConsentCode,
      listConsentsByShopkeeper,
};
