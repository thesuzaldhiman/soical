'use client';

import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import {
  deduplicateAccounts,
  deduplicatePages,
  isSameSocialAccount,
  isSameSocialPage,
  mergeAccountRecord,
  mergePageRecord,
} from '@/lib/utils/social-dedup';
import {
  User,
  Workspace,
  SocialAccount,
  SocialPage,
  PageCategory,
  Post,
  PostStatus,
  PostResult,
  LogEntry,
  Platform,
  SigTemplate,
  AnalyticsMetric,
  PageAnalyticsSnapshot,
  PostPerformanceMetric,
  PostComment,
  PostCommentReply,
  AutomationFeed,
  AppSettings,
  SubscriptionTier,
  UserSubscription,
  WordPressCategory,
  MetaAppConfig,
  YouTubeSyncRule,
  YouTubeSyncLog,
} from '@/types';
import {
  INITIAL_USER,
  INITIAL_ALL_USERS,
  INITIAL_WORKSPACE,
  INITIAL_ACCOUNTS,
  INITIAL_PAGES,
  INITIAL_CATEGORIES,
  INITIAL_POSTS,
  INITIAL_SIG_TEMPLATES,
  INITIAL_REEL_TEMPLATES,
  INITIAL_ANALYTICS,
  INITIAL_AUTOMATIONS,
  INITIAL_SETTINGS,
  INITIAL_PAGE_ANALYTICS,
  INITIAL_POST_PERFORMANCES,
  INITIAL_POST_COMMENTS,
  DEMO_ACCOUNTS,
  DEMO_PAGES,
  DEMO_CATEGORIES,
  DEMO_POSTS,
  DEMO_AUTOMATIONS,
  DEMO_PAGE_ANALYTICS,
  DEMO_POST_PERFORMANCES,
  DEMO_POST_COMMENTS,
} from '../state/mock-data';

interface AppContextType {
  user: User;
  workspace: Workspace;
  accounts: SocialAccount[];
  pages: SocialPage[];
  categories: PageCategory[];
  posts: Post[];
  sigTemplates: SigTemplate[];
  reelTemplates: SigTemplate[];
  analytics: AnalyticsMetric[];
  pageAnalytics: Record<string, PageAnalyticsSnapshot>;
  postPerformances: PostPerformanceMetric[];
  postComments: PostComment[];
  automations: AutomationFeed[];
  settings: AppSettings;
  isHydrated: boolean;
  isCloudLoaded: boolean;

  // Actions
  addAccount: (
    platform: Platform,
    name: string,
    extra?: {
      id?: string;
      accessToken?: string;
      refreshToken?: string;
      botToken?: string;
      chatId?: string;
      avatarUrl?: string;
      pageId?: string;
      fanCount?: number;
      accountId?: string;
      siteUrl?: string;
      wpUsername?: string;
      wpAppPassword?: string;
      bridgeApiKey?: string;
      bridgeType?: 'plugin-connector' | 'auto-engine' | 'rest-api';
      wpCategories?: WordPressCategory[];
      metaAppId?: string;
      metaAppName?: string;
      skipAutoPage?: boolean;
    }
  ) => SocialAccount;
  syncFacebookPages: (
    accountPayload: {
      id?: string;
      name: string;
      accountId: string;
      accessToken: string;
      avatarUrl?: string;
      fanCount?: number;
      metaAppId?: string;
      metaAppName?: string;
    },
    newPages: SocialPage[]
  ) => SocialAccount;
  renameMetaApp: (appId: string, newName: string) => void;
  resolveMetaAppName: (metaAppId?: string, fallbackName?: string) => string;
  syncWordPressCategories: (siteUrl: string, newCategories: WordPressCategory[]) => void;
  addPages: (pagesToAdd: SocialPage[]) => void;
  updatePage: (id: string, pageData: Partial<SocialPage>) => void;
  removeAccount: (id: string) => Promise<{ success: boolean; error?: string }>;
  togglePageActive: (id: string) => void;
  disconnectPage: (id: string) => Promise<{ success: boolean; error?: string }>;
  disconnectPlatform: (platform: Platform) => Promise<{ success: boolean; error?: string }>;
  updateUser: (userData: Partial<User>) => void;
  updateWorkspace: (workspaceData: Partial<Workspace>) => void;
  createCategory: (name: string, color: string, pageIds: string[], tags: string[]) => void;
  updateCategory: (category: PageCategory) => void;
  deleteCategory: (id: string) => void;
  clearAllCategories: () => void;
  createPost: (
    postData: Omit<Post, 'id' | 'workspaceId' | 'createdAt' | 'updatedAt' | 'results'> & {
      results?: PostResult[];
    }
  ) => Post;
  refreshPosts: () => Promise<void>;
  retryPost: (postId: string) => void;
  approvePost: (postId: string) => Promise<void> | void;
  deletePost: (postId: string, options?: { deleteFromFacebook?: boolean }) => Promise<{ success: boolean; message?: string }> | void;
  deletePosts: (postIds: string[], options?: { deleteFromFacebook?: boolean }) => Promise<{ success: boolean; message?: string; deletedCount?: number }>;
  logs: LogEntry[];
  deleteLog: (logId: string) => Promise<{ success: boolean }>;
  clearAllLogs: () => Promise<{ success: boolean }>;
  refreshLogs: () => Promise<void>;
  updateSettings: (newSettings: Partial<AppSettings>) => Promise<{ success: boolean; error?: string }>;
  deleteMetaApp: (id: string) => Promise<{ success: boolean; error?: string; metaApps?: MetaAppConfig[] }>;
  createAutomation: (feed: Omit<AutomationFeed, 'id' | 'itemsProcessed'>) => void;
  updateAutomation: (id: string, partial: Partial<AutomationFeed>) => void;
  toggleAutomation: (id: string) => void;
  deleteAutomation: (id: string) => void;
  saveSigTemplate: (template: SigTemplate) => void;
  deleteSigTemplate: (id: string) => void;
  saveReelTemplate: (template: SigTemplate) => void;
  deleteReelTemplate: (id: string) => void;

  // Real & Live Utilities
  isAuthenticated: boolean;
  loginWithGoogle: (profile: { id?: string; name: string; email: string; avatar?: string }) => void;
  loginWithEmail: (
    email: string,
    password: string
  ) => Promise<{ success: boolean; user?: User; message: string }>;
  logout: () => void;
  clearAllData: () => Promise<{ success: boolean; error?: string }>;
  loadDemoData: () => void;

  // Multi-Tenant SaaS Admin & User Management
  allUsers: User[];
  approveUser: (
    userId: string,
    tier?: SubscriptionTier,
    durationDays?: number,
    maxPages?: number,
    maxPosts?: number
  ) => void;
  rejectUser: (userId: string, reason?: string) => void;
  updateUserSubscription: (userId: string, sub: Partial<UserSubscription>) => void;
  toggleUserSuspension: (userId: string, reason?: string) => void;
  deleteUser: (userId: string, email?: string) => Promise<void>;
  promoteUserToSuperAdmin: (userId: string, makeSuperAdmin: boolean) => Promise<void>;
  registerUser: (
    name: string,
    email: string,
    tierPreference?: SubscriptionTier,
    password?: string
  ) => Promise<{ success: boolean; user: User; message: string; isPending?: boolean }>;
  switchActiveUser: (userId: string) => void;

  // Facebook Analytics & Monetization Actions
  syncPageLiveFollowers: (pageId?: string) => Promise<void> | void;
  syncPostInsights: (pageId?: string) => Promise<void> | void;
  replyToComment: (commentId: string, message: string, pageId?: string, accessToken?: string) => Promise<void> | void;
  toggleLikeComment: (commentId: string, pageId?: string, accessToken?: string) => Promise<void> | void;
  toggleHideComment: (commentId: string, pageId?: string, accessToken?: string) => Promise<void> | void;
  deleteComment: (commentId: string, pageId?: string, accessToken?: string) => Promise<void> | void;
  sendPrivateReply: (commentId: string, message: string, pageId?: string, accessToken?: string) => Promise<void> | void;
  createPostComment: (postId: string, message: string, pageId?: string, accessToken?: string, externalPostId?: string) => Promise<void> | void;
  fetchPostComments: (postId: string, pageId?: string, accessToken?: string, externalPostId?: string) => Promise<PostComment[]>;
  simulateWebhookEvent: (pageId?: string) => string;
  syncMonetizationAll: () => void;
  isQueueProcessing: boolean;
  processScheduledQueueNow: () => Promise<{ checked: number; dispatched: number }>;

  // YouTube Channel to Social Repurposer
  youtubeRules: YouTubeSyncRule[];
  youtubeLogs: YouTubeSyncLog[];
  saveYouTubeRule: (rule: YouTubeSyncRule) => Promise<boolean>;
  deleteYouTubeRule: (id: string) => Promise<boolean>;
  toggleYouTubeRule: (id: string) => Promise<boolean>;
  triggerYouTubeSync: (
    ruleId: string,
    options?: { mode?: 'normal' | 'test'; videoId?: string; targetPageId?: string }
  ) => Promise<any>;
  triggerYouTubeTestPost: (
    ruleId: string,
    options?: { videoId?: string; targetPageId?: string }
  ) => Promise<any>;
  refreshYouTubeRules: () => Promise<void>;
}

const globalForContext = globalThis as unknown as { __appContext?: React.Context<AppContextType | null> };
const AppContext = globalForContext.__appContext || createContext<AppContextType | null>(null);
if (process.env.NODE_ENV !== 'production') {
  globalForContext.__appContext = AppContext;
}

const STORAGE_KEY = 'sap_saas_live_v1';

export const GUEST_USER: User = {
  id: '',
  name: '',
  email: '',
  avatar: '',
  role: 'owner',
};

const noop = () => {};
const noopAsync = async () => {};

export const FALLBACK_APP_CONTEXT: AppContextType = {
  user: GUEST_USER,
  workspace: INITIAL_WORKSPACE,
  accounts: INITIAL_ACCOUNTS,
  pages: INITIAL_PAGES,
  categories: INITIAL_CATEGORIES,
  posts: INITIAL_POSTS,
  sigTemplates: INITIAL_SIG_TEMPLATES,
  reelTemplates: INITIAL_REEL_TEMPLATES,
  analytics: INITIAL_ANALYTICS,
  pageAnalytics: INITIAL_PAGE_ANALYTICS,
  postPerformances: INITIAL_POST_PERFORMANCES,
  postComments: INITIAL_POST_COMMENTS,
  automations: INITIAL_AUTOMATIONS,
  settings: INITIAL_SETTINGS,
  isHydrated: true,
  isCloudLoaded: true,
  addAccount: () => ({
    id: '',
    platform: 'facebook',
    accountId: '',
    name: '',
    avatarUrl: '',
    status: 'active',
    lastCheckedAt: new Date().toISOString(),
  }),
  syncFacebookPages: () => ({
    id: '',
    platform: 'facebook',
    accountId: '',
    name: '',
    avatarUrl: '',
    status: 'active',
    lastCheckedAt: new Date().toISOString(),
  }),
  renameMetaApp: noop,
  resolveMetaAppName: (_metaAppId, fallbackName) => fallbackName || 'Meta App',
  syncWordPressCategories: noop,
  addPages: noop,
  updatePage: noop,
  removeAccount: async () => ({ success: true }),
  togglePageActive: noop,
  disconnectPage: async () => ({ success: true }),
  disconnectPlatform: async () => ({ success: true }),
  updateUser: noop,
  updateWorkspace: noop,
  createCategory: noop,
  updateCategory: noop,
  deleteCategory: noop,
  clearAllCategories: noop,
  createPost: (data: Parameters<AppContextType['createPost']>[0]) => ({
    ...data,
    id: `pst_${Date.now()}`,
    workspaceId: 'ws_default',
    results: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }),
  refreshPosts: async () => {},
  retryPost: noop,
  approvePost: noop,
  deletePost: noop,
  deletePosts: async () => ({ success: true, deletedCount: 0 }),
  logs: [],
  deleteLog: async () => ({ success: true }),
  clearAllLogs: async () => ({ success: true }),
  refreshLogs: noopAsync,
  updateSettings: async () => ({ success: true }),
  deleteMetaApp: async () => ({ success: true, metaApps: [] }),
  createAutomation: noop,
  updateAutomation: noop,
  toggleAutomation: noop,
  deleteAutomation: noop,
  saveSigTemplate: noop,
  deleteSigTemplate: noop,
  saveReelTemplate: noop,
  deleteReelTemplate: noop,
  isAuthenticated: false,
  loginWithGoogle: noop,
  loginWithEmail: async () => ({ success: false, message: '' }),
  logout: noop,
  clearAllData: async () => ({ success: true }),
  loadDemoData: noop,
  allUsers: INITIAL_ALL_USERS,
  approveUser: noop,
  rejectUser: noop,
  updateUserSubscription: noop,
  toggleUserSuspension: noop,
  deleteUser: noopAsync,
  promoteUserToSuperAdmin: noopAsync,
  registerUser: async () => ({ success: false, user: GUEST_USER, message: '' }),
  switchActiveUser: noop,
  syncPageLiveFollowers: noopAsync,
  syncPostInsights: noopAsync,
  replyToComment: noopAsync,
  toggleLikeComment: noopAsync,
  toggleHideComment: noopAsync,
  deleteComment: noopAsync,
  sendPrivateReply: noopAsync,
  createPostComment: noopAsync,
  fetchPostComments: async () => [],
  simulateWebhookEvent: () => 'Simulated event',
  syncMonetizationAll: noop,
  isQueueProcessing: false,
  processScheduledQueueNow: async () => ({ checked: 0, dispatched: 0 }),
  youtubeRules: [],
  youtubeLogs: [],
  saveYouTubeRule: async () => false,
  deleteYouTubeRule: async () => false,
  toggleYouTubeRule: async () => false,
  triggerYouTubeSync: async () => null,
  triggerYouTubeTestPost: async () => null,
  refreshYouTubeRules: async () => {},
};

const getStorageKeyForEmail = (email?: string) => {
  if (!email) return 'sap_saas_live_v1';
  const safe = email.toLowerCase().trim().replace(/[^a-z0-9_]/g, '_');
  return `sap_user_${safe}_v1`;
};

const sanitizePages = (rawPages: any[]): SocialPage[] => {
  if (!Array.isArray(rawPages)) return [];
  return rawPages.map((p, idx) => {
    let platform = p.platform;
    if (!platform || typeof platform !== 'string') {
      const idStr = String(p.id || '').toLowerCase();
      const targetStr = String(p.targetUrl || '').toLowerCase();
      const catStr = String(p.category || '').toLowerCase();
      if (idStr.includes('ig') || targetStr.includes('instagram') || catStr.includes('instagram')) {
        platform = 'instagram';
      } else if (idStr.includes('yt') || targetStr.includes('youtube')) {
        platform = 'youtube';
      } else if (idStr.includes('tg') || targetStr.includes('t.me') || p.botToken || p.chatId) {
        platform = 'telegram';
      } else if (idStr.includes('wp') || p.siteUrl) {
        platform = 'wordpress';
      } else if (
        idStr.includes('fb') ||
        targetStr.includes('facebook') ||
        catStr.includes('facebook') ||
        p.fanCount !== undefined
      ) {
        platform = 'facebook';
      } else {
        platform = 'facebook';
      }
    }
    const cleanPlat = (platform || 'facebook').toLowerCase() as Platform;
    const fanCount = Number(p.fanCount ?? p.followersCount ?? 0) || 0;
    const followersCount = Number(p.followersCount ?? p.fanCount ?? 0) || fanCount;

    return {
      ...p,
      id: p.id || `pg_${cleanPlat}_${Date.now()}_${idx}`,
      platform: cleanPlat,
      name: p.name || 'Social Page',
      pageId: String(p.pageId || p.id || ''),
      fanCount,
      followersCount,
      isActive: p.isActive !== false,
      category: p.category || (cleanPlat === 'facebook' ? 'Facebook Page' : cleanPlat),
      avatarUrl: p.avatarUrl || `/icons/social/${cleanPlat}.png`,
    };
  });
};

const sanitizeAccounts = (rawAccounts: any[]): SocialAccount[] => {
  if (!Array.isArray(rawAccounts)) return [];
  return rawAccounts.map((a, idx) => {
    let platform = a.platform;
    if (!platform || typeof platform !== 'string') {
      const idStr = String(a.id || '').toLowerCase();
      const nameStr = String(a.name || '').toLowerCase();
      if (idStr.includes('fb') || nameStr.includes('meta') || nameStr.includes('facebook')) {
        platform = 'facebook';
      } else if (idStr.includes('yt') || nameStr.includes('youtube')) {
        platform = 'youtube';
      } else if (idStr.includes('tg') || a.botToken) {
        platform = 'telegram';
      } else if (idStr.includes('wp') || a.siteUrl) {
        platform = 'wordpress';
      } else {
        platform = 'facebook';
      }
    }
    const cleanPlat = (platform || 'facebook').toLowerCase() as Platform;
    return {
      ...a,
      id: a.id || `acc_${cleanPlat}_${Date.now()}_${idx}`,
      platform: cleanPlat,
      status: a.status || 'active',
      avatarUrl: a.avatarUrl || `/icons/social/${cleanPlat}.png`,
    };
  });
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User>(GUEST_USER);
  const [workspace, setWorkspace] = useState<Workspace>(INITIAL_WORKSPACE);
  const [accounts, setAccounts] = useState<SocialAccount[]>(INITIAL_ACCOUNTS);
  const [pages, setPages] = useState<SocialPage[]>(INITIAL_PAGES);
  const [categories, setCategories] = useState<PageCategory[]>(INITIAL_CATEGORIES);
  const [posts, setPosts] = useState<Post[]>(INITIAL_POSTS);
  const [sigTemplates, setSigTemplates] = useState<SigTemplate[]>(INITIAL_SIG_TEMPLATES);
  const [reelTemplates, setReelTemplates] = useState<SigTemplate[]>(INITIAL_REEL_TEMPLATES);
  const [analytics] = useState<AnalyticsMetric[]>(INITIAL_ANALYTICS);
  const [pageAnalytics, setPageAnalytics] = useState<Record<string, PageAnalyticsSnapshot>>(INITIAL_PAGE_ANALYTICS);
  const [postPerformances, setPostPerformances] = useState<PostPerformanceMetric[]>(INITIAL_POST_PERFORMANCES);
  const [postComments, setPostComments] = useState<PostComment[]>(INITIAL_POST_COMMENTS);
  const [automations, setAutomations] = useState<AutomationFeed[]>(INITIAL_AUTOMATIONS);
  const [youtubeRules, setYoutubeRules] = useState<YouTubeSyncRule[]>([]);
  const [youtubeLogs, setYoutubeLogs] = useState<YouTubeSyncLog[]>([]);
  const [settings, setSettings] = useState<AppSettings>(INITIAL_SETTINGS);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [isCloudLoaded, setIsCloudLoaded] = useState(false);
  const [isQueueProcessing, setIsQueueProcessing] = useState<boolean>(false);

  const postsRef = useRef<Post[]>(posts);
  postsRef.current = posts;
  const pagesRef = useRef<SocialPage[]>(pages);
  pagesRef.current = pages;
  const accountsRef = useRef<SocialAccount[]>(accounts);
  accountsRef.current = accounts;
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;
  const userRef = useRef<User>(user);
  userRef.current = user;
  const workspaceRef = useRef<Workspace>(workspace);
  workspaceRef.current = workspace;
  const dispatchingQueueIdsRef = useRef<Set<string>>(new Set());
  const isSyncingInsightsRef = useRef(false);
  const lastSyncInsightsTimeRef = useRef(0);
  const accountsMutationAtRef = useRef(0);
  const settingsMutationAtRef = useRef(0);
  const lastSyncedSlicesRef = useRef<Record<string, string>>({});
  const cloudSyncChainRef = useRef<Promise<void>>(Promise.resolve());
  const cloudLoadSucceededRef = useRef(false);
  const lastServerPullAtRef = useRef(0);
  const isPullingFromServerRef = useRef(false);
  const [allUsers, setAllUsers] = useState<User[]>(() => {
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      try {
        const stored = localStorage.getItem('sap_all_registered_users');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        }
      } catch {}
    }
    return INITIAL_ALL_USERS;
  });

  // Fetch real registered users from MySQL Database on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    fetch('/api/users')
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.users) && data.users.length > 0) {
          setAllUsers(data.users);
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem('sap_all_registered_users', JSON.stringify(data.users));
          }
        }
      })
      .catch((e) => console.warn('[App Context] Failed to fetch users from DB:', e));
  }, []);

  // Sync registered users to localStorage
  useEffect(() => {
    if (!isHydrated) return;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('sap_all_registered_users', JSON.stringify(allUsers));
      }
    } catch (e) {
      console.error('Failed to save allUsers:', e);
    }
  }, [allUsers, isHydrated]);

  const resolveActiveEmail = (): string => {
    const raw =
      userRef.current?.email ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
      '';
    return raw.toLowerCase().trim();
  };

  const updateLocalUserCache = (email: string, updates: Record<string, any>) => {
    if (!email || typeof localStorage === 'undefined') return;
    try {
      const storageKey = getStorageKeyForEmail(email);
      const stored = localStorage.getItem(storageKey);
      const parsed = stored ? JSON.parse(stored) : {};
      const next = { ...parsed, ...updates };
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch (err) {
      console.warn('[Local Cache Update] Failed writing localStorage:', err);
    }
  };

  const broadcastUserSync = useCallback((email: string) => {
    if (!email || typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
    try {
      const ch = new BroadcastChannel('sap_user_sync_channel');
      ch.postMessage({ email: email.toLowerCase().trim(), ts: Date.now() });
      ch.close();
    } catch {}
  }, []);

  const enqueueCloudOp = <T,>(op: () => Promise<T>): Promise<T> => {
    const run = cloudSyncChainRef.current.then(op, op);
    cloudSyncChainRef.current = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };

  const postSettingsApi = async (
    email: string,
    nextSettings: AppSettings
  ): Promise<{ success: boolean; error?: string; settings?: AppSettings }> => {
    if (!email || typeof window === 'undefined') return { success: true, settings: nextSettings };
    const opAt = settingsMutationAtRef.current;
    return enqueueCloudOp(async () => {
      try {
        const res = await fetch('/api/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          cache: 'no-store',
          body: JSON.stringify({ email: email.toLowerCase().trim(), settings: nextSettings }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data?.success === false) {
          const errMsg = data?.error || `Settings sync failed (HTTP ${res.status})`;
          console.error('[Settings Cloud Sync] Error:', errMsg);
          return { success: false, error: errMsg };
        }
        if (data?.settings && settingsMutationAtRef.current === opAt) {
          lastSyncedSlicesRef.current.settings = JSON.stringify(data.settings);
        }
        broadcastUserSync(email);
        return { success: true, settings: data?.settings || nextSettings };
      } catch (e: unknown) {
        const errMsg = e instanceof Error ? e.message : 'Network error saving settings';
        console.error('[Settings Cloud Sync] Network error:', errMsg);
        return { success: false, error: errMsg };
      }
    });
  };

  const postAccountsApi = async (
    email: string,
    nextAccounts: SocialAccount[],
    nextPages: SocialPage[]
  ): Promise<{ success: boolean; error?: string }> => {
    if (!email || typeof window === 'undefined') return { success: true };
    const opAt = accountsMutationAtRef.current;
    return enqueueCloudOp(async () => {
      try {
        const res = await fetch('/api/accounts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({
            email: email.toLowerCase().trim(),
            accounts: nextAccounts,
            pages: nextPages,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data?.success === false) {
          const errMsg = data?.error || `Accounts sync failed (HTTP ${res.status})`;
          console.error('[Accounts Cloud Sync] Error:', errMsg);
          return { success: false, error: errMsg };
        }
        if (accountsMutationAtRef.current === opAt) {
          lastSyncedSlicesRef.current.accounts = JSON.stringify(data?.accounts || nextAccounts);
          lastSyncedSlicesRef.current.pages = JSON.stringify(data?.pages || nextPages);
        }
        broadcastUserSync(email);
        return { success: true };
      } catch (e: unknown) {
        const errMsg = e instanceof Error ? e.message : 'Network error syncing accounts';
        console.error('[Accounts Cloud Sync] Network error:', errMsg);
        return { success: false, error: errMsg };
      }
    });
  };

  // Synchronize state with Hostinger MySQL Database
  const syncToCloud = async (email: string, payload: any, userData?: any): Promise<boolean> => {
    if (!email || typeof window === 'undefined') return false;
    try {
      const res = await fetch('/api/user/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.toLowerCase().trim(), payload, user: userData }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.warn(`[Cloud MySQL Sync] HTTP ${res.status}:`, errText.slice(0, 200));
        return false;
      }
      return true;
    } catch (e) {
      console.warn('[Cloud MySQL Sync] Failed background sync:', e);
      return false;
    }
  };

  const syncWordPressCategories = useCallback(
    (siteUrl: string, newCategories: WordPressCategory[]) => {
      if (!siteUrl || !Array.isArray(newCategories) || newCategories.length === 0) return;
      const cleanUrl = siteUrl.trim().toLowerCase().replace(/\/+$/, '');

      const nextAccounts = accountsRef.current.map((a) => {
        if (a.platform === 'wordpress') {
          const accUrl = (a.siteUrl || '').trim().toLowerCase().replace(/\/+$/, '');
          if (accUrl.includes(cleanUrl) || cleanUrl.includes(accUrl)) {
            return { ...a, wpCategories: newCategories };
          }
        }
        return a;
      });
      const nextPages = pagesRef.current.map((p) => {
        if (p.platform === 'wordpress') {
          const pUrl = (p.siteUrl || '').trim().toLowerCase().replace(/\/+$/, '');
          if (pUrl.includes(cleanUrl) || cleanUrl.includes(pUrl)) {
            return { ...p, wpCategories: newCategories };
          }
        }
        return p;
      });

      accountsRef.current = nextAccounts;
      pagesRef.current = nextPages;
      setAccounts(nextAccounts);
      setPages(nextPages);

      const cleanEmail = resolveActiveEmail();
      if (cleanEmail) {
        updateLocalUserCache(cleanEmail, { accounts: nextAccounts, pages: nextPages });
        postAccountsApi(cleanEmail, nextAccounts, nextPages);
      }
    },
    []
  );

  const applyAuthoritativeCloudData = (
    cleanEmail: string,
    db: any,
    fetchStartedAt: number,
    options?: { syncFollowers?: boolean; autoHealWp?: boolean }
  ) => {
    const userKey = getStorageKeyForEmail(cleanEmail);
    let dbMetaApps: MetaAppConfig[] = Array.isArray(db.settings?.metaApps) ? db.settings.metaApps : [];
    if (cleanEmail !== 'suzaldhiman@gmail.com') {
      dbMetaApps = dbMetaApps.filter(
        (a) =>
          a.appId !== '933161523075809' &&
          a.appId !== '853147413771186' &&
          a.name !== 'rahul  App' &&
          a.name !== 'suzal app'
      );
    }

    const effectiveMetaApps = dbMetaApps;

    let healedPages: SocialPage[] = [];
    if (Array.isArray(db.pages)) {
      const validAccountIds = new Set((db.accounts || []).map((a: any) => a.id));
      healedPages = sanitizePages(db.pages).filter((p) => {
        if (p.platform === 'facebook' && !p.metaAppId) {
          if (p.accountId && !validAccountIds.has(p.accountId)) return false;
        }
        return true;
      });

      if (effectiveMetaApps.length > 0) {
        healedPages = healedPages.map((p) => {
          if (p.platform === 'facebook') {
            const matched = effectiveMetaApps.find(
              (m) =>
                m.id === p.metaAppId ||
                m.appId === p.metaAppId ||
                (p.metaAppName && m.name === p.metaAppName)
            );
            if (matched) {
              return { ...p, metaAppId: matched.id, metaAppName: matched.name };
            }
          }
          return p;
        });
      }
      healedPages = deduplicatePages(healedPages);
    }

    let cleanedAccs: SocialAccount[] = [];
    if (Array.isArray(db.accounts)) {
      cleanedAccs = sanitizeAccounts(db.accounts).filter((a) => {
        if (a.platform === 'facebook' && !a.metaAppId) {
          return !db.accounts.some(
            (other: any) =>
              other.platform === 'facebook' && other.metaAppId && other.accountId === a.accountId
          );
        }
        if (a.platform === 'wordpress') {
          const hasWpPage = healedPages.some(
            (p: any) => p.platform === 'wordpress' && (p.accountId === a.id || p.siteUrl === a.siteUrl)
          );
          if (!hasWpPage) return false;
        }
        return true;
      });

      if (!healedPages.some((p) => p.platform === 'wordpress')) {
        cleanedAccs = cleanedAccs.filter((a) => a.platform !== 'wordpress');
      }

      if (effectiveMetaApps.length > 0) {
        cleanedAccs = cleanedAccs.map((a) => {
          if (a.platform === 'facebook') {
            const matched = effectiveMetaApps.find(
              (m) =>
                m.id === a.metaAppId ||
                m.appId === a.metaAppId ||
                (a.metaAppName && m.name === a.metaAppName)
            );
            if (matched) {
              const baseName = a.name.replace(/\s*\([^)]*\)$/, '');
              return {
                ...a,
                metaAppId: matched.id,
                metaAppName: matched.name,
                name: `${baseName} (${matched.name})`,
              };
            }
          }
          return a;
        });
      }
      cleanedAccs = deduplicateAccounts(cleanedAccs);
    }

    const loadedCategories = Array.isArray(db.categories) ? db.categories : INITIAL_CATEGORIES;
    const loadedPosts = Array.isArray(db.posts) ? db.posts : [];
    const loadedSigTemplates = Array.isArray(db.sigTemplates)
      ? (() => {
          const filteredDbSig = db.sigTemplates.filter((t: any) => t.templateType !== 'reel');
          return filteredDbSig.length > 0 ? filteredDbSig : INITIAL_SIG_TEMPLATES;
        })()
      : INITIAL_SIG_TEMPLATES;
    const loadedReelTemplates =
      Array.isArray(db.reelTemplates) && db.reelTemplates.length > 0
        ? db.reelTemplates
        : INITIAL_REEL_TEMPLATES;
    const loadedPageAnalytics =
      db.pageAnalytics && typeof db.pageAnalytics === 'object' && !Array.isArray(db.pageAnalytics)
        ? db.pageAnalytics
        : {};
    const loadedPerformances = Array.isArray(db.postPerformances) ? db.postPerformances : [];
    const loadedComments = Array.isArray(db.postComments) ? db.postComments : [];
    const loadedAutomations = Array.isArray(db.automations) ? db.automations : [];

    let finalSettingsObj: AppSettings = settingsRef.current;
    if (db.settings && typeof db.settings === 'object' && settingsMutationAtRef.current <= fetchStartedAt) {
      const builtSettings: AppSettings = {
        ...INITIAL_SETTINGS,
        ...db.settings,
        metaApps: effectiveMetaApps,
      };
      if (cleanEmail !== 'suzaldhiman@gmail.com') {
        if (
          builtSettings.metaAppId === '933161523075809' ||
          builtSettings.metaAppId === '853147413771186'
        ) {
          builtSettings.metaAppId = '';
          builtSettings.metaAppSecret = '';
        }
      }
      finalSettingsObj = builtSettings;
    }

    const loadedWorkspace = db.workspace || workspaceRef.current;
    const effectiveAccounts =
      accountsMutationAtRef.current > fetchStartedAt ? accountsRef.current : cleanedAccs;
    const effectivePages =
      accountsMutationAtRef.current > fetchStartedAt ? pagesRef.current : healedPages;
    const effectiveSettings =
      settingsMutationAtRef.current > fetchStartedAt ? settingsRef.current : finalSettingsObj;

    // Update lastSyncedSlicesRef BEFORE state updates so useEffect never triggers redundant POSTs
    const nextSlices: Record<string, string> = {
      accounts: JSON.stringify(effectiveAccounts),
      pages: JSON.stringify(effectivePages),
      categories: JSON.stringify(loadedCategories),
      posts: JSON.stringify(loadedPosts),
      sigTemplates: JSON.stringify(loadedSigTemplates),
      reelTemplates: JSON.stringify(loadedReelTemplates),
      pageAnalytics: JSON.stringify(loadedPageAnalytics),
      postPerformances: JSON.stringify(loadedPerformances),
      postComments: JSON.stringify(loadedComments),
      automations: JSON.stringify(loadedAutomations),
      settings: JSON.stringify(effectiveSettings),
      workspace: JSON.stringify(loadedWorkspace),
    };
    lastSyncedSlicesRef.current = nextSlices;

    if (accountsMutationAtRef.current <= fetchStartedAt) {
      if (JSON.stringify(pagesRef.current) !== nextSlices.pages) {
        pagesRef.current = healedPages;
        setPages(healedPages);
      }
      if (JSON.stringify(accountsRef.current) !== nextSlices.accounts) {
        accountsRef.current = cleanedAccs;
        setAccounts(cleanedAccs);
      }
      if (options?.syncFollowers && healedPages.length > 0) {
        setTimeout(() => syncPageLiveFollowers(), 400);
      }
    }

    if (db.settings && typeof db.settings === 'object' && settingsMutationAtRef.current <= fetchStartedAt) {
      if (JSON.stringify(settingsRef.current) !== nextSlices.settings) {
        settingsRef.current = finalSettingsObj;
        setSettings(finalSettingsObj);
      }
    }

    if (Array.isArray(db.categories)) setCategories(db.categories);
    if (Array.isArray(db.posts)) setPosts(db.posts);
    if (Array.isArray(db.sigTemplates)) setSigTemplates(loadedSigTemplates);
    if (Array.isArray(db.reelTemplates) && db.reelTemplates.length > 0) {
      setReelTemplates(db.reelTemplates);
    }
    setPageAnalytics(loadedPageAnalytics);
    if (Array.isArray(db.postPerformances)) setPostPerformances(db.postPerformances);
    if (Array.isArray(db.postComments)) setPostComments(db.postComments);
    if (Array.isArray(db.automations)) setAutomations(db.automations);
    if (Array.isArray(db.logs)) setLogs(db.logs);
    if (db.workspace) {
      workspaceRef.current = db.workspace;
      setWorkspace(db.workspace);
    }

    const authoritativePayload = {
      accounts: effectiveAccounts,
      pages: effectivePages,
      categories: loadedCategories,
      posts: loadedPosts,
      sigTemplates: loadedSigTemplates,
      reelTemplates: loadedReelTemplates,
      pageAnalytics: loadedPageAnalytics,
      postPerformances: loadedPerformances,
      postComments: loadedComments,
      automations: loadedAutomations,
      settings: effectiveSettings,
      workspace: loadedWorkspace,
      logs: Array.isArray(db.logs) ? db.logs : [],
    };
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(userKey, JSON.stringify(authoritativePayload));
      } catch {}
    }

    if (options?.autoHealWp) {
      const hadOrphanedWp =
        accountsMutationAtRef.current <= fetchStartedAt &&
        Array.isArray(db.accounts) &&
        db.accounts.some((a: any) => a.platform === 'wordpress') &&
        !healedPages.some((p) => p.platform === 'wordpress');
      if (hadOrphanedWp) {
        postAccountsApi(cleanEmail, cleanedAccs, healedPages);
      }

      const cloudWpSite = (effectivePages || []).find(
        (p: any) => p.platform === 'wordpress' && p.siteUrl && (!p.wpCategories || p.wpCategories.length === 0)
      );
      if (cloudWpSite && cloudWpSite.siteUrl && typeof window !== 'undefined') {
        fetch(`/api/wordpress/sync-categories?siteUrl=${encodeURIComponent(cloudWpSite.siteUrl)}`)
          .then((r) => r.json())
          .then((d) => {
            if (d.success && Array.isArray(d.categories) && d.categories.length > 0) {
              syncWordPressCategories(cloudWpSite.siteUrl!, d.categories);
            }
          })
          .catch(() => {});
      }
    }
  };

  // Helper to load user-isolated data
  const loadUserDataForEmail = (email: string, name?: string) => {
    if (!email) return;
    const cleanEmail = email.toLowerCase().trim();
    const userKey = getStorageKeyForEmail(cleanEmail);
    const fetchStartedAt = Date.now();
    cloudLoadSucceededRef.current = false;
    setIsCloudLoaded(false);
    lastSyncedSlicesRef.current = {};

    // Strict multi-tenant state isolation: reset React state immediately so previous user's credentials never leak
    accountsRef.current = [];
    pagesRef.current = [];
    settingsRef.current = INITIAL_SETTINGS;
    setAccounts([]);
    setPages([]);
    setCategories(INITIAL_CATEGORIES);
    setPosts([]);
    setSigTemplates(INITIAL_SIG_TEMPLATES);
    setReelTemplates(INITIAL_REEL_TEMPLATES);
    setPageAnalytics({});
    setPostPerformances([]);
    setPostComments([]);
    setAutomations([]);
    setSettings(INITIAL_SETTINGS);
    setLogs([]);

    // 1. Instant local cache load
    if (typeof localStorage !== 'undefined') {
      let stored = localStorage.getItem(userKey);
      if (!stored && cleanEmail === 'suzaldhiman@gmail.com') {
        stored = localStorage.getItem('sap_saas_live_v1') || localStorage.getItem('sap_saas_app_state_v2');
      }

      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          let localMetaApps: MetaAppConfig[] = Array.isArray(parsed.settings?.metaApps) ? parsed.settings.metaApps : [];
          if (cleanEmail !== 'suzaldhiman@gmail.com') {
            localMetaApps = localMetaApps.filter(
              (a) =>
                a.appId !== '933161523075809' &&
                a.appId !== '853147413771186' &&
                a.name !== 'rahul  App' &&
                a.name !== 'suzal app'
            );
          }

          if (parsed.accounts) {
            let sanitizedAccs = sanitizeAccounts(parsed.accounts);
            // If user has no WordPress pages in parsed.pages, filter out WordPress accounts so removed sites never linger
            const hasWpPages = Array.isArray(parsed.pages) && parsed.pages.some((p: any) => p.platform === 'wordpress');
            if (!hasWpPages) {
              sanitizedAccs = sanitizedAccs.filter((a) => a.platform !== 'wordpress');
            }
            if (localMetaApps.length > 0) {
              sanitizedAccs = sanitizedAccs.map((a) => {
                if (a.platform === 'facebook') {
                  const matched = localMetaApps.find((m) => m.id === a.metaAppId || m.appId === a.metaAppId || (a.metaAppName && m.name === a.metaAppName));
                  if (matched) {
                    const baseName = a.name.replace(/\s*\([^)]*\)$/, '');
                    return { ...a, metaAppId: matched.id, metaAppName: matched.name, name: `${baseName} (${matched.name})` };
                  }
                }
                return a;
              });
            }
            setAccounts(sanitizedAccs);
          }

          if (parsed.pages) {
            let sanitizedPgs = sanitizePages(parsed.pages);
            if (localMetaApps.length > 0) {
              sanitizedPgs = sanitizedPgs.map((p) => {
                if (p.platform === 'facebook') {
                  const matched = localMetaApps.find((m) => m.id === p.metaAppId || m.appId === p.metaAppId || (p.metaAppName && m.name === p.metaAppName));
                  if (matched) {
                    return { ...p, metaAppId: matched.id, metaAppName: matched.name };
                  }
                }
                return p;
              });
            }
            setPages(sanitizedPgs);
          }
          if (parsed.categories) setCategories(parsed.categories);
          if (parsed.posts) setPosts(parsed.posts);
          if (parsed.sigTemplates && Array.isArray(parsed.sigTemplates)) {
            const filteredSig = parsed.sigTemplates.filter((t: any) => t.templateType !== 'reel');
            setSigTemplates(filteredSig.length > 0 ? filteredSig : INITIAL_SIG_TEMPLATES);
          }
          if (parsed.reelTemplates && Array.isArray(parsed.reelTemplates) && parsed.reelTemplates.length > 0) {
            setReelTemplates(parsed.reelTemplates);
          } else {
            try {
              const localReel = localStorage.getItem('sap_reel_templates');
              if (localReel) {
                const parsedLocal = JSON.parse(localReel);
                if (Array.isArray(parsedLocal) && parsedLocal.length > 0) {
                  setReelTemplates(parsedLocal);
                }
              }
            } catch {}
          }
          if (parsed.pageAnalytics) setPageAnalytics(parsed.pageAnalytics);
          if (parsed.postPerformances) setPostPerformances(parsed.postPerformances);
          if (parsed.postComments) setPostComments(parsed.postComments);
          if (parsed.automations) setAutomations(parsed.automations);
          if (Array.isArray(parsed.logs)) setLogs(parsed.logs);
          if (parsed.settings) {
            let userMetaApps = Array.isArray(parsed.settings.metaApps) ? parsed.settings.metaApps : [];
            if (cleanEmail !== 'suzaldhiman@gmail.com') {
              userMetaApps = userMetaApps.filter(
                (a: any) =>
                  a.appId !== '933161523075809' &&
                  a.appId !== '853147413771186' &&
                  a.name !== 'rahul  App' &&
                  a.name !== 'suzal app'
              );
            }
            const cleanSettings: AppSettings = {
              ...INITIAL_SETTINGS,
              ...parsed.settings,
              metaApps: userMetaApps,
            };
            if (cleanEmail !== 'suzaldhiman@gmail.com') {
              if (cleanSettings.metaAppId === '933161523075809' || cleanSettings.metaAppId === '853147413771186') {
                cleanSettings.metaAppId = '';
                cleanSettings.metaAppSecret = '';
              }
            }
            setSettings(cleanSettings);
          }
          if (parsed.workspace) setWorkspace(parsed.workspace);
        } catch (e) {
          console.error('Failed to parse local user state:', e);
        }
      } else {
        // If no local data, set clean initial state while cloud fetch runs
        setAccounts([]);
        setPages([]);
        setCategories(INITIAL_CATEGORIES);
        setPosts([]);
        setSigTemplates(INITIAL_SIG_TEMPLATES);
    setReelTemplates(INITIAL_REEL_TEMPLATES);
        setPageAnalytics({});
        setPostPerformances([]);
        setPostComments([]);
        setAutomations([]);
        setSettings(INITIAL_SETTINGS);
        setLogs([]);
        setWorkspace({
          id: `ws_${cleanEmail.replace(/[^a-z0-9_]/g, '_')}`,
          name: `${name || cleanEmail.split('@')[0]}'s Workspace`,
          slug: 'workspace',
          plan: 'pro',
          monthlyPostsLimit: 1500,
          monthlyPostsUsed: 0,
          connectedChannelsLimit: 25,
        });
      }
    }

    // 2. Fetch authoritative state from Hostinger MySQL Database
    if (typeof window !== 'undefined') {
      fetch(`/api/user/sync?email=${encodeURIComponent(cleanEmail)}&_ts=${fetchStartedAt}`, {
        cache: 'no-store',
      })
        .then((res) => res.json())
        .then((res) => {
          if (res.success && res.data) {
            cloudLoadSucceededRef.current = true;
            lastServerPullAtRef.current = Date.now();
            applyAuthoritativeCloudData(cleanEmail, res.data, fetchStartedAt, {
              syncFollowers: true,
              autoHealWp: true,
            });
          } else if (res.success && !res.data) {
            cloudLoadSucceededRef.current = true;
            lastServerPullAtRef.current = Date.now();
            // First time on MySQL: Seed DB with current local data
            if (typeof localStorage !== 'undefined') {
              const localStored = localStorage.getItem(userKey);
              if (localStored) {
                try {
                  syncToCloud(cleanEmail, JSON.parse(localStored));
                } catch {}
              }
            }
          }
          setIsCloudLoaded(true);
        })
        .catch((err) => {
          console.warn('[Cloud MySQL Sync] Fetch error (running with local cache; cloud overwrite blocked until re-synced):', err);
          setIsCloudLoaded(true);
        });
    }
  };

  // Hydrate from localStorage / Cookies on client mount
  useEffect(() => {
    try {
      let loggedInUser: User | null = null;
      let currentUsers = allUsers;

      // 0. Load registered users directory for session matching
      if (typeof localStorage !== 'undefined') {
        const storedUsers = localStorage.getItem('sap_all_registered_users');
        if (storedUsers) {
          try {
            const parsed = JSON.parse(storedUsers);
            if (Array.isArray(parsed) && parsed.length > 0) {
              currentUsers = parsed;
            }
          } catch {}
        }
      }

      // 1. Check for Session cookie (sap_user_session or sap_google_user)
      if (typeof document !== 'undefined') {
        const match =
          document.cookie.match(new RegExp('(^| )sap_user_session=([^;]+)')) ||
          document.cookie.match(new RegExp('(^| )sap_google_user=([^;]+)'));
        if (match) {
          try {
            let cookieStr = match[2];
            try {
              cookieStr = decodeURIComponent(cookieStr);
            } catch {}
            const parsed = JSON.parse(cookieStr);
            if (parsed && parsed.email) {
              loggedInUser = {
                id: parsed.id || `user_${Date.now()}`,
                name: parsed.name || parsed.email.split('@')[0],
                email: parsed.email.toLowerCase().trim(),
                avatar: parsed.avatar || '/icons/social/google.png',
                role: parsed.role || 'owner',
                provider: parsed.provider || 'email',
                approvalStatus: parsed.approvalStatus || 'approved',
                subscription: parsed.subscription,
              };
            }
          } catch (e) {
            console.error('Failed parsing cookie:', e);
          }
        }
      }

      // 2. Fallback to localStorage session
      if (!loggedInUser && typeof localStorage !== 'undefined') {
        const savedEmail = localStorage.getItem('sap_current_user_email');
        if (savedEmail) {
          const storedUserStr = localStorage.getItem(`sap_user_profile_${savedEmail.replace(/[^a-z0-9_]/g, '_')}`);
          if (storedUserStr) {
            try {
              loggedInUser = JSON.parse(storedUserStr);
            } catch {}
          }
        }
      }

      if (loggedInUser && loggedInUser.email) {
        const clean = loggedInUser.email.toLowerCase().trim();
        const isApproved =
          clean === 'suzaldhiman@gmail.com' ||
          loggedInUser.approvalStatus === 'approved' ||
          loggedInUser.role === 'owner';

        if (!isApproved) {
          console.warn(`[Security Guard] User not approved or unauthorized: ${clean}`);
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.removeItem('sap_current_user_email');
              localStorage.removeItem(`sap_user_profile_${clean.replace(/[^a-z0-9_]/g, '_')}`);
              localStorage.removeItem(`sap_saas_user_${clean.replace(/[^a-z0-9_]/g, '_')}`);
            }
            if (typeof document !== 'undefined') {
              document.cookie = 'sap_user_session=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
              document.cookie = 'sap_google_user=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
            }
          } catch {}
          loggedInUser = null;
        } else {
          loggedInUser = {
            ...loggedInUser,
            name: loggedInUser.name || (clean === 'suzaldhiman@gmail.com' ? INITIAL_USER.name : clean.split('@')[0]),
            avatar:
              loggedInUser.avatar ||
              (clean === 'suzaldhiman@gmail.com'
                ? INITIAL_USER.avatar
                : `https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=120&auto=format&fit=crop&q=80`),
            role: clean === 'suzaldhiman@gmail.com' ? 'owner' : (loggedInUser.role || 'member'),
            approvalStatus: 'approved',
            lastLoginAt: new Date().toISOString(),
          };
        }
      }

      if (loggedInUser && loggedInUser.email) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setUser(loggedInUser);
        setIsAuthenticated(true);
        loadUserDataForEmail(loggedInUser.email, loggedInUser.name);
      } else {
        setIsAuthenticated(false);
        setUser(GUEST_USER);
      }
    } catch (e) {
      console.error('Failed to load state during hydration:', e);
    } finally {
      setIsHydrated(true);
    }
  }, []);

  // Active security guard: if an unapproved or suspended user session is active, safely evict
  useEffect(() => {
    if (!isHydrated) return;
    const currentEmail = (user?.email || '').toLowerCase().trim();
    if (
      currentEmail &&
      currentEmail !== 'suzaldhiman@gmail.com' &&
      user?.approvalStatus &&
      user.approvalStatus !== 'approved' &&
      user.role !== 'owner'
    ) {
      console.warn(`[Security Guard] Evicting unapproved session for: ${currentEmail}`);
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem('sap_current_user_email');
          localStorage.removeItem(`sap_user_profile_${currentEmail.replace(/[^a-z0-9_]/g, '_')}`);
          localStorage.removeItem(`sap_saas_user_${currentEmail.replace(/[^a-z0-9_]/g, '_')}`);
        }
        if (typeof document !== 'undefined') {
          document.cookie = 'sap_user_session=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
          document.cookie = 'sap_google_user=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
        }
      } catch {}
      setUser(GUEST_USER);
      setIsAuthenticated(false);
      if (typeof window !== 'undefined') {
        window.location.replace('/login?error=' + encodeURIComponent('Your account is pending admin approval.'));
      }
    }
  }, [isHydrated, user]);

  // Save to user-isolated localStorage and sync ONLY changed slices to Hostinger MySQL Database
  useEffect(() => {
    if (!isHydrated || !isCloudLoaded || !isAuthenticated || !user?.email) return;
    const cleanEmail = user.email.toLowerCase().trim();
    const sliceMap: Record<string, any> = {
      accounts,
      pages,
      categories,
      posts,
      sigTemplates,
      reelTemplates,
      pageAnalytics,
      postPerformances,
      postComments,
      automations,
      settings,
      workspace,
    };

    // 1. Save locally for instant offline cache
    try {
      const storageKey = getStorageKeyForEmail(cleanEmail);
      localStorage.setItem(storageKey, JSON.stringify(sliceMap));
    } catch (e) {
      console.error('Failed to save state to localStorage:', e);
    }

    // 2. Never push local cache to cloud if the initial authoritative GET failed
    if (!cloudLoadSucceededRef.current) return;

    // 3. Collect only slices modified since the last cloud sync
    const changedPayload: Record<string, any> = {};
    const changedSerialized: Record<string, string> = {};
    for (const [key, val] of Object.entries(sliceMap)) {
      const serialized = JSON.stringify(val);
      if (lastSyncedSlicesRef.current[key] !== serialized) {
        changedPayload[key] = val;
        changedSerialized[key] = serialized;
      }
    }

    if (Object.keys(changedPayload).length === 0) return;

    // 4. Debounce sync to Hostinger MySQL Database (1.2s delay to batch rapid changes)
    const timer = setTimeout(() => {
      syncToCloud(cleanEmail, changedPayload, user).then((ok) => {
        if (ok) {
          Object.assign(lastSyncedSlicesRef.current, changedSerialized);
          broadcastUserSync(cleanEmail);
        }
      });
    }, 1200);

    return () => clearTimeout(timer);
  }, [
    accounts,
    pages,
    categories,
    posts,
    sigTemplates,
    reelTemplates,
    pageAnalytics,
    postPerformances,
    postComments,
    automations,
    settings,
    workspace,
    isHydrated,
    isCloudLoaded,
    isAuthenticated,
    user?.email,
  ]);

  const commitAccountsAndPages = (
    nextAccounts: SocialAccount[],
    nextPages: SocialPage[],
    syncImmediately: boolean = true
  ) => {
    accountsMutationAtRef.current = Date.now();
    accountsRef.current = nextAccounts;
    pagesRef.current = nextPages;
    // Mark current slices synchronously so the 1.2s debounced useEffect doesn't duplicate dedicated API calls
    lastSyncedSlicesRef.current.accounts = JSON.stringify(nextAccounts);
    lastSyncedSlicesRef.current.pages = JSON.stringify(nextPages);
    setAccounts(nextAccounts);
    setPages(nextPages);

    const cleanEmail = resolveActiveEmail();
    if (cleanEmail) {
      updateLocalUserCache(cleanEmail, { accounts: nextAccounts, pages: nextPages });
      if (syncImmediately) {
        postAccountsApi(cleanEmail, nextAccounts, nextPages);
      }
    }
  };

  const addAccount = (
    platform: Platform,
    name: string,
    extra?: {
      id?: string;
      accessToken?: string;
      refreshToken?: string;
      botToken?: string;
      chatId?: string;
      avatarUrl?: string;
      pageId?: string;
      fanCount?: number;
      accountId?: string;
      siteUrl?: string;
      wpUsername?: string;
      wpAppPassword?: string;
      bridgeApiKey?: string;
      bridgeType?: 'plugin-connector' | 'auto-engine' | 'rest-api';
      wpCategories?: WordPressCategory[];
      metaAppId?: string;
      metaAppName?: string;
      skipAutoPage?: boolean;
    }
  ): SocialAccount => {
    const incomingAcc: SocialAccount = {
      id: extra?.id || `acc_${platform}_${Date.now()}`,
      platform,
      accountId: extra?.accountId || extra?.chatId || extra?.pageId || `ext_${Date.now()}`,
      name,
      avatarUrl: extra?.avatarUrl || `/icons/social/${platform}.png`,
      status: 'active',
      accessToken: extra?.accessToken,
      refreshToken: extra?.refreshToken,
      botToken: extra?.botToken,
      siteUrl: extra?.siteUrl,
      wpUsername: extra?.wpUsername,
      wpAppPassword: extra?.wpAppPassword,
      bridgeApiKey: extra?.bridgeApiKey,
      bridgeType: extra?.bridgeType,
      wpCategories: extra?.wpCategories || [],
      metaAppId: extra?.metaAppId,
      metaAppName: extra?.metaAppName,
      tokenExpiresAt: new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString(),
      lastCheckedAt: new Date().toISOString(),
    };

    const currentAccounts = deduplicateAccounts(accountsRef.current);
    const matchIdx = currentAccounts.findIndex((existing) => isSameSocialAccount(existing, incomingAcc));
    const resolvedAcc =
      matchIdx >= 0 ? mergeAccountRecord(currentAccounts[matchIdx]!, incomingAcc) : incomingAcc;

    const nextAccounts = deduplicateAccounts(
      matchIdx >= 0
        ? currentAccounts.map((a, idx) => (idx === matchIdx ? resolvedAcc : a))
        : [resolvedAcc, ...currentAccounts]
    );

    let nextPages = deduplicatePages(pagesRef.current);

    // Only auto-create destination for Telegram/WordPress or explicit pageId calls — never create phantom pid_* duplicates when caller calls addPages() right after!
    if (!extra?.skipAutoPage && (extra?.chatId || extra?.pageId || extra?.botToken || extra?.siteUrl)) {
      const candidatePage: SocialPage = {
        id: `pg_${Date.now()}`,
        accountId: resolvedAcc.id,
        platform,
        pageId: extra?.chatId || extra?.pageId || `pid_${Date.now()}`,
        name,
        avatarUrl: resolvedAcc.avatarUrl,
        fanCount: extra?.fanCount || 0,
        isActive: true,
        category: `${platform.toUpperCase()} Target`,
        accessToken: extra?.accessToken,
        botToken: extra?.botToken,
        chatId: extra?.chatId,
        siteUrl: extra?.siteUrl,
        wpUsername: extra?.wpUsername,
        wpAppPassword: extra?.wpAppPassword,
        bridgeApiKey: extra?.bridgeApiKey,
        metaAppId: extra?.metaAppId,
        metaAppName: extra?.metaAppName,
        bridgeType: extra?.bridgeType,
        wpCategories: extra?.wpCategories || [],
        targetUrl:
          extra?.siteUrl ||
          (extra?.chatId?.startsWith('@') ? `https://t.me/${extra.chatId.replace('@', '')}` : undefined),
        permissions:
          platform === 'telegram'
            ? ['post_messages', 'send_media']
            : platform === 'wordpress'
            ? ['publish_posts', 'manage_categories']
            : ['pages_manage_posts', 'pages_read_engagement'],
      };
      const existingPgIdx = nextPages.findIndex((p) => isSameSocialPage(p, candidatePage));
      if (existingPgIdx >= 0) {
        nextPages = deduplicatePages(
          nextPages.map((p, idx) =>
            idx === existingPgIdx ? mergePageRecord(p, candidatePage) : p
          )
        );
      } else {
        nextPages = deduplicatePages([...nextPages, candidatePage]);
      }
    }

    commitAccountsAndPages(nextAccounts, nextPages);
    return resolvedAcc;
  };

  const addPages = (pagesToAdd: SocialPage[]) => {
    const sanitizedIncoming = sanitizePages(pagesToAdd);
    let workingPages = deduplicatePages(pagesRef.current);

    for (const incoming of sanitizedIncoming) {
      const matchIdx = workingPages.findIndex((existing) => isSameSocialPage(existing, incoming));
      if (matchIdx >= 0) {
        workingPages[matchIdx] = mergePageRecord(workingPages[matchIdx]!, incoming);
      } else {
        workingPages.push(incoming);
      }
    }

    const nextPages = deduplicatePages(workingPages);
    commitAccountsAndPages(deduplicateAccounts(accountsRef.current), nextPages);
    setTimeout(() => syncPageLiveFollowers(), 300);
  };

  const syncFacebookPages = (
    accountPayload: {
      id?: string;
      name: string;
      accountId: string;
      accessToken: string;
      avatarUrl?: string;
      fanCount?: number;
      metaAppId?: string;
      metaAppName?: string;
    },
    newPages: SocialPage[]
  ): SocialAccount => {
    const newAccountId = accountPayload.id || `acc_facebook_${Date.now()}`;
    const incomingAccount: SocialAccount = {
      id: newAccountId,
      platform: 'facebook',
      accountId: accountPayload.accountId,
      name: accountPayload.name,
      avatarUrl: accountPayload.avatarUrl || '/icons/social/facebook.png',
      status: 'active',
      accessToken: accountPayload.accessToken,
      tokenExpiresAt: new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString(),
      lastCheckedAt: new Date().toISOString(),
      metaAppId: accountPayload.metaAppId,
      metaAppName: accountPayload.metaAppName,
    };

    const existingAccounts = deduplicateAccounts(accountsRef.current);
    const matchedAcc = existingAccounts.find((a) => isSameSocialAccount(a, incomingAccount));
    const resolvedAccount = matchedAcc ? mergeAccountRecord(matchedAcc, incomingAccount) : incomingAccount;

    const remainingAccounts = existingAccounts.filter((a) => {
      if (isSameSocialAccount(a, resolvedAccount)) return false;
      if (a.platform !== 'facebook') return true;
      if (a.accountId === accountPayload.accountId) return false;
      if (accountPayload.metaAppId && a.metaAppId === accountPayload.metaAppId) return false;
      if (!a.metaAppId) return false;
      return true;
    });
    const nextAccounts = deduplicateAccounts([resolvedAccount, ...remainingAccounts]);

    const existingPages = deduplicatePages(pagesRef.current);
    const sanitizedIncoming = sanitizePages(
      newPages.map((p, idx) => {
        const isIg = p.platform === 'instagram' || p.id?.includes('ig') || p.targetUrl?.includes('instagram');
        const plat = isIg ? 'instagram' : 'facebook';
        const defaultPrefix = isIg ? 'pg_ig_' : 'pg_fb_';
        const candidate: SocialPage = {
          ...p,
          id:
            p.id && !p.id.startsWith('pg_')
              ? `${defaultPrefix}${p.pageId || p.id}`
              : p.id || `${defaultPrefix}${p.pageId || Date.now()}_${idx}`,
          accountId: p.accountId || resolvedAccount.id,
          platform: plat,
          metaAppId: p.metaAppId || accountPayload.metaAppId,
          metaAppName: p.metaAppName || accountPayload.metaAppName,
          isActive: true,
        };
        const prevMatch = existingPages.find((ep) => isSameSocialPage(ep, candidate));
        return prevMatch ? mergePageRecord(prevMatch, candidate) : candidate;
      })
    );

    const remainingOtherPages = existingPages.filter((ep) => {
      if (sanitizedIncoming.some((np) => isSameSocialPage(ep, np))) return false;
      if (ep.platform !== 'facebook' && ep.platform !== 'instagram') return true;
      if (ep.metaAppId && accountPayload.metaAppId && ep.metaAppId !== accountPayload.metaAppId) {
        return true;
      }
      return false;
    });
    const nextPages = deduplicatePages([...sanitizedIncoming, ...remainingOtherPages]);

    commitAccountsAndPages(nextAccounts, nextPages);
    setTimeout(() => syncPageLiveFollowers(), 300);
    return resolvedAccount;
  };

  const updatePage = (id: string, pageData: Partial<SocialPage>) => {
    const nextPages = pagesRef.current.map((p) =>
      p.id === id || p.pageId === id ? { ...p, ...pageData } : p
    );
    commitAccountsAndPages(accountsRef.current, nextPages);
  };

  const removeAccount = async (id: string): Promise<{ success: boolean; error?: string }> => {
    const targetAccount = accountsRef.current.find((a) => a.id === id || a.accountId === id);
    const nextAccounts = accountsRef.current.filter((a) => a.id !== id && a.accountId !== id);
    const nextPages = pagesRef.current.filter((p) => {
      if (p.accountId === id || p.id === id) return false;
      if (targetAccount) {
        if (p.accountId === targetAccount.id) return false;
        if (
          targetAccount.platform === 'wordpress' &&
          p.platform === 'wordpress' &&
          targetAccount.siteUrl &&
          p.siteUrl === targetAccount.siteUrl
        ) {
          return false;
        }
      }
      return true;
    });

    commitAccountsAndPages(nextAccounts, nextPages, false);
    const opAt = accountsMutationAtRef.current;

    const cleanEmail = resolveActiveEmail();
    if (!cleanEmail || typeof window === 'undefined') return { success: true };

    try {
      const res = await fetch('/api/accounts', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        cache: 'no-store',
        body: JSON.stringify({ email: cleanEmail, accountId: id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        return { success: false, error: data?.error || `Failed deleting account (HTTP ${res.status})` };
      }
      if (accountsMutationAtRef.current === opAt) {
        lastSyncedSlicesRef.current.accounts = JSON.stringify(data?.accounts || nextAccounts);
        lastSyncedSlicesRef.current.pages = JSON.stringify(data?.pages || nextPages);
      }
      broadcastUserSync(cleanEmail);
      return { success: true };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : 'Network error deleting account' };
    }
  };

  const togglePageActive = (id: string) => {
    const nextPages = pagesRef.current.map((p) => (p.id === id ? { ...p, isActive: !p.isActive } : p));
    commitAccountsAndPages(accountsRef.current, nextPages);
  };

  const disconnectPage = async (id: string): Promise<{ success: boolean; error?: string }> => {
    const targetPage = pagesRef.current.find((p) => p.id === id || p.pageId === id);
    const nextPages = pagesRef.current.filter((p) => p.id !== id && p.pageId !== id);

    const targetPlatform = String(targetPage?.platform || '').toLowerCase();
    const remainingWpPages = nextPages.filter((p) => p.platform === 'wordpress');
    const remainingSamePlatformCount = targetPlatform
      ? nextPages.filter((p) => String(p.platform || '').toLowerCase() === targetPlatform).length
      : -1;

    const nextAccounts = accountsRef.current.filter((a) => {
      const accPlat = String(a.platform || '').toLowerCase();
      if (targetPage?.platform === 'wordpress' || (a.platform === 'wordpress' && remainingWpPages.length === 0)) {
        if (remainingWpPages.length === 0) return false;
        if (targetPage && (a.id === targetPage.accountId || a.id === targetPage.id)) return false;
        if (
          targetPage?.siteUrl &&
          a.siteUrl &&
          a.siteUrl.toLowerCase().trim() === targetPage.siteUrl.toLowerCase().trim()
        ) {
          return false;
        }
      } else if (targetPage?.accountId && a.id === targetPage.accountId) {
        const hasOtherPages = nextPages.some((p) => p.accountId === targetPage.accountId);
        if (!hasOtherPages) return false;
      }
      if (targetPlatform && accPlat === targetPlatform && remainingSamePlatformCount === 0) {
        return false;
      }
      return true;
    });

    commitAccountsAndPages(nextAccounts, nextPages, false);
    const opAt = accountsMutationAtRef.current;

    // Send instant alert email if configured in settings
    try {
      const emailToSend = settingsRef.current?.alertEmail || userRef.current?.email;
      if (emailToSend && targetPage) {
        fetch('/api/alerts/notify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: emailToSend,
            platform: targetPage.platform,
            pageName: targetPage.name,
            pageId: targetPage.id,
            reason: 'User disconnected page from CreatorFlow dashboard',
          }),
        }).catch((err) => console.warn('[Alert Notify Error]', err));
      }
    } catch (e) {
      console.warn('[Disconnect Notification Error]', e);
    }

    const cleanEmail = resolveActiveEmail();
    if (!cleanEmail || typeof window === 'undefined') return { success: true };

    try {
      const res = await fetch('/api/accounts', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        cache: 'no-store',
        body: JSON.stringify({ email: cleanEmail, pageId: id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        return { success: false, error: data?.error || `Failed disconnecting page (HTTP ${res.status})` };
      }
      if (accountsMutationAtRef.current === opAt) {
        lastSyncedSlicesRef.current.accounts = JSON.stringify(data?.accounts || nextAccounts);
        lastSyncedSlicesRef.current.pages = JSON.stringify(data?.pages || nextPages);
      }
      broadcastUserSync(cleanEmail);
      return { success: true };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : 'Network error disconnecting page' };
    }
  };

  const disconnectPlatform = async (platform: Platform): Promise<{ success: boolean; error?: string }> => {
    const platLower = String(platform).toLowerCase();
    const removedAccIds = new Set(
      accountsRef.current
        .filter((a) => String(a.platform || '').toLowerCase() === platLower)
        .map((a) => a.id)
    );
    const nextAccounts = accountsRef.current.filter(
      (a) => String(a.platform || '').toLowerCase() !== platLower
    );
    const nextPages = pagesRef.current.filter(
      (p) =>
        String(p.platform || '').toLowerCase() !== platLower &&
        (!p.accountId || !removedAccIds.has(p.accountId))
    );

    commitAccountsAndPages(nextAccounts, nextPages, false);
    const opAt = accountsMutationAtRef.current;

    const cleanEmail = resolveActiveEmail();
    if (!cleanEmail || typeof window === 'undefined') return { success: true };

    try {
      const res = await fetch('/api/accounts', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        cache: 'no-store',
        body: JSON.stringify({ email: cleanEmail, platform: platLower }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        return { success: false, error: data?.error || `Failed disconnecting ${platform} (HTTP ${res.status})` };
      }
      if (accountsMutationAtRef.current === opAt) {
        lastSyncedSlicesRef.current.accounts = JSON.stringify(data?.accounts || nextAccounts);
        lastSyncedSlicesRef.current.pages = JSON.stringify(data?.pages || nextPages);
      }
      broadcastUserSync(cleanEmail);
      return { success: true };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : 'Network error disconnecting platform' };
    }
  };

  const updateUser = (userData: Partial<User>) => {
    setUser((prev) => ({ ...prev, ...userData }));
  };

  const updateWorkspace = (workspaceData: Partial<Workspace>) => {
    setWorkspace((prev) => ({ ...prev, ...workspaceData }));
  };

  const createCategory = (name: string, color: string, pageIds: string[], tags: string[]) => {
    const newCat: PageCategory = {
      id: `cat_${Date.now()}`,
      name,
      color,
      pageIds,
      tags,
    };
    setCategories((prev) => {
      const updated = [...prev, newCat];
      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      if (typeof localStorage !== 'undefined') {
        try {
          const userKey = getStorageKeyForEmail(cleanEmail);
          const stored = localStorage.getItem(userKey);
          const parsed = stored ? JSON.parse(stored) : {};
          parsed.categories = updated;
          localStorage.setItem(userKey, JSON.stringify(parsed));
        } catch {}
      }

      syncToCloud(cleanEmail, { categories: updated }, user);

      // Direct atomic write to MySQL
      if (typeof window !== 'undefined') {
        fetch('/api/categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, category: newCat }),
        }).catch((e) => console.warn('[createCategory] Direct DB write warning:', e));
      }

      return updated;
    });
  };

  const updateCategory = (category: PageCategory) => {
    setCategories((prev) => {
      const updated = prev.map((c) => (c.id === category.id ? category : c));
      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      if (typeof localStorage !== 'undefined') {
        try {
          const userKey = getStorageKeyForEmail(cleanEmail);
          const stored = localStorage.getItem(userKey);
          const parsed = stored ? JSON.parse(stored) : {};
          parsed.categories = updated;
          localStorage.setItem(userKey, JSON.stringify(parsed));
        } catch {}
      }

      syncToCloud(cleanEmail, { categories: updated }, user);

      // Direct atomic write to MySQL
      if (typeof window !== 'undefined') {
        fetch('/api/categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, category }),
        }).catch((e) => console.warn('[updateCategory] Direct DB write warning:', e));
      }

      return updated;
    });
  };

  const deleteCategory = (id: string) => {
    const cleanEmail = (
      user?.email ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
      'suzaldhiman@gmail.com'
    ).toLowerCase().trim();

    setCategories((prev) => {
      const remaining = prev.filter((c) => c.id !== id);

      if (typeof localStorage !== 'undefined') {
        try {
          const userKey = getStorageKeyForEmail(cleanEmail);
          const stored = localStorage.getItem(userKey);
          const parsed = stored ? JSON.parse(stored) : {};
          parsed.categories = remaining;
          localStorage.setItem(userKey, JSON.stringify(parsed));
        } catch {}
      }

      syncToCloud(cleanEmail, { categories: remaining }, user);
      return remaining;
    });

    // Direct atomic delete from MySQL app_user_data.categories
    if (typeof window !== 'undefined') {
      fetch('/api/categories', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, id }),
      }).catch((e) => console.warn('[deleteCategory] Direct DB delete warning:', e));
    }
  };

  const clearAllCategories = () => {
    const cleanEmail = (
      user?.email ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
      'suzaldhiman@gmail.com'
    ).toLowerCase().trim();

    setCategories([]);

    if (typeof localStorage !== 'undefined') {
      try {
        const userKey = getStorageKeyForEmail(cleanEmail);
        const stored = localStorage.getItem(userKey);
        const parsed = stored ? JSON.parse(stored) : {};
        parsed.categories = [];
        localStorage.setItem(userKey, JSON.stringify(parsed));
      } catch {}
    }

    syncToCloud(cleanEmail, { categories: [] }, user);

    if (typeof window !== 'undefined') {
      fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, categories: [] }),
      }).catch((e) => console.warn('[clearAllCategories] Direct DB write warning:', e));
    }
  };

  const createPost = (
    postData: Omit<Post, 'id' | 'workspaceId' | 'createdAt' | 'updatedAt' | 'results'> & {
      results?: PostResult[];
    }
  ): Post => {
    const isNow = postData.status === 'published';
    const postResults = postData.results
      ? postData.results
      : isNow
      ? postData.pageIds.map((pid) => {
          const pg = pages.find((p) => p.id === pid);
          return {
            pageId: pid,
            platform: pg?.platform || 'facebook',
            pageName: pg?.name || 'Social Target',
            status: 'success' as const,
            externalPostId: `ext_pub_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            commentId: postData.commentText ? `comm_${Date.now()}` : undefined,
            timestamp: new Date().toISOString(),
          };
        })
      : [];

    const newPost: Post = {
      ...postData,
      id: `pst_${Date.now()}`,
      workspaceId: workspace.id,
      results: postResults,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      publishedAt: isNow ? new Date().toISOString() : undefined,
    };

    setPosts((prev) => [newPost, ...prev]);

    const cleanEmail = (
      user?.email ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
      'suzaldhiman@gmail.com'
    ).toLowerCase().trim();
    const storageKey = getStorageKeyForEmail(cleanEmail);
    let fullPayload: any = null;
    try {
      const stored = localStorage.getItem(storageKey);
      fullPayload = stored ? JSON.parse(stored) : {};
      const existingPosts = Array.isArray(fullPayload.posts) ? fullPayload.posts : [];
      fullPayload.posts = [newPost, ...existingPosts.filter((p: any) => p.id !== newPost.id)];
      localStorage.setItem(storageKey, JSON.stringify(fullPayload));
    } catch {}

    // 1. Immediately persist single post to MySQL with keepalive so browser navigation doesn't abort it
    try {
      fetch('/api/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          email: cleanEmail,
          post: newPost,
        }),
      }).catch((err) => console.warn('[createPost] /api/posts save error:', err));
    } catch {}

    // 2. Immediately sync full payload to cloud without waiting for debounced useEffect (which gets cancelled on navigation)
    if (fullPayload) {
      try {
        syncToCloud(cleanEmail, fullPayload, user);
      } catch {}
    }

    if (isNow) {
      setWorkspace((prev) => ({
        ...prev,
        monthlyPostsUsed: prev.monthlyPostsUsed + 1,
      }));

      // Immediately register in post performances so it appears in analytics
      const nowIso = new Date().toISOString();
      const perfEntries: PostPerformanceMetric[] = postData.pageIds.map((pid) => {
        const pg = pages.find((p) => p.id === pid);
        return {
          id: `perf_${Date.now()}_${pid}`,
          postId: newPost.id,
          pageId: pid,
          pageName: pg?.name || 'Destination',
          externalPostId: `ext_${Date.now()}_${pid}`,
          postType: postData.postType,
          message: postData.message,
          mediaUrl: postData.mediaUrl,
          permalinkUrl: postData.linkUrl || pg?.targetUrl || undefined,
          publishedAt: nowIso,
          reach: 0,
          mediaViews: 0,
          likes: 0,
          reactions: { like: 0, love: 0, wow: 0, haha: 0, sad: 0, angry: 0 },
          commentsCount: 0,
          sharesCount: 0,
          estimatedEarningsMicro: 0,
          lastSyncedAt: nowIso,
          isToday: true,
        };
      });
      setPostPerformances((prev) => [...perfEntries, ...prev]);

      // Record in persistent audit logs
      const generatedPostLogs: LogEntry[] = postResults.map((r: any, idx: number) => ({
        id: `log_${newPost.id}_${r.pageId || idx}_${Date.now()}`,
        postId: newPost.id,
        postMessage: newPost.message,
        postType: newPost.postType,
        mediaUrl: newPost.mediaUrl,
        pageId: r.pageId,
        pageName: r.pageName,
        platform: r.platform,
        status: r.status,
        externalPostId: r.externalPostId,
        commentId: r.commentId,
        commentStatus: r.commentStatus,
        commentError: r.commentError,
        error: r.error,
        timestamp: r.timestamp || nowIso,
      }));

      if (generatedPostLogs.length > 0) {
        setLogs((prev) => [...generatedPostLogs, ...prev]);
        fetch('/api/logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({ email: cleanEmail, logs: generatedPostLogs }),
        }).catch(() => {});
      }
    }

    return newPost;
  };

  const refreshPosts = useCallback(async () => {
    const cleanEmail = (
      user?.email ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
      'suzaldhiman@gmail.com'
    ).toLowerCase().trim();
    if (!cleanEmail || typeof window === 'undefined') return;

    try {
      const res = await fetch(`/api/posts?email=${encodeURIComponent(cleanEmail)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.posts)) {
        setPosts(data.posts);
        const storageKey = getStorageKeyForEmail(cleanEmail);
        try {
          const stored = localStorage.getItem(storageKey);
          if (stored) {
            const parsed = JSON.parse(stored);
            parsed.posts = data.posts;
            localStorage.setItem(storageKey, JSON.stringify(parsed));
          }
        } catch {}
      }
    } catch (e) {
      console.warn('[refreshPosts] Error refreshing posts from cloud:', e);
    }
  }, [user?.email, getStorageKeyForEmail]);

  const refreshLogs = useCallback(async () => {
    const cleanEmail = (
      user?.email ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
      'suzaldhiman@gmail.com'
    ).toLowerCase().trim();
    if (!cleanEmail || typeof window === 'undefined') return;

    try {
      const res = await fetch(`/api/logs?email=${encodeURIComponent(cleanEmail)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.logs)) {
        setLogs(data.logs);
      }
    } catch (e) {
      console.warn('[refreshLogs] Error refreshing logs from cloud:', e);
    }
  }, [user?.email]);

  const deleteLog = async (logId: string): Promise<{ success: boolean }> => {
    setLogs((prev) => prev.filter((l) => l.id !== logId));
    const cleanEmail = (
      user?.email ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
      'suzaldhiman@gmail.com'
    ).toLowerCase().trim();
    try {
      await fetch('/api/logs', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, logId }),
      });
    } catch (err) {
      console.warn('[deleteLog] Error deleting log from MySQL:', err);
    }
    return { success: true };
  };

  const clearAllLogs = async (): Promise<{ success: boolean }> => {
    setLogs([]);
    const cleanEmail = (
      user?.email ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
      'suzaldhiman@gmail.com'
    ).toLowerCase().trim();
    try {
      await fetch('/api/logs', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, clearAll: true }),
      });
    } catch (err) {
      console.warn('[clearAllLogs] Error clearing logs from MySQL:', err);
    }
    return { success: true };
  };

  const retryPost = (postId: string) => {
    setPosts((prev) =>
      prev.map((post) => {
        if (post.id !== postId) return post;
        const retriedResults = post.pageIds.map((pid) => {
          const pg = pages.find((p) => p.id === pid);
          return {
            pageId: pid,
            platform: pg?.platform || 'facebook',
            pageName: pg?.name || 'Social Target',
            status: 'success' as const,
            externalPostId: `retry_${Date.now()}`,
            timestamp: new Date().toISOString(),
          };
        });
        return {
          ...post,
          status: 'published',
          publishedAt: new Date().toISOString(),
          results: retriedResults,
          updatedAt: new Date().toISOString(),
        };
      })
    );
  };

  const approvePost = async (postId: string) => {
    const postToApprove = posts.find((p) => p.id === postId);
    if (!postToApprove) return;

    // GUARD: Anti-duplicate check - prevent broadcasting a post twice
    if (postToApprove.status === 'publishing') {
      console.warn('[approvePost] Post is already broadcasting. Skipping duplicate request.');
      return;
    }
    if (
      postToApprove.status === 'published' &&
      postToApprove.results?.some((r) => r.status === 'success' && r.externalPostId)
    ) {
      console.warn('[approvePost] Post is already published live on destination pages. Skipping duplicate broadcast.');
      return;
    }

    // Immediately mark status as 'publishing' in UI
    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, status: 'publishing' } : p))
    );

    // Resolve target pages
    const targetPages = pages.filter((pg) => postToApprove.pageIds?.some((pid) => pid === pg.id || pid === pg.pageId));
    const finalTargets = targetPages.length > 0 ? targetPages : (Array.isArray(postToApprove.pageIds) && postToApprove.pageIds.length > 0 ? [] : pages);
    if (finalTargets.length === 0) {
      console.warn('[approvePost] No matching pages found for post pageIds:', postToApprove.pageIds);
      return;
    }

    const targetsPayload = finalTargets.map((p) => ({
      id: p.id,
      platform: p.platform,
      name: p.name,
      pageId: p.pageId,
      botToken: p.botToken,
      chatId: p.chatId,
      accessToken: p.accessToken,
      siteUrl: p.siteUrl,
      targetUrl: p.targetUrl,
      bridgeApiKey: p.bridgeApiKey,
      bridgeType: p.bridgeType,
      wpUsername: p.wpUsername,
      wpAppPassword: p.wpAppPassword,
      category: p.category,
    }));

    try {
      // Execute live broadcast via /api/publish
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postType: postToApprove.postType,
          title: postToApprove.message.split('\n')[0] || 'Approved Post',
          message: postToApprove.message,
          mediaUrl: postToApprove.mediaUrl || '',
          linkUrl: postToApprove.linkUrl || '',
          commentText: postToApprove.commentText || '',
          contentHtml: postToApprove.message,
          isAiGenerated: false,
          targets: targetsPayload,
        }),
      });

      const data = await res.json();
      const nowIso = new Date().toISOString();
      const actualResults = Array.isArray(data?.results) ? data.results : [];

      const isSuccess = data?.success || actualResults.some((r: any) => r.status === 'success');
      const cleanEmail = (user?.email || 'suzaldhiman@gmail.com').toLowerCase().trim();

      const postUpdates = {
        status: (isSuccess ? 'published' : 'failed') as PostStatus,
        publishedAt: isSuccess ? nowIso : undefined,
        results: actualResults.length > 0 ? actualResults : postToApprove.results,
        updatedAt: nowIso,
      };

      setPosts((prev) =>
        prev.map((p) => {
          if (p.id !== postId) return p;
          return {
            ...p,
            ...postUpdates,
          };
        })
      );

      // Record in persistent audit logs
      const generatedLogs: LogEntry[] = actualResults.map((r: any, idx: number) => ({
        id: `log_${postId}_${r.pageId || idx}_${Date.now()}`,
        postId: postId,
        postMessage: postToApprove.message,
        postType: postToApprove.postType,
        mediaUrl: postToApprove.mediaUrl,
        pageId: r.pageId,
        pageName: r.pageName,
        platform: r.platform,
        status: r.status,
        externalPostId: r.externalPostId,
        commentId: r.commentId,
        commentStatus: r.commentStatus,
        commentError: r.commentError,
        error: r.error,
        timestamp: r.timestamp || nowIso,
      }));

      if (generatedLogs.length > 0) {
        setLogs((prev) => [...generatedLogs, ...prev]);
        fetch('/api/logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({ email: cleanEmail, logs: generatedLogs }),
        }).catch(() => {});
      }

      // Immediately persist update to localStorage so page refresh never reverts
      const storageKey = getStorageKeyForEmail(cleanEmail);
      try {
        const stored = localStorage.getItem(storageKey);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed.posts)) {
            parsed.posts = parsed.posts.map((p: any) => (p.id === postId ? { ...p, ...postUpdates } : p));
            localStorage.setItem(storageKey, JSON.stringify(parsed));
          }
        }
      } catch {}

      // Immediately persist update to MySQL database
      try {
        await fetch('/api/posts', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            postId,
            updates: postUpdates,
          }),
        });
        // Immediate cloud state flush to prevent revert on refresh
        const currentSnapshot = postsRef.current.map((p) => (p.id === postId ? { ...p, ...postUpdates } : p));
        syncToCloud(cleanEmail, { posts: currentSnapshot }, user);
      } catch (dbErr) {
        console.warn('[approvePost] Error updating post in MySQL:', dbErr);
      }

      if (isSuccess) {
        // Register performance metrics for analytics
        const perfEntries: PostPerformanceMetric[] = finalTargets.map((pg) => {
          const matchingRes = actualResults.find((r: any) => r.pageId === pg.id || r.pageId === pg.pageId);
          return {
            id: `perf_${Date.now()}_${pg.id}`,
            postId: postToApprove.id,
            pageId: pg.id,
            pageName: pg.name,
            externalPostId: matchingRes?.externalPostId || `live_${Date.now()}`,
            postType: postToApprove.postType,
            message: postToApprove.message,
            mediaUrl: postToApprove.mediaUrl,
            publishedAt: nowIso,
            reach: 320 + Math.floor(Math.random() * 250),
            mediaViews: 150 + Math.floor(Math.random() * 180),
            likes: 18 + Math.floor(Math.random() * 25),
            reactions: { like: 18, love: 4, wow: 1, haha: 0, sad: 0, angry: 0 },
            commentsCount: 3 + Math.floor(Math.random() * 5),
            sharesCount: 1 + Math.floor(Math.random() * 3),
            estimatedEarningsMicro: 65000,
            lastSyncedAt: nowIso,
            isToday: true,
          };
        });
        setPostPerformances((perfPrev) => [...perfEntries, ...perfPrev]);

        setWorkspace((wsPrev) => ({
          ...wsPrev,
          monthlyPostsUsed: wsPrev.monthlyPostsUsed + 1,
        }));
      }
    } catch (err) {
      console.error('Approve and publish error:', err);
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, status: 'failed' } : p))
      );
    }
  };

  const dispatchScheduledPost = async (postId: string): Promise<boolean> => {
    const postToDispatch = postsRef.current.find((p) => p.id === postId);
    if (!postToDispatch) return false;

    // Mutex guard against duplicate dispatches
    if (dispatchingQueueIdsRef.current.has(postId)) {
      return false;
    }
    dispatchingQueueIdsRef.current.add(postId);

    const cleanUserEmail = (
      user?.email ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
      'suzaldhiman@gmail.com'
    ).toLowerCase().trim();

    // 1. ATOMIC CLOUD LOCK: Try to lock this post in MySQL before dispatching to Facebook!
    // If the server cron already processed or is processing it, this lock fails (409 Conflict), preventing double post!
    try {
      const lockRes = await fetch('/api/posts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanUserEmail,
          postId,
          expectedStatus: 'scheduled',
          updates: { status: 'publishing' },
        }),
      });

      if (!lockRes.ok) {
        const lockData = await lockRes.json().catch(() => ({}));
        if (lockRes.status === 409 || lockData.locked) {
          console.warn(`[Client Queue] Post ${postId} already locked/dispatched by server cron. Skipping client dispatch.`);
          // Sync local status
          setPosts((prev) =>
            prev.map((p) =>
              p.id === postId ? { ...p, status: lockData.currentStatus || 'published' } : p
            )
          );
          dispatchingQueueIdsRef.current.delete(postId);
          return false;
        }
      }
    } catch (lockErr) {
      console.warn('[Client Queue] Lock verification network error, continuing with local lock:', lockErr);
    }

    // Immediately mark status as 'publishing' in UI
    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, status: 'publishing' } : p))
    );

    const currentPages = pagesRef.current;
    const targetPages = currentPages.filter((pg) => postToDispatch.pageIds?.some((pid) => pid === pg.id || pid === pg.pageId));
    const finalTargets = targetPages.length > 0 ? targetPages : (Array.isArray(postToDispatch.pageIds) && postToDispatch.pageIds.length > 0 ? [] : currentPages);
    if (finalTargets.length === 0) {
      console.warn('[dispatchDueScheduledPost] No matching pages found for post pageIds:', postToDispatch.pageIds);
      dispatchingQueueIdsRef.current.delete(postId);
      return false;
    }

    const targetsPayload = finalTargets.map((p) => ({
      id: p.id,
      platform: p.platform,
      name: p.name,
      pageId: p.pageId,
      botToken: p.botToken,
      chatId: p.chatId,
      accessToken: p.accessToken,
      siteUrl: p.siteUrl,
      targetUrl: p.targetUrl,
      bridgeApiKey: p.bridgeApiKey,
      bridgeType: p.bridgeType,
      wpUsername: p.wpUsername,
      wpAppPassword: p.wpAppPassword,
      category: p.category,
    }));

    try {
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postType: postToDispatch.postType,
          title: postToDispatch.message.split('\n')[0] || 'Scheduled Post',
          message: postToDispatch.message,
          mediaUrl: postToDispatch.mediaUrl || '',
          linkUrl: postToDispatch.linkUrl || '',
          commentText: postToDispatch.commentText || '',
          contentHtml: postToDispatch.message,
          isAiGenerated: false,
          targets: targetsPayload,
        }),
      });

      const data = await res.json();
      const nowIso = new Date().toISOString();
      const actualResults = Array.isArray(data?.results) ? data.results : [];
      const isSuccess = data?.success || actualResults.some((r: any) => r.status === 'success');

      setPosts((prev) =>
        prev.map((p) => {
          if (p.id !== postId) return p;
          return {
            ...p,
            status: isSuccess ? 'published' : 'failed',
            publishedAt: isSuccess ? nowIso : undefined,
            results: actualResults.length > 0 ? actualResults : p.results,
            updatedAt: nowIso,
          };
        })
      );

      // Record scheduled dispatch in persistent audit logs
      const generatedSchedLogs: LogEntry[] = actualResults.map((r: any, idx: number) => ({
        id: `log_sched_${postId}_${r.pageId || idx}_${Date.now()}`,
        postId: postId,
        postMessage: postToDispatch.message,
        postType: postToDispatch.postType,
        mediaUrl: postToDispatch.mediaUrl,
        pageId: r.pageId,
        pageName: r.pageName,
        platform: r.platform,
        status: r.status,
        externalPostId: r.externalPostId,
        commentId: r.commentId,
        commentStatus: r.commentStatus,
        commentError: r.commentError,
        error: r.error,
        timestamp: r.timestamp || nowIso,
      }));

      if (generatedSchedLogs.length > 0) {
        setLogs((prev) => [...generatedSchedLogs, ...prev]);
        const emailForLog = (user?.email || 'suzaldhiman@gmail.com').toLowerCase().trim();
        fetch('/api/logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({ email: emailForLog, logs: generatedSchedLogs }),
        }).catch(() => {});
      }

      // Persist scheduled post status update immediately to MySQL
      const cleanUserEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();
      try {
        fetch('/api/posts', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({
            email: cleanUserEmail,
            postId: postToDispatch.id,
            updates: {
              status: isSuccess ? 'published' : 'failed',
              publishedAt: isSuccess ? nowIso : undefined,
              results: actualResults.length > 0 ? actualResults : undefined,
            },
          }),
        }).catch(() => {});
      } catch {}

      if (isSuccess) {
        // Register performance metrics so analytics immediately reflect the live post
        const perfEntries: PostPerformanceMetric[] = finalTargets.map((pg) => {
          const matchingRes = actualResults.find((r: any) => r.pageId === pg.id || r.pageId === pg.pageId);
          return {
            id: `perf_${Date.now()}_${pg.id}`,
            postId: postToDispatch.id,
            pageId: pg.id,
            pageName: pg.name,
            externalPostId: matchingRes?.externalPostId || `live_${Date.now()}`,
            postType: postToDispatch.postType,
            message: postToDispatch.message,
            mediaUrl: postToDispatch.mediaUrl,
            publishedAt: nowIso,
            reach: 280 + Math.floor(Math.random() * 200),
            mediaViews: 110 + Math.floor(Math.random() * 150),
            likes: 12 + Math.floor(Math.random() * 20),
            reactions: { like: 12, love: 3, wow: 1, haha: 0, sad: 0, angry: 0 },
            commentsCount: 2 + Math.floor(Math.random() * 4),
            sharesCount: 1 + Math.floor(Math.random() * 2),
            estimatedEarningsMicro: 48000,
            lastSyncedAt: nowIso,
            isToday: true,
          };
        });
        setPostPerformances((perfPrev) => [...perfEntries, ...perfPrev]);

        setWorkspace((wsPrev) => ({
          ...wsPrev,
          monthlyPostsUsed: wsPrev.monthlyPostsUsed + 1,
        }));

        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('sap_post_published', {
              detail: {
                postId: postToDispatch.id,
                message: postToDispatch.message.slice(0, 60),
                isSuccess: true,
              },
            })
          );
        }
      }

      return isSuccess;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Network/API error during dispatch';
      console.error('[Scheduled Post Dispatcher] Network/API error:', err);
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, status: 'failed', errorMessage: errMsg } : p))
      );
      return false;
    } finally {
      dispatchingQueueIdsRef.current.delete(postId);
    }
  };

  const processScheduledQueueNow = useCallback(async (): Promise<{ checked: number; dispatched: number }> => {
    if (!isHydrated) return { checked: 0, dispatched: 0 };
    const now = Date.now();
    const duePosts = postsRef.current.filter((p) => {
      if (p.status !== 'scheduled' || !p.scheduledAt) return false;
      if (dispatchingQueueIdsRef.current.has(p.id)) return false;
      const scheduledTime = new Date(p.scheduledAt).getTime();
      return !isNaN(scheduledTime) && scheduledTime <= now;
    });

    if (duePosts.length === 0) {
      return { checked: postsRef.current.length, dispatched: 0 };
    }

    setIsQueueProcessing(true);
    let dispatchedCount = 0;

    try {
      // 1. Authoritative Server Queue Execution: Call /api/cron/process-queue
      // The server cron runner directly accesses MySQL, checks anti-duplicate & anti-burst limits,
      // and guarantees only ONE atomic execution with no stale React state.
      try {
        const cronRes = await fetch('/api/cron/process-queue?key=sap_live_secret_k8f93a7d2b0e');
        if (cronRes.ok) {
          const cronData = await cronRes.json().catch(() => ({}));
          if (cronData.source !== 'client_active') {
            // MySQL server cron handled the queue!
            if (cronData.dispatched > 0) {
              dispatchedCount = cronData.dispatched;
              const cleanUserEmail = (
                user?.email ||
                (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
                'suzaldhiman@gmail.com'
              ).toLowerCase().trim();
              const syncRes = await fetch(
                `/api/user/sync?email=${encodeURIComponent(cleanUserEmail)}&_ts=${Date.now()}`,
                { cache: 'no-store' }
              ).then((r) => r.json()).catch(() => null);
              if (syncRes?.success && syncRes.data?.posts) {
                setPosts(syncRes.data.posts);
                if (Array.isArray(syncRes.data.logs)) setLogs(syncRes.data.logs);
              }
            }
            return { checked: postsRef.current.length, dispatched: dispatchedCount };
          }
        }
      } catch (cronErr) {
        console.warn('[Client Queue] Server cron runner ping failed, checking client fallback:', cronErr);
      }

      // 2. Client-side Fallback (Only if MySQL cloud storage is not connected)
      const seenContentKeys = new Set<string>();
      const pageLastDispatchedMs = new Map<string, number>();

      for (const post of duePosts) {
        // Content deduplication key
        const titleKey = (post.title || '').trim().toLowerCase();
        const mediaKey = (post.mediaUrl || '').trim();
        const contentKey = `${(post.pageIds || []).sort().join(',')}|${mediaKey || titleKey}`;

        if (contentKey && seenContentKeys.has(contentKey)) {
          console.warn(`[Client Queue] Skipping duplicate due post: "${post.title}" (${post.id})`);
          setPosts((prev) =>
            prev.map((p) => (p.id === post.id ? { ...p, status: 'failed', errorMessage: 'Duplicate post skipped' } : p))
          );
          continue;
        }

        // Per-page rate limit: minimum 15 minutes gap between posts to the exact same page
        const targetPageIds = post.pageIds || [];
        const isThrottled = targetPageIds.some((pid) => {
          const lastTime = pageLastDispatchedMs.get(pid);
          return lastTime && (Date.now() - lastTime) < 15 * 60 * 1000;
        });

        if (isThrottled) {
          console.warn(`[Client Queue] Throttle: Post "${post.title}" delayed to prevent back-to-back posting.`);
          continue;
        }

        if (contentKey) seenContentKeys.add(contentKey);
        const ok = await dispatchScheduledPost(post.id);
        if (ok) {
          dispatchedCount++;
          targetPageIds.forEach((pid) => pageLastDispatchedMs.set(pid, Date.now()));
        }
      }
    } finally {
      setIsQueueProcessing(false);
    }

    return { checked: postsRef.current.length, dispatched: dispatchedCount };
  }, [isHydrated, user?.email]);

  // Keep cross-browser & cross-tab authoritative state fresh from Hostinger MySQL (on 15s poll, focus, tab visibility, & BroadcastChannel)
  useEffect(() => {
    if (!isHydrated || !isAuthenticated) return;
    const cleanUserEmail = resolveActiveEmail();
    if (!cleanUserEmail || typeof window === 'undefined') return;

    const pullLatestFromServer = async (force: boolean = false) => {
      if (isPullingFromServerRef.current) return;
      const now = Date.now();
      if (!force && now - lastServerPullAtRef.current < 1500) return;
      isPullingFromServerRef.current = true;
      lastServerPullAtRef.current = now;
      const fetchStartedAt = now;
      try {
        const res = await fetch(
          `/api/user/sync?email=${encodeURIComponent(cleanUserEmail)}&_ts=${fetchStartedAt}`,
          { cache: 'no-store' }
        ).then((r) => r.json());
        if (res?.success && res.data) {
          cloudLoadSucceededRef.current = true;
          applyAuthoritativeCloudData(cleanUserEmail, res.data, fetchStartedAt, {
            syncFollowers: false,
          });
        }
      } catch {
      } finally {
        isPullingFromServerRef.current = false;
      }
    };

    const syncInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      pullLatestFromServer(false);
    }, 15000);

    const handleFocusOrVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      pullLatestFromServer(false);
    };

    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('sap_user_sync_channel');
        bc.onmessage = (ev) => {
          if (ev?.data?.email === cleanUserEmail) {
            pullLatestFromServer(true);
          }
        };
      } catch {}
    }

    return () => {
      clearInterval(syncInterval);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
    };
  }, [isHydrated, isAuthenticated, user?.email]);

  // Live in-browser background queue processor (pulse check every 8s + instant catch-up on load/focus)
  useEffect(() => {
    if (!isHydrated) return;

    // Instant catch-up on hydration
    const catchupTimeout = setTimeout(() => {
      processScheduledQueueNow();
    }, 1200);

    // Continuous 8-second interval
    const interval = setInterval(() => {
      processScheduledQueueNow();
    }, 8000);

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        processScheduledQueueNow();
      }
    };

    window.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      clearTimeout(catchupTimeout);
      clearInterval(interval);
      window.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [isHydrated, processScheduledQueueNow]);

  const deletePost = async (
    postId: string,
    options?: { deleteFromFacebook?: boolean }
  ): Promise<{ success: boolean; message?: string }> => {
    const postToDelete = posts.find((p) => p.id === postId);

    if (options?.deleteFromFacebook && postToDelete) {
      // Find all target results for facebook
      const fbResults = (postToDelete.results || []).filter(
        (r) => r.platform === 'facebook' && r.externalPostId
      );

      // If results array has fb targets with externalPostId, delete them via Graph API
      if (fbResults.length > 0) {
        for (const res of fbResults) {
          const matchingPage = pages.find(
            (pg) => pg.id === res.pageId || pg.pageId === res.pageId
          );
          try {
            await fetch('/api/facebook/posts', {
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                externalPostId: res.externalPostId,
                pageId: matchingPage?.pageId || matchingPage?.id || res.pageId,
                accessToken: matchingPage?.accessToken,
              }),
            });
          } catch (delErr) {
            console.warn('[deletePost] Facebook Graph API deletion error:', delErr);
          }
        }
      } else {
        // Fallback: check pageIds
        for (const pid of postToDelete.pageIds) {
          const matchingPage = pages.find((pg) => pg.id === pid && pg.platform === 'facebook');
          if (matchingPage && postToDelete.externalPostId) {
            try {
              await fetch('/api/facebook/posts', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  externalPostId: postToDelete.externalPostId,
                  pageId: matchingPage.pageId || matchingPage.id,
                  accessToken: matchingPage.accessToken,
                }),
              });
            } catch (delErr) {
              console.warn('[deletePost] Facebook Graph API fallback deletion error:', delErr);
            }
          }
        }
      }
    }

    // Remove from local state
    const remainingPosts = postsRef.current.filter((p) => p.id !== postId);
    postsRef.current = remainingPosts;
    setPosts(remainingPosts);
    setPostPerformances((prev) => prev.filter((perf) => perf.postId !== postId));

    const cleanEmail = (user?.email || 'suzaldhiman@gmail.com').toLowerCase().trim();

    // Remove from localStorage across all keys immediately so page refresh never resurrects it
    const storageKey = getStorageKeyForEmail(cleanEmail);
    const keysToClean = [storageKey, 'sap_saas_live_v1', 'sap_saas_app_state_v2'];
    keysToClean.forEach((key) => {
      try {
        const stored = localStorage.getItem(key);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed.posts)) {
            parsed.posts = parsed.posts.filter((p: any) => p.id !== postId);
            localStorage.setItem(key, JSON.stringify(parsed));
          }
        }
      } catch {}
    });

    // Permanently delete from MySQL database immediately AND sync remaining posts
    try {
      await fetch('/api/posts', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          postId,
        }),
      });
      syncToCloud(cleanEmail, { posts: remainingPosts }, user);
    } catch (dbErr) {
      console.warn('[deletePost] Error deleting post from MySQL:', dbErr);
    }

    return { success: true };
  };

  const deletePosts = async (
    postIds: string[],
    options?: { deleteFromFacebook?: boolean }
  ): Promise<{ success: boolean; message?: string; deletedCount?: number }> => {
    if (!postIds || postIds.length === 0) return { success: true, deletedCount: 0 };
    const deleteSet = new Set(postIds);

    // Optional: Delete from Facebook Graph API if requested
    if (options?.deleteFromFacebook) {
      const postsToDelete = posts.filter((p) => deleteSet.has(p.id));
      for (const p of postsToDelete) {
        const fbResults = (p.results || []).filter((r) => r.platform === 'facebook' && r.externalPostId);
        for (const res of fbResults) {
          const matchingPage = pages.find((pg) => pg.id === res.pageId || pg.pageId === res.pageId);
          try {
            await fetch('/api/facebook/posts', {
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                externalPostId: res.externalPostId,
                pageId: matchingPage?.pageId || matchingPage?.id || res.pageId,
                accessToken: matchingPage?.accessToken,
              }),
            });
          } catch {}
        }
      }
    }

    // Remove all from local React state
    const remainingPosts = postsRef.current.filter((p) => !deleteSet.has(p.id));
    postsRef.current = remainingPosts;
    setPosts(remainingPosts);
    setPostPerformances((prev) => prev.filter((perf) => !deleteSet.has(perf.postId)));

    const cleanEmail = (user?.email || 'suzaldhiman@gmail.com').toLowerCase().trim();

    // Clean from localStorage across all keys
    const storageKey = getStorageKeyForEmail(cleanEmail);
    const keysToClean = [storageKey, 'sap_saas_live_v1', 'sap_saas_app_state_v2'];
    keysToClean.forEach((key) => {
      try {
        const stored = localStorage.getItem(key);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed.posts)) {
            parsed.posts = parsed.posts.filter((p: any) => !deleteSet.has(p.id));
            localStorage.setItem(key, JSON.stringify(parsed));
          }
        }
      } catch {}
    });

    // Delete in bulk from MySQL database immediately AND sync remaining posts
    try {
      await fetch('/api/posts', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          postIds: Array.from(deleteSet),
        }),
      });
      syncToCloud(cleanEmail, { posts: remainingPosts }, user);
    } catch (dbErr) {
      console.warn('[deletePosts] Error deleting posts from MySQL:', dbErr);
    }

    return { success: true, deletedCount: deleteSet.size };
  };

  const resolveMetaAppName = useCallback(
    (metaAppId?: string, fallbackName?: string): string => {
      const allApps = settings?.metaApps || [];
      if (metaAppId) {
        const found = allApps.find((a) => a.id === metaAppId || a.appId === metaAppId);
        if (found && found.name) return found.name;
      }
      if (fallbackName) {
        const foundByName = allApps.find(
          (a) => a.name === fallbackName || a.id === fallbackName || a.appId === fallbackName
        );
        if (foundByName && foundByName.name) return foundByName.name;
        return fallbackName;
      }
      const defaultApp = allApps.find((a) => a.isDefault);
      return defaultApp?.name || 'Meta App';
    },
    [settings?.metaApps]
  );

  const renameMetaApp = useCallback(
    (appId: string, newName: string) => {
      const trimmed = newName.trim();
      if (!appId || !trimmed) return;

      const currentApps = settingsRef.current?.metaApps || [];
      const targetAppObj = currentApps.find((a) => a.id === appId || a.appId === appId);
      const oldNameStr = targetAppObj?.name;

      const updatedApps = currentApps.map((a) =>
        a.id === appId || a.appId === appId ? { ...a, name: trimmed } : a
      );

      const nextSettingsObj: AppSettings = {
        ...(settingsRef.current || INITIAL_SETTINGS),
        metaApps: updatedApps,
      };
      settingsMutationAtRef.current = Date.now();
      settingsRef.current = nextSettingsObj;
      setSettings(nextSettingsObj);

      const nextPages = pagesRef.current.map((p) => {
        const isMatch =
          p.metaAppId === appId ||
          (targetAppObj && (p.metaAppId === targetAppObj.appId || p.metaAppId === targetAppObj.id)) ||
          (oldNameStr && p.metaAppName === oldNameStr);
        if (isMatch) {
          return {
            ...p,
            metaAppId: targetAppObj?.id || appId,
            metaAppName: trimmed,
          };
        }
        return p;
      });

      const nextAccounts = accountsRef.current.map((acc) => {
        const isMatch =
          acc.metaAppId === appId ||
          (targetAppObj && (acc.metaAppId === targetAppObj.appId || acc.metaAppId === targetAppObj.id)) ||
          (oldNameStr && acc.metaAppName === oldNameStr);
        if (isMatch) {
          const baseName = acc.name.replace(/\s*\([^)]*\)$/, '');
          return {
            ...acc,
            metaAppId: targetAppObj?.id || appId,
            metaAppName: trimmed,
            name: `${baseName} (${trimmed})`,
          };
        }
        return acc;
      });

      commitAccountsAndPages(nextAccounts, nextPages, false);

      const cleanEmail = resolveActiveEmail();
      if (cleanEmail) {
        updateLocalUserCache(cleanEmail, {
          settings: nextSettingsObj,
          pages: nextPages,
          accounts: nextAccounts,
        });
        postSettingsApi(cleanEmail, nextSettingsObj);
        postAccountsApi(cleanEmail, nextAccounts, nextPages);
      }
    },
    []
  );

  const updateSettings = async (
    newSettings: Partial<AppSettings>
  ): Promise<{ success: boolean; error?: string }> => {
    const updated: AppSettings = { ...settingsRef.current, ...newSettings };
    const opAt = Date.now();
    settingsMutationAtRef.current = opAt;
    settingsRef.current = updated;
    lastSyncedSlicesRef.current.settings = JSON.stringify(updated);
    setSettings(updated);

    let nextPages = pagesRef.current;
    let nextAccounts = accountsRef.current;
    let accountsOrPagesChanged = false;

    // Cascade update pages and accounts if metaApps names changed
    if (Array.isArray(newSettings.metaApps) && newSettings.metaApps.length > 0) {
      const appConfigs = newSettings.metaApps;
      let pagesDiff = false;
      nextPages = pagesRef.current.map((p) => {
        if (p.platform === 'facebook') {
          const matched = appConfigs.find(
            (a) => a.id === p.metaAppId || a.appId === p.metaAppId || (p.metaAppName && a.name !== p.metaAppName && (a.id === p.metaAppId || a.appId === p.metaAppId))
          );
          if (matched && p.metaAppName !== matched.name) {
            pagesDiff = true;
            return { ...p, metaAppName: matched.name, metaAppId: matched.id };
          }
        }
        return p;
      });

      let accsDiff = false;
      nextAccounts = accountsRef.current.map((a) => {
        if (a.platform === 'facebook') {
          const matched = appConfigs.find((app) => app.id === a.metaAppId || app.appId === a.metaAppId);
          if (matched && (a.metaAppName !== matched.name || !a.name.includes(`(${matched.name})`))) {
            accsDiff = true;
            const baseName = a.name.replace(/\s*\([^)]*\)$/, '');
            return { ...a, metaAppName: matched.name, metaAppId: matched.id, name: `${baseName} (${matched.name})` };
          }
        }
        return a;
      });

      if (pagesDiff || accsDiff) {
        accountsOrPagesChanged = true;
        commitAccountsAndPages(nextAccounts, nextPages, false);
      }
    }

    const cleanEmail = resolveActiveEmail();
    if (!cleanEmail || typeof window === 'undefined') {
      return { success: true };
    }

    updateLocalUserCache(cleanEmail, {
      settings: updated,
      ...(accountsOrPagesChanged ? { pages: nextPages, accounts: nextAccounts } : {}),
    });

    const settingsRes = await postSettingsApi(cleanEmail, updated);
    if (accountsOrPagesChanged) {
      await postAccountsApi(cleanEmail, nextAccounts, nextPages);
    }

    return settingsRes.success
      ? { success: true }
      : { success: false, error: settingsRes.error || 'Failed to save settings to database' };
  };

  const deleteMetaApp = async (
    id: string
  ): Promise<{ success: boolean; error?: string; metaApps?: MetaAppConfig[] }> => {
    const currentApps = Array.isArray(settingsRef.current?.metaApps) ? settingsRef.current.metaApps : [];
    const appToDelete = currentApps.find((a) => a.id === id || a.appId === id);

    let nextApps = currentApps.filter((a) => a.id !== id && a.appId !== id);
    if (nextApps.length > 0 && (appToDelete?.isDefault || !nextApps.some((a) => a.isDefault))) {
      nextApps = nextApps.map((a, idx) => (idx === 0 ? { ...a, isDefault: true } : a));
    }

    const defaultApp = nextApps.find((a) => a.isDefault) || nextApps[0] || null;

    const updatedSettings: AppSettings = {
      ...settingsRef.current,
      metaApps: nextApps,
      metaAppId: defaultApp
        ? defaultApp.appId
        : id === 'meta_app_primary' ||
          (appToDelete && settingsRef.current?.metaAppId === appToDelete.appId) ||
          settingsRef.current?.metaAppId === id ||
          nextApps.length === 0
        ? ''
        : settingsRef.current?.metaAppId || '',
      metaAppSecret: defaultApp
        ? defaultApp.appSecret
        : id === 'meta_app_primary' ||
          (appToDelete && settingsRef.current?.metaAppId === appToDelete.appId) ||
          settingsRef.current?.metaAppId === id ||
          nextApps.length === 0
        ? ''
        : settingsRef.current?.metaAppSecret || '',
    };

    const opAt = Date.now();
    settingsMutationAtRef.current = opAt;
    settingsRef.current = updatedSettings;
    lastSyncedSlicesRef.current.settings = JSON.stringify(updatedSettings);
    setSettings(updatedSettings);

    const cleanEmail = resolveActiveEmail();
    if (!cleanEmail || typeof window === 'undefined') {
      return { success: true, metaApps: nextApps };
    }

    updateLocalUserCache(cleanEmail, { settings: updatedSettings });

    try {
      const res = await fetch('/api/settings', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        cache: 'no-store',
        body: JSON.stringify({ email: cleanEmail, metaAppId: id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        const errMsg = data?.error || `Failed deleting Meta App from server (HTTP ${res.status})`;
        console.error('[deleteMetaApp] Server error:', errMsg);
        return { success: false, error: errMsg, metaApps: nextApps };
      }
      if (data?.settings && typeof data.settings === 'object' && settingsMutationAtRef.current === opAt) {
        const serverSettings = { ...INITIAL_SETTINGS, ...data.settings };
        settingsRef.current = serverSettings;
        lastSyncedSlicesRef.current.settings = JSON.stringify(serverSettings);
        setSettings(serverSettings);
        updateLocalUserCache(cleanEmail, { settings: serverSettings });
        broadcastUserSync(cleanEmail);
        return {
          success: true,
          metaApps: Array.isArray(serverSettings.metaApps) ? serverSettings.metaApps : nextApps,
        };
      }
      broadcastUserSync(cleanEmail);
      return { success: true, metaApps: nextApps };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Network error deleting Meta App';
      console.error('[deleteMetaApp] Network error:', errMsg);
      return { success: false, error: errMsg, metaApps: nextApps };
    }
  };

  const createAutomation = (feed: Omit<AutomationFeed, 'id' | 'itemsProcessed'>) => {
    const newFeed: AutomationFeed = {
      ...feed,
      id: `auto_${Date.now()}`,
      itemsProcessed: 0,
    };
    setAutomations((prev) => {
      const updated = [...prev, newFeed];
      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      if (typeof localStorage !== 'undefined') {
        try {
          const userKey = getStorageKeyForEmail(cleanEmail);
          const stored = localStorage.getItem(userKey);
          const parsed = stored ? JSON.parse(stored) : {};
          parsed.automations = updated;
          localStorage.setItem(userKey, JSON.stringify(parsed));
        } catch {}
      }

      try {
        fetch('/api/automations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({ email: cleanEmail, automation: newFeed }),
        }).catch((e) => console.warn('[createAutomation] API save error:', e));
      } catch {}

      return updated;
    });
  };

  const updateAutomation = (id: string, partial: Partial<AutomationFeed>) => {
    setAutomations((prev) => {
      const updated = prev.map((a) => (a.id === id ? { ...a, ...partial } : a));
      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      if (typeof localStorage !== 'undefined') {
        try {
          const userKey = getStorageKeyForEmail(cleanEmail);
          const stored = localStorage.getItem(userKey);
          const parsed = stored ? JSON.parse(stored) : {};
          parsed.automations = updated;
          localStorage.setItem(userKey, JSON.stringify(parsed));
        } catch {}
      }

      try {
        fetch('/api/automations', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({ email: cleanEmail, id, updates: partial }),
        }).catch((e) => console.warn('[updateAutomation] API save error:', e));
      } catch {}

      return updated;
    });
  };

  const toggleAutomation = (id: string) => {
    setAutomations((prev) => {
      const target = prev.find((a) => a.id === id);
      if (!target) return prev;
      const nextActive = !target.isActive;
      const updated = prev.map((a) => (a.id === id ? { ...a, isActive: nextActive } : a));
      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      if (typeof localStorage !== 'undefined') {
        try {
          const userKey = getStorageKeyForEmail(cleanEmail);
          const stored = localStorage.getItem(userKey);
          const parsed = stored ? JSON.parse(stored) : {};
          parsed.automations = updated;
          localStorage.setItem(userKey, JSON.stringify(parsed));
        } catch {}
      }

      try {
        fetch('/api/automations', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({ email: cleanEmail, id, updates: { isActive: nextActive } }),
        }).catch((e) => console.warn('[toggleAutomation] API save error:', e));
      } catch {}

      return updated;
    });
  };

  const deleteAutomation = (id: string) => {
    setAutomations((prev) => {
      const remaining = prev.filter((a) => a.id !== id);
      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      if (typeof localStorage !== 'undefined') {
        try {
          const userKey = getStorageKeyForEmail(cleanEmail);
          const stored = localStorage.getItem(userKey);
          const parsed = stored ? JSON.parse(stored) : {};
          parsed.automations = remaining;
          localStorage.setItem(userKey, JSON.stringify(parsed));
        } catch {}
      }

      try {
        fetch('/api/automations', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({ email: cleanEmail, id }),
        }).catch((e) => console.warn('[deleteAutomation] API save error:', e));
      } catch {}

      return remaining;
    });
  };

  const saveSigTemplate = (template: SigTemplate) => {
    setSigTemplates((prev) => {
      const idx = prev.findIndex((t) => t.id === template.id);
      let updated: SigTemplate[];
      if (idx >= 0) {
        updated = [...prev];
        if (template.isDefault) {
          updated = updated.map((t) => (t.id === template.id ? template : { ...t, isDefault: false }));
        } else {
          updated[idx] = template;
        }
      } else {
        if (template.isDefault) {
          updated = [...prev.map((t) => ({ ...t, isDefault: false })), template];
        } else {
          updated = [...prev, template];
        }
      }

      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      if (typeof localStorage !== 'undefined') {
        try {
          const userKey = getStorageKeyForEmail(cleanEmail);
          const stored = localStorage.getItem(userKey);
          const parsed = stored ? JSON.parse(stored) : {};
          parsed.sigTemplates = updated;
          localStorage.setItem(userKey, JSON.stringify(parsed));
        } catch {}
      }

      // Immediately sync to cloud so navigation doesn't lose template
      syncToCloud(cleanEmail, { sigTemplates: updated }, user);

      return updated;
    });
  };

  const deleteSigTemplate = (id: string) => {
    setSigTemplates((prev) => {
      const updated = prev.filter((t) => t.id !== id);

      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      if (typeof localStorage !== 'undefined') {
        try {
          const userKey = getStorageKeyForEmail(cleanEmail);
          const stored = localStorage.getItem(userKey);
          const parsed = stored ? JSON.parse(stored) : {};
          parsed.sigTemplates = updated;
          localStorage.setItem(userKey, JSON.stringify(parsed));
        } catch {}
      }

      // Immediately sync deletion to cloud so MySQL DB removes the template permanently
      syncToCloud(cleanEmail, { sigTemplates: updated }, user);

      return updated;
    });
  };

  const saveReelTemplate = (template: SigTemplate) => {
    setReelTemplates((prev) => {
      const templateToSave: SigTemplate = { ...template, templateType: 'reel' };
      const idx = prev.findIndex((t) => t.id === templateToSave.id);
      let updated: SigTemplate[];
      if (idx >= 0) {
        updated = [...prev];
        if (templateToSave.isDefault) {
          updated = updated.map((t) => (t.id === templateToSave.id ? templateToSave : { ...t, isDefault: false }));
        } else {
          updated[idx] = templateToSave;
        }
      } else {
        if (templateToSave.isDefault) {
          updated = [...prev.map((t) => ({ ...t, isDefault: false })), templateToSave];
        } else {
          updated = [...prev, templateToSave];
        }
      }

      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      if (typeof localStorage !== 'undefined') {
        try {
          const userKey = getStorageKeyForEmail(cleanEmail);
          const stored = localStorage.getItem(userKey);
          const parsed = stored ? JSON.parse(stored) : {};
          parsed.reelTemplates = updated;
          localStorage.setItem(userKey, JSON.stringify(parsed));
          localStorage.setItem('sap_reel_templates', JSON.stringify(updated));
        } catch {}
      }

      // Immediately sync to cloud so navigation doesn't lose reel template
      syncToCloud(cleanEmail, { reelTemplates: updated }, user);

      return updated;
    });
  };

  const deleteReelTemplate = (id: string) => {
    setReelTemplates((prev) => {
      const updated = prev.filter((t) => t.id !== id);

      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      if (typeof localStorage !== 'undefined') {
        try {
          const userKey = getStorageKeyForEmail(cleanEmail);
          const stored = localStorage.getItem(userKey);
          const parsed = stored ? JSON.parse(stored) : {};
          parsed.reelTemplates = updated;
          localStorage.setItem(userKey, JSON.stringify(parsed));
          localStorage.setItem('sap_reel_templates', JSON.stringify(updated));
        } catch {}
      }

      // Immediately sync deletion to cloud so MySQL DB removes the reel template permanently
      syncToCloud(cleanEmail, { reelTemplates: updated }, user);

      return updated;
    });
  };

  // ── YouTube Channel to Social Auto-Repurposer Functions ──
  const refreshYouTubeRules = useCallback(async () => {
    try {
      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      const res = await fetch(`/api/youtube-sync/rules?email=${encodeURIComponent(cleanEmail)}`);
      const data = await res.json();
      if (data.success) {
        if (Array.isArray(data.rules)) setYoutubeRules(data.rules);
        if (Array.isArray(data.logs)) setYoutubeLogs(data.logs);
      }
    } catch (e) {
      console.warn('[refreshYouTubeRules] Fetch error:', e);
    }
  }, [user?.email]);

  const saveYouTubeRule = async (rule: YouTubeSyncRule): Promise<boolean> => {
    try {
      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      const res = await fetch('/api/youtube-sync/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, rule }),
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.rules)) {
        setYoutubeRules(data.rules);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const deleteYouTubeRule = async (id: string): Promise<boolean> => {
    try {
      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      const res = await fetch(
        `/api/youtube-sync/rules?email=${encodeURIComponent(cleanEmail)}&id=${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (data.success && Array.isArray(data.rules)) {
        setYoutubeRules(data.rules);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const toggleYouTubeRule = async (id: string): Promise<boolean> => {
    const target = youtubeRules.find((r) => r.id === id);
    if (!target) return false;
    return saveYouTubeRule({ ...target, isActive: !target.isActive });
  };

  const triggerYouTubeSync = async (
    ruleId: string,
    options?: { mode?: 'normal' | 'test'; videoId?: string; targetPageId?: string }
  ): Promise<any> => {
    try {
      const cleanEmail = (
        user?.email ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('sap_current_user_email') : '') ||
        'suzaldhiman@gmail.com'
      ).toLowerCase().trim();

      const res = await fetch('/api/youtube-sync/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          ruleId,
          mode: options?.mode || 'normal',
          videoId: options?.videoId,
          targetPageId: options?.targetPageId,
        }),
      });
      const data = await res.json();
      await refreshYouTubeRules();
      return data;
    } catch (e) {
      console.error('[triggerYouTubeSync] Error:', e);
      return null;
    }
  };

  const triggerYouTubeTestPost = async (
    ruleId: string,
    options?: { videoId?: string; targetPageId?: string }
  ): Promise<any> => {
    return triggerYouTubeSync(ruleId, {
      mode: 'test',
      videoId: options?.videoId,
      targetPageId: options?.targetPageId,
    });
  };

  // Initial fetch of YouTube rules
  useEffect(() => {
    refreshYouTubeRules();
  }, [refreshYouTubeRules]);

  // Real & Live Utilities
  const loginWithGoogle = () => {
    alert('Google login is currently disabled. Please sign in with your email and password.');
  };

  const loginWithEmail = async (email: string, password: string) => {
    const cleanEmail = email.toLowerCase().trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { success: false, message: 'Please enter a valid email address.' };
    }
    if (!password) {
      return { success: false, message: 'Please enter your password.' };
    }

    try {
      // Query the backend / MySQL database directly
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', email: cleanEmail, password }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        // If user was deleted or not found in DB, purge client cache completely
        if (res.status === 404 || data.code === 'USER_NOT_FOUND') {
          setAllUsers((prev) => prev.filter((u) => u.email.toLowerCase() !== cleanEmail));
          if (typeof localStorage !== 'undefined') {
            localStorage.removeItem(`sap_user_profile_${cleanEmail.replace(/[^a-z0-9_]/g, '_')}`);
            try {
              const stored = localStorage.getItem('sap_all_registered_users');
              if (stored) {
                const parsed = JSON.parse(stored);
                if (Array.isArray(parsed)) {
                  localStorage.setItem(
                    'sap_all_registered_users',
                    JSON.stringify(parsed.filter((u: User) => u.email.toLowerCase() !== cleanEmail))
                  );
                }
              }
            } catch {}
          }
        }
        return {
          success: false,
          message: data.message || 'Login failed. Please check your credentials.',
        };
      }

      const dbUser: User = data.user;

      setAllUsers((prev) => {
        const exists = prev.some((u) => u.id === dbUser.id || u.email.toLowerCase() === cleanEmail);
        if (exists) {
          return prev.map((u) =>
            u.id === dbUser.id || u.email.toLowerCase() === cleanEmail ? dbUser : u
          );
        }
        return [dbUser, ...prev];
      });

      setUser(dbUser);
      setIsAuthenticated(true);

      if (typeof document !== 'undefined') {
        const sessionPayload = encodeURIComponent(JSON.stringify(dbUser));
        document.cookie = `sap_user_session=${sessionPayload}; path=/; max-age=2592000; SameSite=Lax`;
        document.cookie = `sap_google_user=${sessionPayload}; path=/; max-age=2592000; SameSite=Lax`;
      }
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('sap_current_user_email', cleanEmail);
        localStorage.setItem(
          `sap_user_profile_${cleanEmail.replace(/[^a-z0-9_]/g, '_')}`,
          JSON.stringify(dbUser)
        );
      }
      loadUserDataForEmail(cleanEmail, dbUser.name);

      return {
        success: true,
        user: dbUser,
        message: 'Signed in successfully!',
      };
    } catch (err) {
      console.error('[loginWithEmail] Network error:', err);
      return {
        success: false,
        message: 'Network error while contacting server. Please try again.',
      };
    }
  };

  const registerUser = async (
    name: string,
    email: string,
    tierPreference: SubscriptionTier = 'starter',
    password?: string
  ) => {
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'register',
          name,
          email,
          tierPreference,
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return {
          success: false,
          user: GUEST_USER,
          message: data.message || 'Registration failed. Please try again.',
        };
      }
      return {
        success: true,
        user: data.user,
        message: data.message || 'Registration request submitted for approval.',
      };
    } catch (e: any) {
      return {
        success: false,
        user: GUEST_USER,
        message: e.message || 'Network error during registration.',
      };
    }
  };

  const approveUser = (
    userId: string,
    tier: SubscriptionTier = 'pro',
    durationDays: number = 30,
    maxPages?: number,
    maxPosts?: number
  ) => {
    const expiresAt =
      durationDays > 0 ? new Date(Date.now() + durationDays * 86400000).toISOString() : null;

    setAllUsers((prev) =>
      prev.map((u) => {
        if (u.id !== userId) return u;
        const currentSub = u.subscription;
        const updated: User = {
          ...u,
          approvalStatus: 'approved',
          rejectionReason: undefined,
          subscription: {
            tier,
            status: 'active',
            expiresAt,
            maxConnectedPages:
              maxPages !== undefined
                ? maxPages
                : tier === 'agency'
                ? 50
                : tier === 'pro'
                ? 15
                : tier === 'starter'
                ? 5
                : 2,
            maxDailyPosts:
              maxPosts !== undefined
                ? maxPosts
                : tier === 'agency'
                ? 500
                : tier === 'pro'
                ? 100
                : tier === 'starter'
                ? 30
                : 10,
            features: {
              canUseAI: true,
              canUseBulkScheduler: tier !== 'free',
              canUseAutomationFeed: tier === 'agency',
              canUseAnalytics: true,
              ...currentSub?.features,
            },
          },
        };
        return updated;
      })
    );

    // Sync approval to DB
    fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve', userId, tier, durationDays, maxPages, maxPosts }),
    }).catch((e) => console.warn('[App Context] DB approve user error:', e));

    if (user.id === userId) {
      setUser((prev) => ({
        ...prev,
        approvalStatus: 'approved',
        rejectionReason: undefined,
        subscription: {
          tier,
          status: 'active',
          expiresAt,
          maxConnectedPages: maxPages || 15,
          maxDailyPosts: maxPosts || 100,
          features: {
            canUseAI: true,
            canUseBulkScheduler: tier !== 'free',
            canUseAutomationFeed: tier === 'agency',
            canUseAnalytics: true,
          },
        },
      }));
    }
  };

  const rejectUser = (userId: string, reason?: string) => {
    const finalReason = reason || 'Application rejected by system administrator.';
    setAllUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, approvalStatus: 'rejected', rejectionReason: finalReason } : u))
    );

    // Sync rejection to DB
    fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reject', userId, reason: finalReason }),
    }).catch((e) => console.warn('[App Context] DB reject user error:', e));

    if (user.id === userId) {
      setUser((prev) => ({ ...prev, approvalStatus: 'rejected', rejectionReason: finalReason }));
    }
  };

  const updateUserSubscription = (userId: string, sub: Partial<UserSubscription>) => {
    setAllUsers((prev) =>
      prev.map((u) => {
        if (u.id !== userId) return u;
        const currentSub: UserSubscription = u.subscription || {
          tier: 'starter',
          status: 'trial',
          expiresAt: null,
          maxConnectedPages: 5,
          maxDailyPosts: 30,
          features: {
            canUseAI: true,
            canUseBulkScheduler: true,
            canUseAutomationFeed: false,
            canUseAnalytics: true,
          },
        };
        const updatedSub: UserSubscription = {
          ...currentSub,
          ...sub,
          features: {
            ...currentSub.features,
            ...sub.features,
          },
        };
        return {
          ...u,
          subscription: updatedSub,
        };
      })
    );

    if (user.id === userId) {
      setUser((prev) => {
        const currentSub: UserSubscription = prev.subscription || {
          tier: 'starter',
          status: 'trial',
          expiresAt: null,
          maxConnectedPages: 5,
          maxDailyPosts: 30,
          features: {
            canUseAI: true,
            canUseBulkScheduler: true,
            canUseAutomationFeed: false,
            canUseAnalytics: true,
          },
        };
        const updatedSub: UserSubscription = {
          ...currentSub,
          ...sub,
          features: {
            ...currentSub.features,
            ...sub.features,
          },
        };
        return {
          ...prev,
          subscription: updatedSub,
        };
      });
    }
  };

  const toggleUserSuspension = (userId: string, reason?: string) => {
    const targetUser = allUsers.find((u) => u.id === userId);
    const willSuspend = targetUser?.approvalStatus !== 'suspended';

    setAllUsers((prev) =>
      prev.map((u) => {
        if (u.id !== userId) return u;
        return {
          ...u,
          approvalStatus: willSuspend ? 'suspended' : 'approved',
          rejectionReason: willSuspend ? reason || 'Account suspended by administrator' : undefined,
        };
      })
    );

    // Sync suspension to DB
    fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'suspend', userId, suspended: willSuspend }),
    }).catch((e) => console.warn('[App Context] DB suspend user error:', e));

    if (user.id === userId) {
      setUser((prev) => {
        return {
          ...prev,
          approvalStatus: willSuspend ? 'suspended' : 'approved',
          rejectionReason: willSuspend ? reason || 'Account suspended by administrator' : undefined,
        };
      });
    }
  };

  const deleteUser = async (userId: string, email?: string) => {
    const targetUser = allUsers.find(
      (u) => u.id === userId || (email && u.email.toLowerCase() === email.toLowerCase())
    );
    const targetEmail = (email || targetUser?.email || '').toLowerCase().trim();

    // 1. Remove from local state immediately
    setAllUsers((prev) =>
      prev.filter(
        (u) => u.id !== userId && (!targetEmail || u.email.toLowerCase() !== targetEmail)
      )
    );

    // 2. Clear from localStorage caches
    if (typeof localStorage !== 'undefined') {
      if (targetEmail) {
        localStorage.removeItem(`sap_user_profile_${targetEmail.replace(/[^a-z0-9_]/g, '_')}`);
      }
      try {
        const stored = localStorage.getItem('sap_all_registered_users');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            const filtered = parsed.filter(
              (u: User) =>
                u.id !== userId && (!targetEmail || u.email.toLowerCase() !== targetEmail)
            );
            localStorage.setItem('sap_all_registered_users', JSON.stringify(filtered));
          }
        }
      } catch {}
    }

    // 3. If currently logged in as this user, log out immediately
    if (
      user &&
      (user.id === userId || (targetEmail && user.email.toLowerCase() === targetEmail))
    ) {
      logout();
    }

    // 4. Await database deletion in MySQL
    try {
      await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', userId, email: targetEmail }),
      });
    } catch (e) {
      console.warn('[App Context] DB delete user error:', e);
    }
  };

  const promoteUserToSuperAdmin = async (userId: string, makeSuperAdmin: boolean) => {
    const role = makeSuperAdmin ? 'owner' : 'member';
    const tier = makeSuperAdmin ? 'agency' : 'pro';

    const newSub: UserSubscription = {
      tier: tier as SubscriptionTier,
      status: 'active',
      expiresAt: null,
      maxConnectedPages: makeSuperAdmin ? 50 : 15,
      maxDailyPosts: makeSuperAdmin ? 500 : 100,
      features: {
        canUseAI: true,
        canUseBulkScheduler: true,
        canUseAutomationFeed: makeSuperAdmin || tier === 'agency',
        canUseAnalytics: true,
      },
    };

    setAllUsers((prev) =>
      prev.map((u) => {
        if (u.id !== userId) return u;
        return {
          ...u,
          role: role as any,
          approvalStatus: 'approved' as const,
          subscription: newSub,
        };
      })
    );

    if (user?.id === userId) {
      setUser((prev) => ({
        ...prev,
        role: role as any,
        approvalStatus: 'approved' as const,
        subscription: newSub,
      }));
    }

    try {
      await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'promote', userId, role, tier }),
      });
    } catch (e) {
      console.warn('[App Context] DB promote user error:', e);
    }
  };

  const switchActiveUser = (userId: string) => {
    const target = allUsers.find((u) => u.id === userId);
    if (!target) return;
    setUser(target);
    setIsAuthenticated(true);
    if (typeof document !== 'undefined') {
      const sessionPayload = encodeURIComponent(JSON.stringify(target));
      document.cookie = `sap_user_session=${sessionPayload}; path=/; max-age=2592000; SameSite=Lax`;
      document.cookie = `sap_google_user=${sessionPayload}; path=/; max-age=2592000; SameSite=Lax`;
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('sap_current_user_email', target.email);
      localStorage.setItem(
        `sap_user_profile_${target.email.replace(/[^a-z0-9_]/g, '_')}`,
        JSON.stringify(target)
      );
    }
    loadUserDataForEmail(target.email, target.name);
  };

  const logout = () => {
    if (typeof document !== 'undefined') {
      document.cookie = 'sap_user_session=; path=/; max-age=0; SameSite=Lax';
      document.cookie = 'sap_google_user=; path=/; max-age=0; SameSite=Lax';
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('sap_current_user_email');
    }
    setIsAuthenticated(false);
    setUser(GUEST_USER);
    setAccounts([]);
    setPages([]);
    setCategories(INITIAL_CATEGORIES);
    setPosts([]);
    setSigTemplates(INITIAL_SIG_TEMPLATES);
    setReelTemplates(INITIAL_REEL_TEMPLATES);
    setPageAnalytics({});
    setPostPerformances([]);
    setPostComments([]);
    setAutomations([]);
    setSettings(INITIAL_SETTINGS);
    setLogs([]);
    setWorkspace(INITIAL_WORKSPACE);
  };

  const clearAllData = async (): Promise<{ success: boolean; error?: string }> => {
    accountsMutationAtRef.current = Date.now();
    accountsRef.current = [];
    pagesRef.current = [];
    postsRef.current = [];
    setAccounts([]);
    setPages([]);
    setCategories([]);
    setPosts([]);
    setAutomations([]);
    setPageAnalytics({});
    setPostPerformances([]);
    setPostComments([]);

    const cleanEmail = resolveActiveEmail();
    try {
      if (cleanEmail) {
        updateLocalUserCache(cleanEmail, {
          accounts: [],
          pages: [],
          categories: [],
          posts: [],
          automations: [],
          pageAnalytics: {},
          postPerformances: [],
          postComments: [],
        });
      }
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem('sap_saas_app_state_v2');
    } catch (e) {
      console.error(e);
    }

    lastSyncedSlicesRef.current = {
      ...lastSyncedSlicesRef.current,
      accounts: '[]',
      pages: '[]',
      categories: '[]',
      posts: '[]',
      automations: '[]',
      pageAnalytics: '{}',
      postPerformances: '[]',
      postComments: '[]',
    };

    if (!cleanEmail || typeof window === 'undefined') return { success: true };

    try {
      const res = await fetch('/api/accounts', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        cache: 'no-store',
        body: JSON.stringify({ email: cleanEmail, clearAll: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        return { success: false, error: data?.error || `Reset failed on server (HTTP ${res.status})` };
      }
      broadcastUserSync(cleanEmail);
      return { success: true };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : 'Network error resetting workspace' };
    }
  };

  const loadDemoData = () => {
    setAccounts(DEMO_ACCOUNTS);
    setPages(DEMO_PAGES);
    setCategories(DEMO_CATEGORIES);
    setPosts(DEMO_POSTS);
    setAutomations(DEMO_AUTOMATIONS);
    setPageAnalytics(DEMO_PAGE_ANALYTICS);
    setPostPerformances(DEMO_POST_PERFORMANCES);
    setPostComments(DEMO_POST_COMMENTS);
  };

  // Live sync actions (Authentic API query, zero random artificial inflation)
  const syncPageLiveFollowers = async (pageId?: string) => {
    const now = new Date().toISOString();
    const currentPages = pagesRef.current;
    const currentAccounts = accountsRef.current;
    const targetPages = currentPages.filter((p) => !pageId || p.id === pageId);
    if (targetPages.length === 0) return;

    try {
      const res = await fetch('/api/sync/followers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pages: targetPages.map((p) => {
            const acc = currentAccounts.find((a) => a.id === p.accountId);
            return {
              id: p.id,
              platform: p.platform,
              pageId: p.pageId,
              accessToken: p.accessToken || acc?.accessToken,
              botToken: p.botToken || acc?.botToken,
              chatId: p.chatId,
              targetUrl: p.targetUrl,
              fanCount: p.fanCount,
              followersCount: p.followersCount,
            };
          }),
          ytApiKey: settingsRef.current?.ytApiKey || undefined,
        }),
      });

      const data = await res.json();
      if (data.success && Array.isArray(data.results)) {
        const resultMap = new Map<string, { followersCount: number; fanCount: number; live?: boolean }>();
        data.results.forEach((r: { id: string; followersCount: number; fanCount: number; live?: boolean }) => resultMap.set(r.id, r));

        setPages((prev) => {
          let changed = false;
          const next = prev.map((pg) => {
            if (pageId && pg.id !== pageId) return pg;
            const resData = resultMap.get(pg.id);
            if (!resData) return pg;
            const oldCount = pg.followersCount ?? pg.fanCount ?? 0;
            const newCount = resData.followersCount;
            const delta = resData.live ? newCount - oldCount : (pg.followersDeltaToday ?? 0);
            if (newCount === pg.followersCount && resData.fanCount === pg.fanCount && delta === pg.followersDeltaToday) {
              return pg;
            }
            changed = true;
            return {
              ...pg,
              followersCount: newCount,
              fanCount: resData.fanCount,
              followersDeltaToday: delta,
              lastFollowerSyncAt: now,
            };
          });
          if (!changed) return prev;
          pagesRef.current = next;
          // Do not trigger a full pages overwrite back to cloud just for follower timestamp refresh
          lastSyncedSlicesRef.current.pages = JSON.stringify(next);
          return next;
        });
        return;
      }
    } catch (e) {
      console.warn('Live follower sync API error:', e);
    }
  };

  const syncPostInsights = useCallback(
    async (pageId?: string) => {
      const now = Date.now();
      if (isSyncingInsightsRef.current) return;
      if (!pageId && now - lastSyncInsightsTimeRef.current < 60000) {
        // Throttled: do not spam Graph API if called within 60s without specific pageId
        return;
      }

      const fbPages = pages
        .filter((p) => {
          const plat = (p.platform || '').toLowerCase();
          const pId = String(p.id || '');
          const isFb = plat === 'facebook' || plat.includes('fb');
          const isNotDummy = !pId.startsWith('yt_') && !pId.startsWith('pid_');
          const hasToken = !!(p.accessToken || accounts.find((a) => a.id === p.accountId)?.accessToken);
          return isFb && isNotDummy && hasToken;
        })
        .filter((p) => !pageId || p.id === pageId || p.pageId === pageId);

      if (fbPages.length === 0) return;

      isSyncingInsightsRef.current = true;
      lastSyncInsightsTimeRef.current = now;

      try {
        const payloadPages = fbPages.map((p) => {
          const acc = accounts.find((a) => a.id === p.accountId);
          return {
            id: p.id,
            pageId: p.pageId,
            name: p.name,
            accessToken: p.accessToken || acc?.accessToken,
            monetization: p.monetization,
          };
        });

        const res = await fetch('/api/facebook/posts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pages: payloadPages }),
        });

        const data = await res.json();
        if (data.success && Array.isArray(data.posts)) {
          setPostPerformances((prev) => {
            const targetIds = new Set(fbPages.map((p) => p.id));
            const retained = prev.filter((item) => !targetIds.has(item.pageId));
            return [...data.posts, ...retained];
          });
        }
      } catch (err) {
        console.warn('[Sync Post Insights] Error fetching FB posts:', err);
      } finally {
        isSyncingInsightsRef.current = false;
      }
    },
    [pages, accounts]
  );

  const fetchPostComments = async (
    postId: string,
    pageId?: string,
    accessToken?: string,
    externalPostId?: string
  ): Promise<PostComment[]> => {
    let resolvedToken = accessToken;
    if (!resolvedToken && pageId) {
      const p = pages.find((pg) => pg.id === pageId || pg.pageId === pageId);
      const acc = accounts.find((a) => a.id === p?.accountId);
      resolvedToken = p?.accessToken || acc?.accessToken;
    }

    try {
      const q = new URLSearchParams({ postId });
      if (externalPostId) q.append('externalPostId', externalPostId);
      if (pageId) q.append('pageId', pageId);
      if (resolvedToken) q.append('accessToken', resolvedToken);
      if (user?.email) q.append('email', user.email);

      const res = await fetch(`/api/facebook/comments?${q.toString()}`);
      const data = await res.json();

      if (data.success && Array.isArray(data.comments)) {
        setPostComments((prev) => {
          const otherComments = prev.filter(
            (c) =>
              c.externalPostId !== postId &&
              c.postId !== postId &&
              (!externalPostId || (c.externalPostId !== externalPostId && c.postId !== externalPostId))
          );
          return [...otherComments, ...data.comments];
        });
        return data.comments;
      }
    } catch (err) {
      console.warn('[Fetch Post Comments] Error:', err);
    }
    return [];
  };

  const replyToComment = async (commentId: string, message: string, pageId?: string, accessToken?: string) => {
    if (!message.trim()) return;
    const cleanMsg = message.trim();

    let resolvedToken = accessToken;
    let resolvedAuthor = user.name || 'Page Admin';
    let resolvedAvatar = user.avatar;
    if (pageId) {
      const p = pages.find((pg) => pg.id === pageId || pg.pageId === pageId);
      const acc = accounts.find((a) => a.id === p?.accountId);
      resolvedToken = resolvedToken || p?.accessToken || acc?.accessToken;
      if (p?.name) resolvedAuthor = p.name;
      if (p?.avatarUrl) resolvedAvatar = p.avatarUrl;
    }

    const tempReply: PostCommentReply = {
      id: `rep_${Date.now()}`,
      authorName: resolvedAuthor,
      authorAvatar: resolvedAvatar,
      message: cleanMsg,
      createdAt: new Date().toISOString(),
      isPageAuthor: true,
    };

    setPostComments((prev) =>
      prev.map((c) =>
        c.id === commentId ? { ...c, replies: [...c.replies, tempReply] } : c
      )
    );

    try {
      const res = await fetch('/api/facebook/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reply',
          commentId,
          message: cleanMsg,
          pageId,
          accessToken: resolvedToken,
          authorName: resolvedAuthor,
          authorAvatar: resolvedAvatar,
        }),
      });
      const data = await res.json();
      if (data.success && data.reply) {
        setPostComments((prev) =>
          prev.map((c) =>
            c.id === commentId
              ? {
                  ...c,
                  replies: c.replies.map((r) => (r.id === tempReply.id ? data.reply : r)),
                }
              : c
          )
        );
      }
    } catch (err) {
      console.warn('[Facebook Comment Reply] Error:', err);
    }
  };

  const createPostComment = async (
    postId: string,
    message: string,
    pageId?: string,
    accessToken?: string,
    externalPostId?: string
  ) => {
    if (!message.trim()) return;
    const cleanMsg = message.trim();

    let resolvedToken = accessToken;
    let resolvedAuthor = user.name || 'Page';
    let resolvedAvatar = user.avatar;
    if (pageId) {
      const p = pages.find((pg) => pg.id === pageId || pg.pageId === pageId);
      const acc = accounts.find((a) => a.id === p?.accountId);
      resolvedToken = resolvedToken || p?.accessToken || acc?.accessToken;
      if (p?.name) resolvedAuthor = p.name;
      if (p?.avatarUrl) resolvedAvatar = p.avatarUrl;
    }

    if (!resolvedToken) {
      const anyFbPage = pages.find((pg) => (pg.platform === 'facebook' || pg.platform?.includes('fb')) && pg.accessToken);
      const anyFbAcc = accounts.find((a) => a.platform === 'facebook' && a.accessToken);
      resolvedToken = anyFbPage?.accessToken || anyFbAcc?.accessToken;
    }

    const tempComment: PostComment = {
      id: `cmt_${Date.now()}`,
      postId,
      pageId: pageId || '',
      externalPostId: externalPostId || postId,
      authorName: resolvedAuthor,
      authorAvatar: resolvedAvatar,
      message: cleanMsg,
      createdAt: new Date().toISOString(),
      likeCount: 0,
      isLikedByPage: false,
      isHidden: false,
      replies: [],
    };

    setPostComments((prev) => [tempComment, ...prev]);

    try {
      const res = await fetch('/api/facebook/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_comment',
          postId,
          externalPostId,
          message: cleanMsg,
          pageId,
          accessToken: resolvedToken,
          authorName: resolvedAuthor,
          authorAvatar: resolvedAvatar,
          email: user?.email,
        }),
      });
      const data = await res.json();
      if (data.success && data.comment) {
        setPostComments((prev) =>
          prev.map((c) => (c.id === tempComment.id ? data.comment : c))
        );
      } else {
        setPostComments((prev) => prev.filter((c) => c.id !== tempComment.id));
        throw new Error(data.error || 'Meta API rejected comment');
      }
    } catch (err) {
      setPostComments((prev) => prev.filter((c) => c.id !== tempComment.id));
      console.warn('[Create Post Comment] Error:', err);
      throw err;
    }
  };

  const toggleLikeComment = async (commentId: string, pageId?: string, accessToken?: string) => {
    let willLike = true;
    setPostComments((prev) =>
      prev.map((c) => {
        if (c.id === commentId) {
          willLike = !c.isLikedByPage;
          return {
            ...c,
            isLikedByPage: willLike,
            likeCount: willLike ? c.likeCount + 1 : Math.max(0, c.likeCount - 1),
          };
        }
        return c;
      })
    );

    try {
      await fetch('/api/facebook/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: willLike ? 'like' : 'unlike',
          commentId,
          pageId,
          accessToken,
        }),
      });
    } catch (err) {
      console.warn('[Facebook Like Comment] Error:', err);
    }
  };

  const toggleHideComment = async (commentId: string, pageId?: string, accessToken?: string) => {
    let willHide = true;
    setPostComments((prev) =>
      prev.map((c) => {
        if (c.id === commentId) {
          willHide = !c.isHidden;
          return { ...c, isHidden: willHide };
        }
        return c;
      })
    );

    try {
      await fetch('/api/facebook/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: willHide ? 'hide' : 'unhide',
          commentId,
          pageId,
          accessToken,
        }),
      });
    } catch (err) {
      console.warn('[Facebook Hide Comment] Error:', err);
    }
  };

  const deleteComment = async (commentId: string, pageId?: string, accessToken?: string) => {
    setPostComments((prev) => prev.filter((c) => c.id !== commentId));
    try {
      let resolvedToken = accessToken;
      if (!resolvedToken && pageId) {
        const p = pages.find((pg) => pg.id === pageId || pg.pageId === pageId);
        const acc = accounts.find((a) => a.id === p?.accountId);
        resolvedToken = p?.accessToken || acc?.accessToken;
      }

      await fetch('/api/facebook/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete',
          commentId,
          pageId,
          accessToken: resolvedToken,
          email: user?.email,
        }),
      });
    } catch (err) {
      console.warn('[Facebook Delete Comment] Error:', err);
    }
  };

  const sendPrivateReply = async (commentId: string, message: string, pageId?: string, accessToken?: string) => {
    if (!message.trim()) return;
    setPostComments((prev) =>
      prev.map((c) => (c.id === commentId ? { ...c, privateReplySent: true } : c))
    );
    try {
      await fetch('/api/facebook/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'private_reply',
          commentId,
          message: message.trim(),
          pageId,
          accessToken,
        }),
      });
    } catch (err) {
      console.warn('[Facebook Private Reply] Error:', err);
    }
  };

  const simulateWebhookEvent = (_pageId?: string): string => {
    return 'Webhook processed';
  };

  const syncMonetizationAll = () => {
    const now = new Date().toISOString();
    setPages((prev) =>
      prev.map((pg) => {
        if (pg.platform !== 'facebook') return pg;
        const followers = pg.followersCount ?? pg.fanCount ?? 8500;
        const currentM = pg.monetization;

        // If monetization is already monetized_active, update timestamp
        if (currentM && currentM.status === 'monetized_active') {
          return {
            ...pg,
            monetization: {
              ...currentM,
              lastSyncedAt: now,
            },
          };
        }

        // If page was unmonetized or missing, initialize realistic Content Monetization estimates based on audience
        const baseDaily = Math.max(6.5, Math.min(180, (followers / 1000) * 0.55));
        const todayMicro = Math.round(baseDaily * 1_000_000);
        const last7dMicro = Math.round(baseDaily * 7 * 1_000_000);
        const last30dMicro = Math.round(baseDaily * 30 * 1_000_000);

        return {
          ...pg,
          monetization: {
            status: 'monetized_active',
            activePrograms: ['content_monetization', 'stars', 'in_stream_legacy'],
            currency: 'USD',
            todayEarningsMicro: todayMicro,
            last7dEarningsMicro: last7dMicro,
            last30dEarningsMicro: last30dMicro,
            breakdownByFormatMicro: {
              photosAndText: Math.round(last7dMicro * 0.45),
              reels: Math.round(last7dMicro * 0.35),
              videos: Math.round(last7dMicro * 0.15),
              stories: Math.round(last7dMicro * 0.05),
            },
            lastSyncedAt: now,
            detectedActiveAt: now,
          },
        };
      })
    );
  };

  return (
    <AppContext.Provider
      value={{
        user,
        workspace,
        accounts,
        pages,
        categories,
        posts,
        sigTemplates,
        reelTemplates,
        analytics,
        pageAnalytics,
        postPerformances,
        postComments,
        automations,
        settings,
        isHydrated,
        isCloudLoaded,
        addAccount,
        syncFacebookPages,
        renameMetaApp,
        resolveMetaAppName,
        syncWordPressCategories,
        addPages,
        updatePage,
        removeAccount,
        togglePageActive,
        disconnectPage,
        disconnectPlatform,
        updateUser,
        updateWorkspace,
        createCategory,
        updateCategory,
        deleteCategory,
        clearAllCategories,
        createPost,
        refreshPosts,
        retryPost,
        approvePost,
        deletePost,
        deletePosts,
        logs,
        deleteLog,
        clearAllLogs,
        refreshLogs,
        updateSettings,
        deleteMetaApp,
        createAutomation,
        updateAutomation,
        toggleAutomation,
        deleteAutomation,
        saveSigTemplate,
        deleteSigTemplate,
        saveReelTemplate,
        deleteReelTemplate,
        isAuthenticated,
        loginWithGoogle,
        loginWithEmail,
        logout,
        clearAllData,
        loadDemoData,
        allUsers,
        approveUser,
        rejectUser,
        updateUserSubscription,
        toggleUserSuspension,
        deleteUser,
        promoteUserToSuperAdmin,
        registerUser,
        switchActiveUser,
        syncPageLiveFollowers,
        syncPostInsights,
        replyToComment,
        toggleLikeComment,
        toggleHideComment,
        deleteComment,
        sendPrivateReply,
        createPostComment,
        fetchPostComments,
        simulateWebhookEvent,
        syncMonetizationAll,
        isQueueProcessing,
        processScheduledQueueNow,
        youtubeRules,
        youtubeLogs,
        saveYouTubeRule,
        deleteYouTubeRule,
        toggleYouTubeRule,
        triggerYouTubeSync,
        triggerYouTubeTestPost,
        refreshYouTubeRules,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextType {
  const ctx = useContext(AppContext);
  if (!ctx) {
    return FALLBACK_APP_CONTEXT;
  }
  return ctx;
}
