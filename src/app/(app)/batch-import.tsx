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
      <View style={{ flex: 1, backgroundColor: theme.bg }}>
        <View style={{ backgroundColor: theme.card, paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
          <Pressable style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
            <X size={18} color={theme.primary} />
          </Pressable>
          <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text }}>导入结果</Text>
        </View>
        <ScrollView style={{ flex: 1, padding: 16 }}>
          <View style={{ backgroundColor: theme.card, borderRadius: 16, padding: 24, marginBottom: 16, alignItems: 'center', shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: theme.greenBg, alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
              <Check size={32} color={theme.green} />
            </View>
            <Text style={{ fontSize: 30, fontWeight: '700', color: theme.text }}>{results.success} 件</Text>
            <Text style={{ color: theme.sub, fontSize: 14, marginTop: 4 }}>导入成功</Text>
          </View>
          {results.failed.length > 0 && (
            <View style={{ backgroundColor: theme.card, borderRadius: 16, padding: 16, marginBottom: 16, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6, borderLeftWidth: 4, borderLeftColor: '#DE350B' }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#DE350B', marginBottom: 12 }}>失败 {results.failed.length} 件</Text>
              {results.failed.map((msg, i) => (
                <Text key={i} style={{ color: theme.sub, fontSize: 12, marginBottom: 6 }}>• {msg}</Text>
              ))}
            </View>
          )}
          <Pressable
            style={{ backgroundColor: theme.primary, paddingVertical: 16, borderRadius: 16, alignItems: 'center', marginTop: 8 }}
            onPress={() => router.back()}
          >
            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>完成</Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* Header */}
      <View style={{ backgroundColor: theme.card, paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <Pressable style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color={theme.primary} />
        </Pressable>
        <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text, flex: 1 }}>批量导入商品</Text>
      </View>

      <ScrollView style={{ flex: 1, padding: 16 }}>
        {/* 模板下载 + 文件导入 */}
        <View style={{ flexDirection: 'row', gap: 12, marginBottom: 16 }}>
          <Pressable style={{ flex: 1, backgroundColor: theme.card, borderRadius: 16, padding: 16, alignItems: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: theme.border }} onPress={handleTemplate}>
            <Download size={20} color={theme.primary} />
            <Text style={{ color: theme.text, fontSize: 14, fontWeight: '700', marginTop: 8 }}>下载模板</Text>
            <Text style={{ color: theme.sub, fontSize: 12, marginTop: 4 }}>含示例数据 CSV</Text>
          </Pressable>
          <Pressable style={{ flex: 1, backgroundColor: theme.card, borderRadius: 16, padding: 16, alignItems: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: theme.border }} onPress={handlePickFile}>
            <FileText size={20} color={theme.green} />
            <Text style={{ color: theme.text, fontSize: 14, fontWeight: '700', marginTop: 8 }}>选择 CSV 文件</Text>
            <Text style={{ color: theme.sub, fontSize: 12, marginTop: 4 }}>自动识别列映射</Text>
          </Pressable>
        </View>

        {/* 列映射面板（CSV 模式） */}
        {csv && (
          <View style={{ backgroundColor: theme.card, borderRadius: 16, padding: 16, marginBottom: 16, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <Check size={14} color={csv.mapping.name !== undefined && csv.mapping.code !== undefined ? theme.green : '#FF8B00'} />
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.text }}>
                列映射{csv.mapping.name !== undefined && csv.mapping.code !== undefined ? '（自动识别成功）' : '（请确认字段对应关系）'}
              </Text>
            </View>
            {FIELD_KEYS.map((field) => {
              const mapped = csv.mapping[field];
              return (
                <View key={field} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.border }}>
                  <Text style={{ fontSize: 14, color: theme.text, fontWeight: '500', width: 80 }}>{FIELD_LABELS[field]}{(field === 'name' || field === 'code') ? ' *' : ''}</Text>
                  <Pressable
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: theme.muted, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, flex: 1, marginLeft: 12 }}
                    onPress={() => {
                      // 循环切换映射列（简单交互，避免引入选择器组件）
                      const next = mapped === undefined ? 0 : (mapped + 1) % (csv.headers.length + 1);
                      updateMapping(field, next === csv.headers.length ? 0 : next);
                    }}
                  >
                    <Text style={{ fontSize: 14, color: theme.primary, flex: 1 }}>
                      {mapped === undefined ? '未映射（点击选择列）' : `第 ${mapped + 1} 列：${csv.headers[mapped] ?? ''}`}
                    </Text>
                    <ChevronDown size={14} color={theme.primary} />
                  </Pressable>
                </View>
              );
            })}
            <Text style={{ color: theme.sub, fontSize: 12, marginTop: 12, lineHeight: 16 }}>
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
          <View style={{ backgroundColor: theme.card, borderRadius: 16, overflow: 'hidden', marginBottom: 16, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.sub, textTransform: 'uppercase', letterSpacing: 0.8 }}>粘贴文本</Text>
              <Pressable style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 12, backgroundColor: theme.muted, borderRadius: 12 }} onPress={handlePaste}>
                <ClipboardPaste size={12} color={theme.primary} />
                <Text style={{ fontSize: 12, color: theme.primary, fontWeight: '600' }}>从剪贴板粘贴</Text>
              </Pressable>
            </View>
            <TextInput
              style={{ paddingHorizontal: 16, paddingBottom: 20, color: theme.text, fontSize: 14, minHeight: 140, textAlignVertical: 'top' }}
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
            style={{ paddingVertical: 16, borderRadius: 16, alignItems: 'center', marginBottom: 16, backgroundColor: pasteText.trim() ? theme.primary : theme.muted }}
            onPress={handleParse}
            disabled={!pasteText.trim()}
          >
            <Text style={{ fontWeight: '700', fontSize: 16, color: pasteText.trim() ? '#fff' : theme.sub }}>解析预览</Text>
          </Pressable>
        )}

        {/* 预览表格（含行内修正） */}
        {parsed && rows.length > 0 && (
          <View style={{ backgroundColor: theme.card, borderRadius: 16, overflow: 'hidden', marginBottom: 16 }}>
            <View style={{ paddingHorizontal: 16, paddingVertical: 12, backgroundColor: theme.muted, flexDirection: 'row' }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.sub, flex: 1 }}>名称 / 分类</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.sub, width: 64, textAlign: 'right' }}>库存</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.sub, width: 64, textAlign: 'right' }}>单价</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.sub, width: 40, textAlign: 'right' }}>状态</Text>
            </View>
            {rows.map((row, idx) => (
              <View key={idx} style={{ paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: idx > 0 ? 1 : 0, borderTopColor: theme.border, backgroundColor: row.error ? 'rgba(222,53,11,0.06)' : undefined }}>
                {editingRow === idx ? (
                  <View style={{ gap: 8, paddingVertical: 4 }}>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TextInput
                        style={{ flex: 1, backgroundColor: theme.muted, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, color: theme.text }}
                        placeholder="商品名称 *"
                        placeholderTextColor={theme.hint}
                        value={editDraft.name}
                        onChangeText={(v) => setEditDraft((d) => ({ ...d, name: v }))}
                      />
                      <TextInput
                        style={{ flex: 1, backgroundColor: theme.muted, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, color: theme.text }}
                        placeholder="商品编码 *"
                        placeholderTextColor={theme.hint}
                        value={editDraft.code}
                        onChangeText={(v) => setEditDraft((d) => ({ ...d, code: v }))}
                      />
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TextInput
                        style={{ flex: 1, backgroundColor: theme.muted, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, color: theme.text }}
                        placeholder="初始库存"
                        placeholderTextColor={theme.hint}
                        value={editDraft.stock}
                        onChangeText={(v) => setEditDraft((d) => ({ ...d, stock: v }))}
                        keyboardType="number-pad"
                      />
                      <TextInput
                        style={{ flex: 1, backgroundColor: theme.muted, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, color: theme.text }}
                        placeholder="单位（件/箱…）"
                        placeholderTextColor={theme.hint}
                        value={editDraft.unit}
                        onChangeText={(v) => setEditDraft((d) => ({ ...d, unit: v }))}
                      />
                      <TextInput
                        style={{ flex: 1, backgroundColor: theme.muted, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, color: theme.text }}
                        placeholder="单价"
                        placeholderTextColor={theme.hint}
                        value={editDraft.unit_price}
                        onChangeText={(v) => setEditDraft((d) => ({ ...d, unit_price: v }))}
                        keyboardType="decimal-pad"
                      />
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pressable style={{ flex: 1, backgroundColor: theme.primary, borderRadius: 10, paddingVertical: 8, alignItems: 'center' }} onPress={saveEdit}>
                        <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }}>保存</Text>
                      </Pressable>
                      <Pressable style={{ flex: 1, backgroundColor: theme.muted, borderRadius: 10, paddingVertical: 8, alignItems: 'center' }} onPress={() => setEditingRow(null)}>
                        <Text style={{ color: theme.sub, fontSize: 14, fontWeight: '700' }}>取消</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ flex: 1, paddingRight: 4 }}>
                      <Text style={{ fontSize: 14, fontWeight: '500', color: theme.text }} numberOfLines={1}>{row.name || '—'}</Text>
                      {row.error
                        ? <Text style={{ fontSize: 12, color: '#DE350B' }} numberOfLines={1}>{row.error}</Text>
                        : <Text style={{ fontSize: 12, color: theme.sub }} numberOfLines={1}>
                            {[row.code, row.category_name, row.unit ? `单位:${row.unit}` : null].filter(Boolean).join(' · ')}
                          </Text>}
                    </View>
                    <Text style={{ fontSize: 12, color: theme.text, width: 64, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{row.stock}</Text>
                    <Text style={{ fontSize: 12, width: 64, textAlign: 'right', fontVariant: ['tabular-nums'], color: row.unit_price != null ? theme.green : theme.faint }}>
                      {row.unit_price != null ? `¥${row.unit_price}` : '—'}
                    </Text>
                    <View style={{ width: 40, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 4 }}>
                      <Pressable hitSlop={6} onPress={() => startEdit(idx)}>
                        <Pencil size={13} color={theme.primary} />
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
            style={{ paddingVertical: 16, borderRadius: 16, alignItems: 'center', marginBottom: 32, backgroundColor: validCount > 0 ? theme.primary : theme.muted }}
            onPress={handleImport}
            disabled={importing || validCount === 0}
          >
            {importing
              ? <ActivityIndicator color="#fff" />
              : <Text style={{ fontWeight: '700', color: validCount > 0 ? '#fff' : theme.sub }}>
                  确认导入 {validCount} 件商品
                </Text>}
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}
