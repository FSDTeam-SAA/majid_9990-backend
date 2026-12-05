import { Router } from 'express';
import { protect } from '../../middlewares/auth.middleware';
import subscriptionController from './subscription.controller';

const router = Router();

router.post('/create', subscriptionController.createSubscription);
router.get('/all', subscriptionController.getAllSubscriptions);

router.put('/update/:id', subscriptionController.updateSubscription);
router.post('/activate', protect, subscriptionController.activateShopSubscription);
router.get('/my-subscription', protect, subscriptionController.getMyShopSubscription);
router.patch('/direct-debit', protect, subscriptionController.updateDirectDebitBankDetails);

const subscriptionRouter = router;
export default subscriptionRouter;
