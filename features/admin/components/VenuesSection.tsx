import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { createVenueApi, deleteVenueApi, fetchVenuesApi, updateVenueApi } from '../../../api/campus';
import type { ListOptionRow } from '../../../api/accounts';
import { MenuCard, MoneyButton, moneyStyles } from '../../shared/components/fees/moneyUi';
import { OptionSheet } from '../../shared/components/OptionSheet';

const VENUE_API = { create: createVenueApi, update: updateVenueApi, remove: deleteVenueApi };

/** The halls and rooms offered when someone plans an event. */
export function VenuesSection({ refreshKey }: { refreshKey?: number }) {
  const [venues, setVenues] = useState<ListOptionRow[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<ListOptionRow | 'new' | null>(null);

  const load = useCallback(() => {
    fetchVenuesApi()
      .then((rows) => {
        setVenues(rows);
        setError('');
      })
      .catch((e: any) => setError(e?.message || 'Could not load the venues.'));
  }, []);
  useEffect(load, [load, refreshKey]);

  return (
    <View style={styles.wrap}>
      <Text style={moneyStyles.label}>The principal picks from these when planning an event.</Text>
      {error ? (
        <TouchableOpacity onPress={load}>
          <Text style={styles.error}>{error} Tap to try again.</Text>
        </TouchableOpacity>
      ) : null}
      {venues?.length ? (
        <MenuCard
          items={venues.map((v) => ({
            key: v.key,
            icon: 'map-marker-outline' as const,
            title: v.label,
            sub: v.active ? undefined : 'Hidden',
            onPress: () => setEditing(v),
          }))}
        />
      ) : null}
      {venues && !venues.length ? <Text style={moneyStyles.label}>No venues added yet.</Text> : null}
      <View style={styles.add}>
        <MoneyButton icon="plus" label="Add venue" onPress={() => setEditing('new')} />
      </View>
      {editing ? (
        <OptionSheet
          item={editing}
          noun="venue"
          placeholder="e.g. Main Auditorium"
          hideLabel="Hide from new events"
          renameNote="Events already planned keep the old name."
          deleteNote="It will no longer be offered for events."
          api={VENUE_API}
          onSaved={setVenues}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  add: { flexDirection: 'row' },
  error: { fontSize: 13, color: '#B91C1C' },
});
