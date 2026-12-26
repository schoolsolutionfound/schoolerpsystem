import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '../common/Icons';
import { InlineSearchDropdown, type DropdownItem } from '../common/InlineSearchDropdown';
import { styles } from './reportStyles';

interface Props {
  label: string;
  value: string;
  options: DropdownItem[];
  placeholder: string;
  emptyText: string;
  icon: string;
  onSelect: (value: string) => void;
}

/** The dropdown at the top of a class report. */
export const ReportFilter: React.FC<Props> = ({ label, value, options, placeholder, emptyText, icon, onSelect }) => {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value)?.label;
  return (
    <>
      <View style={styles.filtersWrapper}>
        <View style={styles.filterCol}>
          <Text style={styles.filterLabel}>{label}</Text>
          <TouchableOpacity style={styles.filterBox} activeOpacity={0.8} onPress={() => setOpen(!open)}>
            <Text style={styles.filterVal} numberOfLines={1}>{current || (options.length ? placeholder : emptyText)}</Text>
            <Feather name={open ? 'chevron-up' : 'chevron-down'} size={14} color="#4B5563" />
          </TouchableOpacity>
        </View>
      </View>
      {open && (
        <View style={styles.inlineFilterWrapper}>
          <InlineSearchDropdown
            placeholder={placeholder}
            selectedValue={value}
            options={options}
            emptyText={emptyText}
            isOpen
            menuOnly
            onToggle={() => setOpen(false)}
            onSelect={(v) => {
              onSelect(v);
              setOpen(false);
            }}
            iconName={icon}
            iconType="material"
          />
        </View>
      )}
    </>
  );
};
