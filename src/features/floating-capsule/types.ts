// 悬浮评论胶囊：类型与图标定义（自用改造）

export type FloatingCapsuleHandlers = {
  onOpenComments: (answerId: string) => void;
  onUpvote: (answerId: string) => void;
  onDownvote: (answerId: string) => void;
  onFavorite: (answerId: string) => void;
  /** 环上唯一的分享入口（系统分享） */
  onShare: (answerId: string) => void;
  /** 打开原有更多菜单（ShareMenu 弹层） */
  onMore: (answerId: string) => void;
};

export type RingIconKey = 'upvote' | 'downvote' | 'favorite' | 'share' | 'more';

export type RingIcon = {
  key: RingIconKey;
  /** 相对环心的偏移 */
  x: number;
  y: number;
};

export const RING_ICON_KEYS: RingIconKey[] = [
  'upvote',
  'downvote',
  'favorite',
  'share',
  'more',
];

export const RING_ICON_META: Record<
  RingIconKey,
  { accessibilityLabel: string; icon: string; iconActive: string }
> = {
  upvote: {
    accessibilityLabel: '赞同',
    icon: 'thumbs-up-outline',
    iconActive: 'thumbs-up',
  },
  downvote: {
    accessibilityLabel: '反对',
    icon: 'thumbs-down-outline',
    iconActive: 'thumbs-down',
  },
  favorite: {
    accessibilityLabel: '收藏',
    icon: 'bookmark-outline',
    iconActive: 'bookmark',
  },
  share: {
    accessibilityLabel: '分享',
    icon: 'share-outline',
    iconActive: 'share',
  },
  more: {
    accessibilityLabel: '更多',
    icon: 'ellipsis-horizontal-outline',
    iconActive: 'ellipsis-horizontal',
  },
};

export type FloatingCapsuleProps = {
  answerId: string;
  /** 当前投票态：1=赞同 -1=反对 0=无（驱动图标染色） */
  voted?: number;
  /** 当前是否已收藏（驱动图标染色） */
  collected?: boolean;
} & FloatingCapsuleHandlers;
