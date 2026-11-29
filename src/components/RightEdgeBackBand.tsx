import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import { View } from '@/components/Themed';

// 自用改造：右缘左滑返回手势带。
// PagerView 会抢走 iOS 系统的左缘返回手势，而 iOS 原生又不提供右缘返回，
// 所以在右边缘盖一条透明手势带：只有这条窄带里的横向左滑触发返回，
// 竖向手势通过 failOffsetY 让路给页面滚动。真机手感可调，建议 25~40。
const RIGHT_EDGE_BACK_BAND_PX = 30;
// 左滑超过这个距离（或速度达到 flick 阈值）才触发返回。
const RIGHT_EDGE_BACK_DISTANCE_PX = 35;

interface RightEdgeBackBandProps {
  bandWidthPx?: number;
  /** 手势带贴哪一侧，默认右缘。 */
  edge?: 'left' | 'right';
  /** 松手触发时的动作，默认 router.back()。 */
  onSwipe?: () => void;
}

// 挂载在需要右缘返回的页面根节点内，绝对定位于右边缘，覆盖整屏高度。
// 注意放在浮层头部之后渲染即可——浮层带 zIndex，右上角按钮不会被挡。
export function RightEdgeBackBand({
  bandWidthPx = RIGHT_EDGE_BACK_BAND_PX,
  edge = 'right',
  onSwipe,
}: RightEdgeBackBandProps) {
  const router = useRouter();
  // 强制回调跑在 JS 线程：新架构 + worklets 下 RNGH v3 默认把回调当
  // worklet 跑在 UI 线程运行时，在里面调 router.back() 会闪退。
  // 导航再延迟到手势回调栈退出后执行，避免屏幕 pop 时手势处理器
  // 还在交互态中被销毁（修复记录见 answer/[id]）。
  const rightward = edge === 'left';
  const rightEdgeBackGesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .activeOffsetX(rightward ? 15 : -15)
        .failOffsetY([-15, 15])
        .onEnd((event) => {
          const matched = rightward
            ? event.translationX >= RIGHT_EDGE_BACK_DISTANCE_PX ||
              event.velocityX >= 500
            : event.translationX <= -RIGHT_EDGE_BACK_DISTANCE_PX ||
              event.velocityX <= -500;
          if (matched) {
            setTimeout(() => (onSwipe ? onSwipe() : router.back()), 0);
          }
        }),
    [router, edge, onSwipe],
  );
  return (
    <GestureDetector gesture={rightEdgeBackGesture}>
      <View
        style={{
          position: 'absolute',
          ...(rightward ? { left: 0 } : { right: 0 }),
          top: 0,
          bottom: 0,
          width: bandWidthPx,
          backgroundColor: 'transparent',
        }}
      />
    </GestureDetector>
  );
}
