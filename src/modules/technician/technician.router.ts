import { Router } from 'express';
import { protect } from '../../middlewares/auth.middleware';
import technicianController from './technician.controller';

const router = Router();

router.get('/', protect, technicianController.getTechnicians);
router.post('/', protect, technicianController.createTechnician);
router.post('/create', protect, technicianController.createTechnician);
router.patch('/:id', protect, technicianController.updateTechnician);
router.delete('/:id', protect, technicianController.deleteTechnician);

const technicianRouter = router;
export default technicianRouter;
