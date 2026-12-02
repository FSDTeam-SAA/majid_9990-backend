import crypto from 'crypto';
import { OpenAI } from 'openai';
import config from '../../config/config';
import { IUser } from '../user/user.interface';

export interface IFaceVerificationResult {
  verified: boolean;
  samePerson: boolean;
  confidence: number;
  reason: string;
  faceVerificationToken?: string;
}

const MIN_MATCH_CONFIDENCE = 0.75;
const TOKEN_TTL_MS = 5 * 60 * 1000;

let cachedOpenAI: OpenAI | null = null;

function getOpenAI(): OpenAI | null {
  const apiKey = String(process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!cachedOpenAI) {
    cachedOpenAI = new OpenAI({ apiKey });
  }
  return cachedOpenAI;
}

function getTokenSecret(): string {
  return String(
    config.JWT_SECRET || process.env.JWT_SECRET || process.env.JWT_ACCESS_SECRET || 'imoscan-face-verify-secret'
  );
}

function hashImageDigest(imageData: string): string {
  return crypto.createHash('sha256').update(imageData.slice(0, 4096)).digest('hex').slice(0, 24);
}

export function normalizeImageInput(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  return `data:image/jpeg;base64,${trimmed}`;
}

export function createFaceVerificationToken(params: {
  staffId: string;
  confidence: number;
  capturedImage: string;
}): string {
  const exp = Date.now() + TOKEN_TTL_MS;
  const digest = hashImageDigest(normalizeImageInput(params.capturedImage));
  const payload = `${params.staffId}|${params.confidence.toFixed(4)}|${digest}|${exp}`;
  const sig = crypto.createHmac('sha256', getTokenSecret()).update(payload).digest('hex');
  return Buffer.from(`${payload}|${sig}`, 'utf8').toString('base64url');
}

export function verifyFaceVerificationToken(params: {
  token: string;
  expectedStaffIds: string[];
  capturedImage?: string;
}): { valid: boolean; confidence?: number; reason?: string } {
  try {
    const raw = Buffer.from(params.token, 'base64url').toString('utf8');
    const parts = raw.split('|');
    if (parts.length !== 5) {
      return { valid: false, reason: 'Malformed face verification token' };
    }
    const [tokenStaffId, confidenceStr, digest, expStr, sig] = parts;
    const payload = `${tokenStaffId}|${confidenceStr}|${digest}|${expStr}`;
    const expectedSig = crypto.createHmac('sha256', getTokenSecret()).update(payload).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
      return { valid: false, reason: 'Invalid face verification signature' };
    }

    const exp = Number(expStr);
    if (!Number.isFinite(exp) || Date.now() > exp) {
      return { valid: false, reason: 'Face verification expired. Please scan your face again.' };
    }

    const normalizedAllowed = params.expectedStaffIds.map((id) => id.trim().toLowerCase());
    if (!normalizedAllowed.includes(tokenStaffId.trim().toLowerCase())) {
      return { valid: false, reason: 'Face verification token belongs to a different staff member' };
    }

    if (params.capturedImage) {
      const incomingDigest = hashImageDigest(normalizeImageInput(params.capturedImage));
      if (incomingDigest !== digest) {
        return { valid: false, reason: 'Captured selfie does not match verified biometric session' };
      }
    }

    const confidence = Number(confidenceStr);
    if (!Number.isFinite(confidence) || confidence < MIN_MATCH_CONFIDENCE) {
      return { valid: false, reason: 'Biometric match confidence below threshold' };
    }

    return { valid: true, confidence };
  } catch {
    return { valid: false, reason: 'Invalid face verification token' };
  }
}

export function collectReferencePhotos(staff: Partial<IUser> & Record<string, any>): string[] {
  const candidates = [
    staff.referenceFaceUrl,
    ...(Array.isArray(staff.referenceFaceUrls) ? staff.referenceFaceUrls : []),
    staff.image?.url,
  ];
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const item of candidates) {
    const normalized = normalizeImageInput(item);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      valid.push(normalized);
    }
  }
  return valid;
}

/**
 * Performs strict 1:1 biometric comparison between an enrolled staff member's
 * reference photo(s) and a live camera capture. Fails closed whenever a reference
 * face is missing, multiple/no faces appear, spoof cues are detected, or the faces
 * belong to different individuals.
 */
export async function verifyStaffFaceMatch(params: {
  staff: Partial<IUser> & Record<string, any>;
  capturedImage: string;
}): Promise<IFaceVerificationResult> {
  const referencePhotos = collectReferencePhotos(params.staff);
  const fullName = `${params.staff.firstName || ''} ${params.staff.lastName || ''}`.trim() || 'this staff member';

  if (referencePhotos.length === 0) {
    return {
      verified: false,
      samePerson: false,
      confidence: 0,
      reason: `No reference face has been registered for ${fullName}. Ask a manager to enroll their face first.`,
    };
  }

  const normalizedCapture = normalizeImageInput(params.capturedImage);
  if (!normalizedCapture || normalizedCapture.length < 150) {
    return {
      verified: false,
      samePerson: false,
      confidence: 0,
      reason: 'Captured camera image is missing or too blurry. Look straight at the camera and retry.',
    };
  }

  const client = getOpenAI();
  if (!client) {
    return {
      verified: false,
      samePerson: false,
      confidence: 0,
      reason: 'Biometric comparison engine is not configured on the server (missing OPENAI_API_KEY).',
    };
  }

  try {
    const refContent = referencePhotos.slice(0, 3).map((url) => ({
      type: 'image_url' as const,
      image_url: { url, detail: 'high' as const },
    }));

    const model = String(process.env.OPENAI_VISION_MODEL || 'gpt-4o-mini').trim();
    const completion = await client.chat.completions.create({
      model,
      temperature: 0,
      max_tokens: 260,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: [
            'You are a strict forensic biometric identity verifier for employee attendance.',
            'You will be given one or more enrolled reference photo(s) of a specific employee followed by ONE live clock-in camera capture.',
            'Evaluate carefully and respond ONLY with valid JSON matching:',
            '{"captureHasSingleClearFace": boolean, "suspectedSpoofOrScreen": boolean, "samePerson": boolean, "confidence": number, "reason": string}',
            'Rules:',
            '- "captureHasSingleClearFace" must be false if the final image has no face, an obscured face, extreme darkness, or more than one face.',
            '- "suspectedSpoofOrScreen" must be true if the final image visibly shows a phone screen, tablet screen, or printed paper photo held up to the camera.',
            '- Compare key facial geometry: bone structure, eye spacing/shape, nose bridge, jawline, ears, hairline, skin complexion.',
            '- Ignore minor lighting changes, facial expressions, glasses on/off, or slight camera angle differences, BUT be VERY strict about different individuals: if there is reasonable doubt they are the same person, set "samePerson": false and "confidence" <= 0.45.',
            '- "confidence" must be between 0.0 and 1.0 representing likelihood the live photo is the exact same individual as the reference photo(s).',
          ].join('\n'),
        },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Reference image(s) for employee "${fullName}" (first ${refContent.length} image(s)), followed by the LIVE clock-in selfie (final image). Determine if they are the exact same person.`,
            },
            ...refContent,
            {
              type: 'image_url',
              image_url: { url: normalizedCapture, detail: 'high' },
            },
          ],
        },
      ],
    });

    const content = completion.choices[0]?.message?.content || '{}';
    const parsed = JSON.parse(content);

    const captureHasFace = Boolean(parsed.captureHasSingleClearFace);
    const spoof = Boolean(parsed.suspectedSpoofOrScreen);
    const samePerson = Boolean(parsed.samePerson);
    const rawConfidence = Number(parsed.confidence);
    const confidence = Number.isFinite(rawConfidence)
      ? Math.max(0, Math.min(1, rawConfidence))
      : 0;
    const reasonText = String(parsed.reason || '').trim();

    if (!captureHasFace) {
      return {
        verified: false,
        samePerson: false,
        confidence: 0,
        reason: reasonText || 'No clear single face detected in live camera capture. Position your face clearly in good lighting.',
      };
    }

    if (spoof) {
      return {
        verified: false,
        samePerson: false,
        confidence: 0,
        reason: reasonText || 'Spoofing detected (photo or screen presentation). Live physical presence is required.',
      };
    }

    if (!samePerson || confidence < MIN_MATCH_CONFIDENCE) {
      return {
        verified: false,
        samePerson: false,
        confidence,
        reason:
          reasonText ||
          `Face verification rejected: live face does not match registered profile for ${fullName} (${Math.round(confidence * 100)}% similarity).`,
      };
    }

    const tokenStaffId = String(params.staff.staffId || params.staff._id || '');
    const faceVerificationToken = createFaceVerificationToken({
      staffId: tokenStaffId,
      confidence,
      capturedImage: normalizedCapture,
    });

    return {
      verified: true,
      samePerson: true,
      confidence,
      reason: reasonText || `Face verified for ${fullName}`,
      faceVerificationToken,
    };
  } catch (err: any) {
    return {
      verified: false,
      samePerson: false,
      confidence: 0,
      reason: `Face verification could not be completed safely: ${err?.message || 'Verification service error'}`,
    };
  }
}
