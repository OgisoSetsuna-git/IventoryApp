import * as ExpoClipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import {AlertCircle, Check, ChevronDown, ClipboardPaste, Download, FileText, Pencil,
  X, 
} from 'lucide-react-native';
import { useState } from 'react';
import {ActivityIndicator,Pressable, ScrollView, Text, TextInput, 
  View, 
} from 'react-native';
import { useToast } from '@/components/ui/toast';
import type { BatchImportRow, ImportField } from '@/lib/database';
import {buildImportTemplate,createCategory,createProduct, getCategories, mapRowsToImport, 
  parseCsv, 
  parsePasteText, 
} from '@/lib/database';
import { useTheme } from '@/lib/use-theme';

const FIELD_LABELS: Record<ImportField, string> = {
  name: '商品名称',
  code: '商品编码',
  category: '分类',
  stock: '初始库存',
  threshold: '预警阈值',
  unit: '单位',
  unit_price: '单价',
};
const FIELD_KEYS: ImportField[] = ['name', 'code', 'category', 'stock', 'threshold', 'unit', 'unit_price'];

export default function BatchImportScreen() {
  const router = useRouter();
  const toast = useToast();
  const theme = useTheme();
  const [pasteText, setPasteText] = useState('');
  const [rows, setRows] = useState<BatchImportRow[]>([]);
  const [parsed, setParsed] = useState(false);
  const [importing, setImporting] = useState(false);
  const [results, setResults] = useState<{ success: number; failed: string[] } | null>(null);
  // CSV 模式
  const [csv, setCsv] = useState<{ headers: string[]; rows: string[][]; mapping: Partial<Record<ImportField, number>>; fileName: string } | null>(null);
  const [editingRow, setEditingRow] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState({ name: '', code: '', stock: '', unit: '', unit_price: '' });

  // ---- 下载 CSV 模板 ----
  const handleTemplate = async () => {
    const content = buildImportTemplate();
    if (process.env.EXPO_OS === 'web') {
      const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = '商品批量导入模板.csv';
      a.click();
      URL.revokeObjectURL(url);
      toast.show('模板已下载，可直接用 Excel 编辑', 'success');
    } else {
      const { File, Paths } = await import('expo-file-system');
      const Sharing = await import('expo-sharing');
      const file = new File(Paths.cache, 'import_template.csv');
      file.write('\uFEFF' + content);
      if (typeof Sharing?.isAvailableAsync === 'function' && await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: '保存导入模板' });
      } else {
        toast.show('当前设备不支持分享，文件已写入缓存目录', 'info');
      }
    }
  };

  // ---- 选择 CSV 文件 ----
  const handlePickFile = async () => {
    try {
      let text: string;
      if (process.env.EXPO_OS === 'web') {
        // Web: input[type=file] 选择文件
        text = await new Promise<string>((resolve, reject) => {
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = '.csv,.txt,.tsv';
          input.onchange = () => {
            const file = input.files?.[0];
            if (!file) return reject(new Error('未选择文件'));
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result ?? ''));
            reader.onerror = () => reject(new Error('读取文件失败'));
            reader.readAsText(file, 'utf-8');
          };
          input.click();
        });
      } else {
        const res = await DocumentPicker.getDocumentAsync({ type: ['text/*', 'text/csv', 'text/tab-separated-values', 'application/vnd.ms-excel', '*/*'] });
        if (res.canceled) return;
        const asset = res.assets[0];
        const { File } = await import('expo-file-system');
        const f = new File(asset.uri);
        text = await f.text();
      }

      const parsedCsv = parseCsv(text);
      if (!parsedCsv.headers.length || !parsedCsv.rows.length) {
        toast.show('文件为空或无法识别分隔符（支持逗号/Tab）', 'error');
        return;
      }
      setCsv({
        headers: parsedCsv.headers,
        rows: parsedCsv.rows,
        mapping: parsedCsv.mapping,
        fileName: process.env.EXPO_OS === 'web' ? 'CSV 文件' : '文件',
      });
      setRows([]);
      setParsed(false);
      if (parsedCsv.allMapped) applyMapping(parsedCsv.mapping);
    } catch (e: unknown) {
      toast.show(e instanceof Error ? e.message : '读取文件失败', 'error');
    }
  };

  // ---- 应用映射生成预校验行 ----
  const applyMapping = (mapping: Partial<Record<ImportField, number>>) => {
    if (!csv) return;
    const mapped = mapRowsToImport(csv.rows, mapping);
    setRows(mapped);
    setParsed(true);
  };

  const updateMapping = (field: ImportField, colIdx: number) => {
    if (!csv) return;
    const mapping = { ...csv.mapping, [field]: colIdx };
    setCsv({ ...csv, mapping });
    if (mapping.name !== undefined && mapping.code !== undefined) applyMapping(mapping);
  };

  // ---- 在线修正某行 ----
  const startEdit = (idx: number) => {
    const r = rows[idx];
    setEditingRow(idx);
    setEditDraft({
      name: r.name,
      code: r.code,
      stock: String(r.stock),
      unit: r.unit ?? '',
      unit_price: r.unit_price != null ? String(r.unit_price) : '',
    });
  };

  const saveEdit = () => {
    if (editingRow === null) return;
    const idx = editingRow;
    const name = editDraft.name.trim();
    const code = editDraft.code.trim();
    const stock = parseInt(editDraft.stock.replace(/[^0-9]/g, ''), 10);
    const unitPriceNum = parseFloat(editDraft.unit_price.replace(/[^0-9.]/g, ''));
    setRows((prev) => prev.map((r, i) => {
      if (i !== idx) return r;
      const next: BatchImportRow = {
        ...r,
        name,
        code,
        stock: isNaN(stock) ? 0 : stock,
        unit: editDraft.unit.trim() || undefined,
        unit_price: editDraft.unit_price.trim() ? (isNaN(unitPriceNum) ? null : unitPriceNum) : undefined,
      };
      delete next.error;
      if (!next.name) next.error = '商品名称不能为空';
      else if (!next.code) next.error = '商品编码不能为空';
      else if (next.stock < 0) next.error = '库存数量不可为负数';
      else if (next.unit_price != null && next.unit_price < 0) next.error = '单价不可为负数';
      return next;
    }));
    setEditingRow(null);
  };

  // ---- 粘贴文本解析 ----
  const handlePaste = async () => {
    const text = await ExpoClipboard.getStringAsync();
    if (text) setPasteText(text);
  };

  const handleParse = () => {
    if (!pasteText.trim()) return;
    setRows(parsePasteText(pasteText));
    setParsed(true);
    setCsv(null);
  };

  const handleImport = async () => {
    setImporting(true);
    const failed: string[] = [];
    let success = 0;
    const cats = await getCategories();
    const catMap = new Map(cats.map((c) => [c.name.toLowerCase(), c.id]));

    for (const row of rows) {
      if (row.error) { failed.push(`${row.name || '未知'}：${row.error}`); continue; }
      try {
        let catId: string | null = null;
        let catName: string | null = null;
        if (row.category_name?.trim()) {
          const lname = row.category_name.trim().toLowerCase();
          if (catMap.has(lname)) {
            catId = catMap.get(lname)!;
            catName = row.category_name.trim();
          } else {
            try {
              const newCat = await createCategory(row.category_name.trim());
              catId = newCat.id;
              catName = newCat.name;
              catMap.set(lname, catId);
            } catch {
              const existing = cats.find((c) => c.name.toLowerCase() === lname);
              if (existing) { catId = existing.id; catName = existing.name; }
            }
          }
        }
        await createProduct({
          name: row.name,
          code: row.code,
          category_id: catId,
          category_name: catName,
          stock: row.stock,
          warning_threshold: row.warning_threshold,
          unit: row.unit,
          unit_price: row.unit_price ?? null,
        });
        success++;
      } catch (e: any) {
        failed.push(`${row.name}：${e.message ?? '导入失败'}`);
      }
    }
    setImporting(false);
    setResults({ success, failed });
  };

  const validCount = rows.filter((r) => !r.error).length;
  const errorCount = rows.length - validCount;

  if (results) {
    return (
      <View className="flex-1 bg-background">
        <View className="bg-card pt-14 pb-4 px-4 flex-row items-center gap-3 shadow-sm shadow-black/5">
          <Pressable className="w-9 h-9 bg-muted rounded-xl items-center justify-center active:opacity-70" onPress={() => router.back()}>
            <X size={18} color="#1677FF" />
          </Pressable>
          <Text className="text-xl font-bold text-foreground">导入结果</Text>
        </View>
        <ScrollView className="flex-1 p-4">
          <View className="bg-card rounded-2xl p-6 mb-4 items-center shadow-sm shadow-black/5">
            <View className="w-16 h-16 rounded-full bg-green-50 items-center justify-center mb-3">
              <Check size={32} color="#22C55E" />
            </View>
            <Text className="text-3xl font-bold text-foreground">{results.success} 件</Text>
            <Text className="text-muted-foreground text-sm mt-1">导入成功</Text>
          </View>
          {results.failed.length > 0 && (
            <View className="bg-card rounded-2xl p-4 mb-4 shadow-sm shadow-black/5 border-l-4 border-destructive">
              <Text className="text-sm font-bold text-destructive mb-3">失败 {results.failed.length} 件</Text>
              {results.failed.map((msg, i) => (
                <Text key={i} className="text-muted-foreground text-xs mb-1.5">• {msg}</Text>
              ))}
            </View>
          )}
          <Pressable
            className="bg-primary py-4 rounded-2xl items-center mt-2 active:opacity-80"
            onPress={() => router.back()}
          >
            <Text className="text-white font-bold text-base">完成</Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-background">
      {/* Header */}
      <View className="bg-card pt-14 pb-4 px-4 flex-row items-center gap-3 shadow-sm shadow-black/5">
        <Pressable className="w-9 h-9 bg-muted rounded-xl items-center justify-center active:opacity-70" onPress={() => router.back()}>
          <X size={18} color="#1677FF" />
        </Pressable>
        <Text className="text-xl font-bold text-foreground flex-1">批量导入商品</Text>
      </View>

      <ScrollView className="flex-1 p-4">
        {/* 模板下载 + 文件导入 */}
        <View className="flex-row gap-3 mb-4">
          <Pressable className="flex-1 bg-card rounded-2xl p-4 items-center border border-dashed border-border active:opacity-70" onPress={handleTemplate}>
            <Download size={20} color="#1677FF" />
            <Text className="text-foreground text-sm font-bold mt-2">下载模板</Text>
            <Text className="text-muted-foreground text-xs mt-1">含示例数据 CSV</Text>
          </Pressable>
          <Pressable className="flex-1 bg-card rounded-2xl p-4 items-center border border-dashed border-border active:opacity-70" onPress={handlePickFile}>
            <FileText size={20} color={theme.green} />
            <Text className="text-foreground text-sm font-bold mt-2">选择 CSV 文件</Text>
            <Text className="text-muted-foreground text-xs mt-1">自动识别列映射</Text>
          </Pressable>
        </View>

        {/* 列映射面板（CSV 模式） */}
        {csv && (
          <View className="bg-card rounded-2xl p-4 mb-4 shadow-sm shadow-black/5">
            <View className="flex-row items-center gap-2 mb-3">
              <Check size={14} color={csv.mapping.name !== undefined && csv.mapping.code !== undefined ? theme.green : '#FF8B00'} />
              <Text className="text-xs font-bold text-foreground">
                列映射{csv.mapping.name !== undefined && csv.mapping.code !== undefined ? '（自动识别成功）' : '（请确认字段对应关系）'}
              </Text>
            </View>
            {FIELD_KEYS.map((field) => {
              const mapped = csv.mapping[field];
              return (
                <View key={field} className="flex-row items-center justify-between py-2 border-b border-border">
                  <Text className="text-sm text-foreground font-medium w-20">{FIELD_LABELS[field]}{(field === 'name' || field === 'code') ? ' *' : ''}</Text>
                  <Pressable
                    className="flex-row items-center gap-1 bg-muted rounded-lg px-3 py-2 flex-1 ml-3 active:opacity-70"
                    onPress={() => {
                      // 循环切换映射列（简单交互，避免引入选择器组件）
                      const next = mapped === undefined ? 0 : (mapped + 1) % (csv.headers.length + 1);
                      updateMapping(field, next === csv.headers.length ? 0 : next);
                    }}
                  >
                    <Text className="text-sm text-primary flex-1">
                      {mapped === undefined ? '未映射（点击选择列）' : `第 ${mapped + 1} 列：${csv.headers[mapped] ?? ''}`}
                    </Text>
                    <ChevronDown size={14} color="#1677FF" />
                  </Pressable>
                </View>
              );
            })}
            <Text className="text-muted-foreground text-xs mt-3 leading-4">
              点击右侧循环切换对应列。识别到表头「{csv.headers.slice(0, 4).join(' / ')}{csv.headers.length > 4 ? '…' : ''}」
            </Text>
          </View>
        )}

        {parsed && rows.length > 0 && (
          <View style={{
            borderRadius: 16, padding: 16, marginBottom: 16, flexDirection: 'row', alignItems: 'center', gap: 12,
            backgroundColor: errorCount > 0 ? 'rgba(222,53,11,0.06)' : theme.greenBg,
            borderWidth: 1, borderColor: errorCount > 0 ? 'rgba(222,53,11,0.25)' : theme.green + '55',
          }}>
            <AlertCircle size={18} color={errorCount > 0 ? '#DE350B' : theme.green} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: errorCount > 0 ? '#DE350B' : theme.green }}>
                {errorCount > 0 ? `发现 ${errorCount} 行数据异常，请修正后再导入` : '全部数据校验通过'}
              </Text>
              <Text style={{ fontSize: 11, color: theme.hint, marginTop: 2 }}>共 {rows.length} 行 · 可导入 {validCount} 行 · 异常 {errorCount} 行</Text>
            </View>
          </View>
        )}

        {/* 格式说明（粘贴模式） */}
        {!csv && (
          <View style={{ backgroundColor: theme.primaryBg, borderRadius: 16, padding: 16, marginBottom: 16, borderLeftWidth: 4, borderLeftColor: theme.primary }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: theme.primary + '22', alignItems: 'center', justifyContent: 'center' }}>
                <AlertCircle size={13} color={theme.primary} />
              </View>
              <Text style={{ fontSize: 11, fontWeight: '700', color: theme.primary, letterSpacing: 0.8, textTransform: 'uppercase' }}>粘贴模式格式</Text>
            </View>
            <Text style={{ fontSize: 12, color: theme.sub, lineHeight: 20, marginBottom: 8 }}>每行一件商品，列之间用 Tab 分隔：</Text>
            <View style={{ backgroundColor: theme.card, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8 }}>
              <Text style={{ fontSize: 11, fontWeight: '600', color: theme.text }}>名称 [Tab] 编码 [Tab] 分类 [Tab] 初始库存 [Tab] 预警阈值</Text>
            </View>
            <Text style={{ fontSize: 11, color: theme.hint, lineHeight: 18 }}>示例：A4复印纸 [Tab] PAPER-001 [Tab] 办公用品 [Tab] 500 [Tab] 50</Text>
          </View>
        )}

        {/* 粘贴区域（仅粘贴模式） */}
        {!csv && (
          <View className="bg-card rounded-2xl overflow-hidden mb-4 shadow-sm shadow-black/5">
            <View className="flex-row items-center justify-between px-4 pt-4 pb-2">
              <Text className="text-xs font-bold text-muted-foreground uppercase tracking-wider">粘贴文本</Text>
              <Pressable className="flex-row items-center gap-1.5 py-1.5 px-3 bg-muted rounded-xl active:opacity-70" onPress={handlePaste}>
                <ClipboardPaste size={12} color="#1677FF" />
                <Text className="text-xs text-primary font-semibold">从剪贴板粘贴</Text>
              </Pressable>
            </View>
            <TextInput
              className="px-4 pb-5 text-foreground text-sm min-h-[140px]"
              placeholder="在此粘贴 Tab 分隔的文本..."
              placeholderTextColor={theme.hint}
              value={pasteText}
              onChangeText={(v) => { setPasteText(v); setParsed(false); setRows([]); }}
              multiline
              textAlignVertical="top"
            />
          </View>
        )}

        {/* 解析按钮（粘贴模式） */}
        {!csv && !parsed && (
          <Pressable
            className={`py-4 rounded-2xl items-center mb-4 active:opacity-80 ${pasteText.trim() ? 'bg-primary' : 'bg-muted'}`}
            onPress={handleParse}
            disabled={!pasteText.trim()}
          >
            <Text className={`font-bold text-base ${pasteText.trim() ? 'text-white' : 'text-muted-foreground'}`}>解析预览</Text>
          </Pressable>
        )}

        {/* 预览表格（含行内修正） */}
        {parsed && rows.length > 0 && (
          <View className="bg-card rounded-2xl overflow-hidden mb-4">
            <View className="px-4 py-3 bg-muted flex-row">
              <Text className="text-xs font-bold text-muted-foreground flex-1">名称 / 分类</Text>
              <Text className="text-xs font-bold text-muted-foreground w-16 text-right">库存</Text>
              <Text className="text-xs font-bold text-muted-foreground w-16 text-right">单价</Text>
              <Text className="text-xs font-bold text-muted-foreground w-10 text-right">状态</Text>
            </View>
            {rows.map((row, idx) => (
              <View key={idx} className={`px-4 py-3 ${idx > 0 ? 'border-t border-border' : ''} ${row.error ? 'bg-destructive/5' : ''}`}>
                {editingRow === idx ? (
                  <View className="gap-2 py-1">
                    <View className="flex-row gap-2">
                      <TextInput
                        className="flex-1 bg-muted rounded-lg px-3 py-2 text-sm text-foreground"
                        placeholder="商品名称 *"
                        placeholderTextColor={theme.hint}
                        value={editDraft.name}
                        onChangeText={(v) => setEditDraft((d) => ({ ...d, name: v }))}
                      />
                      <TextInput
                        className="flex-1 bg-muted rounded-lg px-3 py-2 text-sm text-foreground"
                        placeholder="商品编码 *"
                        placeholderTextColor={theme.hint}
                        value={editDraft.code}
                        onChangeText={(v) => setEditDraft((d) => ({ ...d, code: v }))}
                      />
                    </View>
                    <View className="flex-row gap-2">
                      <TextInput
                        className="flex-1 bg-muted rounded-lg px-3 py-2 text-sm text-foreground"
                        placeholder="初始库存"
                        placeholderTextColor={theme.hint}
                        value={editDraft.stock}
                        onChangeText={(v) => setEditDraft((d) => ({ ...d, stock: v }))}
                        keyboardType="number-pad"
                      />
                      <TextInput
                        className="flex-1 bg-muted rounded-lg px-3 py-2 text-sm text-foreground"
                        placeholder="单位（件/箱…）"
                        placeholderTextColor={theme.hint}
                        value={editDraft.unit}
                        onChangeText={(v) => setEditDraft((d) => ({ ...d, unit: v }))}
                      />
                      <TextInput
                        className="flex-1 bg-muted rounded-lg px-3 py-2 text-sm text-foreground"
                        placeholder="单价"
                        placeholderTextColor={theme.hint}
                        value={editDraft.unit_price}
                        onChangeText={(v) => setEditDraft((d) => ({ ...d, unit_price: v }))}
                        keyboardType="decimal-pad"
                      />
                    </View>
                    <View className="flex-row gap-2">
                      <Pressable className="flex-1 bg-primary rounded-lg py-2 items-center active:opacity-70" onPress={saveEdit}>
                        <Text className="text-white text-sm font-bold">保存</Text>
                      </Pressable>
                      <Pressable className="flex-1 bg-muted rounded-lg py-2 items-center active:opacity-70" onPress={() => setEditingRow(null)}>
                        <Text className="text-muted-foreground text-sm font-bold">取消</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View className="flex-row items-center">
                    <View className="flex-1 pr-1">
                      <Text className="text-sm font-medium text-foreground" numberOfLines={1}>{row.name || '—'}</Text>
                      {row.error
                        ? <Text className="text-xs text-destructive" numberOfLines={1}>{row.error}</Text>
                        : <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                            {[row.code, row.category_name, row.unit ? `单位:${row.unit}` : null].filter(Boolean).join(' · ')}
                          </Text>}
                    </View>
                    <Text className="text-xs text-foreground w-16 text-right" style={{ fontVariant: ['tabular-nums'] }}>{row.stock}</Text>
                    <Text className="text-xs w-16 text-right" style={{ fontVariant: ['tabular-nums'], color: row.unit_price != null ? theme.green : theme.faint }}>
                      {row.unit_price != null ? `¥${row.unit_price}` : '—'}
                    </Text>
                    <View className="w-10 flex-row justify-end items-center gap-1">
                      <Pressable hitSlop={6} onPress={() => startEdit(idx)}>
                        <Pencil size={13} color="#1677FF" />
                      </Pressable>
                      {row.error
                        ? <AlertCircle size={14} color="#DE350B" />
                        : <Check size={14} color={theme.green} />}
                    </View>
                  </View>
                )}
              </View>
            ))}
          </View>
        )}

        {parsed && rows.length > 0 && (
          <Pressable
            className={`py-4 rounded-2xl items-center active:opacity-80 mb-8 ${validCount > 0 ? 'bg-primary' : 'bg-muted'}`}
            onPress={handleImport}
            disabled={importing || validCount === 0}
          >
            {importing
              ? <ActivityIndicator color="#fff" />
              : <Text className={`font-bold ${validCount > 0 ? 'text-primary-foreground' : 'text-muted-foreground'}`}>
                  确认导入 {validCount} 件商品
                </Text>}
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}
