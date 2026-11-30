import * as Haptics from 'expo-haptics';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Dimensions, Platform, StyleSheet, View } from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { CommentBubbleIcon } from '@/components/CommentBubbleIcon';
import { useColorScheme } from '@/components/useColorScheme';
import { useSettingsStore } from '@/store/useSettingsStore';
import { IconRing } from './IconRing';
import {
  RING_ICON_KEYS,
  RING_ICON_META,
  type FloatingCapsuleProps,
  type RingIcon,
  type RingIconKey,
} from './types';
import { findNearestIcon, getRingLayout } from './ringLayout';

// 自用改造：悬浮评论胶囊 v3（阅读页，仅 iOS）。
// 常态：短按进评论区（maxDuration 200ms 判定）、按住拖动（松手吸附最近边缘）。
// 长按 0.3s：以胶囊为圆心展开图标环（自绘，非 ActionSheet），
// 手指拖到图标上高亮、松手执行；松手在空白处 = 取消；环粘滞保持，
// 点图标或点空白也能操作。执行后环收起。
// worklet 纪律（Run #14/16/17 三轮崩溃的教训）：
//   - worklet 内只引用解构出的变量、共享值、数学与 Reanimated 原生函数
//   - 一切 JS 侧逻辑通过 runOnJS 桥接
//   - props 整体绝不进 worklet

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');
const CAPSULE_SIZE = 48;
const EDGE_MARGIN = 12;

const KEY_TO_HANDLER: Record<
  RingIconKey,
  keyof Omit<FloatingCapsuleProps, 'answerId' | 'voted' | 'collected'>
> = {
  upvote: 'onUpvote',
  downvote: 'onDownvote',
  favorite: 'onFavorite',
  share: 'onShare',
  more: 'onMore',
};

export function FloatingCommentCapsule(props: FloatingCapsuleProps) {
  // 短按闪退修复：提前把回调解构出来，worklet 内不碰 props 整体
  const {
    answerId,
    onOpenComments,
    onUpvote,
    onDownvote,
    onFavorite,
    onShare,
    onMore,
    voted = 0,
    collected = false,
  } = props;

  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const capsulePosition = useSettingsStore((state) => state.capsulePosition);
  const updateSettings = useSettingsStore((state) => state.updateSettings);

  const translateX = useSharedValue(
    capsulePosition?.x ?? SCREEN_W - CAPSULE_SIZE - EDGE_MARGIN,
  );
  const translateY = useSharedValue(capsulePosition?.y ?? SCREEN_H * 0.6);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const opacity = useSharedValue(0.6);
  const menuOpenV = useSharedValue(0);
  // 长按手势自身是否已激活（UI 线程同步置位，无 runOnJS 时延）
  const hasActivatedV = useSharedValue(0);
  const touchStartX = useSharedValue(0);
  const touchStartY = useSharedValue(0);

  // persist 的 SecureStore 水合是异步的：store 位置就绪后同步一次
  // （仅当用户本次会话尚未拖动过，避免覆盖正在进行的交互）
  const userMovedRef = useRef(false);
  useEffect(() => {
    if (userMovedRef.current || !capsulePosition) return;
    translateX.value = capsulePosition.x;
    translateY.value = capsulePosition.y;
  }, [capsulePosition, translateX, translateY]);

  const [menuOpen, setMenuOpen] = useState(false);
  const [ringIcons, setRingIcons] = useState<RingIcon[]>([]);
  const [ringCenter, setRingCenter] = useState({ x: 0, y: 0 });
  const [activeKey, setActiveKey] = useState<RingIconKey | null>(null);
  const activeKeyRef = useRef<RingIconKey | null>(null);

  // 松手吸附 + 位置持久化。内部调用 updateSettings（纯 JS 函数），
  // 因此本函数必须是 JS 侧函数，从手势 worklet 里通过 runOnJS 调用。
  const snapToEdge = useCallback(
    (x: number, y: number) => {
      userMovedRef.current = true;
      const goRight = x > SCREEN_W / 2;
      const targetX = goRight
        ? SCREEN_W - CAPSULE_SIZE - EDGE_MARGIN
        : EDGE_MARGIN;
      translateX.value = withSpring(targetX, {
        damping: 18,
        stiffness: 180,
      });
      translateY.value = y;
      void updateSettings({
        capsulePosition: { x: targetX, y },
      });
    },
    [translateX, translateY, updateSettings],
  );

  const closeRing = useCallback(() => {
    setMenuOpen(false);
    menuOpenV.value = 0;
    setActiveKey(null);
    activeKeyRef.current = null;
  }, [menuOpenV]);

  const executeRingKey = useCallback(
    (key: RingIconKey) => {
      closeRing();
      const handlerKey = KEY_TO_HANDLER[key];
      const handler = handlerKey ? props[handlerKey] : undefined;
      if (typeof handler === 'function') handler(answerId);
    },
    [answerId, closeRing, props],
  );

  const openRing = useCallback(
    (cx: number, cy: number) => {
      setRingIcons(
        getRingLayout(
          cx,
          cy,
          SCREEN_W,
          SCREEN_H,
          RING_ICON_KEYS.map((key) => ({ key })),
        ),
      );
      setRingCenter({ x: cx, y: cy });
      setActiveKey(null);
      activeKeyRef.current = null;
      setMenuOpen(true);
      menuOpenV.value = 1;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [menuOpenV],
  );

  // 拖选：手指划入图标判定半径 → 高亮（滑过切换时轻触反馈）
  const updateActiveIcon = useCallback(
    (fingerX: number, fingerY: number) => {
      const icons = ringIcons.map((icon) => ({
        ...icon,
        absX: ringCenter.x + icon.x,
        absY: ringCenter.y + icon.y,
      }));
      const nearest = findNearestIcon(
        fingerX,
        fingerY,
        icons,
      ) as RingIconKey | null;
      if (nearest !== activeKeyRef.current) {
        if (nearest) Haptics.selectionAsync();
        activeKeyRef.current = nearest;
        setActiveKey(nearest);
      }
    },
    [ringIcons, ringCenter],
  );

  // 松手执行：高亮图标存在则执行，否则视为取消（环收起）
  const commitSelection = useCallback(() => {
    const key = activeKeyRef.current;
    closeRing();
    if (key) executeRingKey(key);
  }, [closeRing, executeRingKey]);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(6)
        .onStart(() => {
          startX.value = translateX.value;
          startY.value = translateY.value;
          opacity.value = 1;
        })
        .onUpdate((e) => {
          if (menuOpenV.value === 1) {
            // 管理态：移动用于在图标环上选择，胶囊本体不动
            runOnJS(updateActiveIcon)(e.absoluteX, e.absoluteY);
            return;
          }
          translateX.value = startX.value + e.translationX;
          translateY.value = Math.min(
            Math.max(startY.value + e.translationY, 60),
            SCREEN_H - CAPSULE_SIZE - 80,
          );
        })
        .onEnd((e) => {
          if (menuOpenV.value === 1) {
            runOnJS(commitSelection)();
            return;
          }
          runOnJS(snapToEdge)(translateX.value, translateY.value);
          opacity.value = withSpring(0.6);
        }),
    [
      startX,
      startY,
      opacity,
      translateX,
      translateY,
      menuOpenV,
      updateActiveIcon,
      commitSelection,
      snapToEdge,
    ],
  );

  const tapGesture = useMemo(
    () =>
      Gesture.Tap()
        .maxDuration(200)
        .onEnd(() => {
          runOnJS(Haptics.selectionAsync)();
          if (menuOpenV.value === 1) {
            runOnJS(closeRing)();
            return;
          }
          runOnJS(onOpenComments)(answerId);
        }),
    [menuOpenV, closeRing, onOpenComments, answerId],
  );

  const longPressGesture = useMemo(
    () =>
      Gesture.LongPress()
        .minDuration(300)
        .maxDistance(10000)
        .shouldCancelWhenOutside(false) // 关闭默认的"手指移出胶囊视图范围即取消"：
        // 拖选必然超出胶囊本体（48×48）的边界，开着它手指一出界长按就取消。
        // 不用 maxDistance 做"激活前区分拖动意图"：它激活前后全程生效，
        // 无法同时满足"激活前需要小阈值判拖动"和"激活后需要无限制滑选"
        // ——改用 onTouchesMove 里的手动状态控制分别处理两个阶段。
        .onTouchesDown((e) => {
          hasActivatedV.value = 0;
          const touch = e.allTouches[0];
          if (touch) {
            touchStartX.value = touch.absoluteX;
            touchStartY.value = touch.absoluteY;
          }
        })
        .onStart((e) => {
          hasActivatedV.value = 1; // UI 线程同步置位，无 runOnJS 时延
          runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Medium);
          runOnJS(openRing)(e.absoluteX, e.absoluteY);
        })
        .onTouchesMove((e, stateManager) => {
          const touch = e.changedTouches[0] ?? e.allTouches[0];
          if (!touch) return;
          if (hasActivatedV.value !== 1) {
            // 阶段一：长按尚未激活。位移超过阈值 → 判定为拖动意图，
            // 主动让长按失败，把触摸交还给 panGesture 接管拖动
            const dx = touch.absoluteX - touchStartX.value;
            const dy = touch.absoluteY - touchStartY.value;
            if (Math.hypot(dx, dy) > 15) {
              stateManager.fail();
            }
            return;
          }
          // 阶段二：长按已激活（图标环展开），不做任何距离判断，
          // 自由滑动驱动图标选中判断
          if (menuOpenV.value !== 1) return;
          runOnJS(updateActiveIcon)(touch.absoluteX, touch.absoluteY);
        })
        .onEnd(() => {
          // 手指在长按这次触摸里抬起 → 执行当前高亮的图标
          if (menuOpenV.value === 1) {
            runOnJS(commitSelection)();
          }
        })
        .onFinalize(() => {
          hasActivatedV.value = 0;
          // 兜底：长按被意外取消（被系统手势打断等）也要收环，避免卡在展开态
          if (menuOpenV.value === 1) {
            runOnJS(closeRing)();
          }
        }),
    [
      menuOpenV,
      openRing,
      updateActiveIcon,
      commitSelection,
      closeRing,
      hasActivatedV,
      touchStartX,
      touchStartY,
    ],
  );
  // 手指原地上抬（未拖选）→ 环粘滞保持，等点按图标或空白

  // 三者互斥：长按先激活（开环）；手指继续移动超过容差 → 长按失败，
  // Pan 接管进入拖选；快速点按 → Tap。不会同时响应。
  const composed = useMemo(
    () => Gesture.Exclusive(longPressGesture, panGesture, tapGesture),
    [longPressGesture, panGesture, tapGesture],
  );

  const capsuleStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
    ],
    opacity: opacity.value,
  }));

  const catchTap = useMemo(
    () =>
      Gesture.Tap()
        .runOnJS(true)
        .onEnd(() => {
          runOnJS(closeRing)();
        }),
    [closeRing],
  );

  return (
    <>
      {menuOpen ? (
        <GestureDetector gesture={catchTap}>
          <View style={styles.catchLayer} />
        </GestureDetector>
      ) : null}
      {menuOpen ? (
        <IconRing
          icons={ringIcons}
          activeKey={activeKey}
          voted={voted}
          collected={collected}
          centerX={ringCenter.x}
          centerY={ringCenter.y}
          onExecute={executeRingKey}
        />
      ) : null}
      <GestureDetector gesture={composed}>
        <Animated.View
          style={[
            styles.capsule,
            capsuleStyle,
            {
              backgroundColor: isDark
                ? 'rgba(0,0,0,0.75)'
                : 'rgba(40,40,40,0.82)',
            },
          ]}
        >
          <CommentBubbleIcon size={24} color="#ffffff" />
        </Animated.View>
      </GestureDetector>
    </>
  );
}

const styles = StyleSheet.create({
  capsule: {
    position: 'absolute',
    width: CAPSULE_SIZE,
    height: CAPSULE_SIZE,
    borderRadius: CAPSULE_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6 },
    }),
  },
  catchLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#00000010',
  },
});
