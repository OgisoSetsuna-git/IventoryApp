# 数据库表结构文档

> 数据库：SQLite（`inventory_v1.db`，通过 `expo-sqlite` 管理）  
> 迁移入口：`src/lib/database.ts` — `dbReady` Promise  
> 最后更新：2026-08-21

---

## 表一览

| 表名 | 用途 | 主要关联 |
|---|---|---|
| `categories` | 商品分类 | ← `products.category_id` |
| `products` | 商品主数据（含软删除） | ← `stock_logs.product_id`、`inventory_items.product_id` |
| `stock_logs` | 出入库操作日志（只增不改） | `products.id` |
| `inventory_sessions` | 盘点任务会话 | ← `inventory_items.session_id` |
| `inventory_items` | 盘点明细行 | `inventory_sessions.id`、`products.id` |
| `sync_queue` | 离线同步队列（待同步到云端） | — |

---

## categories — 商品分类

```sql
CREATE TABLE IF NOT EXISTS categories (
  id         TEXT PRIMARY KEY,           -- UUID，客户端生成
  name       TEXT NOT NULL UNIQUE,       -- 分类名称，全局唯一
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_deleted INTEGER NOT NULL DEFAULT 0  -- 软删除标志（1 = 已删除）
);
```

### 字段说明

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT | UUID，客户端生成（`crypto.randomUUID()`） |
| `name` | TEXT | 分类名，禁止重复（含 UNIQUE 约束） |
| `created_at` | TEXT | ISO-8601 字符串，默认当前时间 |
| `is_deleted` | INTEGER | 软删除；查询时需 `WHERE is_deleted = 0` |

---

## products — 商品主数据

```sql
CREATE TABLE IF NOT EXISTS products (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  code              TEXT NOT NULL,           -- 商品编号/SKU
  category_id       TEXT,                    -- FK → categories.id（可为空）
  category_name     TEXT,                    -- 冗余字段，避免 JOIN
  stock             INTEGER NOT NULL DEFAULT 0,
  warning_threshold INTEGER NOT NULL DEFAULT 0, -- 库存预警阈值
  unit              TEXT NOT NULL DEFAULT '件',
  image_url         TEXT,                    -- 商品图片 URL（v2 迁移添加）
  is_deleted        INTEGER NOT NULL DEFAULT 0,
  deleted_at        TEXT,
  version           INTEGER NOT NULL DEFAULT 1, -- 乐观锁版本号
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_stock    ON products(stock);
CREATE INDEX IF NOT EXISTS idx_products_updated  ON products(updated_at DESC);
```

### 字段说明

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT | UUID |
| `name` | TEXT | 商品名称 |
| `code` | TEXT | 商品编码/SKU |
| `category_id` | TEXT | 外键，可为 NULL（未分类） |
| `category_name` | TEXT | 冗余存储分类名，加速列表渲染 |
| `stock` | INTEGER | 当前库存数量 |
| `warning_threshold` | INTEGER | 库存低于此值时显示预警 |
| `unit` | TEXT | 计量单位（件、箱、台…） |
| `image_url` | TEXT | 商品图 URL，v2 迁移添加（`ALTER TABLE`） |
| `is_deleted` | INTEGER | 软删除标志 |
| `deleted_at` | TEXT | 删除时间戳 |
| `version` | INTEGER | 乐观并发锁，每次更新 +1 |

---

## stock_logs — 库存操作日志

```sql
CREATE TABLE IF NOT EXISTS stock_logs (
  id              TEXT PRIMARY KEY,
  product_id      TEXT NOT NULL,
  product_name    TEXT NOT NULL,       -- 冗余，防止商品被删后日志失效
  type            TEXT NOT NULL,       -- 'inbound' | 'outbound' | 'inventory' | 'product_change'
  quantity_before INTEGER NOT NULL,
  quantity_after  INTEGER NOT NULL,
  quantity_change INTEGER NOT NULL,    -- 正数=入库，负数=出库
  operator_id     TEXT,               -- 操作人 UUID（可为空）
  operator_name   TEXT,               -- 操作人姓名（冗余）
  note            TEXT,               -- 操作备注
  note_type       TEXT,               -- 备注类型（'领用'、'报损'…）
  source          TEXT NOT NULL DEFAULT 'manual',  -- 'manual' | 'inventory'
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_logs_created ON stock_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_logs_type    ON stock_logs(type);
CREATE INDEX IF NOT EXISTS idx_logs_product ON stock_logs(product_id);
```

### type 枚举值

| 值 | 含义 |
|---|---|
| `inbound` | 入库 |
| `outbound` | 出库 |
| `inventory` | 盘点调整 |
| `product_change` | 商品信息变更 |

---

## inventory_sessions — 盘点会话

```sql
CREATE TABLE IF NOT EXISTS inventory_sessions (
  id             TEXT PRIMARY KEY,
  scope_type     TEXT NOT NULL,    -- 'all' | 'category'
  category_id    TEXT,             -- 仅 scope_type='category' 时有值
  category_name  TEXT,             -- 冗余
  status         TEXT NOT NULL DEFAULT 'active',  -- 'active' | 'completed'
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at   TEXT,
  created_by     TEXT,             -- 操作员 UUID
  created_by_name TEXT             -- 操作员姓名（冗余）
);
```

### status 枚举值

| 值 | 含义 |
|---|---|
| `active` | 盘点进行中（系统同时只允许一个 active） |
| `completed` | 盘点已完成，库存已调整 |

---

## inventory_items — 盘点明细

```sql
CREATE TABLE IF NOT EXISTS inventory_items (
  id            TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL,       -- FK → inventory_sessions.id
  product_id    TEXT NOT NULL,       -- FK → products.id
  product_name  TEXT NOT NULL,       -- 冗余
  product_code  TEXT,
  book_stock    INTEGER NOT NULL,    -- 盘点开始时账面库存（快照）
  actual_stock  INTEGER,             -- 实盘数量（NULL = 尚未盘）
  difference    INTEGER,             -- actual_stock - book_stock
  reason        TEXT,                -- 差异原因
  note          TEXT,                -- 备注
  status        TEXT NOT NULL DEFAULT 'pending',  -- 'pending' | 'completed'
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_inv_items_session ON inventory_items(session_id);
```

### status 枚举值

| 值 | 含义 |
|---|---|
| `pending` | 尚未核对 |
| `completed` | 已核对（actual_stock 已填写） |

---

## sync_queue — 离线同步队列

```sql
CREATE TABLE IF NOT EXISTS sync_queue (
  id               TEXT PRIMARY KEY,
  operation_type   TEXT NOT NULL,   -- 'insert' | 'update' | 'delete'
  entity_type      TEXT NOT NULL,   -- 'product' | 'category' | 'stock_log' …
  entity_id        TEXT NOT NULL,
  payload          TEXT NOT NULL,   -- JSON 序列化的操作数据
  local_timestamp  TEXT NOT NULL,
  client_version   INTEGER NOT NULL DEFAULT 1,
  status           TEXT NOT NULL DEFAULT 'pending'  -- 'pending' | 'synced' | 'failed'
);
```

---

## 数据库迁移记录

| 版本 | 变更 | 执行方式 |
|---|---|---|
| v1 | 建立所有初始表 | `CREATE TABLE IF NOT EXISTS`（幂等） |
| v2 | `products` 表增加 `image_url TEXT` 列 | `ALTER TABLE products ADD COLUMN image_url TEXT`（`CATCH` 忽略已存在） |

---

## 设计约定

1. **主键**：所有表使用 `TEXT` 类型 UUID，客户端生成（`crypto.randomUUID()`）。  
2. **软删除**：`categories` 和 `products` 使用 `is_deleted INTEGER` 标记，不物理删除。  
3. **冗余字段**：`product_name`、`category_name`、`operator_name` 等冗余存储，避免跨表 JOIN，保证离线环境数据完整性。  
4. **时间戳**：统一使用 ISO-8601 TEXT 字符串（SQLite `datetime('now')` 输出 UTC）。  
5. **乐观锁**：`products.version` 用于检测并发冲突，每次 UPDATE 递增。
