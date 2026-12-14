import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';

export type ReceiptSource = 'camera' | 'library';

/**
 * Lets the user take/choose a photo and copies it into the app's document folder
 * (the picker's own copy lives in cache and can be cleared by the system).
 * Returns the saved file URI, or null if cancelled.
 */
export async function pickReceipt(source: ReceiptSource): Promise<string | null> {
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Camera permission needed', 'Allow camera access in your phone settings to photograph receipts.');
      return null;
    }
    result = await ImagePicker.launchCameraAsync({ quality: 0.6 });
  } else {
    result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6 });
  }
  if (result.canceled) return null;

  const picked = new File(result.assets[0].uri);
  const dir = new Directory(Paths.document, 'receipts');
  dir.create({ intermediates: true, idempotent: true });
  const saved = new File(dir, `receipt-${Date.now()}${picked.extension || '.jpg'}`);
  await picked.copy(saved);
  return saved.uri;
}

/** Best-effort removal of a saved receipt photo. */
export function deleteReceipt(uri: string | null | undefined) {
  if (!uri) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // a leftover image is harmless
  }
}
