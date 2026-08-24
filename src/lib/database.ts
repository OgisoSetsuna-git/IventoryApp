import * as SQLite from 'expo-sqlite';
import type {
  Category, Product, StockLog, InventorySession, InventoryItem,
  DashboardStats, LogType
} from '@/types';

const isWeb = process.env.EXPO_OS === 'web';

// ---- 工具函数 ----
function genId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ============================================================
// Web 内存存储（预览环境不支持 expo-sqlite 的 OPFS，使用内存兜底）
// ============================================================
interface WebStore {
  categories: Category[];
  products: Product[];
  stockLogs: StockLog[];
  inventorySessions: InventorySession[];
  inventoryItems: InventoryItem[];
  syncQueue: { id: string; status: string }[];
  purchaseList: PurchaseItem[];
}

let webStore: WebStore | null = null;

function getWebStore(): WebStore {
  if (!webStore) webStore = seedWebStore();
  return webStore;
}

function seedWebStore(): WebStore {
  const now = new Date().toISOString();
  const earlier = new Date(Date.now() - 86400000 * 2).toISOString();
  const cats: Category[] = [
    { id: 'cat-1', name: '办公用品', created_at: now, is_deleted: 0 },
    { id: 'cat-2', name: '电子设备', created_at: now, is_deleted: 0 },
    { id: 'cat-3', name: '清洁用品', created_at: now, is_deleted: 0 },
  ];
  const products: Product[] = [
    { id: 'p1', name: 'A4复印纸', code: 'PAPER-A4-001', category_id: 'cat-1', category_name: '办公用品', stock: 500, warning_threshold: 50, unit: '箱', image_url: null, unit_price: null, is_deleted: 0, deleted_at: null, version: 1, created_at: now, updated_at: now },
    { id: 'p2', name: '中性笔（黑色）', code: 'PEN-BLACK-001', category_id: 'cat-1', category_name: '办公用品', stock: 30, warning_threshold: 100, unit: '盒', image_url: null, unit_price: null, is_deleted: 0, deleted_at: null, version: 1, created_at: now, updated_at: now },
    { id: 'p3', name: '笔记本电脑', code: 'LAPTOP-001', category_id: 'cat-2', category_name: '电子设备', stock: 12, warning_threshold: 5, unit: '台', image_url: null, unit_price: null, is_deleted: 0, deleted_at: null, version: 1, created_at: now, updated_at: now },
    { id: 'p4', name: '无线鼠标', code: 'MOUSE-001', category_id: 'cat-2', category_name: '电子设备', stock: 0, warning_threshold: 10, unit: '个', image_url: null, unit_price: null, is_deleted: 0, deleted_at: null, version: 1, created_at: now, updated_at: now },
    { id: 'p5', name: '消毒湿巾', code: 'WIPE-001', category_id: 'cat-3', category_name: '清洁用品', stock: 80, warning_threshold: 20, unit: '包', image_url: null, unit_price: null, is_deleted: 0, deleted_at: null, version: 1, created_at: now, updated_at: now },
  ];
  const stockLogs: StockLog[] = [
    { id: 'l1', product_id: 'p1', product_name: 'A4复印纸', type: 'inbound', quantity_before: 300, quantity_after: 500, quantity_change: 200, operator_id: 'u1', operator_name: '管理员', note: '月度采购', note_type: 'purchase', source: 'manual', revoked: 0, created_at: now },
    { id: 'l2', product_id: 'p3', product_name: '笔记本电脑', type: 'outbound', quantity_before: 15, quantity_after: 12, quantity_change: -3, operator_id: 'u1', operator_name: '管理员', note: '研发部领用', note_type: 'department', source: 'manual', revoked: 0, created_at: earlier },
    { id: 'l3', product_id: 'p2', product_name: '中性笔（黑色）', type: 'inventory', quantity_before: 50, quantity_after: 30, quantity_change: -20, operator_id: 'u1', operator_name: '管理员', note: '[盘点] 盘亏', note_type: null, source: 'inventory', revoked: 0, created_at: earlier },
  ];
  return { categories: cats, products, stockLogs, inventorySessions: [], inventoryItems: [], syncQueue: [], purchaseList: [] };
}

// ---- Native 初始化 ----
const dbReady = isWeb ? null : SQLite.openDatabaseAsync('inventory_v1.db').then(async (db) => {
  await db.execAsync(`PRAGMA journal_mode = WAL;`);
  await db.execAsync(`PRAGMA foreign_keys = ON;`);
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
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
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
    CREATE INDEX IF NOT EXISTS idx_products_stock ON products(stock);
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
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_logs_created ON stock_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_logs_type ON stock_logs(type);
    CREATE INDEX IF NOT EXISTS idx_logs_product ON stock_logs(product_id);

    CREATE TABLE IF NOT EXISTS inventory_sessions (
      id TEXT PRIMARY KEY,
      scope_type TEXT NOT NULL,
      category_id TEXT,
      category_name TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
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
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_inv_items_session ON inventory_items(session_id);

    CREATE TABLE IF NOT EXISTS sync_queue (
      id TEXT PRIMARY KEY,
      operation_type TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      local_timestamp TEXT NOT NULL,
      client_version INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'pending'
    );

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
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  // SQLite 迁移：为已有数据库添加 image_url 列（idempotent）
  await db.execAsync(`ALTER TABLE products ADD COLUMN image_url TEXT;`).catch(() => {});
  // SQLite 迁移：为已有数据库添加 unit_price 列（idempotent）
  await db.execAsync(`ALTER TABLE products ADD COLUMN unit_price REAL;`).catch(() => {});
  // SQLite 迁移：为 stock_logs 添加 revoked 撤回标记列（idempotent，v19 操作撤回）
  await db.execAsync(`ALTER TABLE stock_logs ADD COLUMN revoked INTEGER NOT NULL DEFAULT 0;`).catch(() => {});
  return db;
});

// ---- 分类 CRUD ----
export async function getCategories(): Promise<Category[]> {
  if (isWeb) {
    return getWebStore().categories.filter((c) => !c.is_deleted).sort((a, b) => a.name.localeCompare(b.name));
  }
  const db = await dbReady!;
  return db.getAllAsync<Category>(
    'SELECT * FROM categories WHERE is_deleted = 0 ORDER BY name'
  );
}

export async function createCategory(name: string): Promise<Category> {
  const trimmed = name.trim();
  if (isWeb) {
    const store = getWebStore();
    if (store.categories.some((c) => !c.is_deleted && c.name === trimmed)) throw new Error('该分类已存在');
    const cat: Category = { id: genId(), name: trimmed, created_at: new Date().toISOString(), is_deleted: 0 };
    store.categories.push(cat);
    return cat;
  }
  const db = await dbReady!;
  const existing = await db.getFirstAsync<Category>(
    'SELECT * FROM categories WHERE name = ? AND is_deleted = 0',
    [trimmed]
  );
  if (existing) throw new Error('该分类已存在');
  const id = genId();
  await db.runAsync('INSERT INTO categories (id, name) VALUES (?, ?)', [id, trimmed]);
  return { id, name: trimmed, created_at: new Date().toISOString(), is_deleted: 0 };
}

export async function updateCategory(id: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (isWeb) {
    const store = getWebStore();
    if (store.categories.some((c) => !c.is_deleted && c.name === trimmed && c.id !== id)) throw new Error('该分类名称已存在');
    const cat = store.categories.find((c) => c.id === id);
    if (cat) cat.name = trimmed;
    return;
  }
  const db = await dbReady!;
  const existing = await db.getFirstAsync<Category>(
    'SELECT * FROM categories WHERE name = ? AND id != ? AND is_deleted = 0',
    [trimmed, id]
  );
  if (existing) throw new Error('该分类名称已存在');
  await db.runAsync('UPDATE categories SET name = ? WHERE id = ?', [trimmed, id]);
}

export async function deleteCategory(id: string): Promise<void> {
  if (isWeb) {
    const store = getWebStore();
    if (store.products.some((p) => !p.is_deleted && p.category_id === id)) throw new Error('该分类下存在商品，无法删除');
    const cat = store.categories.find((c) => c.id === id);
    if (cat) cat.is_deleted = 1;
    return;
  }
  const db = await dbReady!;
  const cnt = await db.getFirstAsync<{ c: number }>(
    'SELECT COUNT(*) as c FROM products WHERE category_id = ? AND is_deleted = 0',
    [id]
  );
  if (cnt && cnt.c > 0) throw new Error('该分类下存在商品，无法删除');
  await db.runAsync('UPDATE categories SET is_deleted = 1 WHERE id = ?', [id]);
}

// ---- 商品 CRUD ----
export interface ProductFilter {
  categoryId?: string | null;
  status?: 'all' | 'normal' | 'warning' | 'zero';
  searchQuery?: string;
}

function matchProductStatus(p: Product, status?: string): boolean {
  if (status === 'zero') return p.stock <= 0;
  if (status === 'warning') return p.stock > 0 && p.warning_threshold > 0 && p.stock <= p.warning_threshold;
  if (status === 'normal') return (p.warning_threshold === 0 || p.stock > p.warning_threshold) && p.stock > 0;
  return true;
}

export async function getProducts(filter?: ProductFilter): Promise<Product[]> {
  if (isWeb) {
    const store = getWebStore();
    let list = store.products.filter((p) => !p.is_deleted);
    if (filter?.categoryId) list = list.filter((p) => p.category_id === filter.categoryId);
    list = list.filter((p) => matchProductStatus(p, filter?.status));
    if (filter?.searchQuery && filter.searchQuery.trim()) {
      const q = filter.searchQuery.trim().toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q));
    }
    return list.sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 500);
  }
  const db = await dbReady!;
  let query = 'SELECT * FROM products WHERE is_deleted = 0';
  const params: (string | number)[] = [];

  if (filter?.categoryId) {
    query += ' AND category_id = ?';
    params.push(filter.categoryId);
  }
  if (filter?.status === 'zero') {
    query += ' AND stock <= 0';
  } else if (filter?.status === 'warning') {
    query += ' AND stock > 0 AND warning_threshold > 0 AND stock <= warning_threshold';
  } else if (filter?.status === 'normal') {
    query += ' AND (warning_threshold = 0 OR stock > warning_threshold) AND stock > 0';
  }
  if (filter?.searchQuery && filter.searchQuery.trim()) {
    const q = `%${filter.searchQuery.trim().toLowerCase()}%`;
    query += ' AND (lower(name) LIKE ? OR lower(code) LIKE ?)';
    params.push(q, q);
  }

  query += ' ORDER BY updated_at DESC LIMIT 500';
  return db.getAllAsync<Product>(query, params);
}

export async function getProductById(id: string): Promise<Product | null> {
  if (isWeb) return getWebStore().products.find((p) => p.id === id) ?? null;
  const db = await dbReady!;
  return db.getFirstAsync<Product>('SELECT * FROM products WHERE id = ?', [id]) ?? null;
}

export async function createProduct(data: {
  name: string;
  code: string;
  category_id?: string | null;
  category_name?: string | null;
  stock: number;
  warning_threshold: number;
  unit?: string;
  image_url?: string | null;
  unit_price?: number | null;
}): Promise<string> {
  const code = data.code.trim();
  const name = data.name.trim();
  if (isWeb) {
    const store = getWebStore();
    if (store.products.some((p) => !p.is_deleted && p.code === code)) throw new Error('商品编码已存在');
    const id = genId();
    const now = new Date().toISOString();
    store.products.push({
      id, name, code, category_id: data.category_id ?? null, category_name: data.category_name ?? null,
      stock: data.stock, warning_threshold: data.warning_threshold, unit: data.unit ?? '件',
      image_url: data.image_url ?? null, unit_price: data.unit_price ?? null,
      is_deleted: 0, deleted_at: null, version: 1, created_at: now, updated_at: now,
    });
    return id;
  }
  const db = await dbReady!;
  const existing = await db.getFirstAsync<Product>(
    'SELECT id FROM products WHERE code = ? AND is_deleted = 0',
    [code]
  );
  if (existing) throw new Error('商品编码已存在');
  const id = genId();
  await db.runAsync(
    `INSERT INTO products (id, name, code, category_id, category_name, stock, warning_threshold, unit, image_url, unit_price)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, name, code, data.category_id ?? null,
     data.category_name ?? null, data.stock, data.warning_threshold, data.unit ?? '件',
     data.image_url ?? null, data.unit_price ?? null]
  );
  return id;
}

export async function updateProduct(id: string, data: Partial<{
  name: string;
  code: string;
  category_id: string | null;
  category_name: string | null;
  warning_threshold: number;
  unit: string;
  image_url: string | null;
  unit_price: number | null;
}>): Promise<void> {
  if (isWeb) {
    const store = getWebStore();
    const p = store.products.find((x) => x.id === id);
    if (!p) return;
    if (data.code) {
      const code = data.code.trim();
      if (store.products.some((x) => !x.is_deleted && x.code === code && x.id !== id)) throw new Error('商品编码已存在');
    }
    if (data.name !== undefined) p.name = data.name.trim();
    if (data.code !== undefined) p.code = data.code.trim();
    if (data.category_id !== undefined) p.category_id = data.category_id;
    if (data.category_name !== undefined) p.category_name = data.category_name;
    if (data.warning_threshold !== undefined) p.warning_threshold = data.warning_threshold;
    if (data.unit !== undefined) p.unit = data.unit;
    if (data.image_url !== undefined) p.image_url = data.image_url;
    if (data.unit_price !== undefined) p.unit_price = data.unit_price;
    p.version += 1;
    p.updated_at = new Date().toISOString();
    return;
  }
  const db = await dbReady!;
  if (data.code) {
    const existing = await db.getFirstAsync<Product>(
      'SELECT id FROM products WHERE code = ? AND id != ? AND is_deleted = 0',
      [data.code.trim(), id]
    );
    if (existing) throw new Error('商品编码已存在');
  }
  const sets: string[] = ["updated_at = datetime('now')", 'version = version + 1'];
  const params: (string | number | null)[] = [];

  if (data.name !== undefined) { sets.push('name = ?'); params.push(data.name.trim()); }
  if (data.code !== undefined) { sets.push('code = ?'); params.push(data.code.trim()); }
  if (data.category_id !== undefined) { sets.push('category_id = ?'); params.push(data.category_id); }
  if (data.category_name !== undefined) { sets.push('category_name = ?'); params.push(data.category_name); }
  if (data.warning_threshold !== undefined) { sets.push('warning_threshold = ?'); params.push(data.warning_threshold); }
  if (data.unit !== undefined) { sets.push('unit = ?'); params.push(data.unit); }
  if (data.image_url !== undefined) { sets.push('image_url = ?'); params.push(data.image_url); }
  if (data.unit_price !== undefined) { sets.push('unit_price = ?'); params.push(data.unit_price); }

  params.push(id);
  await db.runAsync(`UPDATE products SET ${sets.join(', ')} WHERE id = ?`, params);
}

export async function softDeleteProduct(id: string): Promise<void> {
  if (isWeb) {
    const p = getWebStore().products.find((x) => x.id === id);
    if (p) { p.is_deleted = 1; p.deleted_at = new Date().toISOString(); }
    return;
  }
  const db = await dbReady!;
  await db.runAsync(
    "UPDATE products SET is_deleted = 1, deleted_at = datetime('now') WHERE id = ?",
    [id]
  );
}

export async function restoreProduct(id: string): Promise<void> {
  if (isWeb) {
    const p = getWebStore().products.find((x) => x.id === id);
    if (p) { p.is_deleted = 0; p.deleted_at = null; }
    return;
  }
  const db = await dbReady!;
  await db.runAsync(
    'UPDATE products SET is_deleted = 0, deleted_at = NULL WHERE id = ?',
    [id]
  );
}

export async function getDeletedProducts(): Promise<Product[]> {
  if (isWeb) {
    return getWebStore().products.filter((p) => p.is_deleted).sort((a, b) => (b.deleted_at ?? '').localeCompare(a.deleted_at ?? ''));
  }
  const db = await dbReady!;
  return db.getAllAsync<Product>(
    'SELECT * FROM products WHERE is_deleted = 1 ORDER BY deleted_at DESC'
  );
}

// ---- 入库操作 ----
export async function performInbound(
  productId: string,
  quantity: number,
  operatorId: string,
  operatorName: string,
  note?: string,
  noteType?: string
): Promise<string> {
  if (isWeb) {
    const store = getWebStore();
    const p = store.products.find((x) => x.id === productId && !x.is_deleted);
    if (!p) throw new Error('商品不存在');
    if (quantity <= 0) throw new Error('入库数量必须大于0');
    const before = p.stock;
    const after = before + quantity;
    p.stock = after;
    p.updated_at = new Date().toISOString();
    p.version += 1;
    const logId = genId();
    store.stockLogs.push({
      id: logId, product_id: productId, product_name: p.name, type: 'inbound',
      quantity_before: before, quantity_after: after, quantity_change: quantity,
      operator_id: operatorId, operator_name: operatorName, note: note ?? null, note_type: noteType ?? null,
      source: 'manual', revoked: 0, created_at: new Date().toISOString(),
    });
    return logId;
  }
  const db = await dbReady!;
  const product = await db.getFirstAsync<Product>(
    'SELECT * FROM products WHERE id = ? AND is_deleted = 0',
    [productId]
  );
  if (!product) throw new Error('商品不存在');
  if (quantity <= 0) throw new Error('入库数量必须大于0');

  const before = product.stock;
  const after = before + quantity;
  const logId = genId();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      "UPDATE products SET stock = ?, updated_at = datetime('now'), version = version + 1 WHERE id = ?",
      [after, productId]
    );
    await db.runAsync(
      `INSERT INTO stock_logs (id, product_id, product_name, type, quantity_before, quantity_after,
       quantity_change, operator_id, operator_name, note, note_type)
       VALUES (?, ?, ?, 'inbound', ?, ?, ?, ?, ?, ?, ?)`,
      [logId, productId, product.name, before, after, quantity,
       operatorId, operatorName, note ?? null, noteType ?? null]
    );
  });
  return logId;
}

// ---- 出库操作 ----
export async function performOutbound(
  productId: string,
  quantity: number,
  operatorId: string,
  operatorName: string,
  note?: string,
  noteType?: string
): Promise<string> {
  if (isWeb) {
    const store = getWebStore();
    const p = store.products.find((x) => x.id === productId && !x.is_deleted);
    if (!p) throw new Error('商品不存在');
    if (quantity <= 0) throw new Error('出库数量必须大于0');
    if (p.stock < quantity) throw new Error(`库存不足，当前可用库存仅剩 ${p.stock} 件`);
    const before = p.stock;
    const after = before - quantity;
    p.stock = after;
    p.updated_at = new Date().toISOString();
    p.version += 1;
    const logId = genId();
    store.stockLogs.push({
      id: logId, product_id: productId, product_name: p.name, type: 'outbound',
      quantity_before: before, quantity_after: after, quantity_change: -quantity,
      operator_id: operatorId, operator_name: operatorName, note: note ?? null, note_type: noteType ?? null,
      source: 'manual', revoked: 0, created_at: new Date().toISOString(),
    });
    return logId;
  }
  const db = await dbReady!;
  const product = await db.getFirstAsync<Product>(
    'SELECT * FROM products WHERE id = ? AND is_deleted = 0',
    [productId]
  );
  if (!product) throw new Error('商品不存在');
  if (quantity <= 0) throw new Error('出库数量必须大于0');
  if (product.stock < quantity) throw new Error(`库存不足，当前可用库存仅剩 ${product.stock} 件`);

  const before = product.stock;
  const after = before - quantity;
  const logId = genId();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      "UPDATE products SET stock = ?, updated_at = datetime('now'), version = version + 1 WHERE id = ?",
      [after, productId]
    );
    await db.runAsync(
      `INSERT INTO stock_logs (id, product_id, product_name, type, quantity_before, quantity_after,
       quantity_change, operator_id, operator_name, note, note_type)
       VALUES (?, ?, ?, 'outbound', ?, ?, ?, ?, ?, ?, ?)`,
      [logId, productId, product.name, before, after, -quantity,
       operatorId, operatorName, note ?? null, noteType ?? null]
    );
  });
  return logId;
}

// ---- 操作撤回（v19）：回滚单条入/出库日志并恢复库存至操作前状态 ----
export async function undoStockLog(logId: string): Promise<void> {
  if (isWeb) {
    const store = getWebStore();
    const log = store.stockLogs.find((l) => l.id === logId);
    if (!log) throw new Error('日志不存在');
    if (log.revoked) throw new Error('该操作已撤回');
    const p = store.products.find((x) => x.id === log.product_id);
    if (p) {
      p.stock = log.quantity_before;
      p.updated_at = new Date().toISOString();
      p.version += 1;
    }
    log.revoked = 1;
    return;
  }
  const db = await dbReady!;
  const log = await db.getFirstAsync<StockLog>('SELECT * FROM stock_logs WHERE id = ?', [logId]);
  if (!log) throw new Error('日志不存在');
  if (log.revoked) throw new Error('该操作已撤回');
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      "UPDATE products SET stock = ?, updated_at = datetime('now'), version = version + 1 WHERE id = ?",
      [log.quantity_before, log.product_id]
    );
    await db.runAsync('UPDATE stock_logs SET revoked = 1 WHERE id = ?', [logId]);
  });
}

// ---- 盘点确认撤回（v19）：回滚整次盘点调整，库存恢复至盘点前，会话恢复进行中 ----
export async function undoInventoryConfirm(sessionId: string, logIds: string[]): Promise<void> {
  if (!logIds.length) return;
  if (isWeb) {
    const store = getWebStore();
    const now = new Date().toISOString();
    for (const id of logIds) {
      const log = store.stockLogs.find((l) => l.id === id);
      if (!log || log.revoked) continue;
      const p = store.products.find((x) => x.id === log.product_id);
      if (p) {
        p.stock = log.quantity_before;
        p.updated_at = now;
        p.version += 1;
      }
      log.revoked = 1;
    }
    const session = store.inventorySessions.find((s) => s.id === sessionId);
    if (session) { session.status = 'active'; session.completed_at = null; }
    return;
  }
  const db = await dbReady!;
  const placeholders = logIds.map(() => '?').join(',');
  await db.withTransactionAsync(async () => {
    const logs = await db.getAllAsync<StockLog>(
      `SELECT * FROM stock_logs WHERE id IN (${placeholders}) AND revoked = 0`,
      logIds
    );
    for (const log of logs) {
      await db.runAsync(
        "UPDATE products SET stock = ?, updated_at = datetime('now'), version = version + 1 WHERE id = ?",
        [log.quantity_before, log.product_id]
      );
    }
    await db.runAsync(`UPDATE stock_logs SET revoked = 1 WHERE id IN (${placeholders})`, logIds);
    await db.runAsync(
      "UPDATE inventory_sessions SET status = 'active', completed_at = NULL WHERE id = ?",
      [sessionId]
    );
  });
}

// ---- 操作日志 ----
export interface LogFilter {
  types?: LogType[];
  startDate?: string;
  endDate?: string;
  limit?: number;
  offset?: number;
}

export async function getStockLogs(filter?: LogFilter): Promise<StockLog[]> {
  if (isWeb) {
    const store = getWebStore();
    let list = [...store.stockLogs];
    if (filter?.types && filter.types.length > 0) list = list.filter((l) => filter.types!.includes(l.type));
    if (filter?.startDate) list = list.filter((l) => l.created_at >= `${filter.startDate} 00:00:00`);
    if (filter?.endDate) list = list.filter((l) => l.created_at <= `${filter.endDate} 23:59:59`);
    list.sort((a, b) => b.created_at.localeCompare(a.created_at));
    const limit = filter?.limit ?? 50;
    const offset = filter?.offset ?? 0;
    return list.slice(offset, offset + limit);
  }
  const db = await dbReady!;
  let query = 'SELECT * FROM stock_logs WHERE 1=1';
  const params: (string | number)[] = [];

  if (filter?.types && filter.types.length > 0) {
    query += ` AND type IN (${filter.types.map(() => '?').join(',')})`;
    params.push(...filter.types);
  }
  if (filter?.startDate) {
    query += ' AND created_at >= ?';
    params.push(`${filter.startDate} 00:00:00`);
  }
  if (filter?.endDate) {
    query += ' AND created_at <= ?';
    params.push(`${filter.endDate} 23:59:59`);
  }

  query += ' ORDER BY created_at DESC';
  const limit = filter?.limit ?? 50;
  const offset = filter?.offset ?? 0;
  query += ' LIMIT ? OFFSET ?';
  params.push(limit, offset);

  return db.getAllAsync<StockLog>(query, params);
}

// ---- 仪表盘统计 ----
export async function getDashboardStats(): Promise<DashboardStats> {
  if (isWeb) {
    const store = getWebStore();
    const active = store.products.filter((p) => !p.is_deleted);
    const sevenDaysAgo = new Date(Date.now() - 86400000 * 7).toISOString();
    const recentLogs = store.stockLogs
      .filter((l) => l.created_at >= sevenDaysAgo)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 20);
    return {
      totalProducts: active.length,
      zeroStockCount: active.filter((p) => p.stock <= 0).length,
      warningCount: active.filter((p) => p.stock > 0 && p.warning_threshold > 0 && p.stock <= p.warning_threshold).length,
      recentLogs,
    };
  }
  const db = await dbReady!;
  const [totalRow, zeroRow, warningRow, recentLogs] = await Promise.all([
    db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM products WHERE is_deleted = 0'),
    db.getFirstAsync<{ c: number }>('SELECT COUNT(*) as c FROM products WHERE is_deleted = 0 AND stock <= 0'),
    db.getFirstAsync<{ c: number }>(
      'SELECT COUNT(*) as c FROM products WHERE is_deleted = 0 AND stock > 0 AND warning_threshold > 0 AND stock <= warning_threshold'
    ),
    db.getAllAsync<StockLog>(
      "SELECT * FROM stock_logs WHERE created_at >= datetime('now', '-7 days') ORDER BY created_at DESC LIMIT 20"
    ),
  ]);
  return {
    totalProducts: totalRow?.c ?? 0,
    zeroStockCount: zeroRow?.c ?? 0,
    warningCount: warningRow?.c ?? 0,
    recentLogs,
  };
}

// ---- 盘点 ----
export async function getActiveInventorySession(): Promise<InventorySession | null> {
  if (isWeb) {
    return getWebStore().inventorySessions
      .filter((s) => s.status === 'active')
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
  }
  const db = await dbReady!;
  return db.getFirstAsync<InventorySession>(
    "SELECT * FROM inventory_sessions WHERE status = 'active' ORDER BY created_at DESC LIMIT 1"
  ) ?? null;
}

export async function createInventorySession(data: {
  scope_type: 'all' | 'category';
  category_id?: string | null;
  category_name?: string | null;
  created_by: string;
  created_by_name: string;
}): Promise<string> {
  if (isWeb) {
    const store = getWebStore();
    const id = genId();
    const now = new Date().toISOString();
    let products = store.products.filter((p) => !p.is_deleted);
    if (data.scope_type === 'category' && data.category_id) {
      products = products.filter((p) => p.category_id === data.category_id);
    }
    products.sort((a, b) => a.name.localeCompare(b.name));
    store.inventorySessions.push({
      id, scope_type: data.scope_type, category_id: data.category_id ?? null,
      category_name: data.category_name ?? null, status: 'active', created_at: now,
      completed_at: null, created_by: data.created_by, created_by_name: data.created_by_name,
    });
    for (const p of products) {
      store.inventoryItems.push({
        id: genId(), session_id: id, product_id: p.id, product_name: p.name,
        product_code: p.code, book_stock: p.stock, actual_stock: null, difference: null,
        reason: null, note: null, status: 'pending', updated_at: now,
      });
    }
    return id;
  }
  const db = await dbReady!;
  const id = genId();

  let pQuery = 'SELECT * FROM products WHERE is_deleted = 0';
  const pParams: string[] = [];
  if (data.scope_type === 'category' && data.category_id) {
    pQuery += ' AND category_id = ?';
    pParams.push(data.category_id);
  }
  pQuery += ' ORDER BY name';
  const products = await db.getAllAsync<Product>(pQuery, pParams);

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO inventory_sessions (id, scope_type, category_id, category_name, created_by, created_by_name)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, data.scope_type, data.category_id ?? null, data.category_name ?? null,
       data.created_by, data.created_by_name]
    );
    for (const p of products) {
      await db.runAsync(
        `INSERT INTO inventory_items (id, session_id, product_id, product_name, product_code, book_stock)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [genId(), id, p.id, p.name, p.code, p.stock]
      );
    }
  });

  return id;
}

export async function getInventorySession(id: string): Promise<InventorySession | null> {
  if (isWeb) return getWebStore().inventorySessions.find((s) => s.id === id) ?? null;
  const db = await dbReady!;
  return db.getFirstAsync<InventorySession>(
    'SELECT * FROM inventory_sessions WHERE id = ?', [id]
  ) ?? null;
}

export async function getInventoryItems(sessionId: string): Promise<InventoryItem[]> {
  if (isWeb) {
    return getWebStore().inventoryItems
      .filter((i) => i.session_id === sessionId)
      .sort((a, b) => a.product_name.localeCompare(b.product_name));
  }
  const db = await dbReady!;
  return db.getAllAsync<InventoryItem>(
    'SELECT * FROM inventory_items WHERE session_id = ? ORDER BY product_name',
    [sessionId]
  );
}

export async function updateInventoryItem(
  itemId: string,
  actualStock: number,
  reason?: string,
  note?: string
): Promise<void> {
  if (isWeb) {
    const store = getWebStore();
    const item = store.inventoryItems.find((i) => i.id === itemId);
    if (!item) return;
    item.actual_stock = actualStock;
    item.difference = actualStock - item.book_stock;
    item.reason = reason ?? null;
    item.note = note ?? null;
    item.status = 'completed';
    item.updated_at = new Date().toISOString();
    return;
  }
  const db = await dbReady!;
  const item = await db.getFirstAsync<InventoryItem>(
    'SELECT * FROM inventory_items WHERE id = ?', [itemId]
  );
  if (!item) return;
  const diff = actualStock - item.book_stock;
  await db.runAsync(
    `UPDATE inventory_items SET actual_stock = ?, difference = ?, reason = ?, note = ?,
     status = 'completed', updated_at = datetime('now') WHERE id = ?`,
    [actualStock, diff, reason ?? null, note ?? null, itemId]
  );
}

export async function confirmInventorySession(
  sessionId: string,
  operatorId: string,
  operatorName: string
): Promise<string[]> {
  if (isWeb) {
    const store = getWebStore();
    const items = store.inventoryItems.filter((i) => i.session_id === sessionId && i.actual_stock !== null);
    const now = new Date().toISOString();
    const logIds: string[] = [];
    for (const item of items) {
      if (item.actual_stock !== null) {
        const diff = item.actual_stock - item.book_stock;
        if (diff !== 0) {
          const p = store.products.find((x) => x.id === item.product_id);
          if (p) { p.stock = item.actual_stock; p.updated_at = now; p.version += 1; }
        }
        const noteText = item.reason
          ? `[盘点] ${item.reason}${item.note ? '：' + item.note : ''}`
          : '[盘点]';
        const logId = genId();
        logIds.push(logId);
        store.stockLogs.push({
          id: logId, product_id: item.product_id, product_name: item.product_name, type: 'inventory',
          quantity_before: item.book_stock, quantity_after: item.actual_stock, quantity_change: diff,
          operator_id: operatorId, operator_name: operatorName, note: noteText, note_type: null,
          source: 'inventory', revoked: 0, created_at: now,
        });
      }
    }
    const session = store.inventorySessions.find((s) => s.id === sessionId);
    if (session) { session.status = 'completed'; session.completed_at = now; }
    return logIds;
  }
  const db = await dbReady!;
  const items = await db.getAllAsync<InventoryItem>(
    "SELECT * FROM inventory_items WHERE session_id = ? AND actual_stock IS NOT NULL",
    [sessionId]
  );
  const logIds: string[] = [];

  await db.withTransactionAsync(async () => {
    for (const item of items) {
      if (item.actual_stock !== null) {
        const diff = item.actual_stock - item.book_stock;
        if (diff !== 0) {
          await db.runAsync(
            "UPDATE products SET stock = ?, updated_at = datetime('now'), version = version + 1 WHERE id = ?",
            [item.actual_stock, item.product_id]
          );
        }
        const noteText = item.reason
          ? `[盘点] ${item.reason}${item.note ? '：' + item.note : ''}`
          : '[盘点]';
        const logId = genId();
        logIds.push(logId);
        await db.runAsync(
          `INSERT INTO stock_logs (id, product_id, product_name, type, quantity_before, quantity_after,
           quantity_change, operator_id, operator_name, note, source)
           VALUES (?, ?, ?, 'inventory', ?, ?, ?, ?, ?, ?, 'inventory')`,
          [logId, item.product_id, item.product_name, item.book_stock,
           item.actual_stock, diff, operatorId, operatorName, noteText]
        );
      }
    }
    await db.runAsync(
      "UPDATE inventory_sessions SET status = 'completed', completed_at = datetime('now') WHERE id = ?",
      [sessionId]
    );
  });
  return logIds;
}

// ---- 同步队列 ----
export async function getSyncQueueCount(): Promise<number> {
  if (isWeb) return getWebStore().syncQueue.filter((q) => q.status === 'pending').length;
  const db = await dbReady!;
  const row = await db.getFirstAsync<{ c: number }>(
    "SELECT COUNT(*) as c FROM sync_queue WHERE status = 'pending'"
  );
  return row?.c ?? 0;
}

export async function addToSyncQueue(item: {
  operation_type: string;
  entity_type: string;
  entity_id: string;
  payload: object;
}): Promise<void> {
  if (isWeb) {
    const store = getWebStore();
    if (store.syncQueue.filter((q) => q.status === 'pending').length >= 500) throw new Error('离线操作过多，请连接网络同步后继续使用');
    store.syncQueue.push({ id: genId(), status: 'pending' });
    return;
  }
  const db = await dbReady!;
  const cnt = await db.getFirstAsync<{ c: number }>(
    "SELECT COUNT(*) as c FROM sync_queue WHERE status = 'pending'"
  );
  if (cnt && cnt.c >= 500) throw new Error('离线操作过多，请连接网络同步后继续使用');
  await db.runAsync(
    `INSERT INTO sync_queue (id, operation_type, entity_type, entity_id, payload, local_timestamp)
     VALUES (?, ?, ?, ?, ?, datetime('now'))`,
    [genId(), item.operation_type, item.entity_type, item.entity_id, JSON.stringify(item.payload)]
  );
}

// ---- 批量导入 ----
export interface BatchImportRow {
  name: string;
  code: string;
  category_name?: string;
  stock: number;
  warning_threshold: number;
  unit?: string;
  unit_price?: number | null;
  error?: string;
}

export function parsePasteText(text: string): BatchImportRow[] {
  const lines = text.split('\n').filter((l) => l.trim());
  return lines.map((line) => {
    const cols = line.split('\t').map((c) => c.trim());
    if (cols.length < 2) {
      return { name: line, code: '', stock: 0, warning_threshold: 0, error: '格式错误：至少需要名称和编码' };
    }
    const [name, code, categoryOrStock, stockOrThreshold, thresholdRaw] = cols;
    const stock = Number(cols.length >= 4 ? stockOrThreshold : categoryOrStock) || 0;
    const threshold = Number(cols.length >= 5 ? thresholdRaw : 0) || 0;
    const category_name = cols.length >= 4 ? categoryOrStock : undefined;
    const row: BatchImportRow = { name, code, category_name, stock, warning_threshold: threshold };
    if (!name) row.error = '商品名称不能为空';
    else if (!code) row.error = '商品编码不能为空';
    else if (stock < 0) row.error = '库存数量不可为负数';
    return row;
  });
}

// ---- 数据备份与恢复 ----

export interface BackupData {
  version: number;
  app: string;
  exported_at: string;
  data: {
    categories: unknown[];
    products: unknown[];
    stock_logs: unknown[];
    purchase_list?: unknown[];
  };
}

/** 导出全量数据为 JSON 字符串 */
export async function exportAllData(): Promise<string> {
  if (isWeb) {
    // Web 内存数据
    const store = getWebStore();
    const backup: BackupData = {
      version: 1,
      app: '仓管助手',
      exported_at: new Date().toISOString(),
      data: {
        categories: store.categories,
        products: store.products,
        stock_logs: store.stockLogs ?? [],
        purchase_list: store.purchaseList ?? [],
      },
    };
    return JSON.stringify(backup, null, 2);
  }

  const db = await dbReady!;
  const [categories, products, stock_logs, purchase_list] = await Promise.all([
    db.getAllAsync('SELECT * FROM categories'),
    db.getAllAsync('SELECT * FROM products'),
    db.getAllAsync('SELECT * FROM stock_logs ORDER BY created_at DESC LIMIT 5000'),
    db.getAllAsync('SELECT * FROM purchase_list').catch(() => []),
  ]);

  const backup: BackupData = {
    version: 1,
    app: '仓管助手',
    exported_at: new Date().toISOString(),
    data: { categories, products, stock_logs, purchase_list },
  };
  return JSON.stringify(backup, null, 2);
}

/** 从 JSON 字符串恢复数据（清空现有数据后重新导入） */
export async function importAllData(json: string): Promise<{ categories: number; products: number; logs: number }> {
  let backup: BackupData;
  try {
    backup = JSON.parse(json);
  } catch {
    throw new Error('备份文件格式不正确，无法解析 JSON');
  }
  if (!backup.version || !backup.data) {
    throw new Error('备份文件缺少必要字段，请确认来源正确');
  }

  const { categories = [], products = [], stock_logs = [] } = backup.data as {
    categories: Record<string, unknown>[];
    products: Record<string, unknown>[];
    stock_logs: Record<string, unknown>[];
  };

  if (isWeb) {
    const store = getWebStore();
    store.categories = categories as unknown as Category[];
    store.products = products as unknown as Product[];
    store.purchaseList = (backup.data.purchase_list ?? []) as unknown as WebStore['purchaseList'];
    return { categories: categories.length, products: products.length, logs: stock_logs.length };
  }

  const db = await dbReady!;
  await db.withTransactionAsync(async () => {
    // 按外键顺序清空
    await db.execAsync(
      'DELETE FROM inventory_items; DELETE FROM inventory_sessions; DELETE FROM stock_logs; DELETE FROM products; DELETE FROM categories;'
    );

    for (const c of categories) {
      await db.runAsync(
        'INSERT OR IGNORE INTO categories (id, name, created_at, is_deleted) VALUES (?, ?, ?, ?)',
        [String(c.id), String(c.name), String(c.created_at ?? new Date().toISOString()), Number(c.is_deleted ?? 0)]
      );
    }
    for (const p of products) {
      await db.runAsync(
        `INSERT OR IGNORE INTO products
          (id, name, code, category_id, category_name, stock, warning_threshold, unit, image_url,
           is_deleted, deleted_at, version, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          String(p.id), String(p.name), String(p.code),
          p.category_id ? String(p.category_id) : null,
          p.category_name ? String(p.category_name) : null,
          Number(p.stock ?? 0), Number(p.warning_threshold ?? 0),
          String(p.unit ?? '件'), p.image_url ? String(p.image_url) : null,
          Number(p.is_deleted ?? 0), p.deleted_at ? String(p.deleted_at) : null,
          Number(p.version ?? 1),
          String(p.created_at ?? new Date().toISOString()),
          String(p.updated_at ?? new Date().toISOString()),
        ]
      );
    }
    for (const l of stock_logs) {
      await db.runAsync(
        `INSERT OR IGNORE INTO stock_logs
          (id, product_id, product_name, type, quantity_before, quantity_after, quantity_change,
           operator_id, operator_name, note, note_type, source, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          String(l.id), String(l.product_id), String(l.product_name), String(l.type),
          Number(l.quantity_before), Number(l.quantity_after), Number(l.quantity_change),
          l.operator_id ? String(l.operator_id) : null,
          l.operator_name ? String(l.operator_name) : null,
          l.note ? String(l.note) : null,
          l.note_type ? String(l.note_type) : null,
          String(l.source ?? 'manual'),
          String(l.created_at ?? new Date().toISOString()),
        ]
      );
    }
    // 恢复待采购清单（v19）
    const purchaseList = (backup.data.purchase_list ?? []) as Record<string, unknown>[];
    await db.execAsync('DELETE FROM purchase_list;');
    for (const item of purchaseList) {
      await db.runAsync(
        `INSERT OR REPLACE INTO purchase_list
          (id, product_id, product_name, product_code, unit, suggest_qty, stock, warning_threshold, status, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [
          String(item.id), String(item.product_id), String(item.product_name),
          item.product_code ? String(item.product_code) : null,
          item.unit ? String(item.unit) : null,
          Number(item.suggest_qty ?? 0), Number(item.stock ?? 0), Number(item.warning_threshold ?? 0),
          String(item.status ?? 'pending'), String(item.created_at ?? new Date().toISOString()),
        ]
      );
    }
  });

  return { categories: categories.length, products: products.length, logs: stock_logs.length };
}

// ---- 待采购清单（v19 补货建议模块） ----

export interface PurchaseItem {
  id: string;
  product_id: string;
  product_name: string;
  product_code: string | null;
  unit: string | null;
  suggest_qty: number;
  stock: number;
  warning_threshold: number;
  status: string; // pending | done
  created_at: string;
}

/** 获取待采购清单（pending 优先，其余按创建时间倒序） */
export async function getPurchaseList(): Promise<PurchaseItem[]> {
  if (isWeb) {
    return [...getWebStore().purchaseList].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
      return b.created_at.localeCompare(a.created_at);
    });
  }
  const db = await dbReady!;
  return db.getAllAsync<PurchaseItem>(
    "SELECT * FROM purchase_list ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC"
  );
}

/** 批量加入待采购清单（同商品覆盖建议数量，不重复插入） */
export async function addPurchaseItems(items: Omit<PurchaseItem, 'id' | 'created_at' | 'status'>[]): Promise<number> {
  if (!items.length) return 0;
  if (isWeb) {
    const store = getWebStore();
    let added = 0;
    for (const it of items) {
      const exist = store.purchaseList.find((x) => x.product_id === it.product_id && x.status === 'pending');
      if (exist) {
        exist.suggest_qty = it.suggest_qty;
        exist.stock = it.stock;
        exist.warning_threshold = it.warning_threshold;
      } else {
        store.purchaseList.push({
          id: genId(), status: 'pending', created_at: new Date().toISOString(),
          product_code: it.product_code, unit: it.unit,
          product_id: it.product_id, product_name: it.product_name,
          suggest_qty: it.suggest_qty, stock: it.stock, warning_threshold: it.warning_threshold,
        });
        added += 1;
      }
    }
    return added;
  }
  const db = await dbReady!;
  let added = 0;
  await db.withTransactionAsync(async () => {
    for (const it of items) {
      const exist = await db.getFirstAsync<PurchaseItem>(
        "SELECT * FROM purchase_list WHERE product_id = ? AND status = 'pending'",
        [it.product_id]
      );
      if (exist) {
        await db.runAsync(
          'UPDATE purchase_list SET suggest_qty = ?, stock = ?, warning_threshold = ? WHERE id = ?',
          [it.suggest_qty, it.stock, it.warning_threshold, exist.id]
        );
      } else {
        await db.runAsync(
          `INSERT INTO purchase_list (id, product_id, product_name, product_code, unit, suggest_qty, stock, warning_threshold)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [genId(), it.product_id, it.product_name, it.product_code, it.unit,
           it.suggest_qty, it.stock, it.warning_threshold]
        );
        added += 1;
      }
    }
  });
  return added;
}

/** 更新待采购数量 */
export async function updatePurchaseQty(id: string, qty: number): Promise<void> {
  if (qty < 0) throw new Error('数量不能为负');
  if (isWeb) {
    const item = getWebStore().purchaseList.find((x) => x.id === id);
    if (item) item.suggest_qty = qty;
    return;
  }
  const db = await dbReady!;
  await db.runAsync('UPDATE purchase_list SET suggest_qty = ? WHERE id = ?', [qty, id]);
}

/** 删除待采购条目 */
export async function deletePurchaseItem(id: string): Promise<void> {
  if (isWeb) {
    const store = getWebStore();
    store.purchaseList = store.purchaseList.filter((x) => x.id !== id);
    return;
  }
  const db = await dbReady!;
  await db.runAsync('DELETE FROM purchase_list WHERE id = ?', [id]);
}

/** 标记已完成采购（移出清单） */
export async function markPurchaseDone(id: string): Promise<void> {
  if (isWeb) {
    const item = getWebStore().purchaseList.find((x) => x.id === id);
    if (item) item.status = 'done';
    return;
  }
  const db = await dbReady!;
  await db.runAsync("UPDATE purchase_list SET status = 'done' WHERE id = ?", [id]);
}

/** 清空已完成条目 */
export async function clearDonePurchases(): Promise<void> {
  if (isWeb) {
    const store = getWebStore();
    store.purchaseList = store.purchaseList.filter((x) => x.status !== 'done');
    return;
  }
  const db = await dbReady!;
  await db.runAsync("DELETE FROM purchase_list WHERE status = 'done'");
}

// ---- 批量导入增强（v19）：CSV 解析 + 智能列映射 + 预校验 ----

/** CSV 支持的标准字段 */
export const IMPORT_FIELDS = ['name', 'code', 'category', 'stock', 'threshold', 'unit', 'unit_price'] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export const FIELD_LABELS: Record<ImportField, string> = {
  name: '商品名称',
  code: '商品编码',
  category: '分类',
  stock: '初始库存',
  threshold: '预警阈值',
  unit: '单位',
  unit_price: '单价',
};

/** 表头别名 → 标准字段（智能映射词典，覆盖常见中文表头） */
const HEADER_ALIASES: Record<string, ImportField> = {
  '名称': 'name', '商品名称': 'name', '品名': 'name', '货品名': 'name', '货名': 'name', '商品': 'name', 'product': 'name', 'name': 'name', '产品名称': 'name',
  '编码': 'code', '商品编码': 'code', '条码': 'code', '编码/条码': 'code', '编号': 'code', 'sku': 'code', 'code': 'code', '货号': 'code',
  '分类': 'category', '商品分类': 'category', '类别': 'category', 'category': 'category', 'category_name': 'category',
  '库存': 'stock', '初始库存': 'stock', '数量': 'stock', 'stock': 'stock', '当前库存': 'stock', '期初库存': 'stock', '现库存': 'stock',
  '阈值': 'threshold', '预警阈值': 'threshold', '预警值': 'threshold', '安全库存': 'threshold', 'threshold': 'threshold', '预警线': 'threshold',
  '单位': 'unit', 'unit': 'unit', '计量单位': 'unit', '规格单位': 'unit',
  '单价': 'unit_price', 'unit_price': 'unit_price', '价格': 'unit_price', '售价': 'unit_price', '进价': 'unit_price', '成本价': 'unit_price', 'price': 'unit_price',
};

export interface ParsedCsv {
  headers: string[];
  rows: string[][];
  /** 智能匹配结果：列索引 → 标准字段（可能不完全，需用户确认） */
  mapping: Partial<Record<ImportField, number>>;
  /** 是否所有必需字段（name+code）已映射 */
  allMapped: boolean;
}

/** 解析 CSV 文本（支持逗号/制表符分隔，自动去 BOM） */
export function parseCsv(text: string): ParsedCsv {
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { headers: [], rows: [], mapping: {}, allMapped: false };
  const sep = lines[0].includes('\t') ? '\t' : (lines[0].split(',').length > lines[0].split('\t').length ? ',' : '\t');
  const headers = lines[0].split(sep).map((h) => h.trim().replace(/^"|"$/g, ''));
  const rows = lines.slice(1).map((line) => line.split(sep).map((c) => c.trim().replace(/^"|"$/g, '')));

  // 智能映射表头
  const mapping: Partial<Record<ImportField, number>> = {};
  headers.forEach((h, idx) => {
    const key = h.toLowerCase();
    const field = HEADER_ALIASES[h] ?? HEADER_ALIASES[key];
    if (field && mapping[field] === undefined) mapping[field] = idx;
  });
  const allMapped = mapping.name !== undefined && mapping.code !== undefined;
  return { headers, rows, mapping, allMapped };
}

/** 按映射将 CSV 行转换为导入行（含预校验错误信息） */
export function mapRowsToImport(rows: string[][], mapping: Partial<Record<ImportField, number>>): BatchImportRow[] {
  return rows.map((cols) => {
    const get = (f: ImportField): string => (mapping[f] !== undefined ? (cols[mapping[f]!] ?? '').trim() : '');
    const name = get('name');
    const code = get('code');
    const stockRaw = get('stock');
    const thresholdRaw = get('threshold');
    const unitPriceRaw = get('unit_price');
    const stock = parseInt(stockRaw.replace(/[^0-9-]/g, ''), 10);
    const threshold = parseInt(thresholdRaw.replace(/[^0-9-]/g, ''), 10);
    const unitPriceNum = parseFloat(unitPriceRaw.replace(/[^0-9.-]/g, ''));
    const row: BatchImportRow = {
      name,
      code,
      category_name: get('category') || undefined,
      stock: isNaN(stock) ? 0 : stock,
      warning_threshold: isNaN(threshold) ? 0 : threshold,
      unit: get('unit') || undefined,
      unit_price: unitPriceRaw ? (isNaN(unitPriceNum) ? null : unitPriceNum) : undefined,
    };
    if (!name) row.error = '商品名称不能为空';
    else if (!code) row.error = '商品编码不能为空';
    else if (stockRaw && isNaN(stock)) row.error = `库存「${stockRaw}」不是有效数字`;
    else if (thresholdRaw && isNaN(threshold)) row.error = `阈值「${thresholdRaw}」不是有效数字`;
    else if (unitPriceRaw && isNaN(unitPriceNum)) row.error = `单价「${unitPriceRaw}」不是有效数字`;
    else if (row.stock < 0) row.error = '库存数量不可为负数';
    else if (row.warning_threshold < 0) row.error = '预警阈值不可为负数';
    else if ((row.unit_price ?? 0) < 0) row.error = '单价不可为负数';
    return row;
  });
}

/** 生成 CSV 模板内容（含示例数据） */
export function buildImportTemplate(): string {
  const header = '商品名称,商品编码,分类,初始库存,预警阈值,单位,单价';
  const examples = [
    'A4复印纸,PAPER-A4-001,办公用品,500,50,箱,89.00',
    '中性笔(黑色),PEN-BLACK-001,办公用品,100,20,盒,12.50',
    '消毒湿巾,WIPE-001,清洁用品,80,20,包,15.80',
  ];
  return [header, ...examples].join('\n');
}
