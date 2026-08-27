-- ============================================================
-- 00007: 离线同步支持 + 密码管理 + 内置管理员账号
-- 1. 重定义 perform_inbound / perform_outbound：接受 p_log_id，
--    保证离线写入的日志 ID 与云端一致（幂等重试安全）
-- 2. 新增 perform_adjust：库存绝对值调整（盘点确认 / 撤回用）
-- 3. 新增 admin_reset_password：管理员重置任意用户密码
-- 4. 放宽 products / categories 的 INSERT/DELETE 策略（与 App 功能对齐）
-- 5. 内置管理员账号 admin / Admin@2026!
-- ============================================================

-- ---------- 1. 重定义入库 RPC（新增 p_log_id，向后兼容） ----------
CREATE OR REPLACE FUNCTION perform_inbound(
  p_product_id text,
  p_qty integer,
  p_operator_id text,
  p_operator_name text,
  p_note text,
  p_note_type text,
  p_request_id text DEFAULT NULL,
  p_log_id text DEFAULT gen_random_uuid()::text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_before INTEGER;
  v_after  INTEGER;
  v_name   TEXT;
BEGIN
  IF p_qty <= 0 THEN RAISE EXCEPTION '入库数量必须大于0'; END IF;
  -- 幂等：按 request_id 或 log_id 查重
  IF EXISTS (SELECT 1 FROM stock_logs
             WHERE id = p_log_id
                OR (p_request_id IS NOT NULL AND request_id = p_request_id)) THEN
    RETURN jsonb_build_object('product_id', p_product_id, 'log_id', p_log_id, 'idempotent', TRUE);
  END IF;
  SELECT stock, name INTO v_before, v_name FROM products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '商品不存在: %', p_product_id; END IF;
  v_after := v_before + p_qty;
  UPDATE products SET stock = v_after, updated_at = NOW(), version = version + 1 WHERE id = p_product_id;
  INSERT INTO stock_logs(id, product_id, product_name, type, quantity_before, quantity_after,
    quantity_change, operator_id, operator_name, note, note_type, source, request_id)
  VALUES(p_log_id, p_product_id, v_name, 'inbound', v_before, v_after, p_qty,
    p_operator_id, p_operator_name, p_note, p_note_type, 'rpc', COALESCE(p_request_id, p_log_id));
  RETURN jsonb_build_object('product_id', p_product_id, 'new_stock', v_after, 'log_id', p_log_id, 'idempotent', FALSE);
END;
$$;

-- ---------- 重定义出库 RPC ----------
CREATE OR REPLACE FUNCTION perform_outbound(
  p_product_id text,
  p_qty integer,
  p_operator_id text,
  p_operator_name text,
  p_note text,
  p_note_type text,
  p_request_id text DEFAULT NULL,
  p_log_id text DEFAULT gen_random_uuid()::text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_before INTEGER;
  v_after  INTEGER;
  v_name   TEXT;
BEGIN
  IF p_qty <= 0 THEN RAISE EXCEPTION '出库数量必须大于0'; END IF;
  IF EXISTS (SELECT 1 FROM stock_logs
             WHERE id = p_log_id
                OR (p_request_id IS NOT NULL AND request_id = p_request_id)) THEN
    RETURN jsonb_build_object('product_id', p_product_id, 'log_id', p_log_id, 'idempotent', TRUE);
  END IF;
  SELECT stock, name INTO v_before, v_name FROM products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '商品不存在: %', p_product_id; END IF;
  IF v_before < p_qty THEN
    RAISE EXCEPTION '库存不足，当前: %，申请出库: %', v_before, p_qty;
  END IF;
  v_after := v_before - p_qty;
  UPDATE products SET stock = v_after, updated_at = NOW(), version = version + 1 WHERE id = p_product_id;
  INSERT INTO stock_logs(id, product_id, product_name, type, quantity_before, quantity_after,
    quantity_change, operator_id, operator_name, note, note_type, source, request_id)
  VALUES(p_log_id, p_product_id, v_name, 'outbound', v_before, v_after, -p_qty,
    p_operator_id, p_operator_name, p_note, p_note_type, 'rpc', COALESCE(p_request_id, p_log_id));
  RETURN jsonb_build_object('product_id', p_product_id, 'new_stock', v_after, 'log_id', p_log_id, 'idempotent', FALSE);
END;
$$;

-- ---------- 2. 库存绝对值调整 RPC（盘点确认 / 操作撤回） ----------
CREATE OR REPLACE FUNCTION perform_adjust(
  p_product_id text,
  p_target_stock integer,
  p_operator_id text,
  p_operator_name text,
  p_note text,
  p_log_id text DEFAULT NULL,       -- 传入则同时写入该 ID 的库存日志；NULL 则只调库存
  p_log_type text DEFAULT 'inventory'
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
  v_before INTEGER;
  v_name   TEXT;
BEGIN
  IF p_target_stock < 0 THEN RAISE EXCEPTION '库存不能为负数'; END IF;
  -- 幂等：带日志 ID 的调整，日志已存在则直接返回
  IF p_log_id IS NOT NULL AND EXISTS (SELECT 1 FROM stock_logs WHERE id = p_log_id) THEN
    RETURN jsonb_build_object('product_id', p_product_id, 'log_id', p_log_id, 'idempotent', TRUE);
  END IF;
  SELECT stock, name INTO v_before, v_name FROM products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '商品不存在: %', p_product_id; END IF;
  UPDATE products SET stock = p_target_stock, updated_at = NOW(), version = version + 1
    WHERE id = p_product_id;
  IF p_log_id IS NOT NULL THEN
    INSERT INTO stock_logs(id, product_id, product_name, type, quantity_before, quantity_after,
      quantity_change, operator_id, operator_name, note, source, request_id)
    VALUES(p_log_id, p_product_id, v_name, p_log_type, v_before, p_target_stock,
      p_target_stock - v_before, p_operator_id, p_operator_name, p_note, 'rpc', p_log_id);
  END IF;
  RETURN jsonb_build_object('product_id', p_product_id, 'new_stock', p_target_stock,
    'log_id', p_log_id, 'idempotent', FALSE);
END;
$$;

REVOKE ALL ON FUNCTION perform_adjust(text, integer, text, text, text, text, text) FROM anon, public;
GRANT EXECUTE ON FUNCTION perform_adjust(text, integer, text, text, text, text, text) TO authenticated;

-- ---------- 3. 管理员重置用户密码 ----------
CREATE OR REPLACE FUNCTION admin_reset_password(target_user_id uuid, new_password text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller_role user_role;
BEGIN
  IF new_password IS NULL OR length(new_password) < 6 THEN
    RAISE EXCEPTION '密码至少需要 6 位';
  END IF;
  SELECT role INTO v_caller_role FROM profiles WHERE id = auth.uid();
  IF v_caller_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION '仅管理员可以重置密码';
  END IF;
  UPDATE auth.users
     SET encrypted_password = crypt(new_password, gen_salt('bf')),
         updated_at = now()
   WHERE id = target_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION '用户不存在';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION admin_reset_password(uuid, text) FROM anon, public;
GRANT EXECUTE ON FUNCTION admin_reset_password(uuid, text) TO authenticated;

-- ---------- 4. 放宽 products / categories 写入策略 ----------
-- App 允许仓管员新增/删除商品与分类，原策略仅限 admin，与实际功能不符
DROP POLICY IF EXISTS "products_insert" ON public.products;
CREATE POLICY "products_insert" ON public.products
  FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "products_delete" ON public.products;
CREATE POLICY "products_delete" ON public.products
  FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "categories_insert" ON public.categories;
CREATE POLICY "categories_insert" ON public.categories
  FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "categories_delete" ON public.categories;
CREATE POLICY "categories_delete" ON public.categories
  FOR DELETE TO authenticated USING (true);

-- ---------- 5. 内置管理员账号（幂等） ----------
-- 用户名: admin   密码: Admin@2026!   （登录页用户名输入 admin 即可）
DO $$
DECLARE
  v_uid  uuid;
  v_email text := 'admin@miaoda.com';
BEGIN
  SELECT id INTO v_uid FROM auth.users WHERE email = v_email LIMIT 1;
  IF v_uid IS NULL THEN
    v_uid := gen_random_uuid();
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', v_email,
      crypt('Admin@2026!', gen_salt('bf')),
      now(), now(), now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
    );
    INSERT INTO auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) VALUES (
      gen_random_uuid(), v_uid, v_uid::text,
      jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true),
      'email', now(), now(), now()
    );
  END IF;
  -- handle_new_user 触发器通常会自动建 profile，这里兜底并确保角色为 admin
  INSERT INTO profiles (id, username, email, role, display_name)
  VALUES (v_uid, 'admin', v_email, 'admin', '系统管理员')
  ON CONFLICT (id) DO UPDATE
    SET role = 'admin', username = 'admin', email = v_email;
END $$;
