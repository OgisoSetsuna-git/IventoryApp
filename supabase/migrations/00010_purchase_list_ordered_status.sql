-- ============================================================
-- 00010: 采购清单支持"在途"状态（ordered）
-- App 采购清单新增流程：待采购(pending) → [仅标记已下单] → 在途(ordered)
-- → [到货入库] 完成入库并移出清单。
-- 原 CHECK 约束只允许 pending/done，需要放行 ordered。
-- ============================================================

-- 删除 purchase_list 上所有引用 status 的 CHECK 约束（约束名可能因库而异，按定义匹配）
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.purchase_list'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.purchase_list DROP CONSTRAINT %I', v_con.conname);
  END LOOP;
END $$;

-- 重建约束：允许 pending（待采购）/ ordered（在途）/ done（已完成）
ALTER TABLE public.purchase_list
  ADD CONSTRAINT purchase_list_status_check
  CHECK (status IN ('pending', 'ordered', 'done'));
