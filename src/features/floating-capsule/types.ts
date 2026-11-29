// 悬浮评论胶囊：类型与图标定义（自用改造）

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

export type RingIconKey =
  | 'upvote'
  | 'downvote'
  | 'favorite'
  | 'export'
  | 'systemShare'
  | 'shareTitleAndLink'
  | 'copyLink'
  | 'copyMarkdown';

export type RingIcon = {
  key: RingIconKey;
  label: string;
  /** 相对环心的偏移 */
  x: number;
  y: number;
};

export const RING_ICON_KEYS: RingIconKey[] = [
  'upvote',
  'downvote',
  'favorite',
  'export',
  'systemShare',
  'shareTitleAndLink',
  'copyLink',
  'copyMarkdown',
];

export const RING_ICON_META: Record<
  RingIconKey,
  { label: string; icon: string; iconActive: string }
> = {
  upvote: { label: '赞同', icon: 'thumbs-up-outline', iconActive: 'thumbs-up' },
  downvote: {
    label: '反对',
    icon: 'thumbs-down-outline',
    iconActive: 'thumbs-down',
  },
  favorite: {
    label: '收藏',
    icon: 'bookmark-outline',
    iconActive: 'bookmark',
  },
  export: { label: '导出', icon: 'download-outline', iconActive: 'download' },
  systemShare: {
    label: '分享',
    icon: 'share-outline',
    iconActive: 'share',
  },
  shareTitleAndLink: {
    label: '标题链接',
    icon: 'document-text-outline',
    iconActive: 'document-text',
  },
  copyLink: { label: '复制链接', icon: 'link-outline', iconActive: 'link' },
  copyMarkdown: {
    label: 'MD',
    icon: 'logo-markdown',
    iconActive: 'logo-markdown',
  },
};

export type FloatingCapsuleProps = {
  answerId: string;
  /** 当前投票态：1=赞同 -1=反对 0=无（驱动图标染色） */
  voted?: number;
  /** 当前是否已收藏（驱动图标染色） */
  collected?: boolean;
} & FloatingCapsuleHandlers;
