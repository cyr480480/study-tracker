import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

// 模拟 Cloudflare D1 限制：单个字符串 / BLOB / 数据行不超过 2,000,000 字节（按 UTF-8 实际字节数计算）。
export const D1_MAX_BYTES = 2_000_000;
function boundBytes(value) {
  if (typeof value === 'string') return Buffer.byteLength(value, 'utf8');
  if (value instanceof Uint8Array) return value.byteLength;
  if (value instanceof ArrayBuffer) return value.byteLength;
  if (ArrayBuffer.isView(value)) return value.byteLength;
  return 0;
}
function assertD1Row(args, query) {
  let total = 0;
  for (const arg of args) {
    const size = boundBytes(arg);
    if (size > D1_MAX_BYTES) {
      const error = new Error('D1_ROW_TOO_LARGE: 单个值 ' + size + ' 字节超过 ' + D1_MAX_BYTES + ' 上限');
      error.code = 'D1_ROW_TOO_LARGE';
      throw error;
    }
    total += size;
  }
  if (total > D1_MAX_BYTES) {
    const error = new Error('D1_ROW_TOO_LARGE: 写入行约 ' + total + ' 字节超过 ' + D1_MAX_BYTES + ' 上限');
    error.code = 'D1_ROW_TOO_LARGE';
    error.query = String(query).slice(0, 120);
    throw error;
  }
}

export function fixture() {
  const sql = new DatabaseSync(':memory:');
  // 按编号自动执行 drizzle/ 下的全部迁移，新增迁移不需要再手工改测试夹具。
  for (const name of fs.readdirSync('drizzle').filter(f => /^\d+_.*\.sql$/.test(f)).sort()) {
    sql.exec(fs.readFileSync('drizzle/' + name,'utf8'));
  }
  return {
    WEREAD_CONFIG_KEY:Buffer.alloc(32,7).toString('base64'),
    sql,
    DB: { batch(items) {
      sql.exec('BEGIN');
      try {
        const out = items.map(item => item.run());
        sql.exec('COMMIT');
        return out;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    }, prepare(query) {
      const stmt = sql.prepare(query);
      return { bind(...args) {
        const params = args.map(arg => arg instanceof ArrayBuffer ? new Uint8Array(arg) : arg);
        return {
          first:() => stmt.get(...params),
          all:()=>({results:stmt.all(...params)}),
          run: () => {
            assertD1Row(params, query);
            return {meta:stmt.run(...params)};
          }
        };
      } };
    } }
  };
}
