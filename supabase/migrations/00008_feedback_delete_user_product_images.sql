-- ============================================================
-- 00008: 意见反馈 + 商品图片存储 + 用户删除
-- 1. feedback 表：帮助反馈提交后在此落库，开发者可在
--    Supabase 控制台 → Table Editor → feedback 中查看
-- 2. 存储桶：appduakrzait3b5_avatars_images（头像，补充缺失）
--    和 appduakrzait3b5_product_images（商品图片，公开读）
-- 3. admin_delete_user：管理员删除用户（auth + profile 一并删除）
-- ============================================================

-- ---------- 1. 意见反馈表 ----------
CREATE TABLE IF NOT EXISTS public.feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  username text,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "feedback_insert" ON public.feedback;
CREATE POLICY "feedback_insert" ON public.feedback FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "feedback_select_admin" ON public.feedback;
CREATE POLICY "feedback_select_admin" ON public.feedback FOR SELECT TO authenticated
  USING ((SELECT role FROM profiles WHERE id = auth.uid()) = 'admin');

-- ---------- 2. 存储桶（商品图片 + 头像） ----------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('appduakrzait3b5_product_images', 'appduakrzait3b5_product_images', true, 5242880, '{image/jpeg,image/png,image/webp}')
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('appduakrzait3b5_avatars_images', 'appduakrzait3b5_avatars_images', true, 2097152, '{image/jpeg,image/png}')
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE
  p_name text;
BEGIN
  FOREACH p_name IN ARRAY ARRAY['product_img_upload', 'product_img_update', 'product_img_delete', 'product_img_read', 'auth_upload_avatars', 'auth_update_avatars', 'public_read_avatars']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = p_name AND tablename = 'objects') THEN
      IF p_name = 'product_img_upload' THEN
        EXECUTE 'CREATE POLICY product_img_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = ''appduakrzait3b5_product_images'')';
      ELSIF p_name = 'product_img_update' THEN
        EXECUTE 'CREATE POLICY product_img_update ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = ''appduakrzait3b5_product_images'')';
      ELSIF p_name = 'product_img_delete' THEN
        EXECUTE 'CREATE POLICY product_img_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = ''appduakrzait3b5_product_images'')';
      ELSIF p_name = 'product_img_read' THEN
        EXECUTE 'CREATE POLICY product_img_read ON storage.objects FOR SELECT TO public USING (bucket_id = ''appduakrzait3b5_product_images'')';
      ELSIF p_name = 'auth_upload_avatars' THEN
        EXECUTE 'CREATE POLICY auth_upload_avatars ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = ''appduakrzait3b5_avatars_images'')';
      ELSIF p_name = 'auth_update_avatars' THEN
        EXECUTE 'CREATE POLICY auth_update_avatars ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = ''appduakrzait3b5_avatars_images'')';
      ELSIF p_name = 'public_read_avatars' THEN
        EXECUTE 'CREATE POLICY public_read_avatars ON storage.objects FOR SELECT TO public USING (bucket_id = ''appduakrzait3b5_avatars_images'')';
      END IF;
    END IF;
  END LOOP;
END $$;

-- ---------- 3. 管理员删除用户 ----------
CREATE OR REPLACE FUNCTION admin_delete_user(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller_role user_role;
  v_target_role user_role;
BEGIN
  SELECT role INTO v_caller_role FROM profiles WHERE id = auth.uid();
  IF v_caller_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION '仅管理员可以删除用户';
  END IF;
  IF target_user_id = auth.uid() THEN
    RAISE EXCEPTION '不能删除当前登录的账号';
  END IF;
  SELECT role INTO v_target_role FROM profiles WHERE id = target_user_id;
  IF v_target_role IS NULL THEN
    RAISE EXCEPTION '用户不存在';
  END IF;
  IF v_target_role = 'admin' AND
     (SELECT count(*) FROM profiles WHERE role = 'admin') <= 1 THEN
    RAISE EXCEPTION '不能删除最后一名管理员';
  END IF;
  DELETE FROM profiles WHERE id = target_user_id;
  DELETE FROM auth.users WHERE id = target_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION '用户不存在';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION admin_delete_user(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION admin_delete_user(uuid) TO authenticated;
