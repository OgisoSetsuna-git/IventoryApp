# 八项修复方案

## 1. "标记已下单"提示失败（purchase-list.tsx + errors.ts）
- **根因**：云端 `purchase_list.status` 的 CHECK 约束尚未放行 `ordered`（需要先执行迁移 **00010**）。代码层面同时加固：
  - `handleOrdered` 失败时**回滚本地状态**（不再显示为在途）+ toast 显示具体错误（`translateError`）；
  - `errors.ts` 增加 CHECK 约束错误的中文翻译（"数据状态不符合规则…"）。

## 2. 分类删除后重建同名提示重复（迁移 00011）
- **根因**：云端 `categories.name` 有 UNIQUE 约束，而删除是软删除（is_deleted=1），已删除的"1"仍占用名字 → 重建同名 INSERT 被拒。
- **修复**：迁移 00011 —— 删除 categories 上 name 的 UNIQUE 约束（按 pg_constraint 匹配，幂等），改为**部分唯一索引** `UNIQUE INDEX ... ON categories(name) WHERE is_deleted = 0`（仅未删除分类不可重名）。客户端查重逻辑已按 is_deleted 过滤，无需改动。

## 3. 商品大图列表放大 + 金额突出（products.tsx）
- 卡片高度 minHeight 76 → **92**，图片 56 → **64**；
- 右侧信息顺序改为：**单价（¥xx，18 号大字、绿色加粗）→ 总值（11 号次要）→ 库存数（16 号，状态色）**——金额最突出，库存其次。

## 4/6. 对话框黑暗模式白底（alert-dialog.tsx 公共组件）
- **根因**：AlertDialogContent 依赖 NativeWind CSS 变量（bg-background 等），经 Portal/FullWindowOverlay 渲染时在部分设备上不随 dark 模式切换 → 白底。
- **修复**：alert-dialog.tsx 的 Content/Title/Description/Cancel/Action **全部改为显式主题色**（useTheme：card 底、text 字、muted 次按钮、primary 主按钮），不依赖 CSS 变量。一次性修复：分类删除、退出登录、出/入库确认、清空确认等所有对话框的黑暗模式。

## 5. 数量减少按钮黑暗模式看不清（StepperInput.tsx + inbound.tsx）
- StepperInput 禁用态图标颜色 `theme.hint` → **`theme.sub`**（更亮）；
- 入库页 -5/+5 快捷按钮从写死浅色改为主题色：`-` 按钮 theme.muted/theme.sub，`+` 按钮 theme.primaryBg/theme.primary。

## 7. "库存状态良好"看不清（home.tsx + empty-state.tsx）
- **根因**：home 的绿色卡片背景 `#E3FCEF` 写死浅色（dark 下亮白字浅绿底）；EmptyState 标题 `#172B4D` 写死深色（dark 下深字深底）。
- **修复**：home 卡片背景 → `theme.greenBg`、图标 → `theme.green`；EmptyState 组件整体主题化（标题 theme.text、描述 theme.sub、图标 theme.hint、边框 theme.border）——所有使用 EmptyState 的页面（含补货建议的"库存状态良好"）一并修复。

## 8. 补货建议与入库联动（database.ts）
- 确认：补货建议页（replenishment.tsx）本身**没有**入库按钮，只有"加入待采购清单"（无需改动）；
- **入库超阈值自动清理**：`performInbound` 入库成功后，若新库存 **> 预警阈值**，自动删除 `purchase_list` 中该商品的**待采购（pending）条目**（复用 deletePurchaseItem，在线删云端 / 离线入队，重放一致）。

## 验证
- `tsc --noEmit` 通过；
- 迁移 00011 幂等可重跑。

## 需要你执行
- **00010 迁移**（采购清单 ordered 状态，问题 1 的根因）和 **00011 迁移**（分类重名，问题 2）都需在 SQL Editor 执行。