import * as fs from 'fs';
import { StatusCodes } from 'http-status-codes';
import catchAsync from '../../utils/catchAsync';
import sendResponse from '../../utils/sendResponse';
import invoiceService from './invoice.service';
import { getShopFromRequest } from '../shop/shop.utils';

const createInvoice = catchAsync(async (req, res) => {
      if (req.user.role === 'staff' && req.user.shopkeeperId) {
            req.body.shopkeeperId = req.user.shopkeeperId;
      }
      const shopId = await getShopFromRequest(req);
      req.body.shopId = shopId.toString();

      const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
      const invoiceFile = files?.invoice?.[0] || (req.file as Express.Multer.File | undefined);
      const nidFrontFile = files?.nid_front?.[0] || files?.nidFrontImage?.[0] || files?.idImage?.[0];
      const nidBackFile = files?.nid_back?.[0] || files?.nidBackImage?.[0];
      const paymentProofFile = files?.paymentProof?.[0];

      let result;
      try {
            result = await invoiceService.createInvoice(req.body, invoiceFile, {
                  front: nidFrontFile,
                  back: nidBackFile,
            });
      } finally {
            if (paymentProofFile?.path) {
                  try {
                        if (fs.existsSync(paymentProofFile.path)) {
                              fs.unlinkSync(paymentProofFile.path);
                        }
                  } catch (_) {}
            }
      }

      sendResponse(res, {
            statusCode: StatusCodes.CREATED,
            success: true,
            message: 'Invoice created successfully',
            data: result,
      });
});

const getInvoiceById = catchAsync(async (req, res) => {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await invoiceService.getInvoiceById(id);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Invoice fetched successfully',
            data: result,
      });
});

const getInvoiceByShopkeeperId = catchAsync(async (req, res) => {
      let shopkeeperId = Array.isArray(req.params.shopkeeperId)
            ? req.params.shopkeeperId[0]
            : req.params.shopkeeperId;
      if (req.user.role === 'staff' && req.user.shopkeeperId) {
            shopkeeperId = req.user.shopkeeperId.toString();
      }
      const result = await invoiceService.getInvoiceByShopkeeperId(shopkeeperId, req.query);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Invoices fetched successfully',
            data: Array.isArray(result) ? result : result.data,
            meta: Array.isArray(result) ? undefined : result.meta,
      });
});

const getAllInvoices = catchAsync(async (_req, res) => {
      const result = await invoiceService.getAllInvoices();

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Invoices fetched successfully',
            data: result,
      });
});

const updateInvoice = catchAsync(async (req, res) => {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await invoiceService.updateInvoice(id, req.body, req.file);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Invoice updated successfully',
            data: result,
      });
});

const deleteInvoice = catchAsync(async (req, res) => {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

      await invoiceService.deleteInvoice(id);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Invoice deleted successfully',
            data: null,
      });
});

const getInvoicesByCustomerId = catchAsync(async (req, res) => {
      let shopkeeperId = req.user.role === 'staff' && req.user.shopkeeperId
            ? req.user.shopkeeperId.toString()
            : req.user._id?.toString() || req.user.id?.toString();

      if (req.query.shopkeeperId && typeof req.query.shopkeeperId === 'string') {
            shopkeeperId = req.query.shopkeeperId;
      }

      const shopId = await getShopFromRequest(req);
      const customerId = Array.isArray(req.params.customerId)
            ? req.params.customerId[0]
            : req.params.customerId;

      const result = await invoiceService.getInvoicesByCustomerId(
            customerId,
            shopkeeperId,
            req.query.shopId || shopId,
      );

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Customer invoices fetched successfully',
            data: result,
      });
});

const sendInvoiceEmail = catchAsync(async (req, res) => {
      const userId = req.user.role === 'staff' && req.user.shopkeeperId
            ? req.user.shopkeeperId.toString()
            : req.user._id?.toString() || req.user.id?.toString();

      const result = await invoiceService.sendInvoiceEmail(userId, req.body);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Invoice email sent successfully',
            data: result,
      });
});

const getInvoiceTemplates = catchAsync(async (_req, res) => {
      const result = invoiceService.getInvoiceTemplates();

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Invoice templates retrieved successfully',
            data: result,
      });
});

const sendReviewRequest = catchAsync(async (req, res) => {
      const id = String(req.params.id);
      const shopkeeperId =
            req.user.role === 'staff' && req.user.shopkeeperId
                  ? req.user.shopkeeperId.toString()
                  : req.user._id?.toString() || req.user.id?.toString();

      const result = await invoiceService.sendReviewRequest(id, shopkeeperId, req.body);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Review request sent successfully',
            data: result,
      });
});

const updateReviewStatus = catchAsync(async (req, res) => {
      const id = String(req.params.id);
      const shopkeeperId =
            req.user.role === 'staff' && req.user.shopkeeperId
                  ? req.user.shopkeeperId.toString()
                  : req.user._id?.toString() || req.user.id?.toString();

      const result = await invoiceService.updateReviewStatus(id, shopkeeperId, req.body);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Review status updated successfully',
            data: result,
      });
});

const attachCustomerToInvoice = catchAsync(async (req, res) => {
      const id = String(req.params.id);
      const shopkeeperId =
            req.user.role === 'staff' && req.user.shopkeeperId
                  ? req.user.shopkeeperId.toString()
                  : req.user._id?.toString() || req.user.id?.toString();

      const result = await invoiceService.attachCustomerToInvoice(id, shopkeeperId, req.body);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Customer attached to invoice successfully',
            data: result,
      });
});

export default {
      createInvoice,
      getInvoiceById,
      getInvoiceByShopkeeperId,
      getInvoicesByCustomerId,
      getAllInvoices,
      updateInvoice,
      deleteInvoice,
      sendInvoiceEmail,
      getInvoiceTemplates,
      sendReviewRequest,
      updateReviewStatus,
      attachCustomerToInvoice,
};

