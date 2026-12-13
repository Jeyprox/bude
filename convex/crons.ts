import { cronJobs } from 'convex/server';

import { internal } from './_generated/api';

const crons = cronJobs();

crons.daily(
  'materialize due recurring expenses',
  { hourUTC: 6 },
  internal.finances.materializeDueRecurringExpenses,
);

crons.daily(
  'send overdue chore reminders',
  { hourUTC: 16, minuteUTC: 30 },
  internal.notifications.sendOverdueChoreReminders,
  {},
);

export default crons;
