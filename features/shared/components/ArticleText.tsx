import React from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { FontFamily } from '../../../constants/fonts';

const URL_PATTERN = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/g;

function openLink(url: string) {
  Linking.openURL(url).catch(() => Alert.alert('Could Not Open Link', url));
}

function withLinks(text: string) {
  return text.split(URL_PATTERN).map((part, i) =>
    i % 2 === 1 ? (
      <Text key={i} style={styles.link} onPress={() => openLink(part)} accessibilityRole="link">
        {part}
      </Text>
    ) : (
      part
    ),
  );
}

/** Plain text laid out for reading: paragraphs, bullet and numbered lists, and links that open. */
export const ArticleText: React.FC<{ text: string }> = ({ text }) => (
  <View style={styles.article}>
    {text
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => line.trim())
      .map((line, i) => {
        if (!line) return null;
        const item = /^(?:([-*•])|(\d{1,3}[.)]))\s+(.+)$/.exec(line);
        if (!item) {
          return (
            <Text key={i} style={styles.paragraph} selectable>
              {withLinks(line)}
            </Text>
          );
        }
        return (
          <View key={i} style={styles.listItem}>
            <Text style={styles.marker}>{item[2] || '•'}</Text>
            <Text style={[styles.paragraph, styles.listText]} selectable>
              {withLinks(item[3])}
            </Text>
          </View>
        );
      })}
  </View>
);

const styles = StyleSheet.create({
  article: { gap: 10 },
  paragraph: { fontSize: 15, lineHeight: 25, fontFamily: FontFamily.regular, color: '#374151' },
  listItem: { flexDirection: 'row', gap: 8, paddingLeft: 4 },
  marker: { minWidth: 16, fontSize: 15, lineHeight: 25, fontFamily: FontFamily.bold, color: '#111827' },
  listText: { flex: 1 },
  link: { color: '#1D4ED8', textDecorationLine: 'underline' },
});
