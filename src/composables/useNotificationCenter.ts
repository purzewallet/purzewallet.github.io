import { computed, ref, watch, type Ref } from 'vue';

export type NotificationSettingKey = 'sendFunds' | 'receiveFunds' | 'walletConnectApproval' | 'tradingActivity';

export type NotificationItem = {
  id: string;
  label: string;
  icon: string;
  settingKey: NotificationSettingKey;
};

export type NotificationEventItem = {
  id: string;
  type: NotificationSettingKey;
  label: string;
  icon: string;
  message: string;
  createdAt: number;
  read: boolean;
};

type NotificationStorage = Pick<Storage, 'getItem' | 'setItem'>;

type NotificationCenterOptions = {
  isAdvancedMode: Ref<boolean>;
  setStatus: (message: string) => void;
  setOverlay: (screen: 'none' | 'notifications') => void;
  onSelectNotification: (item: NotificationEventItem) => void;
  storage?: NotificationStorage;
};

export const NOTIFICATION_SETTINGS_STORAGE_KEY = 'slim.notificationSettings.v1';
export const NOTIFICATION_EVENTS_STORAGE_KEY = 'slim.notificationEvents.v1';

const DEFAULT_SETTINGS: Record<NotificationSettingKey, boolean> = {
  sendFunds: true,
  receiveFunds: true,
  walletConnectApproval: true,
  tradingActivity: true,
};

export const allNotificationItems: NotificationItem[] = [
  { id: 'send-funds', label: 'Send funds', icon: 'paper-plane', settingKey: 'sendFunds' },
  { id: 'receive-funds', label: 'Receive funds', icon: 'wallet', settingKey: 'receiveFunds' },
  { id: 'wallet-connect-approval', label: 'Wallet connect approval', icon: 'link', settingKey: 'walletConnectApproval' },
  { id: 'trading-activity', label: 'Limit orders & grid trades', icon: 'chart-line', settingKey: 'tradingActivity' },
];

function isNotificationEvent(value: unknown): value is NotificationEventItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<NotificationEventItem>;
  return (
    typeof item.id === 'string' &&
    (item.type === 'sendFunds' || item.type === 'receiveFunds' || item.type === 'walletConnectApproval' || item.type === 'tradingActivity') &&
    typeof item.label === 'string' &&
    typeof item.message === 'string' &&
    typeof item.icon === 'string' &&
    typeof item.createdAt === 'number' &&
    typeof item.read === 'boolean'
  );
}

export function formatNotificationTime(createdAt: number): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatNotificationDay(createdAt: number): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return 'Earlier';
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayDifference = Math.round((startOfToday.getTime() - startOfDate.getTime()) / 86_400_000);
  if (dayDifference === 0) return 'Today';
  if (dayDifference === 1) return 'Yesterday';
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

export function notificationTone(item: NotificationEventItem): 'neutral' | 'success' | 'warn' {
  if (/(failed|failure|error|interrupted|attention|required|cancelled)/i.test(`${item.label} ${item.message}`)) return 'warn';
  if (/(received|sent|filled|completed|sold|bought|minted)/i.test(`${item.label} ${item.message}`)) return 'success';
  return 'neutral';
}

export function notificationDescription(item: NotificationItem): string {
  if (item.settingKey === 'sendFunds') return 'Outgoing BCH and token transfers';
  if (item.settingKey === 'receiveFunds') return 'Incoming BCH and token transfers';
  if (item.settingKey === 'walletConnectApproval') return 'Connection and signing requests';
  return 'Limit orders, grids and Autopilot';
}

export function useNotificationCenter(options: NotificationCenterOptions) {
  const storage = options.storage ?? localStorage;
  const notificationMenuOpen = ref(false);
  const notificationMenuEl = ref<HTMLElement | null>(null);
  const notificationsModalEl = ref<HTMLElement | null>(null);
  const notificationSettings = ref({ ...DEFAULT_SETTINGS });
  const notificationEvents = ref<NotificationEventItem[]>([]);
  const notificationPanelView = ref<'list' | 'settings'>('list');
  const notificationListFilter = ref<'unread' | 'all'>('unread');
  const notificationVisibleCount = ref(8);
  const notificationPageSize = 8;

  const filteredNotificationEvents = computed(() => {
    const byType = notificationEvents.value.filter((item) => notificationSettings.value[item.type]);
    return notificationListFilter.value === 'unread' ? byType.filter((item) => !item.read) : byType;
  });
  const displayedNotifications = computed(() => filteredNotificationEvents.value.slice(0, notificationVisibleCount.value));
  const notificationGroups = computed(() => {
    const groups: Array<{ key: string; label: string; items: NotificationEventItem[] }> = [];
    for (const item of displayedNotifications.value) {
      const date = new Date(item.createdAt);
      const key = Number.isNaN(date.getTime()) ? 'unknown' : `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      const label = formatNotificationDay(item.createdAt);
      const current = groups[groups.length - 1];
      if (current?.key === key) current.items.push(item);
      else groups.push({ key, label, items: [item] });
    }
    return groups;
  });
  const hasEnabledNotificationTypes = computed(() => Object.values(notificationSettings.value).some(Boolean));
  const notificationItems = computed(() => notificationEvents.value.filter((item) => notificationSettings.value[item.type] && !item.read));
  const notificationCount = computed(() => notificationItems.value.length);
  const notificationUnreadIds = computed(() => new Set(notificationItems.value.map((item) => item.id)));

  watch([notificationListFilter, filteredNotificationEvents], () => {
    notificationVisibleCount.value = notificationPageSize;
  });
  watch(notificationEvents, () => {
    storage.setItem(NOTIFICATION_EVENTS_STORAGE_KEY, JSON.stringify(notificationEvents.value));
  }, { deep: true });

  function loadSettings() {
    try {
      const raw = storage.getItem(NOTIFICATION_SETTINGS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) as Partial<Record<NotificationSettingKey, boolean>> : {};
      notificationSettings.value = {
        sendFunds: parsed.sendFunds !== false,
        receiveFunds: parsed.receiveFunds !== false,
        walletConnectApproval: parsed.walletConnectApproval !== false,
        tradingActivity: parsed.tradingActivity !== false,
      };
    } catch {
      notificationSettings.value = { ...DEFAULT_SETTINGS };
    }
  }

  function loadEvents() {
    try {
      const raw = storage.getItem(NOTIFICATION_EVENTS_STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) notificationEvents.value = parsed.filter(isNotificationEvent).slice(0, 60);
    } catch {
      notificationEvents.value = [];
    }
  }

  function applyMode(isAdvanced: boolean) {
    if (isAdvanced) loadSettings();
    else notificationSettings.value = { ...DEFAULT_SETTINGS };
  }

  function persistNotificationSettings() {
    storage.setItem(NOTIFICATION_SETTINGS_STORAGE_KEY, JSON.stringify(notificationSettings.value));
  }

  function setNotificationSetting(settingKey: NotificationSettingKey, enabled: boolean) {
    if (!options.isAdvancedMode.value) return;
    notificationSettings.value = { ...notificationSettings.value, [settingKey]: enabled };
    persistNotificationSettings();
  }

  async function ensureBrowserNotificationPermission() {
    if (typeof window === 'undefined') return;
    if (!('Notification' in window)) {
      options.setStatus('This browser does not support notifications');
      return;
    }
    if (!window.isSecureContext) {
      options.setStatus('Notifications require HTTPS (or localhost)');
      return;
    }
    if (Notification.permission === 'granted') return;
    if (Notification.permission === 'denied') {
      options.setStatus('Notifications are blocked. Enable them in browser settings.');
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        options.setStatus('Notifications enabled');
        return;
      }
      if (permission === 'denied') {
        options.setStatus('Notification permission denied');
        return;
      }
      options.setStatus('Notification permission dismissed');
    } catch {
      options.setStatus('Unable to request notification permission');
    }
  }

  function showBrowserNotification(entry: NotificationEventItem) {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    try {
      const notification = new Notification(entry.label, {
        body: entry.message,
        tag: entry.id,
        renotify: false,
        silent: false,
      } as NotificationOptions & { renotify?: boolean });
      notification.onclick = () => window.focus();
    } catch {
      // Browser notification APIs can be unavailable even when permission is granted.
    }
  }

  function pushNotification(type: NotificationSettingKey, message: string) {
    const definition = allNotificationItems.find((item) => item.settingKey === type);
    if (!definition || !notificationSettings.value[type]) return;
    const entry: NotificationEventItem = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      type,
      label: definition.label,
      icon: definition.icon,
      message,
      createdAt: Date.now(),
      read: false,
    };
    notificationEvents.value = [entry, ...notificationEvents.value].slice(0, 60);
    showBrowserNotification(entry);
  }

  function onNotificationSettingToggle(settingKey: NotificationSettingKey, event: Event) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const enabled = target.checked;
    setNotificationSetting(settingKey, enabled);
    if (enabled) void ensureBrowserNotificationPermission();
  }

  function toggleNotificationMenu() {
    if (notificationMenuOpen.value) {
      closeNotificationMenu();
      return;
    }
    notificationMenuOpen.value = true;
    options.setOverlay('notifications');
    if (hasEnabledNotificationTypes.value) void ensureBrowserNotificationPermission();
  }

  function closeNotificationMenu() {
    notificationMenuOpen.value = false;
    options.setOverlay('none');
  }

  function handleNotificationClick(item: NotificationEventItem) {
    notificationEvents.value = notificationEvents.value.map((eventItem) =>
      eventItem.id === item.id ? { ...eventItem, read: true } : eventItem,
    );
    closeNotificationMenu();
    options.onSelectNotification(item);
  }

  function markAllNotificationsRead() {
    const unreadIds = notificationUnreadIds.value;
    if (unreadIds.size === 0) return;
    notificationEvents.value = notificationEvents.value.map((eventItem) =>
      unreadIds.has(eventItem.id) ? { ...eventItem, read: true } : eventItem,
    );
    options.setStatus('All notifications marked as read');
  }

  function setNotificationPanelView(view: 'list' | 'settings') {
    notificationPanelView.value = view;
  }

  return {
    notificationMenuOpen,
    notificationMenuEl,
    notificationsModalEl,
    notificationSettings,
    notificationEvents,
    notificationPanelView,
    notificationListFilter,
    notificationVisibleCount,
    notificationPageSize,
    filteredNotificationEvents,
    displayedNotifications,
    notificationGroups,
    hasEnabledNotificationTypes,
    notificationCount,
    allNotificationItems,
    formatNotificationTime,
    formatNotificationDay,
    notificationTone,
    notificationDescription,
    loadSettings,
    loadEvents,
    applyMode,
    setNotificationSetting,
    pushNotification,
    ensureBrowserNotificationPermission,
    onNotificationSettingToggle,
    toggleNotificationMenu,
    closeNotificationMenu,
    handleNotificationClick,
    markAllNotificationsRead,
    setNotificationPanelView,
  };
}
