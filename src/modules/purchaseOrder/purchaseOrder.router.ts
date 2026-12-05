import { Router } from 'express';
import { protect } from '../../middlewares/auth.middleware';
import purchaseOrderController from './purchaseOrder.controller';

const router = Router();

router.get('/prefill', protect, purchaseOrderController.getLowStockPrefill);
router.post('/', protect, purchaseOrderController.createPurchaseOrder);
router.get('/', protect, purchaseOrderController.getPurchaseOrders);
router.get('/:id', protect, purchaseOrderController.getPurchaseOrderById);
router.post('/:id/send-email', protect, purchaseOrderController.sendPurchaseOrderEmail);
router.post('/:id/mark-shared', protect, purchaseOrderController.markPurchaseOrderShared);
router.patch('/:id/receive', protect, purchaseOrderController.receivePurchaseOrder);

export default router;
