import { Router } from 'express';
import authRouter from '../modules/auth/auth.router';
import deviceCheckRoutes from '../modules/deviceCheck/dhru.routes';
import subscriptionRouter from '../modules/subscription/subscription.router';
import userRoutes from '../modules/user/user.router';
import inventoryRouter from '../modules/inventory/inventory.router';
import paymentRouter from '../modules/payment/payment.router';
import notificationRouter from '../modules/notification/notification.router';
import dashboardRouter from '../modules/dashboard/dashboard.router';
import repairRequestRouter from '../modules/repairRequest/repairRequest.router';
import repairPartRouter from '../modules/repairPart/repairPart.router';
import announcementRouter from '../modules/announcement/announcement.router';
import reviewRoutes from '../modules/review/review.router';
import barcodeRouter from '../modules/barcode/barcode.router';
import bankDetailsRouter from '../modules/bankDetails/bankDetails.router';
import customerRouter from '../modules/customer/customer.router';
import locationRouter from '../modules/location/location.router';
import lowStockAlertRouter from '../modules/lowStockAlert/lowStockAlert.router';
import invoiceRouter from '../modules/invoice/invoice.router';
import addToCartRouter from '../modules/addToCart/addToCart.router';
import customerDiscountRouter from '../modules/customerDiscount/customerDiscount.router';
import ocrRouter from '../modules/ocr/ocr.router';
import categoryRouter from '../modules/inventory/category/category.route';
import cashManagementRouter from '../modules/cashManagement/cashManagement.route';
import supplierRouter from '../modules/supplier/supplier.router';
import shopRouter from '../modules/shop/shop.router';
import popUpRuleRouter from '../modules/popUpRule/popUpRule.router';
import securityRouter from '../modules/security/security.router';
import consentRouter from '../modules/consent/consent.router';
import attendanceRouter from '../modules/attendance/attendance.router';
import rotaRouter from '../modules/rota/rota.router';
import leaveRouter from '../modules/leave/leave.router';
import wagesRouter from '../modules/wages/wages.router';
import masterCatalogueRouter from '../modules/masterCatalogue/masterCatalogue.router';
import tradeInRouter from '../modules/tradeIn/tradeIn.router';
import technicianRouter from '../modules/technician/technician.router';
import purchaseOrderRouter from '../modules/purchaseOrder/purchaseOrder.router';
import reportEmailsRouter from '../modules/reportEmails/reportEmails.router';

const router = Router();

const moduleRoutes = [
      {
            path: '/security',
            route: securityRouter,
      },
      {
            path: '/user',
            route: userRoutes,
      },
      {
            path: '/imei',
            route: deviceCheckRoutes,
      },
      {
            path: '/device',
            route: deviceCheckRoutes,
      },
      {
            path: '/report',
            route: deviceCheckRoutes,
      },
      {
            path: '/verify',
            route: deviceCheckRoutes,
      },
      {
            path: '/auth',
            route: authRouter,
      },
      {
            path: '/subscription',
            route: subscriptionRouter,
      },
      {
            path: '/inventory',
            route: inventoryRouter,
      },
      {
            path: '/payment',
            route: paymentRouter,
      },
      {
            path: '/notification',
            route: notificationRouter,
      },
      {
            path: '/dashboard',
            route: dashboardRouter,
      },
      {
            path: '/repair-requests',
            route: repairRequestRouter,
      },
      {
            path: '/repair-parts',
            route: repairPartRouter,
      },
      {
            path: '/announcements',
            route: announcementRouter,
      },
      {
            path: '/review',
            route: reviewRoutes,
      },
      {
            path: '/barcode',
            route: barcodeRouter,
      },
      {
            path: '/bank-details',
            route: bankDetailsRouter,
      },
      {
            path: '/customers',
            route: customerRouter,
      },
      {
            path: '/location',
            route: locationRouter,
      },
      {
            path: '/low-stock-alert',
            route: lowStockAlertRouter,
      },
      {
            path: '/invoices',
            route: invoiceRouter,
      },
      {
            path: '/add-to-cart',
            route: addToCartRouter,
      },
      {
            path: '/customer',
            route: customerRouter,
      },
      {
            path: '/customer-discounts',
            route: customerDiscountRouter,
      },
      {
            path: '/ocr',
            route: ocrRouter,
      },
      {
            path: '/category',
            route: categoryRouter,
      },
      {
            path: '/cash-management',
            route: cashManagementRouter,
      },
      {
        path: '/suppliers',
        route: supplierRouter,
      },
      {
        path: '/shop',
        route: shopRouter,
      },
      {
        path: '/pop-up-rules',
        route: popUpRuleRouter,
      },
      {
        path: '/consent',
        route: consentRouter,
      },
      {
        path: '/attendance',
        route: attendanceRouter,
      },
      {
        path: '/rota',
        route: rotaRouter,
      },
      {
        path: '/leave',
        route: leaveRouter,
      },
      {
        path: '/wages',
        route: wagesRouter,
      },
      {
        path: '/master-catalogue',
        route: masterCatalogueRouter,
      },
      {
        path: '/trade-in',
        route: tradeInRouter,
      },
      {
        path: '/technicians',
        route: technicianRouter,
      },
      {
        path: '/purchase-orders',
        route: purchaseOrderRouter,
      },
      {
        path: '/report-emails',
        route: reportEmailsRouter,
      },
];
moduleRoutes.forEach((route) => router.use(route.path, route.route));

export default router;
