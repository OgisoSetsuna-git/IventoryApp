
-- ======= Products: 拆分 ALL 策略为细粒度策略 =======
DROP POLICY IF EXISTS "products_auth" ON products;

CREATE POLICY "products_select"  ON products FOR SELECT TO authenticated USING (true);
CREATE POLICY "products_update"  ON products FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
-- 仅管理员可新增 / 删除商品
CREATE POLICY "products_insert"  ON products FOR INSERT TO authenticated
  WITH CHECK ((SELECT role FROM profiles WHERE id = auth.uid()) = 'admin');
CREATE POLICY "products_delete"  ON products FOR DELETE TO authenticated
  USING       ((SELECT role FROM profiles WHERE id = auth.uid()) = 'admin');

-- ======= Categories: 拆分 ALL 策略 =======
DROP POLICY IF EXISTS "categories_auth" ON categories;

CREATE POLICY "categories_select" ON categories FOR SELECT TO authenticated USING (true);
-- 仅管理员可写分类
CREATE POLICY "categories_insert" ON categories FOR INSERT TO authenticated
  WITH CHECK ((SELECT role FROM profiles WHERE id = auth.uid()) = 'admin');
CREATE POLICY "categories_update" ON categories FOR UPDATE TO authenticated
  USING       ((SELECT role FROM profiles WHERE id = auth.uid()) = 'admin')
  WITH CHECK  ((SELECT role FROM profiles WHERE id = auth.uid()) = 'admin');
CREATE POLICY "categories_delete" ON categories FOR DELETE TO authenticated
  USING       ((SELECT role FROM profiles WHERE id = auth.uid()) = 'admin');

-- ======= 用户管理 RPC（SECURITY DEFINER 绕过 RLS）=======

CREATE OR REPLACE FUNCTION get_all_profiles()
RETURNS TABLE(
  id uuid, username text, display_name text,
  email text, avatar_url text, role user_role, created_at timestamptz
)
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  SELECT p.id, p.username, p.display_name, p.email,
         p.avatar_url, p.role, p.created_at
  FROM profiles p
  WHERE (SELECT role FROM profiles WHERE profiles.id = auth.uid()) = 'admin'
  ORDER BY p.created_at;
$$;

CREATE OR REPLACE FUNCTION update_user_role(target_user_id uuid, new_role user_role)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF (SELECT role FROM profiles WHERE id = auth.uid()) != 'admin' THEN
    RAISE EXCEPTION 'Permission denied: admin role required';
  END IF;
  UPDATE profiles SET role = new_role, updated_at = now()
  WHERE id = target_user_id;
END;
$$;
