import { Alert, Platform } from 'react-native';

export interface PickedReceiptAsset {
  uri: string;
  mimeType: string;
}

interface ImagePickerLike {
  requestMediaLibraryPermissionsAsync: () => Promise<{ granted: boolean }>;
  requestCameraPermissionsAsync: () => Promise<{ granted: boolean }>;
  launchImageLibraryAsync: (options: {
    mediaTypes?: string[];
    quality?: number;
  }) => Promise<{ canceled: boolean; assets?: { uri: string; mimeType?: string | null }[] }>;
  launchCameraAsync: (options: {
    quality?: number;
  }) => Promise<{ canceled: boolean; assets?: { uri: string; mimeType?: string | null }[] }>;
}

function loadImagePicker(): ImagePickerLike | null {
  try {
    // Dynamic require so existing dev clients without expo-image-picker compiled in never crash.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-image-picker') as ImagePickerLike;
    if (typeof mod?.launchImageLibraryAsync === 'function') {
      return mod;
    }
    return null;
  } catch {
    return null;
  }
}

export async function pickReceiptImage(
  source: 'library' | 'camera',
): Promise<PickedReceiptAsset | null> {
  const picker = loadImagePicker();
  if (!picker) {
    Alert.alert(
      'Native rebuild required',
      'Install expo-image-picker and rebuild your dev client to attach receipt photos.',
    );
    return null;
  }

  if (source === 'camera' && Platform.OS !== 'web') {
    const perm = await picker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Camera permission needed', 'Allow camera access in Settings to snap receipts.');
      return null;
    }
    const result = await picker.launchCameraAsync({ quality: 0.72 });
    if (result.canceled || !result.assets?.[0]?.uri) return null;
    return {
      uri: result.assets[0].uri,
      mimeType: result.assets[0].mimeType ?? 'image/jpeg',
    };
  }

  if (Platform.OS !== 'web') {
    const perm = await picker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Photos permission needed', 'Allow photo library access to attach receipts.');
      return null;
    }
  }

  const result = await picker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.72,
  });
  if (result.canceled || !result.assets?.[0]?.uri) return null;
  return {
    uri: result.assets[0].uri,
    mimeType: result.assets[0].mimeType ?? 'image/jpeg',
  };
}

export async function uploadReceiptToConvex(
  uploadUrl: string,
  asset: PickedReceiptAsset,
): Promise<string> {
  const fileResponse = await fetch(asset.uri);
  const blob = await fileResponse.blob();
  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'Content-Type': asset.mimeType },
    body: blob,
  });
  if (!uploadRes.ok) {
    throw new Error('Could not upload receipt image.');
  }
  const data = (await uploadRes.json()) as { storageId?: string };
  if (!data.storageId) {
    throw new Error('Upload succeeded without a storage ID.');
  }
  return data.storageId;
}
