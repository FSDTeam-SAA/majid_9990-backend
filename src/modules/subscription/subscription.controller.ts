import { StatusCodes } from 'http-status-codes';
import catchAsync from '../../utils/catchAsync';
import sendResponse from '../../utils/sendResponse';
import subscriptionService from './subscription.service';

const createSubscription = catchAsync(async (req, res) => {
      const result = await subscriptionService.createSubscription(req.body);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Subscription created successfully',
            data: result,
      });
});

const getAllSubscriptions = catchAsync(async (req, res) => {
      const result = await subscriptionService.getAllSubscriptions();

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Subscriptions retrieved successfully',
            data: result,
      });
});

const updateSubscription = catchAsync(async (req, res) => {
      const { id } = req.params;
      const result = await subscriptionService.updateSubscription(id as string, req.body);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Subscription updated successfully',
            data: result,
      });
});

const activateShopSubscription = catchAsync(async (req, res) => {
      const result = await subscriptionService.activateShopSubscription(req.user, req.body);
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Shop subscription activated successfully',
            data: result,
      });
});

const getMyShopSubscription = catchAsync(async (req, res) => {
      const result = await subscriptionService.getMyShopSubscription(req.user);
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Shop subscription retrieved successfully',
            data: result,
      });
});

const updateDirectDebitBankDetails = catchAsync(async (req, res) => {
      const result = await subscriptionService.updateDirectDebitBankDetails(req.user, req.body);
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Direct Debit details updated successfully',
            data: result,
      });
});

const subscriptionController = {
      createSubscription,
      getAllSubscriptions,
      updateSubscription,
      activateShopSubscription,
      getMyShopSubscription,
      updateDirectDebitBankDetails,
};

export default subscriptionController;
