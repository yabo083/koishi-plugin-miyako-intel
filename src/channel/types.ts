export type ChannelPostType = 'text' | 'pic' | 'music'

export interface ChannelAsset {
  type: string
  url: string
  name?: string
  width?: number
  height?: number
  coverUrl?: string
  durationSec?: number
  artist?: string
}

export interface ChannelAuthor {
  name: string
  avatar: string
}

export interface ChannelCoverParams {
  type?: string
  coordinateText?: string
  backgroundUrl?: string
  gradientColor?: string
  textColor?: string
  fontSize?: number
  maskRange?: number
  maskOpacity?: number
  backgroundBlur?: number
  [key: string]: unknown
}

export interface ChannelPost {
  id: string
  type: ChannelPostType
  title?: string | null
  content: string
  coverUrl?: string | null
  coverAspectRatio?: number | null
  coverParams?: ChannelCoverParams | null
  assets: ChannelAsset[]
  author: ChannelAuthor
  displayParams?: {
    authorNameColor?: string | null
    detailAuthorNameColor?: string | null
  } | null
  likedBy: Array<{ id?: string; name: string; avatar?: string }>
  categories: string[]
  isFavorited: boolean
  isNew: boolean
}

export interface ChannelFeedPage {
  posts: ChannelPost[]
  nextCursor?: string | null
  hasMore: boolean
}

export interface ChannelAuthData {
  accessToken: string
  uid: string | number
  nickname: string
  expiresIn: number
}

export interface ChannelEmojiMap {
  [code: string]: string
}
