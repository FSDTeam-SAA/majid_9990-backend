// utils/sendEmail.ts

import nodemailer from 'nodemailer';
import config from '../config/config';
import { companyName } from '../lib/globalType';

interface EmailAttachment {
      filename: string;
      content?: Buffer | string;
      path?: string;
      contentType?: string;
      cid?: string;
}

interface SendEmailParams {
      to: string;
      subject: string;
      html: string;
      fromName?: string;
      fromEmail?: string;
      replyTo?: string;
      attachments?: EmailAttachment[];
}

interface SendEmailResponse {
      success: boolean;
      messageId?: string;
      error?: string;
}

const sendEmail = async ({ to, subject, html, fromName, fromEmail, replyTo, attachments }: SendEmailParams): Promise<SendEmailResponse> => {
      try {
            const smtpUser = config.email?.smtpUser || config.email?.emailAddress;
            const smtpPass = config.email?.smtpPass || config.email?.emailPass;
            // Validate email configuration
            if (!smtpUser || !smtpPass) {
                  throw new Error('Email configuration is missing');
            }

            const smtpHost = config.email?.smtpHost || 'smtp.gmail.com';
            const smtpPort = Number.isFinite(config.email?.smtpPort) ? Number(config.email.smtpPort) : 587;
            const smtpSecure = Boolean(config.email?.smtpSecure);

            const transporter = nodemailer.createTransport({
                  host: smtpHost,
                  port: smtpPort,
                  secure: smtpSecure,
                  auth: {
                        user: smtpUser,
                        pass: smtpPass,
                  },
                  tls: {
                        rejectUnauthorized: false,
                  },
            });

            // Verify connection configuration
            await transporter.verify();

            const sender = fromName || companyName || 'Imoscan';
            // Gmail SMTP rewrites unauthorized From addresses, so only override when explicit SMTP or matching domain is used
            const resolvedFromEmail =
                  fromEmail && smtpHost !== 'smtp.gmail.com'
                        ? fromEmail
                        : config.email?.fromAddress || smtpUser;

            const mailOptions: nodemailer.SendMailOptions = {
                  from: `"${sender}" <${resolvedFromEmail}>`,
                  to,
                  subject,
                  html,
                  ...(replyTo ? { replyTo } : fromEmail && fromEmail !== resolvedFromEmail ? { replyTo: fromEmail } : {}),
                  ...(attachments && attachments.length > 0 ? { attachments } : {}),
            };

            const info = await transporter.sendMail(mailOptions);

            console.log('Email sent successfully:', info.messageId);

            return {
                  success: true,
                  messageId: info.messageId,
            };
      } catch (error: any) {
            console.error('Email sending failed:', error);
            return {
                  success: false,
                  error: error.message || 'Failed to send email',
            };
      }
};

export default sendEmail;
