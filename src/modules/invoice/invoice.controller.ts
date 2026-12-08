import * as fs from 'fs';
import { StatusCodes } from 'http-status-codes';
import catchAsync from '../../utils/catchAsync';
import sendResponse from '../../utils/sendResponse';
import invoiceService from './invoice.service';
import { getShopFromRequest } from '../shop/shop.utils';
import cashManagementService from '../cashManagement/cashManagement.service';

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
            const actor = await cashManagementService.resolveActorContext(req).catch(() => null);
            result = await invoiceService.createInvoice(req.body, invoiceFile, {
                  front: nidFrontFile,
                  back: nidBackFile,
            }, actor ? { actorId: actor.actorId, actorName: actor.actorName } : undefined);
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
      const result = await invoiceService.getInvoiceById(id, {
            role: req.user?.role,
            jobRole: req.user?.jobRole,
      });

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
      const result = await invoiceService.getInvoiceByShopkeeperId(shopkeeperId, req.query, {
            role: req.user?.role,
            jobRole: req.user?.jobRole,
      });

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

const savePurchaseDraft = catchAsync(async (req, res) => {
      const shopId = await getShopFromRequest(req);
      const result = await invoiceService.savePurchaseDraft(req.user, shopId.toString(), req.body);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: result.consentInvalidated
                  ? 'Draft updated. Customer consent must be re-verified due to changed details.'
                  : 'Purchase draft saved',
            data: result,
      });
});

const completePurchase = catchAsync(async (req, res) => {
      const shopId = await getShopFromRequest(req);
      const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
      const invoiceFile = files?.invoice?.[0] || (req.file as Express.Multer.File | undefined);
      const nidFront = files?.nid_front?.[0] || files?.nidFrontImage?.[0] || files?.idImage?.[0];
      const nidBack = files?.nid_back?.[0] || files?.nidBackImage?.[0];

      const actor = await cashManagementService.resolveActorContext(req).catch(() => null);
      const result = await invoiceService.finalizePurchaseInvoice(
            {
                  ...(req.user?.toObject ? req.user.toObject() : req.user),
                  actorId: actor?.actorId,
                  actorName: actor?.actorName,
            },
            shopId.toString(),
            req.body,
            { invoiceFile, nidFront, nidBack }
      );

      sendResponse(res, {
            statusCode: result.idempotentReplay ? StatusCodes.OK : StatusCodes.CREATED,
            success: true,
            message: result.idempotentReplay
                  ? 'Purchase invoice already completed (idempotent replay)'
                  : 'Purchase invoice completed successfully',
            data: result,
      });
});

const addPurchaseToInventory = catchAsync(async (req, res) => {
      const id = String(req.params.id);
      const result = await invoiceService.addPurchaseInvoiceToInventory(id, req.user);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message:
                  result.linkedCount > 0
                        ? `Linked ${result.linkedCount} purchase item(s) to shop inventory`
                        : 'Purchase items already linked to inventory',
            data: result,
      });
});

const getRecentlyBought = catchAsync(async (req, res) => {
      const shopId = await getShopFromRequest(req);
      const shopkeeperId =
            req.user.role === 'staff' && req.user.shopkeeperId
                  ? req.user.shopkeeperId.toString()
                  : req.user._id?.toString() || req.user.id?.toString();
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const result = await invoiceService.getRecentlyBought(shopkeeperId, shopId.toString(), category);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Recently bought products fetched',
            data: result,
      });
});

import { buildReceiptFromInvoice } from '../receipt/receipt.service';

const getInvoiceReceipt = catchAsync(async (req, res) => {
      const id = String(req.params.id);
      const format = String(req.query.format || 'json').toLowerCase();
      const paperWidthMm = String(req.query.paper || '80') === '58' ? 58 : 80;
      const reprint = req.query.reprint === '1' || req.query.reprint === 'true';

      const result = await buildReceiptFromInvoice(id, { paperWidthMm, reprint });
      if (format === 'html') {
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            return res.status(StatusCodes.OK).send(result.html);
      }

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Invoice receipt generated successfully',
            data: result,
      });
});

export default {
      createInvoice,
      savePurchaseDraft,
      completePurchase,
      addPurchaseToInventory,
      getRecentlyBought,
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
      getInvoiceReceipt,
};

