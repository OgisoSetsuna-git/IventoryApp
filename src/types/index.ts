// ---- 枚举类型 ----
export type UserRole = 'user' | 'admin';
export type StockStatus = 'normal' | 'warning' | 'zero';
export type LogType = 'inbound' | 'outbound' | 'inventory' | 'product_change';
export type NoteTypeOutbound = 'use' | 'transfer' | 'loss' | 'other';
export type NoteTypeInbound = 'purchase' | 'return' | 'other';
export type InventoryScope = 'all' | 'category';
export type InventorySessionStatus = 'active' | 'completed';
export type InventoryItemStatus = 'pending' | 'completed';
export type SyncStatus = 'pending' | 'syncing' | 'synced' | 'conflict';
export type OperationType = 'insert' | 'update' | 'delete';

// ---- 实体类型 ----
export interface Profile {
  id: string;
  username: string | null;
  email: string | null;
  role: UserRole;
  display_name: string | null;
  avatar_url: string | null;
  created_at: string;
}

export interface Category {
  id: string;
  name: string;
  created_at: string;
  is_deleted: number;
}

export interface Product {
  id: string;
  name: string;
  code: string;
  category_id: string | null;
  category_name: string | null;
  stock: number;
  warning_threshold: number;
  unit: string;
  image_url: string | null;
  unit_price: number | null;
  is_deleted: number;
  deleted_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface StockLog {
  id: string;
  product_id: string;
  product_name: string;
  type: LogType;
  quantity_before: number;
  quantity_after: number;
  quantity_change: number;
  operator_id: string | null;
  operator_name: string | null;
  note: string | null;
  note_type: string | null;
  source: string;
  revoked?: number; // 1=已撤回（v19）
  created_at: string;
}

export interface InventorySession {
  id: string;
  scope_type: InventoryScope;
  category_id: string | null;
  category_name: string | null;
  status: InventorySessionStatus;
  created_at: string;
  completed_at: string | null;
  created_by: string | null;
  created_by_name: string | null;
}

export interface InventoryItem {
  id: string;
  session_id: string;
  product_id: string;
  product_name: string;
  product_code: string | null;
  book_stock: number;
  actual_stock: number | null;
  difference: number | null;
  reason: string | null;
  note: string | null;
  status: InventoryItemStatus;
  updated_at: string;
}

export interface SyncQueueItem {
  id: string;
  operation_type: OperationType;
  entity_type: string;
  entity_id: string;
  payload: string;
  local_timestamp: string;
  client_version: number;
  status: SyncStatus;
}

export interface DashboardStats {
  totalProducts: number;
  zeroStockCount: number;
  warningCount: number;
  recentLogs: StockLog[];
}

// ---- 辅助函数 ----
export function getStockStatus(product: Product): StockStatus {
  if (product.stock <= 0) return 'zero';
  if (product.warning_threshold > 0 && product.stock <= product.warning_threshold) return 'warning';
  return 'normal';
}

export function formatQuantityChange(change: number): string {
  return change > 0 ? `+${change}` : `${change}`;
}

export function getLogTypeLabel(type: LogType): string {
  const labels: Record<LogType, string> = {
    inbound: '入库',
    outbound: '出库',
    inventory: '盘点',
    product_change: '商品变更',
  };
  return labels[type] || type;
}

export function getNoteTypeLabel(noteType: string): string {
  const labels: Record<string, string> = {
    use: '领用',
    transfer: '调拨',
    loss: '报损',
    other: '其他',
    purchase: '采购入库',
    return: '退货入库',
    surplus: '盘盈',
    deficit: '盘亏',
    input_error: '录入错误',
  };
  return labels[noteType] || noteType;
}
