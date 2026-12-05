import dotenv from 'dotenv';

dotenv.config();

export default {
      bcryptSaltRounds: process.env.BCRYPT_SALT_ROUNDS || 10,
      refreshTokenSecret: process.env.JWT_REFRESH_TOKEN_SECRET,
      jwtRefreshTokenExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN,

      JWT_SECRET: process.env.JWT_SECRET,
      JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN,
      cloudinary: {
            cloudName: process.env.CLOUDINARY_CLOUD_NAME,
            apiKey: process.env.CLOUDINARY_API_KEY,
            apiSecret: process.env.CLOUDINARY_API_SECRET,
      },
      email: {
            emailAddress: process.env.EMAIL_ADDRESS,
            emailPass: process.env.EMAIL_PASSWORD,
            fromAddress: process.env.EMAIL_FROM_ADDRESS || process.env.REPORTS_FROM_EMAIL || process.env.EMAIL_ADDRESS,
            reportsFromAddress: process.env.REPORTS_FROM_EMAIL || process.env.EMAIL_FROM_ADDRESS || 'reports@imoscan.com',
            smtpHost: process.env.SMTP_HOST || 'smtp.gmail.com',
            smtpPort: parseInt(process.env.SMTP_PORT || '587', 10),
            smtpSecure: process.env.SMTP_SECURE === 'true',
            smtpUser: process.env.SMTP_USER || process.env.EMAIL_ADDRESS,
            smtpPass: process.env.SMTP_PASS || process.env.EMAIL_PASSWORD,
      },
      ryft_secret_key: process.env.RYFT_SECRET_KEY,
      ryft_webhook_secret: process.env.RYFT_WEBHOOK_SECRET,
      ryft_public_key: process.env.RYFT_PUBLIC_KEY,
      ryft_base_url: process.env.RYFT_BASE_URL || 'https://api.ryftpay.com/v1',
      frontend_url: process.env.FRONTEND_URL || 'https://imoscan.com',
      api_public_url: process.env.API_PUBLIC_URL || 'https://api.imoscan.com',
      wordmark_src: process.env.WORDMARK_SRC || '',
      logo_src: process.env.LOGO_SRC || '',
      reports: {
            enableScheduler: process.env.ENABLE_REPORT_EMAIL_SCHEDULER !== 'false',
            schedulerIntervalMs: parseInt(process.env.REPORT_SCHEDULER_INTERVAL_MS || String(5 * 60 * 1000), 10),
            defaultTimezone: process.env.DEFAULT_SHOP_TIMEZONE || 'Europe/London',
            defaultClosingTime: process.env.DEFAULT_SHOP_CLOSING_TIME || '18:00',
            defaultCountry: process.env.DEFAULT_SHOP_COUNTRY || 'GB',
            defaultRegion: process.env.DEFAULT_SHOP_REGION || 'england-and-wales',
      },
      lowStockAlert: {
            enableEmailNotification: process.env.LOW_STOCK_ENABLE_EMAIL !== 'false',
            workerCount: parseInt(process.env.LOW_STOCK_EMAIL_WORKERS || '4', 10),
            emailBatchSize: parseInt(process.env.LOW_STOCK_EMAIL_BATCH_SIZE || '5', 10),
      },
};
