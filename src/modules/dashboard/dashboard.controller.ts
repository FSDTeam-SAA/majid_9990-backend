import { StatusCodes } from 'http-status-codes';
import catchAsync from '../../utils/catchAsync';
import sendResponse from '../../utils/sendResponse';
import dashboardService from './dashboard.service';

const getDashboardStats = catchAsync(async (req, res) => {
      const shopkeeperId = req.query.shopkeeperId as string | undefined;
      const filter = (req.query.filter as 'daily' | 'monthly' | 'yearly') || 'monthly';
      const shopId = req.query.shopId as string | undefined;

      const result = await dashboardService.getDashboardStats(shopkeeperId, filter, shopId);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Dashboard stats fetched successfully',
            data: result,
      });
});

const getDashboardChart = catchAsync(async (req, res) => {
      const filter = (req.query.filter as string) || '30days';
      const result = await dashboardService.getDashboardChart(filter);

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Dashboard chart data fetched successfully',
            data: result,
      });
});

const getLiveActivity = catchAsync(async (req, res) => {
      const category = (req.query.category as string) || 'all';
      const limit = req.query.limit ? Number(req.query.limit) : 20;
      const shopkeeperId = req.query.shopkeeperId as string | undefined;
      const shopId = req.query.shopId as string | undefined;

      const result = await dashboardService.getLiveActivity({
            category,
            limit,
            shopkeeperId,
            shopId,
      });

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Dashboard live activity fetched successfully',
            data: result,
      });
});

export default {
      getDashboardStats,
      getDashboardChart,
      getLiveActivity,
};
