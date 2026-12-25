// c:\Users\ADMIN\Downloads\ForTunoShop\src\lib\types.ts
// Language: TypeScript | Runtime: React 19 / Tauri v2 | Target: Frontend Domain Types

export const DEFAULT_BASE_URL = 'https://tunoshop.site';

export interface ProfileSummary {
  id: string;
  label: string;
  baseUrl: string;
  keyPrefix: string;
  userId: string;
  username: string;
  name: string;
  updatedAt: number;
}

export interface AppSettings {
  autoExportDir: string | null;
  autoExportEnabled: boolean;
  pollIntervalMs: number;
  soundEnabled: boolean;
}

export interface VipTier {
  id: string;
  nameVi: string;
  nameEn: string;
  minDeposit: number;
  discountPercent: number;
}

export interface VipInfo {
  current: VipTier;
  next: VipTier | null;
  lifetimeDeposit: number;
  remainingToNext: number;
}

export interface UserProfile {
  id: string;
  telegram_id: string;
  name: string;
  username: string;
  balance: string;
  lifetimeDeposit: string;
  vip?: VipInfo | null;
  blocked: boolean;
  discountPercent: number;
  productPrices: Record<string, number>;
}

export interface LedgerEntry {
  id: string;
  user_id: string;
  amount: string;
  balance_after: string;
  kind: string;
  reference: string;
  note: string;
  created_at: string;
}

export interface MeResponse {
  user: UserProfile;
  ledger: LedgerEntry[];
}

export interface PriceTier {
  minQty: number;
  price: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  name_en?: string;
  description: string;
  description_en?: string;
  category: string;
  category_en?: string;
  price: string;
  listPrice?: string | null;
  unitPrice?: string | null;
  stock: number;
  sold: number;
  active: boolean;
  priceTiers: PriceTier[];
  formatEnabled: boolean;
  museLiveCheck: boolean;
  warrantyHours: number;
  salePrice?: string | null;
  saleUntil?: string | null;
  salePercent: number;
  onSale: boolean;
  applyVipDiscount: boolean;
  isPack: boolean;
  allowedQuantities?: number[] | null;
  cookieFormatSupported?: boolean;
  customPrice?: boolean;
  discountPercent?: number | null;
}

export interface AccountFormat {
  id: string;
  name: string;
  nameEn: string;
  alias?: string | null;
  emoji: string;
  button: string;
  template: string;
}

export interface ProductsResponse {
  products: Product[];
  formats: AccountFormat[];
  museFormats: AccountFormat[];
  accountFields: string[];
  accountFieldsHint: string;
  discountPercent?: number | null;
}

export interface OrderFormat {
  id?: string | null;
  name: string;
  template: string;
}

export interface OrderRecord {
  id: string;
  product_id: string;
  product_name: string;
  user_id: string;
  quantity: number;
  unitPrice: string;
  total: string;
  discountAmount: string;
  promoCode?: string | null;
  status: string;
  deliverBy?: string | null;
  created_at: string;
  items: string[];
  format?: OrderFormat | null;
  cookieFormat?: string | null;
  localSavedAt?: number | null;
  exportedPath?: string | null;
  snipeSessionId?: string | null;
  snipeTaskId?: string | null;
}

export interface DepositRecord {
  id: string;
  user_id: string;
  amount: string;
  currency: string;
  status: string;
  created_at: string;
  paid_at?: string | null;
  payment_url?: string | null;
  pay_address?: string | null;
  unique_amount?: number | null;
  usdt_amount?: number | null;
  usdt_vnd_rate?: string | null;
  wallet_code?: string | null;
  network?: string | null;
  expire_at?: string | null;
  qr_payload?: string | null;
  qr_data_url?: string | null;
}

export interface BankDepositRecord {
  id: string;
  userId: string;
  amount: number;
  content: string;
  status: string;
  bankCode?: string | null;
  accountNumber?: string | null;
  accountName?: string | null;
  expiresAt?: string | null;
  createdAt?: string | null;
  paidAt?: string | null;
  qrDataUrl?: string | null;
}

export interface BankDepositPushEvent {
  id: string;
  status: string;
  amount: number;
  content: string;
  at: number;
}

export interface SniperTask {
  id: string;
  productId: string;
  sku: string;
  productName: string;
  enabled: boolean;
  targetQty: number;
  boughtQty: number;
  batchQty: number;
  minStock: number;
  buyAvailable: boolean;
  maxUnitPrice: number | null;
  formatId: string | null;
  promoCode: string | null;
  autoExport: boolean;
  stopOnInsufficientBalance: boolean;
  status: string;
  lastError: string | null;
  lastTriggeredAt: number | null;
  attempts: number;
  ordersWon: number;
  sessionId: string;
  createdAt: number;
}

export interface CreateSniperInput {
  productId: string;
  sku: string;
  productName: string;
  targetQty: number;
  batchQty?: number | null;
  minStock?: number | null;
  buyAvailable: boolean;
  maxUnitPrice?: number | null;
  formatId?: string | null;
  promoCode?: string | null;
  autoExport: boolean;
  stopOnInsufficientBalance: boolean;
  enabled: boolean;
}

export interface SniperLogEntry {
  id: string;
  ts: number;
  level: 'info' | 'success' | 'warn' | 'error' | string;
  taskId?: string | null;
  sku?: string | null;
  message: string;
  latencyMs?: number | null;
}

export interface RealtimeStatus {
  mode: 'sse' | 'polling' | 'connecting' | 'reconnecting' | 'auth_error' | 'disconnected' | string;
  connected: boolean;
  latencyMs?: number | null;
  lastEventAt?: number | null;
  rateUsed60s: number;
  rateLimit60s: number;
  sseSupported: boolean;
  error?: string | null;
}

export interface LoginResponse {
  profile: ProfileSummary;
  me: MeResponse;
  catalog: ProductsResponse;
  orders: OrderRecord[];
  tasks: SniperTask[];
  settings: AppSettings;
}

export interface FastBuyRequest {
  productId?: string | null;
  sku?: string | null;
  quantity: number;
  formatId?: string | null;
  promoCode?: string | null;
  autoExport?: boolean | null;
}

export interface FastBuyResponse {
  order: OrderRecord;
  latencyMs: number;
  exportedPath?: string | null;
  newBalance?: string | null;
}

export interface BalancePushEvent {
  balance: string;
  delta?: string | null;
  kind?: string | null;
  note?: string | null;
  at: number;
}

export type ActiveTab = 'shop' | 'sniper' | 'orders' | 'wallet';
