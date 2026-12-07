import cashManagementService from '../modules/cashManagement/cashManagement.service';

let timer: NodeJS.Timeout | null = null;
let isRunning = false;

export const runCashReminderTick = async (now = new Date()): Promise<void> => {
      if (isRunning) return;
      isRunning = true;
      try {
            await cashManagementService.sendDue2HourReminders(now);
      } catch (err: any) {
            console.error('[CashReminderScheduler] Tick error:', err?.message || err);
      } finally {
            isRunning = false;
      }
};

export const startCashReminderScheduler = (): void => {
      if (timer) return;
      setTimeout(() => {
            void runCashReminderTick();
      }, 10_000);
      timer = setInterval(() => {
            void runCashReminderTick();
      }, 5 * 60 * 1000); // Check every 5 minutes for 2h unverified handover reminders
};
