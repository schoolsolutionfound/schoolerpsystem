import React, { useSyncExternalStore } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, type AlertButton } from 'react-native';
import { BorderRadius } from '../../../constants/theme';
import { FontFamily } from '../../../constants/fonts';
import { closeAppDialog, getCurrentAppDialog, subscribeAppDialog } from '../../../utils/appDialog';

/** Shows Alert.alert messages on web in the app's own style. Mounted once in app/_layout.tsx. */
export const AppDialogHost: React.FC = () => {
  const dialog = useSyncExternalStore(subscribeAppDialog, getCurrentAppDialog, getCurrentAppDialog);
  if (!dialog) return null;

  const { id, title, message, buttons } = dialog;
  const cancel = buttons.find((b) => b.style === 'cancel');
  const primary = buttons.find((b) => b.style !== 'cancel');
  const stacked = buttons.length > 2;
  // Cancel goes first in a row and last in a stack.
  const others = buttons.filter((b) => b !== cancel);
  const ordered = cancel ? (stacked ? [...others, cancel] : [cancel, ...others]) : others;

  // Tapping outside or pressing Escape cancels. With no cancel button it only
  // closes a message that has a single button, and still runs that button.
  const dismiss = () => {
    if (cancel) closeAppDialog(id, cancel);
    else if (buttons.length === 1) closeAppDialog(id, buttons[0]);
  };

  const renderButton = (button: AlertButton, index: number) => {
    const danger = button.style === 'destructive';
    const filled = danger || button === primary;
    return (
      <Pressable
        key={index}
        accessibilityRole="button"
        onPress={() => closeAppDialog(id, button)}
        style={({ pressed }) => [
          styles.button,
          !stacked && styles.buttonInRow,
          filled && (danger ? styles.buttonDanger : styles.buttonPrimary),
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.buttonText, danger && styles.buttonTextDanger]}>{button.text || 'OK'}</Text>
      </Pressable>
    );
  };

  return (
    <Modal key={id} visible transparent animationType="fade" onRequestClose={dismiss}>
      <Pressable style={styles.backdrop} onPress={dismiss} accessible={false}>
        <Pressable style={styles.card} onPress={() => {}} accessible={false}>
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          {message ? (
            <ScrollView style={styles.messageScroll}>
              <Text style={styles.message}>{message}</Text>
            </ScrollView>
          ) : null}
          <View style={[styles.actions, !stacked && styles.actionsRow]}>{ordered.map(renderButton)}</View>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(17, 24, 39, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: BorderRadius.modal,
    borderWidth: 1,
    borderColor: '#F3EFE8',
    padding: 20,
  },
  title: {
    fontSize: 17,
    fontFamily: FontFamily.bold,
    color: '#111827',
  },
  messageScroll: {
    maxHeight: 280,
    flexGrow: 0,
    marginTop: 8,
  },
  message: {
    fontSize: 14,
    fontFamily: FontFamily.regular,
    color: '#4B5563',
    lineHeight: 21,
  },
  actions: {
    gap: 10,
    marginTop: 20,
  },
  actionsRow: {
    flexDirection: 'row',
  },
  button: {
    minHeight: 44,
    borderRadius: BorderRadius.button,
    borderWidth: 1,
    borderColor: '#E8E5DC',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  buttonInRow: {
    flex: 1,
  },
  buttonPrimary: {
    backgroundColor: '#FDC836',
    borderColor: '#FDC836',
  },
  buttonDanger: {
    backgroundColor: '#DC2626',
    borderColor: '#DC2626',
  },
  buttonText: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
    color: '#111827',
    textAlign: 'center',
  },
  buttonTextDanger: {
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.85,
  },
});
