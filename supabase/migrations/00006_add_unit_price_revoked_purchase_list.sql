-- ============================================================
-- v3: 对齐 App 端功能
-- 1. products 增加 unit_price 列
-- 2. stock_logs 增加 revoked 撤回标记列
-- 3. 新增 purchase_list 待采购清单表（含 RLS）
-- ============================================================

-- 1. products.unit_price（幂等）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'unit_price'
  ) THEN
    ALTER TABLE public.products ADD COLUMN unit_price double precision;
  END IF;
END $$;

-- 2. stock_logs.revoked（幂等）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_logs' AND column_name = 'revoked'
  ) THEN
    ALTER TABLE public.stock_logs ADD COLUMN revoked integer NOT NULL DEFAULT 0;
  END IF;
END $$;

-- 3. purchase_list 待采购清单
CREATE TABLE IF NOT EXISTS public.purchase_list (
  id text PRIMARY KEY,
  product_id text NOT NULL,
  product_name text NOT NULL,
  product_code text,
  unit text,
  suggest_qty integer NOT NULL DEFAULT 0,
  stock integer NOT NULL DEFAULT 0,
  warning_threshold integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_purchase_list_status ON public.purchase_list(status);

ALTER TABLE public.purchase_list ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS purchase_list_auth ON public.purchase_list;
CREATE POLICY purchase_list_auth ON public.purchase_list
  TO authenticated
  USING (true)
  WITH CHECK (true);
