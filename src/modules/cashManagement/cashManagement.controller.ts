import { StatusCodes } from 'http-status-codes';
import catchAsync from '../../utils/catchAsync';
import sendResponse from '../../utils/sendResponse';
import cashManagementService from './cashManagement.service';

const getSummary = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const data = await cashManagementService.getSummary(actor, {
            shopId: req.query.shopId as string | undefined,
            period: req.query.period as string | undefined,
            from: req.query.from as string | undefined,
            to: req.query.to as string | undefined,
      });

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Cash management summary fetched successfully',
            data,
      });
});

const getAllShopsSummary = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const data = await cashManagementService.getAllShopsSummary(actor, {
            period: req.query.period as string | undefined,
            from: req.query.from as string | undefined,
            to: req.query.to as string | undefined,
      });

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'All shops cash summary fetched successfully',
            data,
      });
});

const getTransactionsIntegration = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const data = await cashManagementService.getTransactionsIntegration(
            actor,
            req.query.shopId as string | undefined
      );

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Cash transactions summary fetched successfully',
            data,
      });
});

const openDay = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const data = await cashManagementService.openDay(actor, {
            ...req.body,
            shopId: (req.body?.shopId || req.query?.shopId) as string | undefined,
      });

      sendResponse(res, {
            statusCode: StatusCodes.CREATED,
            success: true,
            message: 'Cash day opened successfully',
            data,
      });
});

const closeDay = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const data = await cashManagementService.closeDay(actor, {
            ...req.body,
            shopId: (req.body?.shopId || req.query?.shopId) as string | undefined,
      });

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Cash day closed and reconciled',
            data,
      });
});

const reopenDay = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const dayId = Array.isArray(req.params.dayId) ? req.params.dayId[0] : req.params.dayId;
      const data = await cashManagementService.reopenDay(actor, dayId, req.body || {});

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Cash day reopened successfully',
            data,
      });
});

const addMovement = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const data = await cashManagementService.addMovement(actor, {
            ...req.body,
            shopId: (req.body?.shopId || req.query?.shopId) as string | undefined,
      });

      sendResponse(res, {
            statusCode: StatusCodes.CREATED,
            success: true,
            message: 'Cash movement recorded',
            data,
      });
});

const reverseMovement = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const movementId = Array.isArray(req.params.movementId)
            ? req.params.movementId[0]
            : req.params.movementId;
      const data = await cashManagementService.reverseMovement(actor, movementId, req.body || {});

      sendResponse(res, {
            statusCode: StatusCodes.CREATED,
            success: true,
            message: 'Reversing cash movement posted',
            data,
      });
});

const createHandover = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const data = await cashManagementService.createHandover(actor, {
            ...req.body,
            shopId: (req.body?.shopId || req.query?.shopId) as string | undefined,
      });

      sendResponse(res, {
            statusCode: StatusCodes.CREATED,
            success: true,
            message: 'Owner/manager handover recorded',
            data,
      });
});

const handOverHeld = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const data = await cashManagementService.handOverHeld(actor, id, req.body || {});

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Handover status updated',
            data,
      });
});

const verifyHandover = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const data = await cashManagementService.verifyHandover(actor, id, req.body || {});

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Handover verified',
            data,
      });
});

const queryHandover = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const data = await cashManagementService.queryHandover(actor, id, req.body || {});

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Handover flagged as queried',
            data,
      });
});

const resolveQueriedHandover = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const data = await cashManagementService.resolveQueriedHandover(actor, id, req.body || {});

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Queried handover settled with reversing line',
            data,
      });
});

const markBanked = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const data = await cashManagementService.markBanked(actor, id, req.body || {});

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Handover marked as banked',
            data,
      });
});

const cancelHeldHandover = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const data = await cashManagementService.cancelHeldHandover(actor, id, req.body || {});

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Held handover cancelled and returned to drawer',
            data,
      });
});

const undoHandoverStatus = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const data = await cashManagementService.undoHandoverStatus(actor, id);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Handover status change undone',
            data,
      });
});

const getAuditLogs = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const data = await cashManagementService.getAuditLogs(
            actor,
            req.query.shopId as string | undefined,
            Number(req.query.limit || 100)
      );

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Cash audit log fetched successfully',
            data,
      });
});

const setPin = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const data = await cashManagementService.setOwnOrStaffPin(actor, req.body || {});

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: '4-digit PIN saved successfully',
            data,
      });
});

const updateSettings = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const data = await cashManagementService.updateShopCashSettings(actor, {
            ...req.body,
            shopId: (req.body?.shopId || req.query?.shopId) as string | undefined,
      });

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Cash drawer settings updated',
            data,
      });
});

const getLegacyByShopkeeper = catchAsync(async (req, res) => {
      const actor = await cashManagementService.resolveActorContext(req);
      const data = await cashManagementService.getLegacyCompatibleMetrics(
            actor,
            req.query.shopId as string | undefined
      );

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Cash drawer metrics fetched successfully',
            data,
      });
});

export default {
      getSummary,
      getAllShopsSummary,
      getTransactionsIntegration,
      openDay,
      closeDay,
      reopenDay,
      addMovement,
      reverseMovement,
      createHandover,
      handOverHeld,
      verifyHandover,
      queryHandover,
      resolveQueriedHandover,
      markBanked,
      cancelHeldHandover,
      undoHandoverStatus,
      getAuditLogs,
      setPin,
      updateSettings,
      getLegacyByShopkeeper,
};
