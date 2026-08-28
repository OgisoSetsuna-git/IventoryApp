import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';

// ============================================================
// 本地持久化层（离线缓存 + 同步队列）
// - Native: expo-sqlite，表结构与云端一致
// - Web: localStorage JSON 兜底
// ============================================================

export const isWeb = process.env.EXPO_OS === 'web';

export type TableName =
  | 'categories'
  | 'products'
  | 'stock_logs'
  | 'inventory_sessions'
  | 'inventory_items'
  | 'purchase_list';

export const ALL_TABLES: TableName[] = [
  'categories', 'products', 'stock_logs',
  'inventory_sessions', 'inventory_items', 'purchase_list',
];

/** 同步引擎的增量水位线键（退出登录时需一并清除，强制下次全量） */
export const SYNC_WATERMARK_KEYS = ['xuli_sync_last_at', 'xuli_sync_last_full_at'] as const;

/** 同步队列操作：按顺序冲刷到云端 */
export interface QueueOp {
  id: string;
  /** upsert: 整行写入（含软删除）；upsert_batch: payload.rows 批量；delete: 按 id 删除；
   *  purge: 按 match 条件删除；rpc_inbound / rpc_outbound / rpc_adjust: 幂等 RPC */
  op: 'upsert' | 'upsert_batch' | 'delete' | 'purge' | 'rpc_inbound' | 'rpc_outbound' | 'rpc_adjust';
  table?: TableName;
  row_id?: string;
  /** upsert 整行 / upsert_batch { rows } / purge { match } / rpc 参数 */
  payload: Record<string, unknown>;
  created_at: string;
}

export function genId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ------------------------------------------------------------
// Web 实现：localStorage JSON
// ------------------------------------------------------------
interface WebDb {
  categories: Record<string, unknown>[];
  products: Record<string, unknown>[];
  stock_logs: Record<string, unknown>[];
  inventory_sessions: Record<string, unknown>[];
  inventory_items: Record<string, unknown>[];
  purchase_list: Record<string, unknown>[];
  queue: QueueOp[];
}

const WEB_KEY = 'xuli_local_db_v2';
let webDb: WebDb | null = null;

function loadWeb(): WebDb {
  if (webDb) return webDb;
  try {
    const raw = localStorage.getItem(WEB_KEY);
    if (raw) {
      webDb = JSON.parse(raw) as WebDb;
      return webDb;
    }
  } catch { /* 损坏则重建 */ }
  webDb = {
    categories: [], products: [], stock_logs: [],
    inventory_sessions: [], inventory_items: [], purchase_list: [], queue: [],
  };
  return webDb;
}

function persistWeb(): void {
  if (!webDb) return;
  try {
    localStorage.setItem(WEB_KEY, JSON.stringify(webDb));
  } catch { /* 存储满时忽略 */ }
}

// ------------------------------------------------------------
// Native 实现：SQLite（表结构与云端一致）
// ------------------------------------------------------------
const dbReady = isWeb ? null : SQLite.openDatabaseAsync('inventory_v1.db').then(async (db) => {
  await db.execAsync(`PRAGMA journal_mode = WAL;`);
  await db.execAsync(`PRAGMA foreign_keys = ON;`);
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      is_deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      category_id TEXT,
      category_name TEXT,
      stock INTEGER NOT NULL DEFAULT 0,
      warning_threshold INTEGER NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT '件',
      image_url TEXT,
      unit_price REAL,
      is_deleted INTEGER NOT NULL DEFAULT 0,
      deleted_at TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_products_updated ON products(updated_at DESC);
    CREATE TABLE IF NOT EXISTS stock_logs (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      type TEXT NOT NULL,
      quantity_before INTEGER NOT NULL,
      quantity_after INTEGER NOT NULL,
      quantity_change INTEGER NOT NULL,
      operator_id TEXT,
      operator_name TEXT,
      note TEXT,
      note_type TEXT,
      source TEXT NOT NULL DEFAULT 'manual',
      request_id TEXT,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_logs_created ON stock_logs(created_at DESC);
    CREATE TABLE IF NOT EXISTS inventory_sessions (
      id TEXT PRIMARY KEY,
      scope_type TEXT NOT NULL,
      category_id TEXT,
      category_name TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      completed_at TEXT,
      created_by TEXT,
      created_by_name TEXT
    );
    CREATE TABLE IF NOT EXISTS inventory_items (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      product_code TEXT,
      book_stock INTEGER NOT NULL,
      actual_stock INTEGER,
      difference INTEGER,
      reason TEXT,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_inv_items_session ON inventory_items(session_id);
    CREATE TABLE IF NOT EXISTS purchase_list (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      product_code TEXT,
      unit TEXT,
      suggest_qty INTEGER NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 0,
      warning_threshold INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sync_queue (
      id TEXT PRIMARY KEY,
      op TEXT NOT NULL,
      table_name TEXT,
      row_id TEXT,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  // 旧版本本地库迁移（idempotent）
  await db.execAsync(`ALTER TABLE products ADD COLUMN unit_price REAL;`).catch(() => {});
  await db.execAsync(`ALTER TABLE stock_logs ADD COLUMN revoked INTEGER NOT NULL DEFAULT 0;`).catch(() => {});
  await db.execAsync(`ALTER TABLE stock_logs ADD COLUMN request_id TEXT;`).catch(() => {});
  return db;
});

// ------------------------------------------------------------
// 统一接口
// ------------------------------------------------------------

/** 读取整张表 */
export async function tableGet<T>(table: TableName): Promise<T[]> {
  if (isWeb) return loadWeb()[table] as unknown as T[];
  const db = await dbReady!;
  return db.getAllAsync<T>(`SELECT * FROM ${table}`);
}

// ---- SQLite 列过滤：云端表可能有本地表没有的列（如模板库的 user_id），写入前过滤 ----
const tableColumnsCache = new Map<string, Set<string>>();

async function getTableColumns(table: string): Promise<Set<string>> {
  const cached = tableColumnsCache.get(table);
  if (cached) return cached;
  const db = await dbReady!;
  const rows = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  const set = new Set(rows.map((r) => r.name));
  tableColumnsCache.set(table, set);
  return set;
}

function pickKnownColumns(row: Record<string, unknown>, known: Set<string>): string[] {
  return Object.keys(row).filter((c) => known.has(c));
}

/**
 * 批量写入：按列结构分组，每组预编译一次 SQL 后循环绑定参数执行。
 * 相比逐行 runAsync（每行解析一次 SQL），大数据量写入速度提升明显
 * （上万行从数秒级降到 1 秒内）。
 */
async function writeRows(
  db: SQLite.SQLiteDatabase,
  table: string,
  rows: Record<string, unknown>[],
  known: Set<string>
): Promise<void> {
  if (!rows.length) return;
  // 行之间列集合可能不同（老版本本地库缺列），按列签名分组
  const groups = new Map<string, { cols: string[]; rows: Record<string, unknown>[] }>();
  for (const row of rows) {
    const cols = pickKnownColumns(row, known).filter((c) => row[c] !== undefined);
    if (!cols.length) continue;
    const key = cols.join(',');
    let g = groups.get(key);
    if (!g) {
      g = { cols, rows: [] };
      groups.set(key, g);
    }
    g.rows.push(row);
  }
  for (const g of groups.values()) {
    const stmt = await db.prepareAsync(
      `INSERT OR REPLACE INTO ${table} (${g.cols.join(',')}) VALUES (${g.cols.map(() => '?').join(',')})`
    );
    try {
      for (const row of g.rows) {
        const vals = g.cols.map((c) => {
          const v = row[c];
          if (v === null || v === undefined) return null;
          if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
          return String(v);
        });
        await stmt.executeAsync(vals as SQLite.SQLiteBindValue[]);
      }
    } finally {
      await stmt.finalizeAsync();
    }
  }
}

/** 整行写入（存在则覆盖） */
export async function tablePut(table: TableName, rows: Record<string, unknown>[]): Promise<void> {
  if (!rows.length) return;
  if (isWeb) {
    const store = loadWeb();
    const list = store[table];
    for (const row of rows) {
      const i = list.findIndex((r) => r.id === row.id);
      if (i >= 0) list[i] = row; else list.push(row);
    }
    persistWeb();
    return;
  }
  const db = await dbReady!;
  const known = await getTableColumns(table);
  await db.withTransactionAsync(async () => {
    await writeRows(db, table, rows, known);
  });
}

export async function tableDelete(table: TableName, ids: string[]): Promise<void> {
  if (!ids.length) return;
  if (isWeb) {
    const store = loadWeb();
    store[table] = store[table].filter((r) => !ids.includes(String(r.id)));
    persistWeb();
    return;
  }
  const db = await dbReady!;
  await db.withTransactionAsync(async () => {
    for (const id of ids) {
      await db.runAsync(`DELETE FROM ${table} WHERE id = ?`, [id]);
    }
  });
}

/** 清空指定表 */
export async function tableClear(tables: TableName[]): Promise<void> {
  if (isWeb) {
    const store = loadWeb();
    for (const t of tables) store[t] = [];
    persistWeb();
    return;
  }
  const db = await dbReady!;
  await db.execAsync(tables.map((t) => `DELETE FROM ${t};`).join(''));
}

/** 用云端数据整体替换本地表（每日全量校准时调用） */
export async function replaceAll(data: Partial<Record<TableName, Record<string, unknown>[]>>): Promise<void> {
  if (isWeb) {
    const store = loadWeb();
    for (const t of ALL_TABLES) {
      store[t] = (data[t] ?? []) as Record<string, unknown>[];
    }
    persistWeb();
    return;
  }
  const db = await dbReady!;
  await db.withTransactionAsync(async () => {
    for (const t of ALL_TABLES) {
      await db.runAsync(`DELETE FROM ${t}`);
      const rows = data[t] ?? [];
      if (!rows.length) continue;
      const known = await getTableColumns(t);
      await writeRows(db, t, rows, known);
    }
  });
}

/** 入队待同步操作（上限 500，防止离线堆积过多） */
export async function enqueue(op: Omit<QueueOp, 'id' | 'created_at'>): Promise<void> {
  if (isWeb) {
    const store = loadWeb();
    if (store.queue.length >= 500) throw new Error('离线操作过多，请连接网络同步后继续使用');
    store.queue.push({ ...op, id: genId(), created_at: new Date().toISOString() });
    persistWeb();
    return;
  }
  const db = await dbReady!;
  const cnt = await db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM sync_queue');
  if (cnt && cnt.c >= 500) throw new Error('离线操作过多，请连接网络同步后继续使用');
  await db.runAsync(
    'INSERT INTO sync_queue (id, op, table_name, row_id, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [genId(), op.op, op.table ?? null, op.row_id ?? null,
     JSON.stringify(op.payload), new Date().toISOString()]
  );
}

/** 按入队顺序读取全部待同步操作 */
export async function getQueue(): Promise<QueueOp[]> {
  if (isWeb) return [...loadWeb().queue];
  const db = await dbReady!;
  const rows = await db.getAllAsync<{
    id: string; op: QueueOp['op']; table_name: string | null;
    row_id: string | null; payload: string; created_at: string;
  }>('SELECT * FROM sync_queue ORDER BY rowid');
  return rows.map((r) => ({
    id: r.id,
    op: r.op,
    table: (r.table_name ?? undefined) as TableName | undefined,
    row_id: r.row_id ?? undefined,
    payload: JSON.parse(r.payload) as Record<string, unknown>,
    created_at: r.created_at,
  }));
}

/** 移除已完成操作 */
export async function dequeue(id: string): Promise<void> {
  if (isWeb) {
    const store = loadWeb();
    store.queue = store.queue.filter((q) => q.id !== id);
    persistWeb();
    return;
  }
  const db = await dbReady!;
  await db.runAsync('DELETE FROM sync_queue WHERE id = ?', [id]);
}

export async function queueCount(): Promise<number> {
  if (isWeb) return loadWeb().queue.length;
  const db = await dbReady!;
  const row = await db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM sync_queue');
  return row?.c ?? 0;
}

/** 清空本地缓存与队列（退出登录时调用） */
export async function resetLocal(): Promise<void> {
  if (isWeb) {
    webDb = null;
    localStorage.removeItem(WEB_KEY);
  } else {
    const db = await dbReady!;
    await db.execAsync([...ALL_TABLES.map((t) => `DELETE FROM ${t};`), 'DELETE FROM sync_queue;'].join(''));
  }
  // 同步水位线一并清除：换账号后首次同步必须全量，
  // 否则新账号只会拉到增量数据，本地缓存残缺
  await Promise.all(SYNC_WATERMARK_KEYS.map((k) => AsyncStorage.removeItem(k).catch(() => {})));
}
