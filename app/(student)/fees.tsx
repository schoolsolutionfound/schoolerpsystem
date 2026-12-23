import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { UnifiedHeader } from '../../features/shared/components/layout/UnifiedHeader';
import { StudentHomeFeeSummary } from '../../features/student/components/StudentHomeFeeSummary';

export default function StudentFeesScreen() {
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
        <StudentHomeFeeSummary />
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
