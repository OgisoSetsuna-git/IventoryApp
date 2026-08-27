import { useRouter } from 'expo-router';
import { ChevronDown, HelpCircle, MessageSquare, X } from 'lucide-react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { supabase } from '@/client/supabase';
import { PressableScale } from '@/components/ui/pressable-scale';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/ctx';
import { translateError } from '@/lib/errors';
import { useKeyboardHeight } from '@/lib/use-keyboard';
import { useTheme } from '@/lib/use-theme';

const FAQS = [
  {
    q: '如何发起一次入库操作？',
    a: '点击首页「入库」快捷按钮，或在底部导航切换到入库页，搜索并选择商品后输入数量，选择备注类型，确认即可完成入库。',
  },
  {
    q: '出库时提示"库存不足"怎么办？',
    a: '请检查商品的实际库存。离线模式下可能存在未同步的数据，建议先联网同步后重试；如数据异常可发起盘点核查。',
  },
  {
    q: '如何批量导入商品信息？',
    a: '进入「我的」→「管理员功能」→「批量导入商品」，按照页面提示下载模板，填写完成后上传 Excel 文件即可批量导入。',
  },
  {
    q: '盘点期间可以正常入出库吗？',
    a: '盘点执行期间系统会临时锁定入库和出库操作，盘点确认完成后自动解锁。建议在业务空闲时段（如下班后）发起盘点。',
  },
  {
    q: '如何设置库存预警阈值？',
    a: '在编辑商品页面，可以为每个商品单独设置「库存预警值」，当实际库存低于该值时首页和商品页将自动标记为预警状态。',
  },
  {
    q: '数据会保存在本地还是云端？',
    a: '应用同时支持本地 SQLite 存储和云端 Supabase 同步。离线时数据先存本地，联网后自动同步至云端，保障数据安全。',
  },
] as const;

function FaqItem({ faq }: { faq: { q: string; a: string } }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <PressableScale
      style={{ backgroundColor: theme.card, borderRadius: 14, marginBottom: 8, overflow: 'hidden' }}
      onPress={() => setOpen(!open)}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, gap: 10 }}>
        <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: theme.text, fontFamily: 'Nunito_600SemiBold' }}>{faq.q}</Text>
        <ChevronDown size={16} color={theme.hint} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
      </View>
      {open && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 16, borderTopWidth: 0.5, borderTopColor: theme.divider }}>
          <Text style={{ fontSize: 13, color: theme.sub, lineHeight: 22, marginTop: 10 }}>{faq.a}</Text>
        </View>
      )}
    </PressableScale>
  );
}

export default function HelpScreen() {
  const router = useRouter();
  const theme = useTheme();
  const toast = useToast();
  const { session } = useSession();
  const [feedback, setFeedback] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const keyboardHeight = useKeyboardHeight();

  const submitFeedback = async () => {
    if (!feedback.trim() || submitting) return;
    setSubmitting(true);
    try {
      // 写入云端 feedback 表，开发者可在 Supabase 控制台
      // Table Editor → feedback 表中查看全部反馈
      const { error } = await supabase.from('feedback').insert({
        content: feedback.trim(),
        user_id: session?.user?.id ?? null,
        username: session?.user?.email?.replace('@miaoda.com', '') ?? null,
      });
      if (error) throw error;
      toast.show('感谢您的反馈，我们会认真查看！', 'success');
      setFeedback('');
    } catch (e: any) {
      toast.show('提交失败：' + translateError(e?.message ?? String(e)), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: theme.bg }}>
      {/* 头部 */}
      <View style={{ paddingTop: 56, paddingBottom: 16, paddingHorizontal: 16, backgroundColor: theme.card, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: theme.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 6 }}>
        <PressableScale style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }} onPress={() => router.back()}>
          <X size={18} color="#0052CC" />
        </PressableScale>
        <HelpCircle size={20} color="#FF8B00" />
        <Text style={{ fontSize: 20, fontWeight: '700', color: theme.text, fontFamily: 'Nunito_700Bold' }}>帮助反馈</Text>
      </View>

      <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 + (Platform.OS === 'android' ? keyboardHeight : 0) }}>
        {/* 常见问题 */}
        <View style={{ paddingHorizontal: 16, marginTop: 20 }}>
          <Text style={{ fontSize: 12, fontWeight: '700', color: theme.hint, letterSpacing: 1, marginBottom: 12 }}>常见问题</Text>
          {FAQS.map((faq, i) => <FaqItem key={i} faq={faq} />)}
        </View>

        {/* 意见反馈 */}
        <View style={{ paddingHorizontal: 16, marginTop: 20 }}>
          <Text style={{ fontSize: 12, fontWeight: '700', color: theme.hint, letterSpacing: 1, marginBottom: 12 }}>意见反馈</Text>
          <View style={{ backgroundColor: theme.card, borderRadius: 16, padding: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <MessageSquare size={18} color="#0052CC" />
              <Text style={{ fontSize: 15, fontWeight: '600', color: theme.text, fontFamily: 'Nunito_600SemiBold' }}>告诉我们您的想法</Text>
            </View>
            <TextInput
              style={{ backgroundColor: theme.muted, borderRadius: 12, padding: 14, fontSize: 14, color: theme.text, minHeight: 100, textAlignVertical: 'top' }}
              placeholder="描述您遇到的问题或改进建议..."
              placeholderTextColor={theme.hint}
              value={feedback}
              onChangeText={setFeedback}
              multiline
            />
            <Text style={{ fontSize: 11, color: theme.hint, marginTop: 8, lineHeight: 16 }}>
              提交后开发者可在管理后台（Supabase 数据表 feedback）中查看，感谢支持！
            </Text>
            <PressableScale
              style={{ marginTop: 12, backgroundColor: feedback.trim() ? '#0052CC' : '#E4E7EC', paddingVertical: 13, borderRadius: 12, alignItems: 'center', opacity: submitting ? 0.6 : 1 }}
              onPress={submitFeedback}
              disabled={!feedback.trim() || submitting}
            >
              <Text style={{ color: feedback.trim() ? '#fff' : '#97A0AF', fontWeight: '700', fontSize: 15, fontFamily: 'Nunito_700Bold' }}>{submitting ? '提交中...' : '提交反馈'}</Text>
            </PressableScale>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
