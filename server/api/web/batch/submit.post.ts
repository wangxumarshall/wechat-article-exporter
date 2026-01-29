import { BatchTask } from '~/server/utils/batch-task';
import { getCookieFromStore, getTokenFromStore } from '~/server/utils/CookieStore';

export default defineEventHandler(async (event) => {
  const body = await readBody(event);
  const { accounts, scope } = body;

  const token = await getTokenFromStore(event);
  const cookie = await getCookieFromStore(event);

  if (!token || !cookie) {
    throw createError({ statusCode: 401, message: '未登录或登录已过期' });
  }

  const task = new BatchTask({
    accounts,
    scope,
    token,
    cookie,
  });

  // Start in background (fire and forget)
  // Note: In serverless environments (like Vercel/Cloudflare), this might not persist.
  // But for a Docker/Node server, it works.
  task.start();

  return { success: true, message: '任务已启动' };
});
