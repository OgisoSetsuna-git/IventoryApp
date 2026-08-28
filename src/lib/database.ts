import { supabase } from '@/client/supabase';
import type {
  Category, 
  DashboardStats, InventoryItem,InventorySession, LogType, Product, StockLog 
} from '@/types';
import { translateError } from './errors';
import {enqueue, 
  genId, queueCount,type TableName,tableDelete, 
  tableGet, tablePut, 
} from './local';
import { isNetworkError, isOnlineNow, pull, scheduleSync } from './sync';

// ============================================================
// 混合数据层：在线优先 + 离线兜底
// - 读：始终读本地缓存（即时响应），同步引擎联网时自动拉取校准
// - 写（联网）：直接写云端（服务端校验/行锁/并发安全），
//   成功后更新本地缓存并后台拉取校准；网络异常自动降级离线写
// - 写（断网）：写本地 + 操作入队，联网后由同步引擎自动冲刷
// ============================================================

const nowIso = () => new Date().toISOString();

/** 类型辅助：具体接口对象 → Record<string, unknown>（用于本地表写入） */
function asRow<T>(row: T): Record<string, unknown> {
  return row as unknown as Record<string, unknown>;
}

/**
 * 联网时写云端的统一包装：网络错误返回 null（降级离线），业务错误抛出。
 * 接受任何带 { data, error } 的 Postgrest 响应（builder 可 thenable，await 即可）。
 */
async function cloudWrite<T = unknown>(
  fn: () => PromiseLike<{ data: T | null; error: { message: string } | null }>
): Promise<T | null> {
  if (!(await isOnlineNow())) return null;
  const res = await fn();
  if (res.error) {
    if (isNetworkError(res.error)) return null;
    throw new Error(translateError(res.error.message));
  }
  return res.data;
}

// ---- 分类 CRUD ----
export async function getCategories(): Promise<Category[]> {
  const list = await tableGet<Category>('categories');
  return list
    .filter((c) => !c.is_deleted)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createCategory(name: string): Promise<Category> {
  const trimmed = name.trim();
  const cats = await tableGet<Category>('categories');
  if (cats.some((c) => !c.is_deleted && c.name === trimmed)) throw new Error('该分类已存在');
  const id = genId();

  const cloudRow = await cloudWrite(() =>
    supabase.from('categories').insert({ id, name: trimmed }).select().single()
  );
  if (cloudRow) {
    const row = cloudRow as unknown as Category;
    await tablePut('categories', [asRow(row)]);
    scheduleSync();
    return row;
  }
  // 离线：本地 + 入队
  const row: Category = { id, name: trimmed, created_at: nowIso(), is_deleted: 0 };
  await tablePut('categories', [asRow(row)]);
  await enqueue({ op: 'upsert', table: 'categories', row_id: id, payload: { ...row } });
  scheduleSync();
  return row;
}

export async function updateCategory(id: string, name: string): Promise<void> {
  const trimmed = name.trim();
  const cats = await tableGet<Category>('categories');
  if (cats.some((c) => !c.is_deleted && c.name === trimmed && c.id !== id)) throw new Error('该分类名称已存在');
  const cat = cats.find((c) => c.id === id);
  if (!cat) return;
  const next: Category = { ...cat, name: trimmed };

  const done = await cloudWrite(async () => {
    const { error } = await supabase.from('categories').update({ name: trimmed }).eq('id', id);
    return { data: true, error };
  });
  await tablePut('categories', [asRow(next)]);
  if (!done) await enqueue({ op: 'upsert', table: 'categories', row_id: id, payload: { ...next } });
  scheduleSync();
}

export async function deleteCategory(id: string): Promise<void> {
  const [cats, products] = await Promise.all([
    tableGet<Category>('categories'),
    tableGet<Product>('products'),
  ]);
  const cat = cats.find((c) => c.id === id);
  if (!cat) return;
  if (products.some((p) => !p.is_deleted && p.category_id === id)) {
    throw new Error('该分类下存在商品，无法删除');
  }
  const next: Category = { ...cat, is_deleted: 1 };

  const done = await cloudWrite(async () => {
    const { error } = await supabase.from('categories').update({ is_deleted: 1 }).eq('id', id);
    return { data: true, error };
  });
  await tablePut('categories', [asRow(next)]);
  if (!done) await enqueue({ op: 'upsert', table: 'categories', row_id: id, payload: { ...next } });
  scheduleSync();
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
  const list = await tableGet<Product>('products');
  let res = list.filter((p) => !p.is_deleted);
  if (filter?.categoryId) res = res.filter((p) => p.category_id === filter.categoryId);
  res = res.filter((p) => matchProductStatus(p, filter?.status));
  if (filter?.searchQuery && filter.searchQuery.trim()) {
    const q = filter.searchQuery.trim().toLowerCase();
    res = res.filter((p) => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q));
  }
  return res.sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 500);
}

export async function getProductById(id: string): Promise<Product | null> {
  const list = await tableGet<Product>('products');
  return list.find((p) => p.id === id) ?? null;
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
  const products = await tableGet<Product>('products');
  if (products.some((p) => !p.is_deleted && p.code === code)) throw new Error('商品编码已存在');
  const id = genId();

  const row: Product = {
    id, name, code,
    category_id: data.category_id ?? null,
    category_name: data.category_name ?? null,
    stock: data.stock,
    warning_threshold: data.warning_threshold,
    unit: data.unit ?? '件',
    image_url: data.image_url ?? null,
    unit_price: data.unit_price ?? null,
    is_deleted: 0, deleted_at: null, version: 1,
    created_at: nowIso(), updated_at: nowIso(),
  };

  const cloudRow = await cloudWrite(() =>
    supabase.from('products').insert({
      id, name, code,
      category_id: row.category_id, category_name: row.category_name,
      stock: row.stock, warning_threshold: row.warning_threshold,
      unit: row.unit, image_url: row.image_url, unit_price: row.unit_price,
    }).select().single()
  );
  await tablePut('products', [asRow((cloudRow as unknown as Product) ?? row)]);
  if (!cloudRow) {
    await enqueue({ op: 'upsert', table: 'products', row_id: id, payload: { ...row } });
  }
  scheduleSync();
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
  const products = await tableGet<Product>('products');
  const p = products.find((x) => x.id === id);
  if (!p) return;
  if (data.code) {
    const code = data.code.trim();
    if (products.some((x) => !x.is_deleted && x.code === code && x.id !== id)) {
      throw new Error('商品编码已存在');
    }
  }
  const next: Product = {
    ...p,
    name: data.name !== undefined ? data.name.trim() : p.name,
    code: data.code !== undefined ? data.code.trim() : p.code,
    category_id: data.category_id !== undefined ? data.category_id : p.category_id,
    category_name: data.category_name !== undefined ? data.category_name : p.category_name,
    warning_threshold: data.warning_threshold !== undefined ? data.warning_threshold : p.warning_threshold,
    unit: data.unit !== undefined ? data.unit : p.unit,
    image_url: data.image_url !== undefined ? data.image_url : p.image_url,
    unit_price: data.unit_price !== undefined ? data.unit_price : p.unit_price,
    version: p.version + 1,
    updated_at: nowIso(),
  };

  const patch: Record<string, unknown> = { version: next.version, updated_at: next.updated_at };
  if (data.name !== undefined) patch.name = next.name;
  if (data.code !== undefined) patch.code = next.code;
  if (data.category_id !== undefined) patch.category_id = next.category_id;
  if (data.category_name !== undefined) patch.category_name = next.category_name;
  if (data.warning_threshold !== undefined) patch.warning_threshold = next.warning_threshold;
  if (data.unit !== undefined) patch.unit = next.unit;
  if (data.image_url !== undefined) patch.image_url = next.image_url;
  if (data.unit_price !== undefined) patch.unit_price = next.unit_price;

  const done = await cloudWrite(async () => {
    const { error } = await supabase.from('products').update(patch).eq('id', id);
    return { data: true, error };
  });
  await tablePut('products', [asRow(next)]);
  if (!done) await enqueue({ op: 'upsert', table: 'products', row_id: id, payload: { ...next } });
  scheduleSync();
}

export async function softDeleteProduct(id: string): Promise<void> {
  const products = await tableGet<Product>('products');
  const p = products.find((x) => x.id === id);
  if (!p) return;
  const next: Product = { ...p, is_deleted: 1, deleted_at: nowIso(), version: p.version + 1, updated_at: nowIso() };

  const done = await cloudWrite(async () => {
    const { error } = await supabase.from('products')
      .update({ is_deleted: 1, deleted_at: next.deleted_at, version: next.version, updated_at: next.updated_at })
      .eq('id', id);
    return { data: true, error };
  });
  await tablePut('products', [asRow(next)]);
  if (!done) await enqueue({ op: 'upsert', table: 'products', row_id: id, payload: { ...next } });
  scheduleSync();
}

export async function restoreProduct(id: string): Promise<void> {
  const products = await tableGet<Product>('products');
  const p = products.find((x) => x.id === id);
  if (!p) return;
  const next: Product = { ...p, is_deleted: 0, deleted_at: null, version: p.version + 1, updated_at: nowIso() };

  const done = await cloudWrite(async () => {
    const { error } = await supabase.from('products')
      .update({ is_deleted: 0, deleted_at: null, version: next.version, updated_at: next.updated_at })
      .eq('id', id);
    return { data: true, error };
  });
  await tablePut('products', [asRow(next)]);
  if (!done) await enqueue({ op: 'upsert', table: 'products', row_id: id, payload: { ...next } });
  scheduleSync();
}

export async function getDeletedProducts(): Promise<Product[]> {
  const list = await tableGet<Product>('products');
  return list
    .filter((p) => p.is_deleted)
    .sort((a, b) => (b.deleted_at ?? '').localeCompare(a.deleted_at ?? ''));
}

// ---- 入库 ----
export async function performInbound(
  productId: string,
  quantity: number,
  operatorId: string,
  operatorName: string,
  note?: string,
  noteType?: string
): Promise<string> {
  if (quantity <= 0) throw new Error('入库数量必须大于0');
  const products = await tableGet<Product>('products');
  const p = products.find((x) => x.id === productId && !x.is_deleted);
  if (!p) throw new Error('商品不存在');

  const logId = genId();
  const before = p.stock;
  const after = before + quantity;

  // 联网：RPC 行锁 + 服务端校验；返回 null 表示网络失败需降级
  const rpcResult = await cloudWrite(() =>
    supabase.rpc('perform_inbound', {
      p_product_id: productId,
      p_qty: quantity,
      p_operator_id: operatorId,
      p_operator_name: operatorName,
      p_note: note ?? null,
      p_note_type: noteType ?? null,
      p_request_id: logId,
      p_log_id: logId,
    })
  );

  const newStock = rpcResult ? (rpcResult as { new_stock?: number }).new_stock ?? after : after;
  const next: Product = { ...p, stock: newStock, version: p.version + 1, updated_at: nowIso() };
  const log: StockLog = {
    id: logId, product_id: productId, product_name: p.name, type: 'inbound',
    quantity_before: before, quantity_after: newStock, quantity_change: quantity,
    operator_id: operatorId, operator_name: operatorName,
    note: note ?? null, note_type: noteType ?? null,
    source: 'manual', revoked: 0, created_at: nowIso(),
  };
  await tablePut('products', [asRow(next)]);
  await tablePut('stock_logs', [asRow(log)]);
  if (!rpcResult) {
    await enqueue({
      op: 'rpc_inbound',
      payload: {
        product_id: productId, product_name: p.name, qty: quantity,
        operator_id: operatorId, operator_name: operatorName,
        note: note ?? null, note_type: noteType ?? null, log_id: logId,
      },
    });
  }
  // 入库后库存超过预警值：自动移除对应的待采购建议（避免重复采购）
  if (p.warning_threshold > 0 && newStock > p.warning_threshold) {
    const plist = await tableGet<PurchaseItem>('purchase_list');
    for (const it of plist) {
      if (it.product_id === productId && it.status === 'pending') {
        await deletePurchaseItem(it.id);
      }
    }
  }
  // 联网成功也拉取一次校准（并发基线可能不同）；断网则由引擎联网后冲刷
  scheduleSync(rpcResult ? 800 : 300);
  return logId;
}

// ---- 出库 ----
export async function performOutbound(
  productId: string,
  quantity: number,
  operatorId: string,
  operatorName: string,
  note?: string,
  noteType?: string
): Promise<string> {
  if (quantity <= 0) throw new Error('出库数量必须大于0');
  const products = await tableGet<Product>('products');
  const p = products.find((x) => x.id === productId && !x.is_deleted);
  if (!p) throw new Error('商品不存在');
  if (p.stock < quantity) throw new Error(`库存不足，当前可用库存仅剩 ${p.stock} 件`);

  const logId = genId();
  const before = p.stock;
  const after = before - quantity;

  const rpcResult = await cloudWrite(() =>
    supabase.rpc('perform_outbound', {
      p_product_id: productId,
      p_qty: quantity,
      p_operator_id: operatorId,
      p_operator_name: operatorName,
      p_note: note ?? null,
      p_note_type: noteType ?? null,
      p_request_id: logId,
      p_log_id: logId,
    })
  );

  const newStock = rpcResult ? (rpcResult as { new_stock?: number }).new_stock ?? after : after;
  const next: Product = { ...p, stock: newStock, version: p.version + 1, updated_at: nowIso() };
  const log: StockLog = {
    id: logId, product_id: productId, product_name: p.name, type: 'outbound',
    quantity_before: before, quantity_after: newStock, quantity_change: -quantity,
    operator_id: operatorId, operator_name: operatorName,
    note: note ?? null, note_type: noteType ?? null,
    source: 'manual', revoked: 0, created_at: nowIso(),
  };
  await tablePut('products', [asRow(next)]);
  await tablePut('stock_logs', [asRow(log)]);
  if (!rpcResult) {
    await enqueue({
      op: 'rpc_outbound',
      payload: {
        product_id: productId, product_name: p.name, qty: quantity,
        operator_id: operatorId, operator_name: operatorName,
        note: note ?? null, note_type: noteType ?? null, log_id: logId,
      },
    });
  }
  scheduleSync(rpcResult ? 800 : 300);
  return logId;
}

// ---- 操作撤回：回滚单条入/出库并恢复库存 ----
export async function undoStockLog(logId: string): Promise<void> {
  const logs = await tableGet<StockLog>('stock_logs');
  const log = logs.find((l) => l.id === logId);
  if (!log) throw new Error('日志不存在');
  if (log.revoked) throw new Error('该操作已撤回');
  const products = await tableGet<Product>('products');
  const p = products.find((x) => x.id === log.product_id);
  const ts = nowIso();
  const noteText = `[撤回] ${log.product_name} ${log.type === 'inbound' ? '入库' : '出库'} ${Math.abs(log.quantity_change)}`;

  // 联网：云端调整库存 + 标记撤回
  let online = false;
  try {
    online = (await cloudWrite(async () => {
      const r1 = await supabase.rpc('perform_adjust', {
        p_product_id: log.product_id,
        p_target_stock: log.quantity_before,
        p_operator_id: log.operator_id,
        p_operator_name: log.operator_name,
        p_note: noteText,
        p_log_id: null,
      });
      if (r1.error) return { data: null, error: r1.error };
      const r2 = await supabase.from('stock_logs').update({ revoked: 1 }).eq('id', logId);
      return { data: null, error: r2.error };
    })) !== null;
  } catch (e) {
    throw e instanceof Error ? e : new Error(String(e));
  }

  if (p) {
    await tablePut('products', [asRow({ ...p, stock: log.quantity_before, version: p.version + 1, updated_at: ts })]);
  }
  await tablePut('stock_logs', [asRow({ ...log, revoked: 1 })]);
  if (!online) {
    await enqueue({
      op: 'rpc_adjust',
      payload: {
        product_id: log.product_id, product_name: log.product_name,
        target_stock: log.quantity_before,
        operator_id: log.operator_id, operator_name: log.operator_name,
        note: noteText, log_id: null,
      },
    });
    await enqueue({ op: 'upsert', table: 'stock_logs', row_id: logId, payload: { ...log, revoked: 1 } });
  }
  scheduleSync(online ? 800 : 300);
}

// ---- 盘点确认撤回：回滚整次盘点，会话恢复进行中 ----
export async function undoInventoryConfirm(sessionId: string, logIds: string[]): Promise<void> {
  if (!logIds.length) return;
  const [logs, products, sessions] = await Promise.all([
    tableGet<StockLog>('stock_logs'),
    tableGet<Product>('products'),
    tableGet<InventorySession>('inventory_sessions'),
  ]);
  const session = sessions.find((s) => s.id === sessionId);
  const ts = nowIso();
  const targets = logs.filter((l) => logIds.includes(l.id) && !l.revoked);
  const productMap = new Map(products.map((p) => [p.id, p]));

  let online = false;
  online = (await cloudWrite(async () => {
    for (const log of targets) {
      const r = await supabase.rpc('perform_adjust', {
        p_product_id: log.product_id,
        p_target_stock: log.quantity_before,
        p_operator_id: log.operator_id,
        p_operator_name: log.operator_name,
        p_note: `[撤回] 盘点调整 ${log.product_name}`,
        p_log_id: null,
      });
      if (r.error) return { data: null, error: r.error };
    }
    const r1 = await supabase.from('stock_logs').update({ revoked: 1 }).in('id', logIds);
    if (r1.error) return { data: null, error: r1.error };
    const r2 = await supabase.from('inventory_sessions')
      .update({ status: 'active', completed_at: null }).eq('id', sessionId);
    return { data: null, error: r2.error };
  })) !== null;

  for (const log of targets) {
    const p = productMap.get(log.product_id);
    if (p) {
      await tablePut('products', [asRow({ ...p, stock: log.quantity_before, version: p.version + 1, updated_at: ts })]);
    }
    await tablePut('stock_logs', [asRow({ ...log, revoked: 1 })]);
    if (!online) {
      await enqueue({
        op: 'rpc_adjust',
        payload: {
          product_id: log.product_id, product_name: log.product_name,
          target_stock: log.quantity_before,
          operator_id: log.operator_id, operator_name: log.operator_name,
          note: `[撤回] 盘点调整 ${log.product_name}`, log_id: null,
        },
      });
      await enqueue({ op: 'upsert', table: 'stock_logs', row_id: log.id, payload: { ...log, revoked: 1 } });
    }
  }
  if (session) {
    const next: InventorySession = { ...session, status: 'active', completed_at: null };
    await tablePut('inventory_sessions', [asRow(next)]);
    if (!online) {
      await enqueue({ op: 'upsert', table: 'inventory_sessions', row_id: session.id, payload: { ...next } });
    }
  }
  scheduleSync(online ? 800 : 300);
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
  const logs = await tableGet<StockLog>('stock_logs');
  let res = logs;
  if (filter?.types && filter.types.length > 0) res = res.filter((l) => filter.types!.includes(l.type));
  if (filter?.startDate) res = res.filter((l) => l.created_at.slice(0, 10) >= filter.startDate!);
  if (filter?.endDate) res = res.filter((l) => l.created_at.slice(0, 10) <= filter.endDate!);
  res = [...res].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const limit = filter?.limit ?? 50;
  const offset = filter?.offset ?? 0;
  return res.slice(offset, offset + limit);
}

// ---- 仪表盘统计 ----
export async function getDashboardStats(): Promise<DashboardStats> {
  const [products, logs] = await Promise.all([
    tableGet<Product>('products'),
    tableGet<StockLog>('stock_logs'),
  ]);
  const active = products.filter((p) => !p.is_deleted);
  const sevenDaysAgo = new Date(Date.now() - 86400000 * 7).toISOString();
  const recentLogs = logs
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

// ---- 盘点 ----
export async function getActiveInventorySession(): Promise<InventorySession | null> {
  const sessions = await tableGet<InventorySession>('inventory_sessions');
  return sessions
    .filter((s) => s.status === 'active')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
}

export async function createInventorySession(data: {
  scope_type: 'all' | 'category';
  category_id?: string | null;
  category_name?: string | null;
  created_by: string;
  created_by_name: string;
}): Promise<string> {
  const products = await tableGet<Product>('products');
  let scoped = products.filter((p) => !p.is_deleted);
  if (data.scope_type === 'category' && data.category_id) {
    scoped = scoped.filter((p) => p.category_id === data.category_id);
  }
  scoped = [...scoped].sort((a, b) => a.name.localeCompare(b.name));

  const id = genId();
  const ts = nowIso();
  const session: InventorySession = {
    id, scope_type: data.scope_type,
    category_id: data.category_id ?? null,
    category_name: data.category_name ?? null,
    status: 'active', created_at: ts, completed_at: null,
    created_by: data.created_by, created_by_name: data.created_by_name,
  };
  const items: InventoryItem[] = scoped.map((p) => ({
    id: genId(), session_id: id, product_id: p.id, product_name: p.name,
    product_code: p.code, book_stock: p.stock, actual_stock: null, difference: null,
    reason: null, note: null, status: 'pending', updated_at: ts,
  }));

  const done = await cloudWrite(async () => {
    const r1 = await supabase.from('inventory_sessions').insert(session);
    if (r1.error) return { data: null, error: r1.error };
    for (let i = 0; i < items.length; i += 200) {
      const r2 = await supabase.from('inventory_items').insert(items.slice(i, i + 200));
      if (r2.error) return { data: null, error: r2.error };
    }
    return { data: true, error: null };
  });

  await tablePut('inventory_sessions', [asRow(session)]);
  if (items.length) await tablePut('inventory_items', items.map(asRow));
  if (!done) {
    await enqueue({ op: 'upsert', table: 'inventory_sessions', row_id: id, payload: { ...session } });
    if (items.length) {
      await enqueue({
        op: 'upsert_batch', table: 'inventory_items',
        payload: { rows: items.map((i) => ({ ...i })) },
      });
    }
  }
  scheduleSync();
  return id;
}

export async function getInventorySession(id: string): Promise<InventorySession | null> {
  const sessions = await tableGet<InventorySession>('inventory_sessions');
  return sessions.find((s) => s.id === id) ?? null;
}

export async function getInventoryItems(sessionId: string): Promise<InventoryItem[]> {
  const items = await tableGet<InventoryItem>('inventory_items');
  return items
    .filter((i) => i.session_id === sessionId)
    .sort((a, b) => a.product_name.localeCompare(b.product_name));
}

export async function updateInventoryItem(
  itemId: string,
  actualStock: number,
  reason?: string,
  note?: string
): Promise<void> {
  const items = await tableGet<InventoryItem>('inventory_items');
  const item = items.find((i) => i.id === itemId);
  if (!item) return;
  const next: InventoryItem = {
    ...item,
    actual_stock: actualStock,
    difference: actualStock - item.book_stock,
    reason: reason ?? null,
    note: note ?? null,
    status: 'completed',
    updated_at: nowIso(),
  };
  const done = await cloudWrite(async () => {
    const { error } = await supabase.from('inventory_items').update({
      actual_stock: next.actual_stock,
      difference: next.difference,
      reason: next.reason,
      note: next.note,
      status: 'completed',
      updated_at: next.updated_at,
    }).eq('id', itemId);
    return { data: true, error };
  });
  await tablePut('inventory_items', [asRow(next)]);
  if (!done) await enqueue({ op: 'upsert', table: 'inventory_items', row_id: itemId, payload: { ...next } });
}

export async function confirmInventorySession(
  sessionId: string,
  operatorId: string,
  operatorName: string
): Promise<string[]> {
  const [items, products, sessions] = await Promise.all([
    tableGet<InventoryItem>('inventory_items'),
    tableGet<Product>('products'),
    tableGet<InventorySession>('inventory_sessions'),
  ]);
  const session = sessions.find((s) => s.id === sessionId);
  const targets = items.filter((i) => i.session_id === sessionId && i.actual_stock !== null);
  const ts = nowIso();
  const logIds: string[] = [];
  const productMap = new Map(products.map((p) => [p.id, p]));

  // 逐项生成调整（diff ≠ 0 时改库存），日志由 perform_adjust 写入云端
  const plans = targets.map((item) => {
    const diff = (item.actual_stock ?? 0) - item.book_stock;
    const noteText = item.reason
      ? `[盘点] ${item.reason}${item.note ? '：' + item.note : ''}`
      : '[盘点]';
    const logId = genId();
    logIds.push(logId);
    return { item, diff, noteText, logId };
  });

  let online = false;
  online = (await cloudWrite(async () => {
    for (const { item, diff, noteText, logId } of plans) {
      if (diff !== 0) {
        const r = await supabase.rpc('perform_adjust', {
          p_product_id: item.product_id,
          p_target_stock: item.actual_stock,
          p_operator_id: operatorId,
          p_operator_name: operatorName,
          p_note: noteText,
          p_log_id: logId,
          p_log_type: 'inventory',
        });
        if (r.error) return { data: null, error: r.error };
      } else {
        const r = await supabase.from('stock_logs').insert({
          id: logId, product_id: item.product_id, product_name: item.product_name,
          type: 'inventory', quantity_before: item.book_stock, quantity_after: item.actual_stock,
          quantity_change: 0, operator_id: operatorId, operator_name: operatorName,
          note: noteText, source: 'rpc', revoked: 0, request_id: logId,
        });
        if (r.error) return { data: null, error: r.error };
      }
    }
    const r2 = await supabase.from('inventory_sessions')
      .update({ status: 'completed', completed_at: ts }).eq('id', sessionId);
    return { data: null, error: r2.error };
  })) !== null;

  // 本地应用
  const newLogs: Record<string, unknown>[] = [];
  for (const { item, diff, noteText, logId } of plans) {
    const p = productMap.get(item.product_id);
    if (diff !== 0 && p) {
      await tablePut('products', [{
        ...p, stock: item.actual_stock as number, version: p.version + 1, updated_at: ts,
      }]);
    }
    newLogs.push({
      id: logId, product_id: item.product_id, product_name: item.product_name,
      type: 'inventory', quantity_before: item.book_stock, quantity_after: item.actual_stock,
      quantity_change: diff, operator_id: operatorId, operator_name: operatorName,
      note: noteText, note_type: null, source: 'inventory', revoked: 0,
      created_at: ts, request_id: logId,
    });
    if (!online) {
      if (diff !== 0) {
        await enqueue({
          op: 'rpc_adjust',
          payload: {
            product_id: item.product_id, product_name: item.product_name,
            target_stock: item.actual_stock,
            operator_id: operatorId, operator_name: operatorName,
            note: noteText, log_id: logId, log_type: 'inventory',
          },
        });
      } else {
        await enqueue({
          op: 'upsert', table: 'stock_logs', row_id: logId,
          payload: {
            id: logId, product_id: item.product_id, product_name: item.product_name,
            type: 'inventory', quantity_before: item.book_stock, quantity_after: item.actual_stock,
            quantity_change: 0, operator_id: operatorId, operator_name: operatorName,
            note: noteText, note_type: null, source: 'inventory', revoked: 0,
            created_at: ts, request_id: logId,
          },
        });
      }
    }
  }
  if (newLogs.length) await tablePut('stock_logs', newLogs.map(asRow));
  if (session) {
    const next: InventorySession = { ...session, status: 'completed', completed_at: ts };
    await tablePut('inventory_sessions', [asRow(next)]);
    if (!online) {
      await enqueue({ op: 'upsert', table: 'inventory_sessions', row_id: session.id, payload: { ...next } });
    }
  }
  scheduleSync(online ? 800 : 300);
  return logIds;
}

// ---- 同步队列（兼容旧接口）----
export async function getSyncQueueCount(): Promise<number> {
  return queueCount();
}

export async function addToSyncQueue(_item: {
  operation_type: string;
  entity_type: string;
  entity_id: string;
  payload: object;
}): Promise<void> {
  void _item; // 写操作已由各函数自动入队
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

/** 导出全量数据为 JSON 字符串（读本地缓存，离线可用） */
export async function exportAllData(): Promise<string> {
  const [categories, products, stock_logs, purchase_list] = await Promise.all([
    tableGet('categories'),
    tableGet('products'),
    tableGet('stock_logs'),
    tableGet('purchase_list'),
  ]);
  const backup: BackupData = {
    version: 1,
    app: '仓管助手',
    exported_at: nowIso(),
    data: {
      categories: (categories.slice(0, 5000) as unknown[]) ?? [],
      products: (products.slice(0, 5000) as unknown[]) ?? [],
      stock_logs: (stock_logs.slice(0, 5000) as unknown[]) ?? [],
      purchase_list: (purchase_list as unknown[]) ?? [],
    },
  };
  return JSON.stringify(backup, null, 2);
}

/** 从备份恢复：写入云端并刷新本地（需要联网 + 管理员权限） */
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
  if (!(await isOnlineNow())) throw new Error('恢复备份需要网络连接，请联网后重试');
  if ((await queueCount()) > 0) throw new Error('存在待同步的离线操作，请等待同步完成后再恢复备份');

  const { categories = [], products = [], stock_logs = [] } = backup.data as {
    categories: Record<string, unknown>[];
    products: Record<string, unknown>[];
    stock_logs: Record<string, unknown>[];
  };

  // 清空云端（需管理员权限）
  const tables: TableName[] = ['inventory_items', 'inventory_sessions', 'stock_logs', 'products', 'categories', 'purchase_list'];
  for (const t of tables) {
    const { error } = await supabase.from(t).delete().neq('id', '');
    if (error) throw new Error(`清空云端数据失败（需要管理员权限）：${translateError(error.message)}`);
  }

  const insertAll = async (table: TableName, rows: Record<string, unknown>[]) => {
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await supabase.from(table).insert(rows.slice(i, i + 200));
      if (error) throw new Error(`恢复 ${table} 失败：${translateError(error.message)}`);
    }
  };

  await insertAll('categories', categories.map((c) => ({
    id: String(c.id), name: String(c.name),
    created_at: String(c.created_at ?? nowIso()),
    is_deleted: Number(c.is_deleted ?? 0),
  })));
  await insertAll('products', products.map((p) => ({
    id: String(p.id), name: String(p.name), code: String(p.code),
    category_id: p.category_id ? String(p.category_id) : null,
    category_name: p.category_name ? String(p.category_name) : null,
    stock: Number(p.stock ?? 0), warning_threshold: Number(p.warning_threshold ?? 0),
    unit: String(p.unit ?? '件'),
    image_url: p.image_url ? String(p.image_url) : null,
    unit_price: p.unit_price != null ? Number(p.unit_price) : null,
    is_deleted: Number(p.is_deleted ?? 0),
    deleted_at: p.deleted_at ? String(p.deleted_at) : null,
    version: Number(p.version ?? 1),
    created_at: String(p.created_at ?? nowIso()),
    updated_at: String(p.updated_at ?? nowIso()),
  })));
  await insertAll('stock_logs', stock_logs.map((l) => ({
    id: String(l.id), product_id: String(l.product_id), product_name: String(l.product_name),
    type: String(l.type),
    quantity_before: Number(l.quantity_before), quantity_after: Number(l.quantity_after),
    quantity_change: Number(l.quantity_change),
    operator_id: l.operator_id ? String(l.operator_id) : null,
    operator_name: l.operator_name ? String(l.operator_name) : null,
    note: l.note ? String(l.note) : null,
    note_type: l.note_type ? String(l.note_type) : null,
    source: String(l.source ?? 'manual'),
    revoked: Number(l.revoked ?? 0),
    created_at: String(l.created_at ?? nowIso()),
  })));
  const purchaseList = (backup.data.purchase_list ?? []) as Record<string, unknown>[];
  await insertAll('purchase_list', purchaseList.map((item) => ({
    id: String(item.id), product_id: String(item.product_id),
    product_name: String(item.product_name),
    product_code: item.product_code ? String(item.product_code) : null,
    unit: item.unit ? String(item.unit) : null,
    suggest_qty: Number(item.suggest_qty ?? 0), stock: Number(item.stock ?? 0),
    warning_threshold: Number(item.warning_threshold ?? 0),
    status: String(item.status ?? 'pending'),
    created_at: String(item.created_at ?? nowIso()),
  })));

  // 拉取刷新本地缓存（恢复写入的行时间戳是旧的，必须强制全量）
  await pull(true);
  return { categories: categories.length, products: products.length, logs: stock_logs.length };
}

// ---- 待采购清单（补货建议模块）----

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
  const list = await tableGet<PurchaseItem>('purchase_list');
  return list.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
    return b.created_at.localeCompare(a.created_at);
  });
}

/** 批量加入待采购清单（同商品覆盖建议数量，不重复插入） */
export async function addPurchaseItems(items: Omit<PurchaseItem, 'id' | 'created_at' | 'status'>[]): Promise<number> {
  if (!items.length) return 0;
  const list = await tableGet<PurchaseItem>('purchase_list');
  let added = 0;
  for (const it of items) {
    const exist = list.find((x) => x.product_id === it.product_id && x.status === 'pending');
    if (exist) {
      const next: PurchaseItem = {
        ...exist,
        suggest_qty: it.suggest_qty, stock: it.stock, warning_threshold: it.warning_threshold,
      };
      const done = await cloudWrite(async () => {
        const { error } = await supabase.from('purchase_list')
          .update({ suggest_qty: next.suggest_qty, stock: next.stock, warning_threshold: next.warning_threshold })
          .eq('id', exist.id);
        return { data: true, error };
      });
      await tablePut('purchase_list', [asRow(next)]);
      if (!done) await enqueue({ op: 'upsert', table: 'purchase_list', row_id: exist.id, payload: { ...next } });
    } else {
      const row: PurchaseItem = {
        id: genId(), status: 'pending', created_at: nowIso(),
        product_code: it.product_code, unit: it.unit,
        product_id: it.product_id, product_name: it.product_name,
        suggest_qty: it.suggest_qty, stock: it.stock, warning_threshold: it.warning_threshold,
      };
      const done = await cloudWrite(async () => {
        const { error } = await supabase.from('purchase_list').insert({
          id: row.id, product_id: row.product_id, product_name: row.product_name,
          product_code: row.product_code, unit: row.unit,
          suggest_qty: row.suggest_qty, stock: row.stock, warning_threshold: row.warning_threshold,
        });
        return { data: true, error };
      });
      await tablePut('purchase_list', [asRow(row)]);
      if (!done) await enqueue({ op: 'upsert', table: 'purchase_list', row_id: row.id, payload: { ...row } });
      added += 1;
    }
  }
  scheduleSync();
  return added;
}

/** 更新待采购数量 */
export async function updatePurchaseQty(id: string, qty: number): Promise<void> {
  if (qty < 0) throw new Error('数量不能为负');
  const list = await tableGet<PurchaseItem>('purchase_list');
  const item = list.find((x) => x.id === id);
  if (!item) return;
  const next: PurchaseItem = { ...item, suggest_qty: qty };
  const done = await cloudWrite(async () => {
    const { error } = await supabase.from('purchase_list').update({ suggest_qty: qty }).eq('id', id);
    return { data: true, error };
  });
  await tablePut('purchase_list', [asRow(next)]);
  if (!done) await enqueue({ op: 'upsert', table: 'purchase_list', row_id: id, payload: { ...next } });
}

/** 删除待采购条目 */
export async function deletePurchaseItem(id: string): Promise<void> {
  const done = await cloudWrite(async () => {
    const { error } = await supabase.from('purchase_list').delete().eq('id', id);
    return { data: true, error };
  });
  await tableDelete('purchase_list', [id]);
  if (!done) await enqueue({ op: 'delete', table: 'purchase_list', row_id: id, payload: {} });
  scheduleSync();
}

/** 标记已完成采购（移出清单） */
export async function markPurchaseDone(id: string): Promise<void> {
  const list = await tableGet<PurchaseItem>('purchase_list');
  const item = list.find((x) => x.id === id);
  if (!item) return;
  const next: PurchaseItem = { ...item, status: 'done' };
  const done = await cloudWrite(async () => {
    const { error } = await supabase.from('purchase_list').update({ status: 'done' }).eq('id', id);
    return { data: true, error };
  });
  await tablePut('purchase_list', [asRow(next)]);
  if (!done) await enqueue({ op: 'upsert', table: 'purchase_list', row_id: id, payload: { ...next } });
}

/** 标记已下单（待采购 → 在途，状态值 ordered 需先应用 00010 迁移） */
export async function markPurchaseOrdered(id: string): Promise<void> {
  const list = await tableGet<PurchaseItem>('purchase_list');
  const item = list.find((x) => x.id === id);
  if (!item) return;
  const next: PurchaseItem = { ...item, status: 'ordered' };
  const done = await cloudWrite(async () => {
    const { error } = await supabase.from('purchase_list').update({ status: 'ordered' }).eq('id', id);
    return { data: true, error };
  });
  await tablePut('purchase_list', [asRow(next)]);
  if (!done) await enqueue({ op: 'upsert', table: 'purchase_list', row_id: id, payload: { ...next } });
}

/** 完成采购并入库 / 到货入库：按清单数量入库后从清单移除（离线时两者分别入队，重放顺序一致） */
export async function purchaseInbound(
  id: string,
  operatorId: string,
  operatorName: string,
  note: string
): Promise<void> {
  const list = await tableGet<PurchaseItem>('purchase_list');
  const item = list.find((x) => x.id === id);
  if (!item) return;
  await performInbound(item.product_id, item.suggest_qty, operatorId, operatorName, note, '采购入库');
  await deletePurchaseItem(id);
}

/** 清空已完成条目 */
export async function clearDonePurchases(): Promise<void> {
  const done = await cloudWrite(async () => {
    const { error } = await supabase.from('purchase_list').delete().eq('status', 'done');
    return { data: true, error };
  });
  const list = await tableGet<PurchaseItem>('purchase_list');
  const doneIds = list.filter((x) => x.status === 'done').map((x) => x.id);
  await tableDelete('purchase_list', doneIds);
  if (!done) await enqueue({ op: 'purge', table: 'purchase_list', payload: { match: { status: 'done' } } });
  scheduleSync();
}

// ---- 批量导入增强：CSV 解析 + 智能列映射 + 预校验 ----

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
