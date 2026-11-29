import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, Text, View } from 'react-native';
import { C } from '@/lib/theme';
import { Icon } from './Icon';
import { VoiceState } from '@/lib/voice';

export function MicButton({ state, level, onPress, size = 116, label }: { state: VoiceState; level: number; onPress: () => void; size?: number; label?: string }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const lvl = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (state !== 'idle') {
      const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: true }));
      loop.start();
      return () => { loop.stop(); pulse.setValue(0); };
    }
  }, [state, pulse]);

  useEffect(() => {
    Animated.timing(lvl, { toValue: level, duration: 140, useNativeDriver: true }).start();
  }, [level, lvl]);

  const bg = state === 'recording' ? C.mic : state === 'processing' ? C.brandDark : C.brand;
  return (
    <View style={{ alignItems: 'center', gap: 12 }}>
      <View style={{ width: size * 1.7, height: size * 1.7, alignItems: 'center', justifyContent: 'center' }}>
        {state !== 'idle' && (
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute', width: size, height: size, borderRadius: size, backgroundColor: bg,
              opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }),
              transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }],
            }}
          />
        )}
        {state === 'recording' && (
          <Animated.View
            pointerEvents="none"
            style={{ position: 'absolute', width: size, height: size, borderRadius: size, backgroundColor: bg, opacity: 0.25, transform: [{ scale: lvl.interpolate({ inputRange: [0, 1], outputRange: [1.05, 1.45] }) }] }}
          />
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label || 'Microphone'}
          onPress={onPress}
          disabled={state === 'processing'}
          style={({ pressed }) => ({
            width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center',
            transform: [{ scale: pressed ? 0.95 : 1 }], shadowColor: bg, shadowOpacity: 0.4, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6,
          })}
        >
          {state === 'processing' ? <ActivityIndicator color="#fff" size="large" /> : <Icon name={state === 'recording' ? 'stop' : 'mic'} size={size * 0.42} color="#fff" stroke={2.2} />}
        </Pressable>
      </View>
      {label ? <Text style={{ fontSize: 16, fontWeight: '600', color: state === 'recording' ? C.mic : C.sub, textAlign: 'center' }}>{label}</Text> : null}
    </View>
  );
}

/** Small inline mic for search bars / dashboards */
export function MiniMic({ state, onPress }: { state: VoiceState; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={state === 'processing'} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: state === 'recording' ? C.mic : C.brand, alignItems: 'center', justifyContent: 'center' }}>
      {state === 'processing' ? <ActivityIndicator color="#fff" /> : <Icon name={state === 'recording' ? 'stop' : 'mic'} size={22} color="#fff" />}
    </Pressable>
  );
}
