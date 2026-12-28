// V18.2 测试公共夹具：统一构造模拟 D1、认证头、备份恢复请求。
import worker from '../dist/server/index.js';

export const root = 'https://tracker.test';
export function baseState(extra = {}) {
  return {
    schema: 2, createdAt: 1700000000000, updatedAt: 1700000000000,
    settings: { dailyGoal: 3, targetDate: '' },
    courses: [], days: {}, resources: [], examLogs: [], tasks: [], mistakes: [],
    studyPlan: { done: {}, order: {}, locks: [] }, algo: { problems: [], history: [] },
    ...extra
  };
}

export function client(env) {
  async function call(user, path, method = 'GET', body, extraHeaders = {}) {
    const headers = {
      'oai-authenticated-user-id': user,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' && method !== 'HEAD' ? { 'X-Study-Account': encodeURIComponent(user) } : {}),
      ...extraHeaders
    };
    return worker.fetch(new Request(root + path, {
      method, headers, body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined
    }), env);
  }
  return {
    call,
    raw: (user, path, method = 'GET', rawBody = undefined, headers = {}) =>
      worker.fetch(new Request(root + path, { method, headers: { 'oai-authenticated-user-id': user, ...headers }, body: rawBody }), env),
    async putStudy(user, state, revision = 0) {
      const res = await call(user, '/api/study', 'PUT', { state, revision });
      if (res.status !== 200) throw new Error('putStudy failed ' + res.status + ' ' + await res.text());
      return res.json();
    },
    async getStudy(user, extraHeaders = {}) {
      return (await call(user, '/api/study', 'GET', undefined, { 'X-Study-Account': encodeURIComponent(user), ...extraHeaders })).json();
    },
    async exportBackup(user, extraHeaders = {}) {
      const res = await call(user, '/api/backup', 'GET', undefined, extraHeaders);
      return { status: res.status, body: await res.json() };
    },
    preview: (user, body, extraHeaders = {}) => call(user, '/api/backup/preview', 'POST', body, extraHeaders),
    restore: (user, body, extraHeaders = {}) => call(user, '/api/backup/restore', 'POST', body, extraHeaders)
  };
}

export function jobRow(env, user, requestId) {
  return env.sql.prepare('SELECT * FROM backup_restore_jobs WHERE account=? AND request_id=?').get(user, requestId);
}
export function backupStatusAll(modules) {
  const out = {};
  for (const m of modules) out[m] = { status: 'complete' };
  return out;
}

// 为账号写入一条学习记录并通过多次 PUT 构造 revision 递增、历史版本存在。
export async function seedRevisions(c, user, states) {
  let rev = 0;
  for (const st of states) {
    await c.putStudy(user, st, rev);
    rev++;
  }
  return rev;
}
