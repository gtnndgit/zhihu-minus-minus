import React, { useCallback, useEffect, useRef } from 'react';
import {
  ActionSheetIOS,
  Dimensions,
  Platform,
  StyleSheet,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import * as Haptics from 'expo-haptics';
import RootSiblings from 'react-native-root-siblings';
import { CommentBubbleIcon } from '@/components/CommentBubbleIcon';

// 自用改造：悬浮评论胶囊 v2（阅读页，仅 iOS）。
// 常态：短按进评论区（maxDuration 200ms 判定，零额外依赖）、按住拖动
// （松手吸附最近边缘）、长按 0.3s 出 ActionSheetIOS 原生菜单
// （赞同/反对/收藏/导出/系统分享/标题链接/复制链接/复制 Markdown）。
// 挂载：useFloatingCapsule(answerId, handlers) —— handlers 必须引用稳定
// （调用方用 useMemo 包一层），否则第二个 effect 每次渲染都会 update。
// v1 范围（按需求）：不做滚动跟随/滚动淡出。

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');
const CAPSULE_SIZE = 48;
const EDGE_MARGIN = 12;

export type FloatingCapsuleHandlers = {
  onOpenComments: (answerId: string) => void;
  onUpvote: (answerId: string) => void;
  onDownvote: (answerId: string) => void;
  onFavorite: (answerId: string) => void;
  onExport: (answerId: string) => void;
  onSystemShare: (answerId: string) => void;
  onShareTitleAndLink: (answerId: string) => void;
  onCopyLink: (answerId: string) => void;
  onCopyMarkdown: (answerId: string) => void;
};

type Props = { answerId: string } & FloatingCapsuleHandlers;

const MENU_LABELS = [
  '赞同',
  '反对',
  '收藏',
  '导出回答',
  '系统分享',
  '分享标题与链接',
  '复制链接',
  '复制 Markdown',
  '取消',
];
const CANCEL_INDEX = MENU_LABELS.length - 1;
const ACTIONS: Array<keyof FloatingCapsuleHandlers> = [
  'onUpvote',
  'onDownvote',
  'onFavorite',
  'onExport',
  'onSystemShare',
  'onShareTitleAndLink',
  'onCopyLink',
  'onCopyMarkdown',
];

export function FloatingCommentCapsule(props: Props) {
  const { answerId } = props;

  const translateX = useSharedValue(SCREEN_W - CAPSULE_SIZE - EDGE_MARGIN);
  const translateY = useSharedValue(SCREEN_H * 0.6);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const opacity = useSharedValue(0.6);

  const snapToEdge = useCallback((x: number) => {
    'worklet';
    const goRight = x > SCREEN_W / 2;
    translateX.value = withSpring(
      goRight ? SCREEN_W - CAPSULE_SIZE - EDGE_MARGIN : EDGE_MARGIN,
      { damping: 18, stiffness: 180 },
    );
  }, [translateX]);

  const openMenu = useCallback(() => {
    ActionSheetIOS.showActionSheetWithOptions(
      { options: MENU_LABELS, cancelButtonIndex: CANCEL_INDEX },
      (selectedIndex) => {
        const key = ACTIONS[selectedIndex];
        if (key) props[key](answerId);
      },
    );
  }, [answerId, props]);

  const panGesture = Gesture.Pan()
    .minDistance(6) // 留出判定余地，避免和长按抢
    .onStart(() => {
      startX.value = translateX.value;
      startY.value = translateY.value;
      opacity.value = 1;
    })
    .onUpdate((e) => {
      translateX.value = startX.value + e.translationX;
      translateY.value = Math.min(
        Math.max(startY.value + e.translationY, 60),
        SCREEN_H - CAPSULE_SIZE - 80,
      );
    })
    .onEnd(() => {
      snapToEdge(translateX.value);
      opacity.value = withSpring(0.6);
    });

  const tapGesture = Gesture.Tap()
    .maxDuration(200)
    .onEnd(() => {
      runOnJS(Haptics.selectionAsync)();
      runOnJS(props.onOpenComments)(answerId);
    });

  const longPressGesture = Gesture.LongPress()
    .minDuration(300)
    .maxDistance(15) // 超出容差视为想拖动，不触发菜单
    .onStart(() => {
      runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Medium);
      runOnJS(openMenu)();
    });

  // 三者互斥：谁先满足条件谁触发，不会同时响应
  const composed = Gesture.Exclusive(longPressGesture, panGesture, tapGesture);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
    ],
    opacity: opacity.value,
  }));

  return (
    <GestureDetector gesture={composed}>
      <Animated.View style={[styles.capsule, animatedStyle]}>
        <CommentBubbleIcon size={24} />
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * 在阅读页挂载悬浮胶囊（root-siblings 渲染，独立于页面树）。
 * handlers 必须引用稳定（调用方 useMemo），否则 update effect 每次渲染都触发。
 */
export function useFloatingCapsule(
  answerId: string,
  handlers: FloatingCapsuleHandlers,
  enabled = true,
) {
  const siblingRef = useRef<RootSiblings | null>(null);

  useEffect(() => {
    if (!enabled || !answerId) return;
    siblingRef.current = new RootSiblings(
      <FloatingCommentCapsule answerId={answerId} handlers={handlers} />,
    );
    return () => siblingRef.current?.destroy();
    // handlers 的后续变化由下方 update effect 处理，不重建兄弟节点
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answerId, enabled]);

  useEffect(() => {
    if (!enabled || !answerId) return;
    siblingRef.current?.update(
      <FloatingCommentCapsule answerId={answerId} handlers={handlers} />,
    );
  }, [answerId, enabled, handlers]);
}

const styles = StyleSheet.create({
  capsule: {
    position: 'absolute',
    width: CAPSULE_SIZE,
    height: CAPSULE_SIZE,
    borderRadius: CAPSULE_SIZE / 2,
    backgroundColor: 'rgba(0,0,0,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6 },
      android: { elevation: 6 },
    }),
  },
});
