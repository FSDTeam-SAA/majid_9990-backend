import http from 'http';
import { Server } from 'socket.io';
import app from './app';
import dotenv from 'dotenv';
import { connectDB } from './config/db';
import { ensureSwaggerSpec } from './config/swagger';
import { initNotificationSocket } from './modules/socket/notification.service';
import { idRetentionService } from './modules/invoice/idRetention.service';
import { repairPhotoRetentionService } from './modules/repairRequest/repairPhotoRetention.service';
import { startReportEmailScheduler } from './workers/reportEmailScheduler';
import { startCashReminderScheduler } from './workers/cashReminderScheduler';
import 'dotenv/config';

dotenv.config();

const PORT = process.env.PORT || 5000;

const bootstrap = async () => {
      const [swaggerResult, dbResult] = await Promise.allSettled([ensureSwaggerSpec(), connectDB()]);

      if (swaggerResult.status === 'rejected') {
            console.error('Swagger spec generation failed:', swaggerResult.reason);
      }

      if (dbResult.status === 'rejected') {
            throw dbResult.reason;
      }

      // Initialize 28-day ID image retention service (GDPR / Privacy compliance)
      idRetentionService.startRetentionJob();

      // Initialize 30-day evidence photos auto-delete retention service (Developer Notes compliance)
      repairPhotoRetentionService.startRetentionJob();

      // Initialize automated daily/weekly/monthly report & billing email scheduler
      startReportEmailScheduler();

      // Initialize 2-hour unverified handover reminder scheduler
      startCashReminderScheduler();

      const server = http.createServer(app);

      const io = new Server(server, {
            cors: {
                  origin: '*',
                  methods: ['GET', 'POST'],
            },
      });

      io.on('connection', (socket) => {
            console.log(`Client connected: ${socket.id}`);
            socket.on('joinRoom', (userId: string) => socket.join(userId));
      });

      initNotificationSocket(io);

      server.listen(PORT, () => {
            console.log(`Server is running on port ${PORT}`);
      });
};

bootstrap();
