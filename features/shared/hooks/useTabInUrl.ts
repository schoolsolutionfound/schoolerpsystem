import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

/**
 * Web only: keeps the open tab in the address (?tab=library) so refreshing the
 * browser returns to the same tab instead of the role's first one.
 *
 * Pass `restore` on screens that do not read the `tab` param themselves.
 */
export function useTabInUrl<T extends string>(activeTab: T, restore?: (tab: T) => void) {
  const router = useRouter();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const firstRun = useRef(true);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (firstRun.current) {
      firstRun.current = false;
      if (restore && typeof tab === 'string' && tab && tab !== activeTab) restore(tab as T);
      return;
    }
    if (tab !== activeTab) router.setParams({ tab: activeTab });
    // Only a tab change should write the address; param changes are handled by the screens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);
}
