import { StatusCodes } from 'http-status-codes';
import catchAsync from '../../utils/catchAsync';
import sendResponse from '../../utils/sendResponse';
import purchaseOrderService from './purchaseOrder.service';

const createPurchaseOrder = catchAsync(async (req, res) => {
      const result = await purchaseOrderService.createPurchaseOrder(req.user, req.body);
      sendResponse(res, {
            statusCode: StatusCodes.CREATED,
            success: true,
            message: 'Purchase order created successfully',
            data: result,
      });
});

const getPurchaseOrders = catchAsync(async (req, res) => {
      const result = await purchaseOrderService.getPurchaseOrders(req.user, {
            shopId: req.query.shopId as string | undefined,
            status: req.query.status as string | undefined,
            page: req.query.page ? Number(req.query.page) : undefined,
            limit: req.query.limit ? Number(req.query.limit) : undefined,
      });
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Purchase orders retrieved successfully',
            data: result,
      });
});

const getLowStockPrefill = catchAsync(async (req, res) => {
      const result = await purchaseOrderService.getLowStockPrefill(req.user, {
            shopId: req.query.shopId as string | undefined,
            itemIds: req.query.itemIds as string | undefined,
      });
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Purchase order prefill items retrieved successfully',
            data: result,
      });
});

const getPurchaseOrderById = catchAsync(async (req, res) => {
      const result = await purchaseOrderService.getPurchaseOrderById(req.user, req.params.id as string);
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Purchase order retrieved successfully',
            data: result,
      });
});

const sendPurchaseOrderEmail = catchAsync(async (req, res) => {
      const result = await purchaseOrderService.sendPurchaseOrderEmail(
            req.user,
            req.params.id as string,
            req.body?.supplierEmail
      );
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Purchase order sent to supplier by email',
            data: result,
      });
});

const markPurchaseOrderShared = catchAsync(async (req, res) => {
      const via = req.body?.via === 'pdf' ? 'pdf' : 'whatsapp';
      const result = await purchaseOrderService.markPurchaseOrderShared(req.user, req.params.id as string, via);
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Purchase order marked as sent',
            data: result,
      });
});

const receivePurchaseOrder = catchAsync(async (req, res) => {
      const result = await purchaseOrderService.receivePurchaseOrder(
            req.user,
            req.params.id as string,
            req.body?.items
      );
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Purchase order received and inventory updated',
            data: result,
      });
});

export default {
      createPurchaseOrder,
      getPurchaseOrders,
      getLowStockPrefill,
      getPurchaseOrderById,
      sendPurchaseOrderEmail,
      markPurchaseOrderShared,
      receivePurchaseOrder,
};
