import { StatusCodes } from 'http-status-codes';
import catchAsync from '../../utils/catchAsync';
import sendResponse from '../../utils/sendResponse';
import repairRequestService from './repairRequest.service';
import { getShopFromRequest } from '../shop/shop.utils';

const addNewRepairRequest = catchAsync(async (req, res) => {
      const id = req.user.role === 'staff' && req.user.shopkeeperId ? req.user.shopkeeperId.toString() : req.user.id;
      const files = req.files as Express.Multer.File[];
      const shopId = await getShopFromRequest(req);
      req.body.shopId = shopId.toString();

      if (typeof req.body.issues === 'string') {
            try {
                  req.body.issues = JSON.parse(req.body.issues);
            } catch (_) {}
      }
      if (typeof req.body.evidencePhotos === 'string') {
            try {
                  req.body.evidencePhotos = JSON.parse(req.body.evidencePhotos);
            } catch (_) {}
      }
      if (typeof req.body.devicePasscode === 'string') {
            try {
                  req.body.devicePasscode = JSON.parse(req.body.devicePasscode);
            } catch (_) {}
      }
      if (typeof req.body.technicianDetails === 'string') {
            try {
                  req.body.technicianDetails = JSON.parse(req.body.technicianDetails);
            } catch (_) {}
      }

      const result = await repairRequestService.addNewRepairRequest(req.body, files, id);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Repair request created successfully',
            data: result,
      });
});

const getMyRepairRequestsHistory = catchAsync(async (req, res) => {
      const id = req.user.role === 'staff' && req.user.shopkeeperId ? req.user.shopkeeperId.toString() : req.user.id;
      const result = await repairRequestService.getMyRepairRequestsHistory(id, req.query);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Repair requests retrieved successfully',
            data: result.data,
            meta: result.meta,
      });
});

const getSingleRepairRequest = catchAsync(async (req, res) => {
      const { id } = req.params;
      const result = await repairRequestService.getSingleRepairRequest(id as string);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Repair request retrieved successfully',
            data: result,
      });
});

const updateStatusByShopKeeper = catchAsync(async (req, res) => {
      const { id } = req.params;
      const files = (req.files as Express.Multer.File[]) || [];
      if (typeof req.body.issues === 'string') {
            try {
                  req.body.issues = JSON.parse(req.body.issues);
            } catch (_) {}
      }
      const result = await repairRequestService.updateStatusByShopKeeper(id as string, req.body, files);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Repair request status updated successfully',
            data: result,
      });
});

const uploadRepairPhotos = catchAsync(async (req, res) => {
      const { id } = req.params;
      const files = (req.files as Express.Multer.File[]) || [];
      const photoType = req.body?.photoType === 'booking' ? 'booking' : req.body?.photoType === 'note' ? 'note' : 'completion';
      const actor = req.user?.firstName
            ? `${req.user.firstName} ${req.user.lastName || ''}`.trim()
            : req.user?.role === 'staff'
              ? 'Technician'
              : 'Shopkeeper';

      const result = await repairRequestService.uploadRepairPhotos(id as string, files, photoType, actor);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Repair photos uploaded successfully',
            data: result,
      });
});

const revealDevicePasscode = catchAsync(async (req, res) => {
      const { id } = req.params;
      const staffSessionToken = req.headers['x-staff-session'] as string | undefined;
      const result = await repairRequestService.revealDevicePasscode(id as string, {
            userId: req.user?._id?.toString() || req.user?.id,
            staffSessionToken,
            pin: req.body?.pin,
      });

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Device passcode retrieved successfully',
            data: result,
      });
});

const addNoteByShopKeeper = catchAsync(async (req, res) => {
      const { id } = req.params;
      const files = req.files as Express.Multer.File[];
      const result = await repairRequestService.addNoteByShopKeeper(id as string, req.body, files);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Repair request note added successfully',
            data: result,
      });
});

const addTeachNoteByTechnician = catchAsync(async (req, res) => {
      const { id } = req.params;
      const result = await repairRequestService.addTeachNoteByTechnician(id as string, req.body);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Repair request technician note added successfully',
            data: result,
      });
});

const generateTechnicianFeedback = catchAsync(async (req, res) => {
      const { id } = req.params;
      const result = await repairRequestService.generateTechnicianFeedbackByRequest(id as string);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Technician feedback generated successfully',
            data: result,
      });
});


const getUserDescriptions = catchAsync(async (req, res) => {
      const { userId } = req.params;

      const result = await repairRequestService.getUserDescriptions(userId as string);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'User descriptions retrieved successfully',
            data: result,
      });
});

const getTechnicians = catchAsync(async (req, res) => {
      const id = req.user.role === 'staff' && req.user.shopkeeperId ? req.user.shopkeeperId.toString() : req.user.id;
      const result = await repairRequestService.getTechnicians(id);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Technicians retrieved successfully',
            data: result,
      });
});

const getCompletedRepairRequests = catchAsync(async (req, res) => {
      const id = req.user.role === 'staff' && req.user.shopkeeperId ? req.user.shopkeeperId.toString() : req.user.id;
      const result = await repairRequestService.getCompletedRepairRequests(id, req.query);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Completed repair requests retrieved successfully',
            data: result.data,
            meta: result.meta,
      });
});

const getCustomerRepairHistory = catchAsync(async (req, res) => {
      const id = req.user.role === 'staff' && req.user.shopkeeperId ? req.user.shopkeeperId.toString() : req.user.id;
      const { phone, email, customerId } = req.query;
      const result = await repairRequestService.getCustomerRepairHistory(id, {
            phone: phone as string,
            email: email as string,
            customerId: customerId as string,
      });

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Customer repair history retrieved successfully',
            data: result,
      });
});

const updateRepairRequestDetails = catchAsync(async (req, res) => {
      const { id } = req.params;
      if (typeof req.body.issues === 'string') {
            try {
                  req.body.issues = JSON.parse(req.body.issues);
            } catch (_) {}
      }
      if (typeof req.body.devicePasscode === 'string') {
            try {
                  req.body.devicePasscode = JSON.parse(req.body.devicePasscode);
            } catch (_) {}
      }
      if (typeof req.body.technicianDetails === 'string') {
            try {
                  req.body.technicianDetails = JSON.parse(req.body.technicianDetails);
            } catch (_) {}
      }
      const result = await repairRequestService.updateRepairRequestDetails(id as string, req.body);
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Repair request updated successfully',
            data: result,
      });
});

import { buildReceiptFromRepair, trackPublicRepair } from '../receipt/receipt.service';

const trackRepairPublic = catchAsync(async (req, res) => {
      const job = typeof req.query.job === 'string' ? req.query.job : undefined;
      const code = typeof req.query.code === 'string' ? req.query.code : undefined;
      const jobCode = typeof req.query.jobCode === 'string'
            ? req.query.jobCode
            : typeof req.params.jobCode === 'string'
              ? req.params.jobCode
              : undefined;

      const clientIp =
            (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
            req.ip ||
            'unknown';

      const result = await trackPublicRepair({ job, code, jobCode, clientIp });
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Repair status retrieved successfully',
            data: result,
      });
});

const getRepairReceipt = catchAsync(async (req, res) => {
      const id = String(req.params.id);
      const mode = String(req.query.mode || 'booking').toLowerCase() === 'collection'
            ? 'collection'
            : 'booking';
      const format = String(req.query.format || 'json').toLowerCase();
      const paperWidthMm = String(req.query.paper || '80') === '58' ? 58 : 80;
      const reprint = req.query.reprint === '1' || req.query.reprint === 'true';

      const result = await buildReceiptFromRepair(id, { mode, paperWidthMm, reprint });
      if (format === 'html') {
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            return res.status(StatusCodes.OK).send(result.html);
      }

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Repair receipt generated successfully',
            data: result,
      });
});

const repairRequestController = {
      addNewRepairRequest,
      getMyRepairRequestsHistory,
      getSingleRepairRequest,
      updateStatusByShopKeeper,
      uploadRepairPhotos,
      revealDevicePasscode,
      updateRepairRequestDetails,
      addNoteByShopKeeper,
      addTeachNoteByTechnician,
      generateTechnicianFeedback,
      getUserDescriptions,
      getTechnicians,
      getCompletedRepairRequests,
      getCustomerRepairHistory,
      trackRepairPublic,
      getRepairReceipt,
};

export default repairRequestController;
