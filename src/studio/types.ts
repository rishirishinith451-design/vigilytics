export type StudioNavLayout =
  | 'sidebar-left'
  | 'sidebar-right'
  | 'topbar-inline'
  | 'topbar-below'
  | 'bottom-dock'
  | 'hidden';

export type StudioNavAlign = 'start' | 'center' | 'end' | 'stretch';
export type StudioTabStyle = 'filled' | 'pills' | 'underline' | 'icons' | 'icon-label';
export type StudioDensity = 'compact' | 'comfortable' | 'spacious';
export type StudioContentWidth = 'compact' | 'standard' | 'wide' | 'full';
export type StudioSidebarWidth = 'compact' | 'normal' | 'wide';
export type StudioSearchPlacement = 'hidden' | 'center' | 'right';
export type StudioSearchTarget = 'drugs' | 'disease' | 'chat';
export type StudioChatBarPlacement = 'bottom' | 'top' | 'center';
export type StudioSubTabAlign = 'start' | 'center' | 'stretch';
export type BuiltinTabId = 'chat' | 'disease' | 'drugs' | 'adr' | 'history' | 'settings';

export interface StudioTheme {
  id: string;
  mode: 'dark' | 'light';
  bg: string;
  bgElevated: string;
  surface: string;
  surfaceHover: string;
  border: string;
  ink: string;
  inkMuted: string;
  inkFaint: string;
  accent: string;
  accentInk: string;
  fontFamily: string;
  fontScale: number; // 90 to 115 (%)
  radius: number; // 0 to 24 (px)
  density: StudioDensity;
  contentWidth: StudioContentWidth;
  customCss: string;
}

export interface StudioBrand {
  siteName: string;
  tagline: string;
  bannerEnabled: boolean;
  bannerText: string;
  footerEnabled: boolean;
  footerText: string;
  navLayout: StudioNavLayout;
  navAlign: StudioNavAlign;
  tabStyle: StudioTabStyle;
  sidebarWidth: StudioSidebarWidth;
  showHeaderTitle: boolean;
  showHeaderAvatar: boolean;
  showSidebarBrand: boolean;
  showSidebarToggle: boolean;
  showSidebarProfile: boolean;
  headerSearchPlacement: StudioSearchPlacement;
  headerSearchPlaceholder: string;
  headerSearchTarget: StudioSearchTarget;
  headerSearchShape: 'rounded' | 'pill';
  chatBarPlacement: StudioChatBarPlacement;
  defaultTab: string; // BuiltinTabId or `page:${slug}`
  adminPin?: string;
}

export interface SubTabConfig {
  label: string;
  visible: boolean;
}

export interface StudioCopy {
  chatHeadline: string;
  chatSubtitle: string;
  chatPlaceholder: string;
  chatStarters: string[];
  drugsHeading: string;
  drugsSubtitle: string;
  drugsPlaceholder: string;
  drugsSubTabAlign: StudioSubTabAlign;
  drugsSubTabs: {
    lookup: SubTabConfig;
    ddi: SubTabConfig;
    errors: SubTabConfig;
  };
  diseaseHeading: string;
  diseaseSubtitle: string;
  diseasePlaceholder: string;
  diseaseSubTabAlign: StudioSubTabAlign;
  diseaseSubTabs: {
    disease: SubTabConfig;
    casesheet: SubTabConfig;
  };
}

export interface NavItemConfig {
  id: BuiltinTabId;
  label: string;
  title: string;
  visible: boolean;
}

export type BlockType =
  | 'hero'
  | 'cards'
  | 'richtext'
  | 'callout'
  | 'faq'
  | 'links'
  | 'spacer';

export interface CardBlockItem {
  id: string;
  title: string;
  description: string;
  badge?: string;
  target?: string;
}

export interface FaqBlockItem {
  id: string;
  question: string;
  answer: string;
}

export interface LinkBlockItem {
  id: string;
  label: string;
  subtitle?: string;
  target: string;
}

export interface StudioBlock {
  id: string;
  type: BlockType;
  visible: boolean;
  heading?: string;
  subheading?: string;
  body?: string;
  ctaLabel?: string;
  ctaTarget?: string;
  tone?: 'neutral' | 'info' | 'warning' | 'danger';
  columns?: 2 | 3 | 4;
  heightPx?: number;
  cards?: CardBlockItem[];
  faqs?: FaqBlockItem[];
  links?: LinkBlockItem[];
}

export interface CustomPage {
  id: string;
  title: string;
  slug: string;
  showInNav: boolean;
  blocks: StudioBlock[];
}

export interface StudioConfig {
  version: number;
  updatedAt: string;
  theme: StudioTheme;
  brand: StudioBrand;
  copy: StudioCopy;
  navItems: NavItemConfig[];
  customPages: CustomPage[];
}

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  theme: Omit<StudioTheme, 'fontFamily' | 'fontScale' | 'radius' | 'density' | 'contentWidth' | 'customCss'>;
}
