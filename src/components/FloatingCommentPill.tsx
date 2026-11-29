import { Ionicons } from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, useWindowDimensions, StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { CommentBubbleIcon } from '@/components/CommentBubbleIcon';
import * as SecureStore from 'expo-secure-store';
import { Text, View } from '@/components/Themed';

// 自用改造：悬浮评论胶囊（阅读页）。
// 常态：短按进评论区、按住拖动（松手吸附最近边缘）、长按 0.5s 进管理态。
// 管理态：图标环绕展开（点按或拖到图标上松手执行，判定半径大于视觉半径），
// 全向拖动，点空白退出。
// 透明度三档（全部由共享值在 UI 线程推导）：交互 100% / 常态 60% /
// 滚动中或 5 秒无触摸 15%（近乎隐身）。
// 位置持久化到 SecureStore，重启保持。

const PILL_SIZE = 44;
const PILL_MARGIN = 10;
const TOP_SAFE = 76; // 避开顶部浮层头部
const BOTTOM_SAFE = 96; // 避开底部操作栏
const ICON_RADIUS = 96;
const ICON_SIZE = 40; // 视觉直径（含圆底）
const ICON_HIT_RADIUS = 46; // 判定半径比视觉大一圈（WeChat 语音式滑选手感）
const MANAGE_LONG_PRESS_MS = 500;
const IDLE_MS = 5000;
const OPACITY_INTERACTIVE = 1;
const OPACITY_VISIBLE = 0.6;
const OPACITY_IDLE = 0.15;
const POSITION_KEY = 'floating-comment-pill-position-v1';

export interface FloatingPillAction {
  key: string;
  iconName: string;
  label: string;
  onPress: () => void;
  /** toggle 类动作的当前态：true 时图标染色 */
  active?: boolean;
}

interface FloatingCommentPillProps {
  answerId: string;
  /** 内容滚动信号（1=滚动中），由阅读页滚动回调写入的共享值 */
  scrollingV: SharedValue<number>;
  actions: FloatingPillAction[];
}

type PillSide = 'left' | 'right';

const clamp = (value: number, min: number, max: number) => {
  'worklet'; // 供 useAnimatedStyle（UI 线程）与手势回调（JS 线程）共用
  return Math.min(Math.max(value, min), Math.max(min, max));
};

interface ManagedIconProps {
  action: FloatingPillAction;
  angle: number;
  index: number;
  sideV: SharedValue<PillSide>;
  baseYv: SharedValue<number>;
  dragX: SharedValue<number>;
  dragY: SharedValue<number>;
  highlight: SharedValue<number>;
  manageV: SharedValue<number>;
  interactingV: SharedValue<number>;
  idleV: SharedValue<number>;
  scrollingV: SharedValue<number>;
  dimWv: SharedValue<number>;
  dimHv: SharedValue<number>;
  onExecute: (index: number) => void;
}

// 管理态的单个环绕图标：位置/高亮/透明度/出现动画全部由共享值在 UI 线程推导。
function ManagedIcon({
  action,
  angle,
  index,
  sideV,
  baseYv,
  dragX,
  dragY,
  highlight,
  manageV,
  interactingV,
  idleV,
  scrollingV,
  dimWv,
  dimHv,
  onExecute,
}: ManagedIconProps) {
  const iconStyle = useAnimatedStyle(() => {
    const inward = sideV.value === 'right' ? 1 : -1;
    const cx =
      sideV.value === 'right'
        ? dimWv.value - PILL_MARGIN - PILL_SIZE / 2
        : PILL_MARGIN + PILL_SIZE / 2;
    const cy = baseYv.value + PILL_SIZE / 2 + dragY.value;
    const ix = Math.min(
      Math.max(
        cx + ICON_RADIUS * Math.cos(angle) * inward - ICON_SIZE / 2,
        PILL_MARGIN,
      ),
      dimWv.value - PILL_MARGIN - ICON_SIZE,
    );
    const iy = Math.min(
      Math.max(
        cy - ICON_RADIUS * Math.sin(angle) - ICON_SIZE / 2,
        TOP_SAFE,
      ),
      dimHv.value - BOTTOM_SAFE - ICON_SIZE,
    );
    const isHighlighted = highlight.value === index;
    const targetOpacity =
      interactingV.value || manageV.value
        ? OPACITY_INTERACTIVE
        : scrollingV.value > 0 || idleV.value
          ? OPACITY_IDLE
          : OPACITY_VISIBLE;
    return {
      position: 'absolute' as const,
      left: ix,
      top: iy,
      width: ICON_SIZE,
      height: ICON_SIZE + 14,
      opacity: withTiming(manageV.value ? targetOpacity : 0, {
        duration: 150,
      }),
      transform: [
        {
          scale: withSpring(
            manageV.value ? (isHighlighted ? 1.25 : 1) : 0.4,
          ),
        },
      ],
    };
  });

  const labelStyle = useAnimatedStyle(() => {
    const isHighlighted = highlight.value === index;
    return {
      opacity: withTiming(isHighlighted ? 1 : 0, { duration: 120 }),
    };
  });

  const tap = useMemo(
    () =>
      Gesture.Tap()
        .runOnJS(true)
        .onEnd(() => {
          runOnJS(onExecute)(index);
        }),
    [onExecute, index],
  );

  return (
    <Animated.View style={[iconStyle, { alignItems: 'center' }]}>
      <GestureDetector gesture={tap}>
        <Animated.View
          style={[
            styles.iconCircle,
            action.active ? styles.iconCircleActive : null,
          ]}
        >
          <Ionicons
            name={action.iconName as keyof typeof Ionicons.mapping}
            size={20}
            color={action.active ? '#ff7a45' : '#ffffff'}
          />
        </Animated.View>
      </GestureDetector>
      <Animated.Text style={[styles.iconLabel, labelStyle]}>
        {action.label}
      </Animated.Text>
    </Animated.View>
  );
}

class ManageStateErrorBoundary extends React.Component<
  { children: React.ReactNode; onError: (message: string) => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    this.props.onError(
      error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    );
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function FloatingCommentPill({
  answerId,
  scrollingV,
  actions,
}: FloatingCommentPillProps) {
  const router = useRouter();
  const { width: dimW, height: dimH } = useWindowDimensions();

  // 位置模型：横向只存「贴哪一侧」（吸附语义），纵向存绝对 top。
  const [side, setSide] = useState<PillSide>('right');
  const [baseY, setBaseY] = useState(TOP_SAFE);
  const [manage, setManage] = useState(false);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const baseYv = useSharedValue(TOP_SAFE);
  const sideV = useSharedValue<PillSide>('right');
  const highlight = useSharedValue(-1);
  const dimWv = useSharedValue(dimW);
  const dimHv = useSharedValue(dimH);
  const manageV = useSharedValue(0);
  const interactingV = useSharedValue(0);
  const idleV = useSharedValue(0);

  useEffect(() => {
    dimWv.value = dimW;
    dimHv.value = dimH;
  }, [dimW, dimH, dimWv, dimHv]);
  useEffect(() => {
    manageV.value = manage ? 1 : 0;
  }, [manage, manageV]);

  // 恢复上次位置
  useEffect(() => {
    (async () => {
      try {
        const raw = await SecureStore.getItemAsync(POSITION_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw) as { side: PillSide; y: number };
        if (saved.side === 'left' || saved.side === 'right') {
          setSide(saved.side);
          sideV.value = saved.side;
        }
        if (Number.isFinite(saved.y)) {
          const y = clamp(saved.y, TOP_SAFE, dimH - BOTTOM_SAFE - PILL_SIZE);
          setBaseY(y);
          baseYv.value = y;
        }
      } catch {
        // 位置恢复失败不影响功能
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const opacity = useSharedValue(OPACITY_VISIBLE);

  const persist = useCallback(async (nextSide: PillSide, y: number) => {
    try {
      await SecureStore.setItemAsync(
        POSITION_KEY,
        JSON.stringify({ side: nextSide, y }),
      );
    } catch {
      // 持久化失败不阻塞交互
    }
  }, []);

  const exitManage = useCallback(() => setManage(false), []);

  const executeAction = useCallback(
    (index: number) => {
      setManage(false);
      const action = actions[index];
      if (action) action.onPress();
    },
    [actions],
  );

  // 空闲计时：5 秒无触摸 → 隐身态（shared 值，UI 线程读取）
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const markTouch = useCallback(() => {
    interactingV.value = 1;
    idleV.value = 0;
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => {
      idleV.value = 1;
    }, IDLE_MS);
  }, [interactingV, idleV]);
  const releaseTouch = useCallback(() => {
    interactingV.value = 0;
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => {
      idleV.value = 1;
    }, IDLE_MS);
  }, [interactingV, idleV]);

  useEffect(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, []);

  // 图标角度：以「指向屏幕内侧」方向为中心 ±60° 展开
  const angles = useMemo(() => {
    const count = actions.length || 1;
    const spread = 2.1; // ≈ 120° 包络
    return Array.from(
      { length: count },
      (_, i) => Math.PI - spread / 2 + (spread * i) / Math.max(count - 1, 1),
    );
  }, [actions.length]);

  // ===== 常态手势 =====
  const normalPan = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .minDistance(12)
        .onTouchesDown(() => {
          markTouch();
          opacity.value = withTiming(OPACITY_INTERACTIVE, { duration: 120 });
        })
        .onUpdate((event) => {
          const cx =
            sideV.value === 'right'
              ? dimWv.value - PILL_MARGIN - PILL_SIZE / 2
              : PILL_MARGIN + PILL_SIZE / 2;
          const absCx = cx + event.translationX;
          dragX.value = event.translationX;
          dragY.value = clamp(
            event.translationY,
            TOP_SAFE - baseYv.value,
            dimHv.value - BOTTOM_SAFE - PILL_SIZE - baseYv.value,
          );
          const targetSide: PillSide =
            absCx + PILL_SIZE / 2 > dimWv.value / 2 ? 'right' : 'left';
          if (targetSide !== sideV.value) sideV.value = targetSide;
        })
        .onEnd((event) => {
          const nextBaseY = clamp(
            baseYv.value + event.translationY,
            TOP_SAFE,
            dimHv.value - BOTTOM_SAFE - PILL_SIZE,
          );
          baseYv.value = nextBaseY;
          dragY.value = 0;
          const nextSide = sideV.value;
          dragX.value = withSpring(0);
          markTouch();
          runOnJS(persist)(nextSide, nextBaseY);
          if (nextSide !== side) runOnJS(setSide)(nextSide);
          opacity.value = withTiming(OPACITY_VISIBLE, { duration: 180 });
        })
        .onFinalize(() => {
          releaseTouch();
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [markTouch, releaseTouch, persist, side, opacity],
  );

  const tap = useMemo(
    () =>
      Gesture.Tap()
        .runOnJS(true)
        .onTouchesDown(() => {
          markTouch();
          opacity.value = withTiming(OPACITY_INTERACTIVE, { duration: 120 });
        })
        .onEnd(() => {
          router.push(`/comments/${answerId}?type=answer`);
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [markTouch, router, answerId, opacity],
  );

  const longPress = useMemo(
    () =>
      Gesture.LongPress()
        .runOnJS(true)
        .minDuration(MANAGE_LONG_PRESS_MS)
        .maxDistance(12)
        .onStart(() => {
          highlight.value = -1;
          runOnJS(setManage)(true);
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [highlight],
  );

  const normalGesture = useMemo(
    () => Gesture.Simultaneous(normalPan, tap, longPress),
    [normalPan, tap, longPress],
  );

  // ===== 管理态手势 =====
  const editPan = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .minDistance(0)
        .onUpdate((event) => {
          const cx =
            sideV.value === 'right'
              ? dimWv.value - PILL_MARGIN - PILL_SIZE / 2
              : PILL_MARGIN + PILL_SIZE / 2;
          dragX.value = event.translationX;
          dragY.value = clamp(
            event.translationY,
            TOP_SAFE - baseYv.value,
            dimHv.value - BOTTOM_SAFE - PILL_SIZE - baseYv.value,
          );
          const absCx = cx + dragX.value;
          const absCy = baseYv.value + PILL_SIZE / 2 + dragY.value;
          const targetSide: PillSide =
            absCx + PILL_SIZE / 2 > dimWv.value / 2 ? 'right' : 'left';
          if (targetSide !== sideV.value) sideV.value = targetSide;
          // 命中检测：手指划入某图标判定半径内即高亮
          let hit = -1;
          for (let i = 0; i < actions.length; i += 1) {
            const theta = angles[i] ?? Math.PI;
            const inward = sideV.value === 'right' ? 1 : -1;
            const ix = absCx + ICON_RADIUS * Math.cos(theta) * inward;
            const iy = absCy - ICON_RADIUS * Math.sin(theta);
            const dx = event.absoluteX - ix;
            const dy = event.absoluteY - iy;
            if (dx * dx + dy * dy <= ICON_HIT_RADIUS * ICON_HIT_RADIUS) {
              hit = i;
              break;
            }
          }
          highlight.value = hit;
        })
        .onEnd((event) => {
          const hit = highlight.value;
          const nextBaseY = clamp(
            baseYv.value + event.translationY,
            TOP_SAFE,
            dimHv.value - BOTTOM_SAFE - PILL_SIZE,
          );
          baseYv.value = nextBaseY;
          dragY.value = 0;
          const nextSide = sideV.value;
          dragX.value = withSpring(0);
          markTouch();
          runOnJS(persist)(nextSide, nextBaseY);
          if (nextSide !== side) runOnJS(setSide)(nextSide);
          if (hit >= 0) {
            highlight.value = -1;
            runOnJS(executeAction)(hit);
          }
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [angles, actions.length, executeAction, markTouch, persist, side],
  );

  const makeExitTap = useCallback(
    () =>
      Gesture.Tap()
        .runOnJS(true)
        .onEnd(() => {
          runOnJS(exitManage)();
        }),
    [exitManage],
  );
  // RNGH 不允许同一手势实例挂到两个 GestureDetector 上，因此逐处创建。
  const editTapOutsideCatch = useMemo(() => makeExitTap(), [makeExitTap]);
  const editTapOutsidePill = useMemo(() => makeExitTap(), [makeExitTap]);

  // ===== 动画样式 =====
  const pillStyle = useAnimatedStyle(() => {
    const cx =
      sideV.value === 'right'
        ? dimWv.value - PILL_MARGIN - PILL_SIZE / 2
        : PILL_MARGIN + PILL_SIZE / 2;
    const targetOpacity =
      interactingV.value || manageV.value
        ? OPACITY_INTERACTIVE
        : scrollingV.value > 0 || idleV.value
          ? OPACITY_IDLE
          : OPACITY_VISIBLE;
    return {
      position: 'absolute' as const,
      left: cx - PILL_SIZE / 2 + dragX.value,
      top: Math.min(
        Math.max(
          baseYv.value + dragY.value,
          TOP_SAFE,
        ),
        dimHv.value - BOTTOM_SAFE - PILL_SIZE,
      ),
      width: PILL_SIZE,
      height: PILL_SIZE,
      opacity: withTiming(targetOpacity, { duration: 180 }),
      transform: [{ scale: withSpring(manageV.value ? 1.12 : 1) }],
    };
  });

  const catchLayerStyle = useAnimatedStyle(() => ({
    width: manageV.value ? dimWv.value : 0,
    height: manageV.value ? dimHv.value : 0,
    opacity: manageV.value ? 1 : 0,
  }));

  const iconNodes = useMemo(
    () =>
      actions.map((action, index) => (
        <ManagedIcon
          key={action.key}
          action={action}
          angle={angles[index] ?? Math.PI}
          index={index}
          sideV={sideV}
          baseYv={baseYv}
          dragX={dragX}
          dragY={dragY}
          highlight={highlight}
          manageV={manageV}
          interactingV={interactingV}
          idleV={idleV}
          scrollingV={scrollingV}
          dimWv={dimWv}
          dimHv={dimHv}
          onExecute={executeAction}
        />
      )),
    [
      actions,
      angles,
      sideV,
      baseYv,
      dragX,
      dragY,
      highlight,
      manageV,
      interactingV,
      idleV,
      scrollingV,
      dimWv,
      dimHv,
      executeAction,
    ],
  );

  return (
    <>
      {manage ? (
        <ManageStateErrorBoundary
          onError={(message) => {
            setManage(false);
            // 调试：展示未脱敏的原始错误，便于精确定位（正式版可移除）。
            Alert.alert('胶囊管理态错误（调试信息）', message);
          }}
        >
          <GestureDetector gesture={editTapOutsideCatch}>
            <Animated.View style={[catchLayerStyle, styles.catchLayer]} />
          </GestureDetector>
          {iconNodes}
        </ManageStateErrorBoundary>
      ) : null}
      <GestureDetector gesture={manage ? editPan : normalGesture}>
        <Animated.View style={pillStyle}>
          <GestureDetector gesture={manage ? editTapOutsidePill : tap}>
            <View style={styles.pillFace}>
              <CommentBubbleIcon size={22} />
            </View>
          </GestureDetector>
        </Animated.View>
      </GestureDetector>
    </>
  );
}

const styles = StyleSheet.create({
  catchLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
    backgroundColor: '#00000010',
  },
  pillFace: {
    width: PILL_SIZE,
    height: PILL_SIZE,
    borderRadius: PILL_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#00000055',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#ffffff33',
  },
  iconCircle: {
    width: ICON_SIZE,
    height: ICON_SIZE,
    borderRadius: ICON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#00000066',
  },
  iconCircleActive: {
    backgroundColor: '#80808040',
  },
  iconLabel: {
    marginTop: 2,
    fontSize: 10,
    color: '#ffffff',
    backgroundColor: '#000000aa',
    paddingHorizontal: 4,
    borderRadius: 4,
    overflow: 'hidden',
  },
});
