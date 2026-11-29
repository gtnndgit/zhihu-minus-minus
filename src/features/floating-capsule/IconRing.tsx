import React, { useMemo } from 'react';
import { StyleSheet, Text } from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons/Ionicons';
import Svg, { Circle } from 'react-native-svg';
import {
  RING_ICON_META,
  type RingIcon,
  type RingIconKey,
} from './types';
import { ICON_SIZE } from './ringLayout';

type Props = {
  icons: RingIcon[];
  /** 拖选时手指当前悬停的图标（无 = null） */
  activeKey: RingIconKey | null;
  /** 各 toggle 图标的当前态（驱动染色） */
  voted: number;
  collected: boolean;
  centerX: number;
  centerY: number;
  onExecute: (key: RingIconKey) => void;
};

/** 图标是否处于「已激活」态（赞同/反对/收藏的染色） */
function isToggleActive(key: RingIconKey, voted: number, collected: boolean) {
  if (key === 'upvote') return voted === 1;
  if (key === 'downvote') return voted === -1;
  if (key === 'favorite') return collected;
  return false;
}

export function IconRing({
  icons,
  activeKey,
  voted,
  collected,
  centerX,
  centerY,
  onExecute,
}: Props) {
  return (
    <>
      {/* 背景引导圆环，纯装饰，帮助用户感知可拖动范围 */}
      <Svg
        style={StyleSheet.absoluteFill}
        width="100%"
        height="100%"
        pointerEvents="none"
      >
        <Circle
          cx={centerX}
          cy={centerY}
          r={90}
          stroke="rgba(255,255,255,0.15)"
          strokeWidth={1}
          fill="none"
        />
      </Svg>

      {icons.map((icon) => {
        const isActive = icon.key === activeKey;
        const meta = RING_ICON_META[icon.key];
        const toggleActive = isToggleActive(icon.key, voted, collected);
        return (
          <ManagedRingIcon
            key={icon.key}
            icon={icon}
            isActive={isActive}
            iconName={
              (toggleActive ? meta.iconActive : meta.icon) as keyof typeof Ionicons.mapping
            }
            label={meta.label}
            toggleActive={toggleActive}
            centerX={centerX}
            centerY={centerY}
            onExecute={onExecute}
          />
        );
      })}
    </>
  );
}

interface ManagedRingIconProps {
  icon: RingIcon;
  isActive: boolean;
  iconName: keyof typeof Ionicons.mapping;
  label: string;
  toggleActive: boolean;
  centerX: number;
  centerY: number;
  onExecute: (key: RingIconKey) => void;
}

// 单个图标：点按执行 + 高亮缩放（位置由布局静态给出，选择由拖选/点按两条路径触发）
function ManagedRingIcon({
  icon,
  isActive,
  iconName,
  label,
  toggleActive,
  centerX,
  centerY,
  onExecute,
}: ManagedRingIconProps) {
  const scale = useAnimatedStyle(() => ({
    transform: [{ scale: withSpring(isActive ? 1.3 : 1) }],
  }));

  const tap = useMemo(
    () =>
      Gesture.Tap()
        .runOnJS(true)
        .onEnd(() => {
          runOnJS(onExecute)(icon.key);
        }),
    [onExecute, icon.key],
  );

  return (
    <GestureDetector gesture={tap}>
      <Animated.View
        style={[
          styles.iconSlot,
          scale,
          {
            left: centerX + icon.x - ICON_SIZE / 2,
            top: centerY + icon.y - ICON_SIZE / 2,
            backgroundColor: isActive
              ? 'rgba(255,255,255,0.9)'
              : 'rgba(0,0,0,0.75)',
          },
        ]}
      >
        <Ionicons
          name={iconName}
          size={18}
          color={isActive ? '#000000' : toggleActive ? '#ff7a45' : '#ffffff'}
        />
        <Text style={[styles.label, isActive && styles.labelActive]}>
          {label}
        </Text>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  iconSlot: {
    position: 'absolute',
    width: ICON_SIZE,
    height: ICON_SIZE,
    borderRadius: ICON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    position: 'absolute',
    top: ICON_SIZE + 1,
    fontSize: 9,
    color: '#ffffff',
    backgroundColor: '#000000aa',
    paddingHorizontal: 4,
    borderRadius: 4,
    overflow: 'hidden',
  },
  labelActive: {
    color: '#000000',
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
});
