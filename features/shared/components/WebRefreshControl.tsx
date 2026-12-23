import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View, type RefreshControlProps } from 'react-native';

/**
 * Pull-to-refresh for the web build. react-native-web's own RefreshControl
 * renders a plain View and never calls onRefresh, so metro.config.js swaps this
 * in for every screen on web. iOS and Android keep the native control.
 */

const TRIGGER = 56;
const MAX_PULL = 84;

/** True when a touch here should pull the page: nothing under it is scrolled or handles its own drags. */
function canPullFrom(target: EventTarget | null, root: HTMLElement): boolean {
  let el = target as HTMLElement | null;
  while (el) {
    if (el.scrollTop > 0) return false;
    // Maps and other draggable surfaces opt out of browser touch handling.
    if (window.getComputedStyle(el).touchAction === 'none') return false;
    if (el === root) return true;
    el = el.parentElement;
  }
  return false;
}

export default function WebRefreshControl({
  children,
  style,
  refreshing,
  onRefresh,
  enabled = true,
}: RefreshControlProps & { children?: React.ReactNode }) {
  const rootRef = useRef<React.ElementRef<typeof View>>(null);
  const [pull, setPull] = useState(0);
  const latest = useRef({ refreshing, onRefresh, enabled });

  useEffect(() => {
    latest.current = { refreshing, onRefresh, enabled };
  });

  useEffect(() => {
    const root = rootRef.current as unknown as HTMLElement | null;
    if (!root?.addEventListener) return;
    let start: { x: number; y: number } | null = null;
    let distance = 0;

    const reset = () => {
      start = null;
      distance = 0;
      setPull(0);
    };
    const onStart = (e: TouchEvent) => {
      const { refreshing: busy, onRefresh: run, enabled: on } = latest.current;
      start =
        e.touches.length === 1 && on && run && !busy && canPullFrom(e.target, root)
          ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
          : null;
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (distance === 0 && (e.defaultPrevented || dy < 0 || Math.abs(dx) > Math.abs(dy))) {
        start = null;
        return;
      }
      if (e.cancelable) e.preventDefault();
      distance = Math.min(MAX_PULL, Math.max(0, dy * 0.5));
      setPull(distance);
    };
    const onEnd = () => {
      const run = !!start && distance >= TRIGGER;
      reset();
      if (run) latest.current.onRefresh?.();
    };

    root.addEventListener('touchstart', onStart, { passive: true });
    root.addEventListener('touchmove', onMove, { passive: false });
    root.addEventListener('touchend', onEnd);
    root.addEventListener('touchcancel', reset);
    return () => {
      root.removeEventListener('touchstart', onStart);
      root.removeEventListener('touchmove', onMove);
      root.removeEventListener('touchend', onEnd);
      root.removeEventListener('touchcancel', reset);
    };
  }, []);

  const visible = refreshing || pull > 0;

  return (
    <View ref={rootRef} style={style}>
      {children}
      {visible && (
        <View
          style={[styles.indicator, { top: refreshing ? 12 : pull - 36, opacity: refreshing ? 1 : Math.min(1, pull / TRIGGER) }]}
          accessibilityLabel="Refreshing"
        >
          <ActivityIndicator size="small" color="#111827" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  indicator: {
    position: 'absolute',
    alignSelf: 'center',
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F3EFE8',
    pointerEvents: 'none',
    zIndex: 10,
  },
});
