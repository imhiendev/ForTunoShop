// c:\Users\ADMIN\Downloads\ForTunoShop\src\lib\api.ts
// Language: TypeScript | Runtime: Tauri v2 IPC | Target: Rust Backend Command Wrapper
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import type {
  AppSettings,
  BalancePushEvent,
  BankDepositPushEvent,
  BankDepositRecord,
  CreateSniperInput,
  DepositRecord,
  FastBuyRequest,
  FastBuyResponse,
  LoginResponse,
  MeResponse,
  OrderRecord,
  Product,
  ProductsResponse,
  ProfileSummary,
  RealtimeStatus,
  SniperLogEntry,
  SniperTask,
} from './types';

export const api = {
  listProfiles: () => invoke<ProfileSummary[]>('list_profiles'),
  deleteProfile: (profileId: string) => invoke<void>('delete_profile', { profileId }),
  loginWithApiKey: (params: {
    apiKey: string;
    baseUrl?: string;
    label?: string;
    profileId?: string;
  }) => invoke<LoginResponse>('login_with_api_key', params),
  loginWithSavedProfile: (profileId: string) =>
    invoke<LoginResponse>('login_with_saved_profile', { profileId }),
  logout: () => invoke<void>('logout'),

  refreshMe: () => invoke<MeResponse>('refresh_me'),
  refreshCatalog: (qty?: number) => invoke<ProductsResponse>('refresh_catalog', { qty: qty ?? null }),
  fastBuy: (req: FastBuyRequest) => invoke<FastBuyResponse>('fast_buy', { req }),

  syncOrders: () => invoke<OrderRecord[]>('sync_orders'),
  listLocalOrders: () => invoke<OrderRecord[]>('list_local_orders'),
  refreshSingleOrder: (orderId: string) => invoke<OrderRecord>('refresh_single_order', { orderId }),
  exportOrdersFile: (orderIds: string[], destPath: string, format: 'txt' | 'csv' | 'json') =>
    invoke<number>('export_orders_file', { orderIds, destPath, format }),

  createSniperTask: (input: CreateSniperInput) => invoke<SniperTask[]>('create_sniper_task', { input }),
  toggleSniperTask: (taskId: string, enabled: boolean, resetProgress = false) =>
    invoke<SniperTask[]>('toggle_sniper_task', { taskId, enabled, resetProgress }),
  deleteSniperTask: (taskId: string) => invoke<SniperTask[]>('delete_sniper_task', { taskId }),
  listSniperLogs: () => invoke<SniperLogEntry[]>('list_sniper_logs'),

  getRealtimeStatus: () => invoke<RealtimeStatus>('get_realtime_status'),
  getSettings: () => invoke<AppSettings>('get_settings'),
  updateSettings: (settings: AppSettings) => invoke<AppSettings>('update_settings', { settings }),

  listDeposits: () => invoke<DepositRecord[]>('list_deposits'),
  createDeposit: (usdt: string, walletCode?: string) =>
    invoke<DepositRecord>('create_deposit', { usdt, walletCode: walletCode ?? null }),
  refreshDeposit: (depositId: string) => invoke<DepositRecord>('refresh_deposit', { depositId }),

  listBankDeposits: () => invoke<BankDepositRecord[]>('list_bank_deposits'),
  getBankDeposit: (depositId: string, isPoll = false) =>
    invoke<BankDepositRecord>('get_bank_deposit', { depositId, isPoll }),
  createBankDeposit: (amount: number) => invoke<BankDepositRecord>('create_bank_deposit', { amount }),
  cancelBankDeposit: (depositId: string) => invoke<void>('cancel_bank_deposit', { depositId }),
  refreshBankDeposit: (depositId: string) => invoke<BankDepositRecord>('refresh_bank_deposit', { depositId }),

  pickDirectory: async (defaultPath?: string, title?: string) => {
    const picked = await openDialog({
      directory: true,
      multiple: false,
      defaultPath,
      title: title || 'Chọn thư mục tự động lưu file đơn hàng',
    });
    return typeof picked === 'string' ? picked : null;
  },

  pickSaveFile: async (defaultName: string, ext: 'txt' | 'csv' | 'json') => {
    const picked = await saveDialog({
      defaultPath: defaultName,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    return typeof picked === 'string' ? picked : null;
  },

  openExternalUrl: (url: string) => openUrl(url),

  onRealtimeStatus: (cb: (status: RealtimeStatus) => void): Promise<UnlistenFn> =>
    listen<RealtimeStatus>('realtime:status', (e) => cb(e.payload)),
  onRealtimeBalance: (cb: (ev: BalancePushEvent) => void): Promise<UnlistenFn> =>
    listen<BalancePushEvent>('realtime:balance', (e) => cb(e.payload)),
  onRealtimeBankDeposit: (cb: (ev: BankDepositPushEvent) => void): Promise<UnlistenFn> =>
    listen<BankDepositPushEvent>('realtime:bank_deposit', (e) => cb(e.payload)),
  onRealtimeStock: (cb: (products: Product[]) => void): Promise<UnlistenFn> =>
    listen<Product[]>('realtime:stock', (e) => cb(e.payload)),
  onOrdersUpdated: (cb: (order: OrderRecord) => void): Promise<UnlistenFn> =>
    listen<OrderRecord>('orders:updated', (e) => cb(e.payload)),
  onSniperTasks: (cb: (tasks: SniperTask[]) => void): Promise<UnlistenFn> =>
    listen<SniperTask[]>('sniper:tasks', (e) => cb(e.payload)),
  onSniperLog: (cb: (entry: SniperLogEntry) => void): Promise<UnlistenFn> =>
    listen<SniperLogEntry>('sniper:log', (e) => cb(e.payload)),
};
