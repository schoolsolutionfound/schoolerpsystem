import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { UnifiedHeader } from '../../features/shared/components/layout/UnifiedHeader';
import { ParentHomeFeeSummary } from '../../features/parent/components/ParentHomeFeeSummary';

export default function ParentFeesScreen() {
  const router = useRouter();

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <UnifiedHeader
          title="Fees"
          onBackPress={() => router.back()}
          onMenuPress={() => router.back()}
          onNotificationsPress={() => router.push('/notifications')}
        />
        <ParentHomeFeeSummary />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAF8F5',
  },
  safe: {
    flex: 1,
  },
});
