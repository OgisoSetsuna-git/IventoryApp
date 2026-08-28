/**
 * 同步引擎（在线优先 + 离线兜底）
 * - 联网时：database.ts 直接写云端，随后 scheduleSync 拉取校准本地缓存
 * - 断网时：本地写入 + 操作入队，网络恢复后由本引擎自动冲刷队列
 * - 触发时机：网络恢复 / App 回前台 / 登录成功 / 每次写操作后（防抖）
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '@/client/supabase';
import { translateError } from './errors';
import type { QueueOp, TableName as TN } from './local';
import { dequeue, getQueue, queueCount, replaceAll, SYNC_WATERMARK_KEYS, tablePut } from './local';

export interface SyncState {
  online: boolean;
  syncing: boolean;
  pending: number;
  lastSyncAt: string | null;
  lastError: string | null;
}

let state: SyncState = {
  online: true,
  syncing: false,
  pending: 0,
  lastSyncAt: null,
  lastError: null,
};

const listeners = new Set<() => void>();
const completeCallbacks = new Set<() => void>();

function setState(patch: Partial<SyncState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function getSyncState(): SyncState {
  return state;
}

/** 订阅同步状态变化（返回取消函数） */
export function subscribeSync(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/** 订阅一次同步完成（本地缓存已被云端数据刷新，UI 可重新读取） */
export function onSyncComplete(cb: () => void): () => void {
  completeCallbacks.add(cb);
  return () => { completeCallbacks.delete(cb); };
}

export function useSyncStatus(): SyncState {
  const [, force] = useState(0);
  useEffect(() => subscribeSync(() => force((n) => n + 1)), []);
  return state;
}

/** 当前是否联网（查询失败时乐观返回 true，让请求自行尝试） */
export async function isOnlineNow(): Promise<boolean> {
  try {
    const n = await NetInfo.fetch();
    return !!(n.isConnected && n.isInternetReachable !== false);
  } catch {
    return true;
  }
}

// ---- 防抖调度 ----
let timer: ReturnType<typeof setTimeout> | null = null;

/** 防抖触发一次同步（写操作后调用，避免频繁拉取） */
export function scheduleSync(delay = 500): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncNow();
  }, delay);
}

// ---- 引擎初始化（ctx 挂载时调用一次）----
let engineStarted = false;

export function initSyncEngine(): void {
  if (engineStarted) return;
  engineStarted = true;

  // 网络监听：恢复联网立即同步
  NetInfo.addEventListener((n) => {
    const online = !!(n.isConnected && n.isInternetReachable !== false);
    if (online !== state.online) setState({ online });
    if (online) scheduleSync(300);
  });

  // App 回前台：同步一次（其它设备可能有新数据）
  AppState.addEventListener('change', (s) => {
    if (s === 'active') scheduleSync(200);
  });

  void refreshPending();
}

async function refreshPending(): Promise<void> {
  setState({ pending: await queueCount() });
}

// ---- 同步周期 ----
type FlushResult = 'ok' | 'business' | 'conflict' | 'network';

export async function syncNow(): Promise<{ flushed: number; pulled: boolean; error?: string }> {
  if (state.syncing) return { flushed: 0, pulled: false, error: 'busy' };

  const online = await isOnlineNow();
  if (!online) {
    setState({ online: false });
    return { flushed: 0, pulled: false, error: 'offline' };
  }
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { flushed: 0, pulled: false };

  setState({ syncing: true, online: true });
  let flushed = 0;
  let lastError: string | null = null;

  try {
    // ---- 1. 按入队顺序冲刷队列 ----
    const ops = await getQueue();
    for (const op of ops) {
      const r = await flushOp(op);
      if (r === 'ok') {
        await dequeue(op.id);
        flushed++;
      } else if (r === 'network') {
        // 网络中断：停止本轮，恢复联网后由监听器重试
        setState({ online: false });
        lastError = '网络中断，队列将在联网后自动重试';
        break;
      } else if (r === 'conflict') {
        // 云端已有更新（商品被其它设备改过）：本地旧数据作废，出队丢弃，
        // 随后的 pull() 会以云端数据校准本地缓存
        await dequeue(op.id);
        lastError = `「${describeOp(op)}」云端已有更新，本地修改已放弃（以云端为准）`;
      } else {
        // 业务失败（如商品已被远端删除/库存不足）：云端为准，出队丢弃。
        // 若保留在队列中会每次同步无限重试，且与拉取后的本地缓存不一致
        await dequeue(op.id);
        lastError = `同步失败已跳过：${describeOp(op)}（以云端数据为准）`;
      }
    }

    // ---- 2. 全量拉取刷新本地缓存 ----
    await pull();
    setState({
      lastSyncAt: new Date().toISOString(),
      lastError,
      pending: await queueCount(),
    });
    completeCallbacks.forEach((cb) => cb());
    return { flushed, pulled: true, error: lastError ?? undefined };
  } catch (e) {
    setState({ lastError: translateError(e instanceof Error ? e.message : String(e)) });
    return { flushed, pulled: false, error: String(e) };
  } finally {
    setState({ syncing: false, pending: await queueCount() });
  }
}

function describeOp(op: QueueOp): string {
  switch (op.op) {
    case 'rpc_inbound': return `入库 ${op.payload.product_name ?? ''}`;
    case 'rpc_outbound': return `出库 ${op.payload.product_name ?? ''}`;
    case 'rpc_adjust': return `库存调整 ${op.payload.product_name ?? ''}`;
    case 'purge': return `清理 ${op.table}`;
    default: return `${op.table ?? ''} ${op.row_id ?? ''}`.trim();
  }
}

/** 判断 Supabase 错误是否为网络错误（可降级离线）而非业务错误 */
export function isNetworkError(e: { message?: string } | null | undefined): boolean {
  if (!e?.message) return false;
  return /fetch|network|timed?\s*out|timeout|abort|connection/i.test(e.message);
}

/** 单条操作冲刷到云端 */
async function flushOp(op: QueueOp): Promise<FlushResult> {
  try {
    switch (op.op) {
      case 'upsert': {
        // 商品可能被多台设备编辑：先按"云端 updated_at 不新于本地"条件更新。
        // 命中 0 行说明云端已有更新（或行不存在），需区分"冲突丢弃"与"插入"，
        // 避免离线旧数据静默覆盖云端新数据。
        if (op.table === 'products') {
          const payload = op.payload as Record<string, unknown>;
          const { data: updated, error } = await supabase
            .from('products')
            .update(payload)
            .eq('id', op.row_id)
            .lte('updated_at', payload.updated_at as string)
            .select('id');
          if (error) return isNetworkError(error) ? 'network' : 'business';
          if (updated && updated.length > 0) return 'ok';
          const { data: exists, error: e2 } = await supabase
            .from('products').select('id').eq('id', op.row_id).maybeSingle();
          if (e2) return isNetworkError(e2) ? 'network' : 'business';
          if (exists) return 'conflict';
          const { error: e3 } = await supabase.from('products').insert(payload);
          return e3 ? (isNetworkError(e3) ? 'network' : 'business') : 'ok';
        }
        const { error } = await supabase.from(op.table!).upsert(op.payload, { onConflict: 'id' });
        return error ? (isNetworkError(error) ? 'network' : 'business') : 'ok';
      }
      case 'upsert_batch': {
        const rows = (op.payload.rows ?? []) as Record<string, unknown>[];
        if (!rows.length) return 'ok';
        for (let i = 0; i < rows.length; i += 200) {
          const { error } = await supabase.from(op.table!).upsert(rows.slice(i, i + 200), { onConflict: 'id' });
          if (error) return isNetworkError(error) ? 'network' : 'business';
        }
        return 'ok';
      }
      case 'delete': {
        const { error } = await supabase.from(op.table!).delete().eq('id', op.row_id);
        return error ? (isNetworkError(error) ? 'network' : 'business') : 'ok';
      }
      case 'purge': {
        const match = op.payload.match as Record<string, unknown> | undefined;
        let q = supabase.from(op.table!).delete();
        if (match) {
          for (const [k, v] of Object.entries(match)) {
            if (v === null) q = q.is(k, null);
            else q = q.eq(k, String(v));
          }
        }
        const { error } = await q;
        return error ? (isNetworkError(error) ? 'network' : 'business') : 'ok';
      }
      case 'rpc_inbound': {
        const { error } = await supabase.rpc('perform_inbound', {
          p_product_id: op.payload.product_id,
          p_qty: op.payload.qty,
          p_operator_id: op.payload.operator_id,
          p_operator_name: op.payload.operator_name,
          p_note: op.payload.note ?? null,
          p_note_type: op.payload.note_type ?? null,
          p_log_id: op.payload.log_id,
          p_request_id: op.payload.log_id,
        });
        return error ? (isNetworkError(error) ? 'network' : 'business') : 'ok';
      }
      case 'rpc_outbound': {
        const { error } = await supabase.rpc('perform_outbound', {
          p_product_id: op.payload.product_id,
          p_qty: op.payload.qty,
          p_operator_id: op.payload.operator_id,
          p_operator_name: op.payload.operator_name,
          p_note: op.payload.note ?? null,
          p_note_type: op.payload.note_type ?? null,
          p_log_id: op.payload.log_id,
          p_request_id: op.payload.log_id,
        });
        return error ? (isNetworkError(error) ? 'network' : 'business') : 'ok';
      }
      case 'rpc_adjust': {
        const { error } = await supabase.rpc('perform_adjust', {
          p_product_id: op.payload.product_id,
          p_target_stock: op.payload.target_stock,
          p_operator_id: op.payload.operator_id,
          p_operator_name: op.payload.operator_name,
          p_note: op.payload.note ?? null,
          p_log_id: op.payload.log_id ?? null,
          p_log_type: op.payload.log_type ?? 'inventory',
        });
        return error ? (isNetworkError(error) ? 'network' : 'business') : 'ok';
      }
      default:
        return 'ok';
    }
  } catch (e) {
    return isNetworkError(e as Error) ? 'network' : 'business';
  }
}

// ---- 增量同步水位线 ----
// 日常启动/回前台只拉取增量（上次同步之后的新数据），避免每次全量下载 +
// 全量重写本地库导致的长时间卡顿；每日一次全量校准兜底增量覆盖不到的
// 变化（云端物理删除、分类改名、他端撤回日志等）。
// 键名与 local.ts 共享：退出登录时 resetLocal 会一并清除，强制下次全量。
const SYNC_LAST_KEY = SYNC_WATERMARK_KEYS[0];
const SYNC_LAST_FULL_KEY = SYNC_WATERMARK_KEYS[1];
/** 增量窗口向前重叠 5 分钟，容忍客户端时钟偏差（重复行 INSERT OR REPLACE 幂等） */
const OVERLAP_MS = 5 * 60 * 1000;
/** 全量校准间隔：24 小时 */
const FULL_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** 首次全量拉取盘点明细的上限，防止极端数据量拖死同步 */
const INVENTORY_ITEMS_LIMIT = 20000;

async function getStoredTs(key: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

async function setStoredTs(key: string, iso: string): Promise<void> {
  try {
    await AsyncStorage.setItem(key, iso);
  } catch {
    // 存储不可用时退化为每次都全量，不影响正确性
  }
}

/**
 * 从云端拉取数据刷新本地缓存：
 * - 首次启动 / 距上次全量 ≥ 24h / forceFull：全量拉取 + replaceAll 整体替换
 * - 其余：小表（categories/inventory_sessions/purchase_list）全量，
 *   大表（products/inventory_items/stock_logs）按时间窗口增量合并
 * 拉取失败不更新时间戳，下次同步自动重试，不会丢数据。
 */
export async function pull(forceFull = false): Promise<void> {
  const [lastSyncAt, lastFullSyncAt] = await Promise.all([getStoredTs(SYNC_LAST_KEY), getStoredTs(SYNC_LAST_FULL_KEY)]);
  const now = new Date();
  const lastFullTs = lastFullSyncAt ? new Date(lastFullSyncAt).getTime() : 0;
  const needFull =
    forceFull ||
    !lastSyncAt ||
    !lastFullSyncAt ||
    !Number.isFinite(lastFullTs) ||
    now.getTime() - lastFullTs >= FULL_INTERVAL_MS;
  const since = lastSyncAt
    ? new Date(new Date(lastSyncAt).getTime() - OVERLAP_MS).toISOString()
    : null;

  const [categories, products, stock_logs, inventory_sessions, inventory_items, purchase_list] =
    needFull
      ? await Promise.all([
          supabase.from('categories').select('*').order('name'),
          supabase.from('products').select('*').order('updated_at', { ascending: false }),
          supabase.from('stock_logs').select('*').order('created_at', { ascending: false }).limit(5000),
          supabase.from('inventory_sessions').select('*').order('created_at', { ascending: false }),
          supabase.from('inventory_items').select('*').order('product_name').limit(INVENTORY_ITEMS_LIMIT),
          supabase.from('purchase_list').select('*').order('created_at', { ascending: false }),
        ])
      : await Promise.all([
          supabase.from('categories').select('*').order('name'),
          supabase.from('products').select('*').gt('updated_at', since!).order('updated_at', { ascending: false }),
          supabase.from('stock_logs').select('*').gt('created_at', since!).order('created_at', { ascending: false }).limit(5000),
          supabase.from('inventory_sessions').select('*').order('created_at', { ascending: false }),
          supabase.from('inventory_items').select('*').gt('updated_at', since!).order('product_name').limit(INVENTORY_ITEMS_LIMIT),
          supabase.from('purchase_list').select('*').order('created_at', { ascending: false }),
        ]);

  // 即使某张表出错也尽量写入其它表
  const data: Partial<Record<TN, Record<string, unknown>[]>> = {};
  if (!categories.error) data.categories = categories.data as Record<string, unknown>[];
  if (!products.error) data.products = products.data as Record<string, unknown>[];
  if (!stock_logs.error) data.stock_logs = stock_logs.data as Record<string, unknown>[];
  if (!inventory_sessions.error) data.inventory_sessions = inventory_sessions.data as Record<string, unknown>[];
  if (!inventory_items.error) data.inventory_items = inventory_items.data as Record<string, unknown>[];
  if (!purchase_list.error) data.purchase_list = purchase_list.data as Record<string, unknown>[];

  if (needFull) {
    await replaceAll(data);
    const ts = now.toISOString();
    await Promise.all([setStoredTs(SYNC_LAST_KEY, ts), setStoredTs(SYNC_LAST_FULL_KEY, ts)]);
  } else {
    // 增量合并：只 upsert 拉到的行，不删本地已有数据
    for (const [t, rows] of Object.entries(data) as [TN, Record<string, unknown>[]][]) {
      if (rows?.length) await tablePut(t, rows);
    }
    await setStoredTs(SYNC_LAST_KEY, now.toISOString());
  }
}

/** 供外部查询待同步数量 */
export async function getPendingCount(): Promise<number> {
  return queueCount();
}
