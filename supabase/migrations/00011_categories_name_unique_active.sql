-- ============================================================
-- 00011: 分类软删除后允许复用同名
-- 背景：categories.name 原有全表 UNIQUE 约束，而删除是软删除
-- （is_deleted = 1），已删除分类仍占用名字，重建同名分类会被拒绝。
-- 修复：移除全表唯一约束，改为部分唯一索引（仅未删除分类不可重名）。
-- ============================================================

-- 1. 删除 categories 上所有引用 name 的唯一约束（约束名可能因库而异，按定义匹配）
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.categories'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) LIKE '%name%'
  LOOP
    EXECUTE format('ALTER TABLE public.categories DROP CONSTRAINT %I', v_con.conname);
  END LOOP;
END $$;

-- 2. 部分唯一索引：仅未删除分类保持名称唯一
DROP INDEX IF EXISTS idx_categories_name_active;
CREATE UNIQUE INDEX idx_categories_name_active
  ON public.categories (name)
  WHERE is_deleted = 0;
