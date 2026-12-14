import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

export default function Receipt() {
  const { uri } = useLocalSearchParams<{ uri: string }>();
  return (
    <View style={styles.body}>
      <Image source={{ uri }} style={{ flex: 1 }} contentFit="contain" accessibilityLabel="Receipt photo" />
    </View>
  );
}

const styles = StyleSheet.create({ body: { flex: 1, backgroundColor: '#000' } });
