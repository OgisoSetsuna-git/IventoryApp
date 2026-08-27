import * as ImagePicker from 'expo-image-picker';
import { supabase } from '@/client/supabase';

const isWeb = process.env.EXPO_OS === 'web';

/** 商品图片存储桶（公开读，需先应用 00008 迁移创建） */
export const PRODUCT_IMG_BUCKET = 'appduakrzait3b5_product_images';

export interface PickedImage {
  uri: string;
  mimeType: string;
  fileName: string;
}

export interface UploadResult {
  url: string;
  /** true=已上传云端（永久保存）；false=仅保存在本机（重装/清理后可能丢失） */
  cloud: boolean;
}

/**
 * 打开图片选择器，返回可上传的图片信息。
 * 返回 null 表示用户取消。
 */
export async function pickProductImage(): Promise<PickedImage | null> {
  const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (status !== 'granted') return null;

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.7,
  });

  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  return {
    uri: asset.uri,
    mimeType: asset.mimeType ?? 'image/jpeg',
    fileName: asset.fileName ?? `product_${Date.now()}.jpg`,
  };
}

/**
 * 上传商品图片到云端存储，返回长期可用的公开 URL。
 * 商品图片改为云端 URL 后，换机 / 重装 / 升级都不会丢失；
 * 断网或存储未配置时回退为本地文件 URI（仅当前设备可见）。
 */
export async function uploadProductImage(img: PickedImage): Promise<UploadResult> {
  try {
    const res = await fetch(img.uri);
    const buf = await res.arrayBuffer();
    const ext =
      img.fileName.split('.').pop()?.toLowerCase() ||
      (img.mimeType === 'image/png' ? 'png' : 'jpg');
    const path = `products/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { data, error } = await supabase.storage
      .from(PRODUCT_IMG_BUCKET)
      .upload(path, buf, { contentType: img.mimeType, upsert: false });
    if (error) throw error;
    if (data?.path) {
      const { data: pub } = supabase.storage.from(PRODUCT_IMG_BUCKET).getPublicUrl(data.path);
      return { url: pub.publicUrl, cloud: true };
    }
    throw new Error('upload empty');
  } catch {
    // 离线或存储桶未创建：复制到本地 document 目录，至少当前设备可显示
    try {
      const { File, Paths } = await import('expo-file-system');
      const src = new File(img.uri);
      const dest = new File(Paths.document, `product_img_${Date.now()}${src.extension || '.jpg'}`);
      src.copy(dest);
      return { url: dest.uri, cloud: false };
    } catch {
      return { url: img.uri, cloud: false };
    }
  }
}
