-- ============================================================
-- 00009: 安全加固 — RLS 收紧 / 提权策略删除 / RPC 权限与防伪 / 存储桶策略
-- 背景（对应安全审计发现）：
--   1. 00007 为配合 App 工作流放开了 products/categories 的 DELETE，
--      导致任意注册用户可硬删除全库商品与分类；
--   2. 00003 的 users_update_own_profile 策略（WITH CHECK 仅校验
--      auth.uid() = id）与 00001 策略叠加（permissive OR 语义），
--      任意用户可把自己 role 改为 admin 提权；
--   3. 00004/00007 的库存 RPC 未 REVOKE anon 权限（新函数默认 PUBLIC
--      可执行），未登录者即可调用 perform_inbound/perform_outbound 改库存；
--   4. 库存 RPC 未校验操作人，可伪造他人入库/出库记录；
--   5. SECURITY DEFINER 函数未统一 SET search_path（防 search_path 劫持）；
--   6. 商品图片存储桶策略未校验 owner，任意登录用户可覆盖/删除他人图片。
-- 本迁移：
--   1. 删除 profiles 提权策略
--   2. 破坏性操作（DELETE）仅管理员，日常读写保持所有登录用户
--   3. 库存 RPC 仅 authenticated 可执行，操作人强制绑定当前登录用户
--   4. SECURITY DEFINER 函数统一 SET search_path
--   5. 商品图片：仅所有者可更新，仅管理员可删除
--
-- ⚠️ 安全提醒：00007 中内置管理员密码 Admin@2026! 已随代码仓库公开，
--    请尽快在「用户管理」或 Supabase 控制台修改管理员密码。
-- ============================================================

-- ---------- 1. 删除提权策略（防止任意用户将自己 role 改为 admin） ----------
DROP POLICY IF EXISTS "users_update_own_profile" ON public.profiles;
-- 删除后用户仍可更新自己的昵称/头像等（00001 的
-- "Users can update their own profile" 策略，WITH CHECK 禁止改 role）

-- ---------- 2. 收紧 RLS：破坏性操作（DELETE）仅管理员 ----------

-- 商品：删除仅管理员（00007 曾放开为所有登录用户；INSERT/UPDATE 保持所有登录用户）
DROP POLICY IF EXISTS "products_delete" ON public.products;
CREATE POLICY "products_delete" ON public.products
  FOR DELETE TO authenticated
  USING ((SELECT role FROM profiles WHERE id = auth.uid()) = 'admin');

-- 分类：删除仅管理员（INSERT/UPDATE 保持所有登录用户，与 App 分类管理流程一致）
DROP POLICY IF EXISTS "categories_delete" ON public.categories;
CREATE POLICY "categories_delete" ON public.categories
  FOR DELETE TO authenticated
  USING ((SELECT role FROM profiles WHERE id = auth.uid()) = 'admin');

-- 操作日志：普通用户可读写（离线队列/盘点日志需要），但不可删除（防清空审计轨迹）
DROP POLICY IF EXISTS "stock_logs_auth" ON public.stock_logs;
CREATE POLICY "stock_logs_select" ON public.stock_logs FOR SELECT TO authenticated USING (true);
CREATE POLICY "stock_logs_insert" ON public.stock_logs FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "stock_logs_update" ON public.stock_logs FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "stock_logs_delete" ON public.stock_logs FOR DELETE TO authenticated
  USING ((SELECT role FROM profiles WHERE id = auth.uid()) = 'admin');

-- 盘点会话：删除仅管理员
DROP POLICY IF EXISTS "inv_sessions_auth" ON public.inventory_sessions;
CREATE POLICY "inv_sessions_select" ON public.inventory_sessions FOR SELECT TO authenticated USING (true);
CREATE POLICY "inv_sessions_insert" ON public.inventory_sessions FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "inv_sessions_update" ON public.inventory_sessions FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "inv_sessions_delete" ON public.inventory_sessions FOR DELETE TO authenticated
  USING ((SELECT role FROM profiles WHERE id = auth.uid()) = 'admin');

-- 盘点明细：删除仅管理员
DROP POLICY IF EXISTS "inv_items_auth" ON public.inventory_items;
CREATE POLICY "inv_items_select" ON public.inventory_items FOR SELECT TO authenticated USING (true);
CREATE POLICY "inv_items_insert" ON public.inventory_items FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "inv_items_update" ON public.inventory_items FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "inv_items_delete" ON public.inventory_items FOR DELETE TO authenticated
  USING ((SELECT role FROM profiles WHERE id = auth.uid()) = 'admin');

-- ---------- 3. 库存 RPC：仅 authenticated + 操作人防伪 + search_path ----------

-- 3.1 入库（签名与 00007 一致：8 参数；操作人强制绑定当前登录用户）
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
SET search_path = public
AS $$
DECLARE
  v_before integer;
  v_after  integer;
  v_name   text;
  v_operator_id text;
  v_operator_name text;
BEGIN
  IF p_qty <= 0 THEN RAISE EXCEPTION '入库数量必须大于0'; END IF;
  -- 幂等：按 log_id / request_id 查重
  IF EXISTS (SELECT 1 FROM stock_logs
             WHERE id = p_log_id
                OR (p_request_id IS NOT NULL AND request_id = p_request_id)) THEN
    RETURN jsonb_build_object('product_id', p_product_id, 'log_id', p_log_id, 'idempotent', TRUE);
  END IF;
  -- 操作人强制绑定当前登录用户（忽略客户端传入值，防伪造操作记录）
  v_operator_id := auth.uid()::text;
  SELECT display_name INTO v_operator_name FROM profiles WHERE id = auth.uid();
  IF v_operator_name IS NULL THEN
    v_operator_name := COALESCE(NULLIF(p_operator_name, ''), '未知用户');
  END IF;
  -- 行锁保证并发安全
  SELECT stock, name INTO v_before, v_name FROM products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '商品不存在: %', p_product_id; END IF;
  v_after := v_before + p_qty;
  UPDATE products SET stock = v_after, updated_at = NOW(), version = version + 1 WHERE id = p_product_id;
  INSERT INTO stock_logs(id, product_id, product_name, type, quantity_before, quantity_after,
    quantity_change, operator_id, operator_name, note, note_type, source, request_id)
  VALUES(p_log_id, p_product_id, v_name, 'inbound', v_before, v_after, p_qty,
    v_operator_id, v_operator_name, p_note, p_note_type, 'rpc', COALESCE(p_request_id, p_log_id));
  RETURN jsonb_build_object('product_id', p_product_id, 'new_stock', v_after, 'log_id', p_log_id, 'idempotent', FALSE);
END;
$$;

-- 3.2 出库（同上：操作人防伪 + search_path）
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
SET search_path = public
AS $$
DECLARE
  v_before integer;
  v_after  integer;
  v_name   text;
  v_operator_id text;
  v_operator_name text;
BEGIN
  IF p_qty <= 0 THEN RAISE EXCEPTION '出库数量必须大于0'; END IF;
  -- 幂等：按 log_id / request_id 查重
  IF EXISTS (SELECT 1 FROM stock_logs
             WHERE id = p_log_id
                OR (p_request_id IS NOT NULL AND request_id = p_request_id)) THEN
    RETURN jsonb_build_object('product_id', p_product_id, 'log_id', p_log_id, 'idempotent', TRUE);
  END IF;
  -- 操作人强制绑定当前登录用户
  v_operator_id := auth.uid()::text;
  SELECT display_name INTO v_operator_name FROM profiles WHERE id = auth.uid();
  IF v_operator_name IS NULL THEN
    v_operator_name := COALESCE(NULLIF(p_operator_name, ''), '未知用户');
  END IF;
  -- 行锁保证并发安全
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
    v_operator_id, v_operator_name, p_note, p_note_type, 'rpc', COALESCE(p_request_id, p_log_id));
  RETURN jsonb_build_object('product_id', p_product_id, 'new_stock', v_after, 'log_id', p_log_id, 'idempotent', FALSE);
END;
$$;

-- 3.3 库存绝对值调整（盘点确认 / 操作撤回；操作人防伪 + search_path）
CREATE OR REPLACE FUNCTION perform_adjust(
  p_product_id text,
  p_target_stock integer,
  p_operator_id text,
  p_operator_name text,
  p_note text,
  p_log_id text DEFAULT NULL,
  p_log_type text DEFAULT 'inventory'
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before integer;
  v_name   text;
  v_operator_id text;
  v_operator_name text;
BEGIN
  IF p_target_stock < 0 THEN RAISE EXCEPTION '库存不能为负数'; END IF;
  -- 幂等：带日志 ID 的调整，日志已存在则直接返回
  IF p_log_id IS NOT NULL AND EXISTS (SELECT 1 FROM stock_logs WHERE id = p_log_id) THEN
    RETURN jsonb_build_object('product_id', p_product_id, 'log_id', p_log_id, 'idempotent', TRUE);
  END IF;
  -- 操作人强制绑定当前登录用户
  v_operator_id := auth.uid()::text;
  SELECT display_name INTO v_operator_name FROM profiles WHERE id = auth.uid();
  IF v_operator_name IS NULL THEN
    v_operator_name := COALESCE(NULLIF(p_operator_name, ''), '未知用户');
  END IF;
  SELECT stock, name INTO v_before, v_name FROM products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '商品不存在: %', p_product_id; END IF;
  UPDATE products SET stock = p_target_stock, updated_at = NOW(), version = version + 1
    WHERE id = p_product_id;
  IF p_log_id IS NOT NULL THEN
    INSERT INTO stock_logs(id, product_id, product_name, type, quantity_before, quantity_after,
      quantity_change, operator_id, operator_name, note, source, request_id)
    VALUES(p_log_id, p_product_id, v_name, p_log_type, v_before, p_target_stock,
      p_target_stock - v_before, v_operator_id, v_operator_name, p_note, 'rpc', p_log_id);
  END IF;
  RETURN jsonb_build_object('product_id', p_product_id, 'new_stock', p_target_stock,
    'log_id', p_log_id, 'idempotent', FALSE);
END;
$$;

-- 3.4 RPC 执行权限：仅 authenticated（默认 PUBLIC 有 EXECUTE，anon 也可调用）
-- 兼容不同历史库：部分库没有旧签名（7 参数）函数，直接 REVOKE 会报 42883。
-- 因此按函数名回收全部同名重载的 anon/public 权限（不存在则循环体为空，安全跳过）。
DO $$
DECLARE
  v_oid oid;
  v_name text;
  v_args text;
BEGIN
  FOR v_oid, v_name IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('perform_inbound', 'perform_outbound', 'perform_adjust',
                        'get_all_profiles', 'update_user_role')
  LOOP
    SELECT pg_get_function_identity_arguments(v_oid) INTO v_args;
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s(%s) FROM anon, public', v_name, v_args);
  END LOOP;
  -- 用户管理 RPC（00005 定义）：存在则恢复 authenticated 执行权限
  FOR v_oid, v_name IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('get_all_profiles', 'update_user_role')
  LOOP
    SELECT pg_get_function_identity_arguments(v_oid) INTO v_args;
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s(%s) TO authenticated', v_name, v_args);
  END LOOP;
END $$;

-- 本迁移 3.1-3.3 已创建的新签名函数：仅授权 authenticated 执行
GRANT EXECUTE ON FUNCTION perform_inbound(text, integer, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION perform_outbound(text, integer, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION perform_adjust(text, integer, text, text, text, text, text) TO authenticated;

-- ---------- 4. 存储桶策略：商品图片仅所有者可更新、仅管理员可删除 ----------
-- 上传保持所有登录用户可用（product_img_upload 策略不变）
-- 注意：storage.objects.owner_id 在不同 Supabase 版本中类型可能为
-- uuid 或 text，统一转 text 比较，兼容两种库

DROP POLICY IF EXISTS product_img_update ON storage.objects;
CREATE POLICY product_img_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'appduakrzait3b5_product_images' AND auth.uid()::text = owner_id::text);

DROP POLICY IF EXISTS product_img_delete ON storage.objects;
CREATE POLICY product_img_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'appduakrzait3b5_product_images'
    AND (SELECT role FROM profiles WHERE id::text = auth.uid()::text) = 'admin');
