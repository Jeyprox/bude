import { cronJobs } from 'convex/server';

import { internal } from './_generated/api';

const crons = cronJobs();

crons.daily(
  'materialize due recurring expenses',
  { hourUTC: 6 },
  internal.finances.materializeDueRecurringExpenses,
);

export default crons;
