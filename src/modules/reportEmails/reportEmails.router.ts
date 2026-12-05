import { Router } from 'express';
import { protect } from '../../middlewares/auth.middleware';
import reportEmailsController from './reportEmails.controller';

const router = Router();

// Public token-verified endpoints linked from email footers & action buttons
router.get('/preferences-page', reportEmailsController.preferencesPage);
router.get('/unsubscribe', reportEmailsController.unsubscribe);
router.get('/export/csv', reportEmailsController.exportCsv);
router.get('/export/pdf', reportEmailsController.exportPdfPrint);
router.get('/purchase-order-redirect', reportEmailsController.purchaseOrderRedirect);

// Authenticated shopkeeper endpoints
router.get('/preview/:type', protect, reportEmailsController.previewEmail);
router.post('/send', protect, reportEmailsController.sendEmailNow);
router.post('/send/:type', protect, reportEmailsController.sendEmailNow);
router.get('/preferences', protect, reportEmailsController.getPreferences);
router.patch('/preferences', protect, reportEmailsController.updatePreferences);
router.post('/events', protect, reportEmailsController.upsertShopEvent);

export default router;
