import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { AlertTriangle, CheckCircle, Clock, Database, Download, Upload, X } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { exportAllData, importAllData } from '@/lib/database';
import { useTheme } from '@/lib/use-theme';

function formatNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function BackupScreen() {
  const router = useRouter();
  const theme = useTheme();
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  // 待确认的恢复 JSON（展示确认弹窗）
  const [pendingJson, setPendingJson] = useState<string | null>(null);
  const [pendingInfo, setPendingInfo] = useState<{ categories: number; products: number; logs: number } | null>(null);

  // ---- 导出备份 ----
  const handleExport = async () => {
    setExporting(true);
    try {
      const json = await exportAllData();
      const filename = `warehouse_backup_${Date.now()}.json`;

      if (process.env.EXPO_OS === 'web') {
        // Web: 触发浏览器下载
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        const file = new File(Paths.cache, filename);
        file.write(json);
        // expo-sharing 原生模块可能不可用（如预览环境），防御性判断
        let shared = false;
        try {
          if (typeof Sharing?.isAvailableAsync === 'function') {
            shared = await Sharing.isAvailableAsync();
          }
        } catch {
          shared = false;
        }
        if (shared) {
          await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: '保存备份文件' });
        } else {
          toast.show('当前设备不支持分享，文件已保存到应用缓存目录', 'info');
        }
      }
      setLastBackup(formatNow());
      toast.show('备份成功，请妥善保存文件', 'success');
    } catch (e: unknown) {
      toast.show((e instanceof Error ? e.message : '备份失败'), 'error');
    } finally {
      setExporting(false);
    }
  };

  // ---- 选择恢复文件 ----
  const handlePickFile = async () => {
    try {
      let json: string;
      if (process.env.EXPO_OS === 'web') {
        json = await new Promise<string>((resolve, reject) => {
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = 'application/json,.json';
          input.onchange = async () => {
            const file = input.files?.[0];
            if (!file) { reject(new Error('未选择文件')); return; }
            resolve(await file.text());
          };
          input.click();
        });
      } else {
        const result = await DocumentPicker.getDocumentAsync({
          type: ['application/json', 'text/plain'],
          copyToCacheDirectory: true,
        });
        if (result.canceled) return;
        const picked = new File(result.assets[0].uri);
        json = await picked.text();
      }

      // 预解析，展示摘要让用户确认
      const parsed = JSON.parse(json);
      if (!parsed.version || !parsed.data) throw new Error('备份文件格式不正确');
      const d = parsed.data;
      setPendingInfo({
        categories: (d.categories ?? []).length,
        products: (d.products ?? []).length,
        logs: (d.stock_logs ?? []).length,
      });
      setPendingJson(json);
    } catch (e: unknown) {
      toast.show((e instanceof Error ? e.message : '读取文件失败'), 'error');
    }
  };

  // ---- 确认恢复 ----
  const doRestore = async () => {
    if (!pendingJson) return;
    setImporting(true);
    const json = pendingJson;
    setPendingJson(null);
    setPendingInfo(null);
    try {
      const result = await importAllData(json);
      toast.show(`恢复完成：${result.products} 商品，${result.logs} 条日志`, 'success');
    } catch (e: unknown) {
      toast.show((e instanceof Error ? e.message : '恢复失败'), 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* 头部 */}
      <View style={{ paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, backgroundColor: theme.card, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color="#0052CC" />
        </PressableScale>
        <Database size={20} color={theme.green} />
        <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text, fontFamily: 'Nunito_700Bold' }}>数据备份</Text>
      </View>

      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 40 }}>

        {/* 状态卡片 */}
        <View style={{ marginHorizontal: 16, marginTop: 20, backgroundColor: theme.card, borderRadius: 18, padding: 24, alignItems: 'center', gap: 12 }}>
          <View style={{ width: 68, height: 68, borderRadius: 34, backgroundColor: lastBackup ? '#E3FCEF' : '#F0F2F5', alignItems: 'center', justifyContent: 'center' }}>
            {lastBackup ? <CheckCircle size={34} color={theme.green} /> : <Clock size={34} color={theme.hint} />}
          </View>
          <Text style={{ fontSize: 17, fontWeight: '700', color: theme.text, fontFamily: 'Nunito_700Bold' }}>
            {lastBackup ? '本次备份成功' : '尚未备份'}
          </Text>
          <Text style={{ fontSize: 13, color: theme.hint, textAlign: 'center', lineHeight: 20 }}>
            {lastBackup ? `备份时间：${lastBackup}` : '建议定期导出备份，防止数据意外丢失'}
          </Text>
        </View>

        {/* 操作按钮 */}
        <View style={{ marginHorizontal: 16, marginTop: 16, gap: 12 }}>
          <PressableScale
            style={{ backgroundColor: '#0052CC', paddingVertical: 16, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}
            onPress={handleExport}
            disabled={exporting}
          >
            {exporting ? <ActivityIndicator color="#fff" size="small" /> : <Download size={18} color="#fff" />}
            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16, fontFamily: 'Nunito_700Bold' }}>
              {exporting ? '导出中...' : '导出备份'}
            </Text>
          </PressableScale>

          <PressableScale
            style={{ backgroundColor: theme.card, paddingVertical: 16, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: '#DFE1E6', opacity: importing ? 0.6 : 1 }}
            onPress={handlePickFile}
            disabled={importing}
          >
            {importing ? <ActivityIndicator color={theme.sub} size="small" /> : <Upload size={18} color={theme.sub} />}
            <Text style={{ color: theme.sub, fontWeight: '700', fontSize: 16, fontFamily: 'Nunito_600SemiBold' }}>
              {importing ? '恢复中...' : '从备份恢复'}
            </Text>
          </PressableScale>
        </View>

        <Text style={{ fontSize: 12, color: theme.hint, paddingHorizontal: 16, paddingTop: 14, lineHeight: 20 }}>
          备份文件为 JSON 格式，包含商品、分类和操作日志。恢复操作将覆盖全部当前数据，请谨慎操作。
        </Text>

        {/* 恢复确认弹窗 */}
        {pendingInfo && (
          <View style={{ margin: 16, backgroundColor: theme.card, borderRadius: 16, padding: 20, borderWidth: 1.5, borderColor: '#FF8B00' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <AlertTriangle size={20} color="#FF8B00" />
              <Text style={{ fontSize: 16, fontWeight: '700', color: theme.text, fontFamily: 'Nunito_700Bold' }}>确认覆盖数据？</Text>
            </View>
            <Text style={{ fontSize: 13, color: theme.sub, lineHeight: 22, marginBottom: 16 }}>
              即将导入：{pendingInfo.categories} 个分类、{pendingInfo.products} 个商品、{pendingInfo.logs} 条日志。{'\n'}
              当前全部数据将被<Text style={{ color: '#DE350B', fontWeight: '700' }}>永久覆盖</Text>，此操作不可撤销。
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PressableScale
                style={{ flex: 1, backgroundColor: theme.muted, paddingVertical: 12, borderRadius: 12, alignItems: 'center' }}
                onPress={() => { setPendingJson(null); setPendingInfo(null); }}
              >
                <Text style={{ color: theme.sub, fontWeight: '600', fontFamily: 'Nunito_600SemiBold' }}>取消</Text>
              </PressableScale>
              <PressableScale
                style={{ flex: 1, backgroundColor: '#DE350B', paddingVertical: 12, borderRadius: 12, alignItems: 'center' }}
                onPress={doRestore}
              >
                <Text style={{ color: '#fff', fontWeight: '700', fontFamily: 'Nunito_700Bold' }}>确认覆盖</Text>
              </PressableScale>
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}
