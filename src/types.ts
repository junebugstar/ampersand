export type SourceType = 'url' | 'html' | 'markdown' | 'text' | 'pdf' | 'sample';

export type ToolMode = 'delete' | 'edit' | 'highlight' | 'format';

export type HighlightColor = 'mauve' | 'moss' | 'mist' | 'stone';

export type NotesPlacement = 'margin' | 'footnotes' | 'hidden';

export type FontChoice = 'serif' | 'sans' | 'mono';

export type HeadingFontChoice = 'match' | 'serif' | 'sans' | 'mono';

export type LineSpacingChoice = 'compact' | 'normal' | 'relaxed';

export type PageWidthChoice = 'narrow' | 'standard' | 'wide';

export type TextAlignment = 'left' | 'center' | 'right';

export type HeaderAlignment = TextAlignment;

export type ListBulletStyle = 'disc' | 'unicode';

export type PageNumberPlacement = 'none' | 'header' | 'footer';

export type InsertBlockKind =
  | 'paragraph'
  | 'heading2'
  | 'heading3'
  | 'blockquote'
  | 'list'
  | 'code'
  | 'divider'
  | 'pageBreak';

export const HIGHLIGHT_SWATCHES: Record<
  HighlightColor,
  { label: string; hex: string; className: string }
> = {
  mauve: { label: 'Mauve Slate', hex: '#ACA7AD', className: 'paper-mark-mauve' },
  moss: { label: 'Muted Moss', hex: '#B2B9AE', className: 'paper-mark-moss' },
  mist: { label: 'Cool Mist', hex: '#B7C4C9', className: 'paper-mark-mist' },
  stone: { label: 'Stone Silver', hex: '#B6B9BC', className: 'paper-mark-stone' },
};

export interface TextHighlight {
  id: string;
  blockId: string;
  itemIndex?: number; // used for list items
  start: number;
  end: number;
  color: HighlightColor;
  quote: string;
  note: string;
}

export interface TextStyleMark {
  id: string;
  blockId: string;
  itemIndex?: number; // used for list items
  start: number;
  end: number;
  quote: string;
  bold?: boolean;
  italic?: boolean;
  mono?: boolean;
  link?: string;
}

export interface DocumentMetadata {
  title: string;
  author: string;
  publishedDate: string;
  siteName: string;
  sourceUrl: string;
  customHeader: string;
  customFooter: string;
  showTitle: boolean;
  showByline: boolean;
  showDate: boolean;
  showSourceUrl: boolean;
  showCustomHeader: boolean;
  showCustomFooter: boolean;
  showHeaderDivider?: boolean;
  showTitleDivider?: boolean;
  showFooterDivider?: boolean;
}

export interface HeadingBlock {
  id: string;
  type: 'heading';
  level: 2 | 3 | 4;
  text: string;
  font?: FontChoice;
  bold?: boolean;
  italic?: boolean;
  align?: TextAlignment;
  columnGroup?: string;
  fontSizeScale?: number;
  spaceAfterPx?: number;
  hidden?: boolean;
}

export interface ParagraphBlock {
  id: string;
  type: 'paragraph';
  text: string;
  font?: FontChoice;
  bold?: boolean;
  italic?: boolean;
  align?: TextAlignment;
  columnGroup?: string;
  fontSizeScale?: number;
  spaceAfterPx?: number;
  hidden?: boolean;
}

export interface BlockquoteBlock {
  id: string;
  type: 'blockquote';
  text: string;
  attribution?: string;
  font?: FontChoice;
  bold?: boolean;
  italic?: boolean;
  align?: TextAlignment;
  columnGroup?: string;
  fontSizeScale?: number;
  spaceAfterPx?: number;
  hidden?: boolean;
}

export interface ListBlock {
  id: string;
  type: 'list';
  ordered: boolean;
  start?: number;
  items: string[];
  font?: FontChoice;
  bold?: boolean;
  italic?: boolean;
  align?: TextAlignment;
  quoteStyle?: boolean;
  bulletStyle?: ListBulletStyle;
  bulletCode?: string;
  columnGroup?: string;
  fontSizeScale?: number;
  spaceAfterPx?: number;
  hidden?: boolean;
}

export interface ImageBlock {
  id: string;
  type: 'image';
  src: string;
  alt: string;
  caption: string;
  align?: TextAlignment;
  captionAlign?: TextAlignment;
  fontSizeScale?: number;
  spaceAfterPx?: number;
  hidden?: boolean;
}

export interface TableBlock {
  id: string;
  type: 'table';
  headers: string[];
  rows: string[][];
  font?: FontChoice;
  bold?: boolean;
  italic?: boolean;
  fontSizeScale?: number;
  spaceAfterPx?: number;
  hidden?: boolean;
}

export interface CodeBlock {
  id: string;
  type: 'code';
  language: string;
  code: string;
  fontSizeScale?: number;
  spaceAfterPx?: number;
  hidden?: boolean;
}

export interface DividerBlock {
  id: string;
  type: 'divider';
  hidden?: boolean;
}

export interface PageBreakBlock {
  id: string;
  type: 'pageBreak';
  hidden?: boolean;
}

export type ContentBlock =
  | HeadingBlock
  | ParagraphBlock
  | BlockquoteBlock
  | ListBlock
  | ImageBlock
  | TableBlock
  | CodeBlock
  | DividerBlock
  | PageBreakBlock;

export interface DocumentRecord {
  id: string;
  sourceType: SourceType;
  createdAt: number;
  updatedAt: number;
  metadata: DocumentMetadata;
  blocks: ContentBlock[];
  highlights: TextHighlight[];
  textStyles?: TextStyleMark[];
}

export interface StyleSettings {
  fontFamily: FontChoice;
  headingFont: HeadingFontChoice;
  metaFont: FontChoice;
  fontSizePx: number;
  lineHeight: LineSpacingChoice;
  pageWidth: PageWidthChoice;
  pageMarginIn: number;
  pageNumberPlacement: PageNumberPlacement;
  imageScale: number;
  hideImages: boolean;
  notesPlacement: NotesPlacement;
  headerAlignment: HeaderAlignment;
  bodyAlignment: TextAlignment;
  imageAlignment: TextAlignment;
  captionAlignment: TextAlignment;
  listBulletStyle: ListBulletStyle;
  listBulletCode: string;
}

export const DEFAULT_STYLE_SETTINGS: StyleSettings = {
  fontFamily: 'serif',
  headingFont: 'match',
  metaFont: 'sans',
  fontSizePx: 16,
  lineHeight: 'normal',
  pageWidth: 'standard',
  pageMarginIn: 0.6,
  pageNumberPlacement: 'none',
  imageScale: 100,
  hideImages: false,
  notesPlacement: 'margin',
  headerAlignment: 'left',
  bodyAlignment: 'left',
  imageAlignment: 'center',
  captionAlignment: 'center',
  listBulletStyle: 'disc',
  listBulletCode: '2022',
};

export interface HistorySnapshot {
  metadata: DocumentMetadata;
  blocks: ContentBlock[];
  highlights: TextHighlight[];
  textStyles?: TextStyleMark[];
}

export interface RecentDocEntry {
  id: string;
  title: string;
  sourceType: SourceType;
  siteName: string;
  updatedAt: number;
  wordCount: number;
  record: DocumentRecord;
}

export interface AmpersandDesktopSavePdfResult {
  ok: boolean;
  canceled?: boolean;
  filename?: string;
  error?: string;
}

declare global {
  interface Window {
    ampersandDesktop?: {
      savePdf: (defaultTitle: string) => Promise<AmpersandDesktopSavePdfResult>;
    };
  }
}

