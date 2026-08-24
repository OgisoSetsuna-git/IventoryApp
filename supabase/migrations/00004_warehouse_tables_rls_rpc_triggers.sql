
-- =============================================
-- 仓管助手 - 云端库表 + RLS + RPC + 触发器 + 索引
-- =============================================

-- 1. 核心业务表
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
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
  is_deleted INTEGER NOT NULL DEFAULT 0,
  deleted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_sessions (
  id TEXT PRIMARY KEY,
  scope_type TEXT NOT NULL,
  category_id TEXT,
  category_name TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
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
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 不可变数据库级审计日志（触发器写入，应用层无法绕过）
CREATE TABLE IF NOT EXISTS product_audit_log (
  id BIGSERIAL PRIMARY KEY,
  product_id TEXT NOT NULL,
  old_stock INTEGER,
  new_stock INTEGER,
  old_version INTEGER,
  new_version INTEGER,
  changed_by TEXT,
  changed_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. 性能索引
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id) WHERE is_deleted = 0;
CREATE INDEX IF NOT EXISTS idx_products_stock_warn ON products(stock, warning_threshold) WHERE is_deleted = 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_logs_request_id ON stock_logs(request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stock_logs_product_created ON stock_logs(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inv_items_session ON inventory_items(session_id);
CREATE INDEX IF NOT EXISTS idx_audit_product ON product_audit_log(product_id, changed_at DESC);

-- 3. 启用 RLS（默认拒绝，仅白名单策略放行）
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_audit_log ENABLE ROW LEVEL SECURITY;

-- 4. RLS 策略：仅认证用户完整读写，匿名一律拒绝
CREATE POLICY categories_auth ON categories FOR ALL TO authenticated USING (TRUE) WITH CHECK (TRUE);
CREATE POLICY products_auth ON products FOR ALL TO authenticated USING (TRUE) WITH CHECK (TRUE);
CREATE POLICY stock_logs_auth ON stock_logs FOR ALL TO authenticated USING (TRUE) WITH CHECK (TRUE);
CREATE POLICY inv_sessions_auth ON inventory_sessions FOR ALL TO authenticated USING (TRUE) WITH CHECK (TRUE);
CREATE POLICY inv_items_auth ON inventory_items FOR ALL TO authenticated USING (TRUE) WITH CHECK (TRUE);
-- 审计日志：仅可读，禁止任何人写入（触发器专用）
CREATE POLICY audit_log_select ON product_audit_log FOR SELECT TO authenticated USING (TRUE);

-- 5. RPC：原子入库（行锁 + 幂等键防重）
CREATE OR REPLACE FUNCTION perform_inbound(
  p_product_id TEXT,
  p_qty INTEGER,
  p_operator_id TEXT,
  p_operator_name TEXT,
  p_note TEXT,
  p_note_type TEXT,
  p_request_id TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_before INTEGER;
  v_after  INTEGER;
  v_log_id TEXT;
  v_name   TEXT;
BEGIN
  IF p_qty <= 0 THEN RAISE EXCEPTION '入库数量必须大于0'; END IF;
  -- 幂等：同一 request_id 直接返回
  IF p_request_id IS NOT NULL THEN
    SELECT sl.id, sl.quantity_after INTO v_log_id, v_after
      FROM stock_logs sl WHERE sl.request_id = p_request_id LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('product_id',p_product_id,'new_stock',v_after,'log_id',v_log_id,'idempotent',TRUE);
    END IF;
  END IF;
  -- 行锁保证并发安全
  SELECT stock, name INTO v_before, v_name FROM products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '商品不存在: %', p_product_id; END IF;
  v_after  := v_before + p_qty;
  v_log_id := gen_random_uuid()::TEXT;
  UPDATE products SET stock=v_after, updated_at=NOW(), version=version+1 WHERE id=p_product_id;
  INSERT INTO stock_logs(id,product_id,product_name,type,quantity_before,quantity_after,quantity_change,
    operator_id,operator_name,note,note_type,source,request_id)
  VALUES(v_log_id,p_product_id,v_name,'inbound',v_before,v_after,p_qty,
    p_operator_id,p_operator_name,p_note,p_note_type,'rpc',p_request_id);
  RETURN jsonb_build_object('product_id',p_product_id,'new_stock',v_after,'log_id',v_log_id,'idempotent',FALSE);
END;
$$;

-- 6. RPC：原子出库（库存校验 + 行锁 + 幂等）
CREATE OR REPLACE FUNCTION perform_outbound(
  p_product_id TEXT,
  p_qty INTEGER,
  p_operator_id TEXT,
  p_operator_name TEXT,
  p_note TEXT,
  p_note_type TEXT,
  p_request_id TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_before INTEGER;
  v_after  INTEGER;
  v_log_id TEXT;
  v_name   TEXT;
BEGIN
  IF p_qty <= 0 THEN RAISE EXCEPTION '出库数量必须大于0'; END IF;
  IF p_request_id IS NOT NULL THEN
    SELECT sl.id, sl.quantity_after INTO v_log_id, v_after
      FROM stock_logs sl WHERE sl.request_id = p_request_id LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('product_id',p_product_id,'new_stock',v_after,'log_id',v_log_id,'idempotent',TRUE);
    END IF;
  END IF;
  SELECT stock, name INTO v_before, v_name FROM products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '商品不存在: %', p_product_id; END IF;
  IF v_before < p_qty THEN
    RAISE EXCEPTION '库存不足，当前: %，申请出库: %', v_before, p_qty;
  END IF;
  v_after  := v_before - p_qty;
  v_log_id := gen_random_uuid()::TEXT;
  UPDATE products SET stock=v_after, updated_at=NOW(), version=version+1 WHERE id=p_product_id;
  INSERT INTO stock_logs(id,product_id,product_name,type,quantity_before,quantity_after,quantity_change,
    operator_id,operator_name,note,note_type,source,request_id)
  VALUES(v_log_id,p_product_id,v_name,'outbound',v_before,v_after,-p_qty,
    p_operator_id,p_operator_name,p_note,p_note_type,'rpc',p_request_id);
  RETURN jsonb_build_object('product_id',p_product_id,'new_stock',v_after,'log_id',v_log_id,'idempotent',FALSE);
END;
$$;

-- 7. 触发器：不可绕过的数据库级库存变动审计
CREATE OR REPLACE FUNCTION trg_product_stock_audit()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.stock IS DISTINCT FROM OLD.stock THEN
    INSERT INTO product_audit_log(product_id, old_stock, new_stock, old_version, new_version, changed_by)
    VALUES (NEW.id, OLD.stock, NEW.stock, OLD.version, NEW.version, auth.uid()::TEXT);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS products_stock_audit ON products;
CREATE TRIGGER products_stock_audit
  AFTER UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION trg_product_stock_audit();
