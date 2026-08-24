import * as ImagePicker from 'expo-image-picker';

const isWeb = process.env.EXPO_OS === 'web';

/**
 * 打开图片选择器，返回可持久使用的本地 URI（native）或 base64 data URI（web）。
 * 返回 null 表示用户取消。
 */
export async function pickProductImage(): Promise<string | null> {
  const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (status !== 'granted') return null;

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.7,
    base64: isWeb,
  });

  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];

  if (isWeb) {
    // Web 预览环境：blob URL 不持久，改用 base64 data URI
    if (asset.base64) return `data:image/jpeg;base64,${asset.base64}`;
    return asset.uri;
  }

  // Native：用 expo-file-system v55 新 API 复制到 document 目录持久化
  try {
    const { File, Paths } = await import('expo-file-system');
    const src = new File(asset.uri);
    const dest = new File(Paths.document, `product_img_${Date.now()}${src.extension || '.jpg'}`);
    src.copy(dest);
    return dest.uri;
  } catch {
    return asset.uri;
  }
}
