import { getLogs } from '~/server/utils/batch-logger';

export default defineEventHandler((event) => {
  return { logs: getLogs() };
});
