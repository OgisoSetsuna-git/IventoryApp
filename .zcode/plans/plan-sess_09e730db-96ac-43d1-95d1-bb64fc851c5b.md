# 安全加固与数据一致性修复方案

## 审计发现的严重问题（按优先级）

| # | 问题 | 风险等级 |
|---|------|---------|
| 1 | 任意注册用户可硬删除全部商品/分类/操作日志（00007 放宽了 RLS） | 严重 |
| 2 | 库存 RPC（perform_inbound/outbound）缺少 `REVOKE FROM anon`，未登录即可调用改库存 | 严重 |
| 3 | App 回前台刷新登录态失败（如断网）→ 直接登出并清空本地库+同步队列，离线操作丢失 | 严重 |
| 4 | 同步队列业务失败的操作永不清除，每次同步无限重试，待同步数卡死不归零 | 高 |
| 5 | Web 端"记住密码"把明文密码写入 localStorage，XSS/共用电脑可窃取 | 高 |
| 6 | 库存 RPC 不校验操作人，可伪造他人入库/出库记录 | 高 |
| 7 | 离线 upsert 无冲突检测，旧数据可静默覆盖云端新数据 | 中 |
| 8 | 商品图片存储桶：任何登录用户可覆盖/删除他人图片 | 中 |
| 9 | 商品编辑的云端 patch 不写 version，拉取后版本回退，冲突检测失真 | 中 |
| 10 | 迁移文件含明文管理员密码 Admin@2026!（按你的选择：仅提醒，不改密） | 提醒 |

## 一、客户端代码修复（src/）

### 1. src/ctx.tsx — 防止网络错误导致误登出清空数据
AppState 回前台 `refreshSession()` 失败时，仅当错误是会话失效类（token 过期/无效）才 `signOut()`；网络类错误（fetch/network/timeout）跳过，交给下次刷新。手动登出仍会清空本地（隐私正确）。

### 2. src/app/(auth)/sign-in.tsx — Web 端不再保存明文密码
原生端继续用 SecureStore（系统加密）保存；Web 端仅记住用户名，文案改为"记住用户名"，并清理已存在的遗留密码键。

### 3. src/lib/sync.ts — 同步队列一致性
- 业务失败的操作（如云端商品已被删除）：出队丢弃 + 一次性错误提示（云端为准），不再无限重试。
- 网络失败：保持入队重试（不变）。
- upsert 防旧覆盖：冲刷 products/categories 时用"云端 updated_at 不新于本地"的条件更新，云端更新 → 视为冲突丢弃，由随后的 pull() 以云端数据校准。
- 删除已无引用的 `useSyncCompleted` 死代码。

### 4. src/lib/database.ts — 版本一致性
updateProduct / softDeleteProduct / restoreProduct 的云端 patch 补上 `version` 字段（本地已 +1，云端同步写入，避免拉取后版本回退）。

## 二、新增数据库迁移 supabase/migrations/00009_harden_rls_rpc_storage.sql

（写代码文件；**应用到生产库需你执行**，见文末说明）

### 5. 收紧 RLS（保留注册，但破坏性操作仅管理员）
- products / categories：DELETE 仅 admin；INSERT/UPDATE 保持 authenticated（仓管员日常流程不受影响）
- stock_logs：DELETE 仅 admin（防清空审计轨迹）；INSERT/UPDATE 保持 authenticated
- inventory_sessions / inventory_items：DELETE 仅 admin；INSERT/UPDATE 保持 authenticated
- purchase_list：维持现状（低风险表）

### 6. RPC 权限与防伪
- perform_inbound / perform_outbound：`REVOKE ALL FROM anon, public; GRANT EXECUTE TO authenticated`（修复匿名可调用）
- 三个库存 RPC 内部强制 `p_operator_id := auth.uid()`（防伪造操作人），operator_name 以 profiles 表为准
- 全部 SECURITY DEFINER 函数补 `SET search_path = public`（防 search_path 劫持）

### 7. 存储桶策略
- 商品图片 UPDATE：仅对象 owner 可修改
- 商品图片 DELETE：仅 admin
- 上传保持 authenticated

## 三、需要你执行的操作（不包含在代码里）
1. 将 00009 迁移应用到生产库（`supabase db push` 或 Dashboard → SQL Editor 执行）
2. **尽快修改管理员默认密码**（Admin@2026! 已在仓库公开，任何拿到代码的人都能登录管理员；在用户管理界面或 Supabase 控制台修改）

## 四、验证
- `tsc --noEmit` 验证客户端 TypeScript 编译
- SQL 迁移逐句审查（新增迁移不依赖本地数据库即可审查）
- 不修改任何已应用的历史迁移文件（00001–00008 保持原样）