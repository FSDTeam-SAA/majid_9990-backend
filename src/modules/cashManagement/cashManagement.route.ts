import { Router } from 'express';
import { isShopkeeperOrStaff, protect } from '../../middlewares/auth.middleware';
import cashManagementController from './cashManagement.controller';

const router = Router();

router.use(protect, isShopkeeperOrStaff);

router.get('/summary', cashManagementController.getSummary);
router.get('/all-shops', cashManagementController.getAllShopsSummary);
router.get('/transactions-summary', cashManagementController.getTransactionsIntegration);
router.get('/audit-logs', cashManagementController.getAuditLogs);

router.post('/day/open', cashManagementController.openDay);
router.post('/day/close', cashManagementController.closeDay);
router.post('/day/:dayId/reopen', cashManagementController.reopenDay);

router.post('/movements', cashManagementController.addMovement);
router.post('/movements/:movementId/reverse', cashManagementController.reverseMovement);

router.post('/handovers', cashManagementController.createHandover);
router.post('/handovers/:id/hand-over', cashManagementController.handOverHeld);
router.post('/handovers/:id/verify', cashManagementController.verifyHandover);
router.post('/handovers/:id/query', cashManagementController.queryHandover);
router.post('/handovers/:id/resolve-query', cashManagementController.resolveQueriedHandover);
router.post('/handovers/:id/bank', cashManagementController.markBanked);
router.post('/handovers/:id/cancel', cashManagementController.cancelHeldHandover);
router.post('/handovers/:id/undo', cashManagementController.undoHandoverStatus);

router.put('/pin', cashManagementController.setPin);
router.put('/settings', cashManagementController.updateSettings);

router.get('/shopkeeper/:shopkeeperId', cashManagementController.getLegacyByShopkeeper);
router.get('/shopkeeper/:shopkeeperId/drawer-metrics', cashManagementController.getLegacyByShopkeeper);

export default router;
