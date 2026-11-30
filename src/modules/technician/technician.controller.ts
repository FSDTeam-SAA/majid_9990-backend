import { StatusCodes } from 'http-status-codes';
import catchAsync from '../../utils/catchAsync';
import sendResponse from '../../utils/sendResponse';
import { getShopFromRequest, getShopkeeperId } from '../shop/shop.utils';
import technicianService from './technician.service';

const createTechnician = catchAsync(async (req, res) => {
      const userId = getShopkeeperId(req.user).toString();
      const shopId = await getShopFromRequest(req);
      const result = await technicianService.createTechnician(userId, {
            ...(req.body ?? {}),
            shopId,
      });

      sendResponse(res, {
            statusCode: StatusCodes.CREATED,
            success: true,
            message: 'Technician created successfully',
            data: result,
      });
});

const getTechnicians = catchAsync(async (req, res) => {
      const userId = getShopkeeperId(req.user).toString();
      const shopId = await getShopFromRequest(req);
      const result = await technicianService.getTechnicians({
            userId,
            shopId: shopId.toString(),
            search: req.query.search as string | undefined,
      });

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Technicians retrieved successfully',
            data: result,
      });
});

const updateTechnician = catchAsync(async (req, res) => {
      const userId = getShopkeeperId(req.user).toString();
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await technicianService.updateTechnician(id, userId, req.body ?? {});

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Technician updated successfully',
            data: result,
      });
});

const deleteTechnician = catchAsync(async (req, res) => {
      const userId = getShopkeeperId(req.user).toString();
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      await technicianService.deleteTechnician(id, userId);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Technician deleted successfully',
            data: null,
      });
});

const technicianController = {
      createTechnician,
      getTechnicians,
      updateTechnician,
      deleteTechnician,
};

export default technicianController;
