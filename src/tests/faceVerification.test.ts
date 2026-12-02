import assert from 'assert';
import {
  collectReferencePhotos,
  createFaceVerificationToken,
  verifyFaceVerificationToken,
  verifyStaffFaceMatch,
} from '../modules/attendance/faceVerification.service';

const run = async () => {
  // 1. Fail closed if no reference face is registered for staff
  const noFaceRes = await verifyStaffFaceMatch({
    staff: {
      _id: '507f1f77bcf86cd799439011',
      firstName: 'Ali',
      lastName: 'Khan',
      staffId: 'STF-9999',
    } as any,
    capturedImage: 'data:image/jpeg;base64,' + 'A'.repeat(200),
  });
  assert.strictEqual(noFaceRes.verified, false);
  assert.strictEqual(noFaceRes.samePerson, false);
  assert(
    noFaceRes.reason.includes('No reference face has been registered'),
    'Should reject staff without enrolled reference face'
  );

  // 2. Collect unique normalized reference photos (front + extra angles + avatar)
  const collected = collectReferencePhotos({
    referenceFaceUrl: 'https://res.cloudinary.com/demo/front.jpg',
    referenceFaceUrls: [
      'https://res.cloudinary.com/demo/front.jpg',
      'https://res.cloudinary.com/demo/left.jpg',
    ],
    image: { url: 'https://res.cloudinary.com/demo/right.jpg', public_id: 'x' },
  });
  assert.strictEqual(collected.length, 3, 'Should deduplicate and retain up to 3 angles');

  // 3. Token signing & fail-closed cross-staff / swapped-photo enforcement
  const sampleImage = 'data:image/jpeg;base64,' + 'B'.repeat(250);
  const wrongPersonImage = 'data:image/jpeg;base64,' + 'C'.repeat(250);
  const token = createFaceVerificationToken({
    staffId: 'STF-1001',
    confidence: 0.91,
    capturedImage: sampleImage,
  });

  const okCheck = verifyFaceVerificationToken({
    token,
    expectedStaffIds: ['STF-1001'],
    capturedImage: sampleImage,
  });
  assert.strictEqual(okCheck.valid, true);
  assert.strictEqual(okCheck.confidence, 0.91);

  const wrongStaffCheck = verifyFaceVerificationToken({
    token,
    expectedStaffIds: ['STF-2002'],
    capturedImage: sampleImage,
  });
  assert.strictEqual(wrongStaffCheck.valid, false, 'Should reject token belonging to another staff');

  const swappedPhotoCheck = verifyFaceVerificationToken({
    token,
    expectedStaffIds: ['STF-1001'],
    capturedImage: wrongPersonImage,
  });
  assert.strictEqual(swappedPhotoCheck.valid, false, 'Should reject swapped selfie image');

  const lowConfidenceToken = createFaceVerificationToken({
    staffId: 'STF-1001',
    confidence: 0.42,
    capturedImage: sampleImage,
  });
  const lowConfidenceCheck = verifyFaceVerificationToken({
    token: lowConfidenceToken,
    expectedStaffIds: ['STF-1001'],
    capturedImage: sampleImage,
  });
  assert.strictEqual(lowConfidenceCheck.valid, false, 'Should reject low confidence tokens < 0.75');

  console.log('PASS: faceVerification security & token binding checks passed!');
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
