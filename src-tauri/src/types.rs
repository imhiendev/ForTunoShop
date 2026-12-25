// c:\Users\ADMIN\Downloads\ForTunoShop\src-tauri\src\types.rs
// Language: Rust | Runtime: Tauri v2 | Target: Windows/macOS Desktop
use serde::{Deserialize, Deserializer, Serialize};
use std::collections::HashMap;

pub const DEFAULT_BASE_URL: &str = "https://tunoshop.site";

fn de_string_or_num<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: Deserializer<'de>,
{
    let val = serde_json::Value::deserialize(deserializer)?;
    match val {
        serde_json::Value::String(s) => Ok(s),
        serde_json::Value::Number(n) => Ok(n.to_string()),
        serde_json::Value::Null => Ok(String::new()),
        other => Ok(other.to_string()),
    }
}

fn de_opt_string_or_num<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(match val {
        None | Some(serde_json::Value::Null) => None,
        Some(serde_json::Value::String(s)) if s.is_empty() => None,
        Some(serde_json::Value::String(s)) => Some(s),
        Some(serde_json::Value::Number(n)) => Some(n.to_string()),
        Some(other) => Some(other.to_string()),
    })
}

fn de_i64_lenient<'de, D>(deserializer: D) -> Result<i64, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(match val {
        Some(serde_json::Value::Number(n)) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)).unwrap_or(0),
        Some(serde_json::Value::String(s)) => s.trim().parse::<i64>().unwrap_or(0),
        _ => 0,
    })
}

fn de_opt_f64_lenient<'de, D>(deserializer: D) -> Result<Option<f64>, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(match val {
        Some(serde_json::Value::Number(n)) => n.as_f64(),
        Some(serde_json::Value::String(s)) => s.trim().parse::<f64>().ok(),
        _ => None,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileSummary {
    pub id: String,
    pub label: String,
    pub base_url: String,
    pub key_prefix: String,
    pub user_id: String,
    pub username: String,
    pub name: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub auto_export_dir: Option<String>,
    pub auto_export_enabled: bool,
    pub poll_interval_ms: u64,
    pub sound_enabled: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            auto_export_dir: None,
            auto_export_enabled: false,
            poll_interval_ms: 1000,
            sound_enabled: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct VipTier {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name_vi: String,
    #[serde(default)]
    pub name_en: String,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub min_deposit: i64,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub discount_percent: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct VipInfo {
    #[serde(default)]
    pub current: VipTier,
    #[serde(default)]
    pub next: Option<VipTier>,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub lifetime_deposit: i64,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub remaining_to_next: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct UserProfile {
    #[serde(default)]
    pub id: String,
    #[serde(default, deserialize_with = "de_string_or_num")]
    pub telegram_id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub username: String,
    #[serde(default, deserialize_with = "de_string_or_num")]
    pub balance: String,
    #[serde(default, rename = "lifetimeDeposit", deserialize_with = "de_string_or_num")]
    pub lifetime_deposit: String,
    #[serde(default)]
    pub vip: Option<VipInfo>,
    #[serde(default)]
    pub blocked: bool,
    #[serde(default, rename = "discountPercent", deserialize_with = "de_i64_lenient")]
    pub discount_percent: i64,
    #[serde(default, rename = "productPrices")]
    pub product_prices: HashMap<String, i64>,
}

impl UserProfile {
    pub fn balance_i64(&self) -> i64 {
        self.balance.trim().parse::<i64>().unwrap_or(0)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LedgerEntry {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub user_id: String,
    #[serde(default, deserialize_with = "de_string_or_num")]
    pub amount: String,
    #[serde(default, deserialize_with = "de_string_or_num")]
    pub balance_after: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub reference: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeResponse {
    pub user: UserProfile,
    #[serde(default)]
    pub ledger: Vec<LedgerEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceTier {
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub min_qty: i64,
    #[serde(default, deserialize_with = "de_string_or_num")]
    pub price: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Product {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub sku: String,
    #[serde(default)]
    pub name: String,
    #[serde(default, rename = "name_en")]
    pub name_en: String,
    #[serde(default)]
    pub description: String,
    #[serde(default, rename = "description_en")]
    pub description_en: String,
    #[serde(default)]
    pub category: String,
    #[serde(default, rename = "category_en")]
    pub category_en: String,
    #[serde(default, deserialize_with = "de_string_or_num")]
    pub price: String,
    #[serde(default, deserialize_with = "de_opt_string_or_num")]
    pub list_price: Option<String>,
    #[serde(default, deserialize_with = "de_opt_string_or_num")]
    pub unit_price: Option<String>,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub stock: i64,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub sold: i64,
    #[serde(default = "default_true")]
    pub active: bool,
    #[serde(default)]
    pub price_tiers: Vec<PriceTier>,
    #[serde(default)]
    pub format_enabled: bool,
    #[serde(default)]
    pub muse_live_check: bool,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub warranty_hours: i64,
    #[serde(default, deserialize_with = "de_opt_string_or_num")]
    pub sale_price: Option<String>,
    #[serde(default)]
    pub sale_until: Option<String>,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub sale_percent: i64,
    #[serde(default)]
    pub on_sale: bool,
    #[serde(default = "default_true")]
    pub apply_vip_discount: bool,
    #[serde(default)]
    pub is_pack: bool,
    #[serde(default)]
    pub allowed_quantities: Option<Vec<i64>>,
    #[serde(default)]
    pub cookie_format_supported: bool,
    #[serde(default)]
    pub custom_price: bool,
    #[serde(default)]
    pub discount_percent: Option<i64>,
}

fn default_true() -> bool {
    true
}

impl Product {
    /// Returns the effective unit price for `qty`.
    /// Note: `/api/v1/products` already returns user-personalized `price` (qty=1)
    /// and `priceTiers` from `pricedProduct()`, so we never double-apply VIP discount.
    pub fn unit_price_for_qty(&self, qty: i64) -> i64 {
        let base = self.price.trim().parse::<i64>().unwrap_or(0).max(0);
        let mut best_min = 0;
        let mut unit = base;
        for t in &self.price_tiers {
            let tp = t.price.trim().parse::<i64>().unwrap_or(0);
            if qty >= t.min_qty && t.min_qty >= best_min && tp > 0 && tp < base {
                best_min = t.min_qty;
                unit = tp;
            }
        }
        unit
    }
}

#[cfg(test)]
mod pricing_tests {
    use super::*;

    #[test]
    fn unit_price_never_double_discounts_server_priced_product() {
        let p = Product {
            id: "p1".into(),
            sku: "SKU".into(),
            name: "Item".into(),
            name_en: String::new(),
            description: String::new(),
            description_en: String::new(),
            category: String::new(),
            category_en: String::new(),
            price: "9000".into(),
            list_price: Some("10000".into()),
            unit_price: Some("9000".into()),
            stock: 50,
            sold: 0,
            active: true,
            price_tiers: vec![
                PriceTier { min_qty: 10, price: "8500".into() },
                PriceTier { min_qty: 50, price: "8000".into() },
            ],
            format_enabled: false,
            muse_live_check: false,
            warranty_hours: 24,
            sale_price: None,
            sale_until: None,
            sale_percent: 0,
            on_sale: false,
            apply_vip_discount: true,
            is_pack: false,
            allowed_quantities: None,
            cookie_format_supported: false,
            custom_price: false,
            discount_percent: Some(10),
        };
        assert_eq!(p.unit_price_for_qty(1), 9000);
        assert_eq!(p.unit_price_for_qty(9), 9000);
        assert_eq!(p.unit_price_for_qty(10), 8500);
        assert_eq!(p.unit_price_for_qty(50), 8000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountFormat {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub name_en: String,
    #[serde(default)]
    pub alias: Option<String>,
    #[serde(default)]
    pub emoji: String,
    #[serde(default)]
    pub button: String,
    #[serde(default)]
    pub template: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductsResponse {
    #[serde(default)]
    pub products: Vec<Product>,
    #[serde(default)]
    pub formats: Vec<AccountFormat>,
    #[serde(default)]
    pub muse_formats: Vec<AccountFormat>,
    #[serde(default)]
    pub account_fields: Vec<String>,
    #[serde(default)]
    pub account_fields_hint: String,
    #[serde(default)]
    pub discount_percent: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrderFormat {
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub template: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrderRecord {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub product_id: String,
    #[serde(default)]
    pub product_name: String,
    #[serde(default)]
    pub user_id: String,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub quantity: i64,
    #[serde(default, rename = "unitPrice", deserialize_with = "de_string_or_num")]
    pub unit_price: String,
    #[serde(default, deserialize_with = "de_string_or_num")]
    pub total: String,
    #[serde(default, rename = "discountAmount", deserialize_with = "de_string_or_num")]
    pub discount_amount: String,
    #[serde(default, rename = "promoCode")]
    pub promo_code: Option<String>,
    #[serde(default)]
    pub status: String,
    #[serde(default, rename = "deliverBy")]
    pub deliver_by: Option<String>,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub items: Vec<String>,
    #[serde(default)]
    pub format: Option<OrderFormat>,
    #[serde(default, rename = "cookieFormat")]
    pub cookie_format: Option<String>,
    #[serde(default, rename = "localSavedAt")]
    pub local_saved_at: Option<i64>,
    #[serde(default, rename = "exportedPath")]
    pub exported_path: Option<String>,
    #[serde(default, rename = "snipeSessionId")]
    pub snipe_session_id: Option<String>,
    #[serde(default, rename = "snipeTaskId")]
    pub snipe_task_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DepositRecord {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub user_id: String,
    #[serde(default, deserialize_with = "de_string_or_num")]
    pub amount: String,
    #[serde(default)]
    pub currency: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub paid_at: Option<String>,
    #[serde(default)]
    pub payment_url: Option<String>,
    #[serde(default)]
    pub pay_address: Option<String>,
    #[serde(default, deserialize_with = "de_opt_f64_lenient")]
    pub unique_amount: Option<f64>,
    #[serde(default, deserialize_with = "de_opt_f64_lenient")]
    pub usdt_amount: Option<f64>,
    #[serde(default, deserialize_with = "de_opt_string_or_num")]
    pub usdt_vnd_rate: Option<String>,
    #[serde(default)]
    pub wallet_code: Option<String>,
    #[serde(default)]
    pub network: Option<String>,
    #[serde(default)]
    pub expire_at: Option<String>,
    #[serde(default)]
    pub qr_payload: Option<String>,
    #[serde(default)]
    pub qr_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BankDepositRecord {
    #[serde(default)]
    pub id: String,
    #[serde(default, alias = "user_id")]
    pub user_id: String,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub amount: i64,
    #[serde(default)]
    pub content: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub bank_code: Option<String>,
    #[serde(default)]
    pub account_number: Option<String>,
    #[serde(default)]
    pub account_name: Option<String>,
    #[serde(default)]
    pub expires_at: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub paid_at: Option<String>,
    #[serde(default)]
    pub qr_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SseBankDepositEvent {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub status: String,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub amount: i64,
    #[serde(default)]
    pub content: String,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SniperTask {
    pub id: String,
    pub product_id: String,
    pub sku: String,
    pub product_name: String,
    pub enabled: bool,
    pub target_qty: i64,
    pub bought_qty: i64,
    pub batch_qty: i64,
    pub min_stock: i64,
    pub buy_available: bool,
    pub max_unit_price: Option<i64>,
    pub format_id: Option<String>,
    pub promo_code: Option<String>,
    pub auto_export: bool,
    pub stop_on_insufficient_balance: bool,
    pub status: String,
    pub last_error: Option<String>,
    pub last_triggered_at: Option<i64>,
    pub attempts: u64,
    pub orders_won: u64,
    #[serde(default)]
    pub session_id: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSniperInput {
    pub product_id: String,
    pub sku: String,
    pub product_name: String,
    pub target_qty: i64,
    pub batch_qty: Option<i64>,
    pub min_stock: Option<i64>,
    pub buy_available: bool,
    pub max_unit_price: Option<i64>,
    pub format_id: Option<String>,
    pub promo_code: Option<String>,
    pub auto_export: bool,
    pub stop_on_insufficient_balance: bool,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SniperLogEntry {
    pub id: String,
    pub ts: i64,
    pub level: String,
    pub task_id: Option<String>,
    pub sku: Option<String>,
    pub message: String,
    pub latency_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RealtimeStatus {
    pub mode: String,
    pub connected: bool,
    pub latency_ms: Option<u64>,
    pub last_event_at: Option<i64>,
    pub rate_used_60s: u32,
    pub rate_limit_60s: u32,
    pub sse_supported: bool,
    pub error: Option<String>,
}

impl Default for RealtimeStatus {
    fn default() -> Self {
        Self {
            mode: "disconnected".to_string(),
            connected: false,
            latency_ms: None,
            last_event_at: None,
            rate_used_60s: 0,
            rate_limit_60s: 1200,
            sse_supported: true,
            error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginResponse {
    pub profile: ProfileSummary,
    pub me: MeResponse,
    pub catalog: ProductsResponse,
    pub orders: Vec<OrderRecord>,
    pub tasks: Vec<SniperTask>,
    pub settings: AppSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FastBuyRequest {
    pub product_id: Option<String>,
    pub sku: Option<String>,
    pub quantity: i64,
    pub format_id: Option<String>,
    pub promo_code: Option<String>,
    pub auto_export: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FastBuyResponse {
    pub order: OrderRecord,
    pub latency_ms: u64,
    pub exported_path: Option<String>,
    pub new_balance: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BalancePushEvent {
    pub balance: String,
    pub delta: Option<String>,
    pub kind: Option<String>,
    pub note: Option<String>,
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockCompact {
    pub id: String,
    pub sku: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub category: String,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub stock: i64,
    #[serde(default, deserialize_with = "de_string_or_num")]
    pub price: String,
    #[serde(default, deserialize_with = "de_opt_string_or_num")]
    pub sale_price: Option<String>,
    #[serde(default)]
    pub sale_until: Option<String>,
    #[serde(default, deserialize_with = "de_i64_lenient")]
    pub sale_percent: i64,
    #[serde(default)]
    pub on_sale: bool,
    #[serde(default = "default_true")]
    pub active: bool,
    #[serde(default)]
    pub price_tiers: Vec<PriceTier>,
    #[serde(default)]
    pub format_enabled: bool,
    #[serde(default)]
    pub muse_live_check: bool,
    #[serde(default)]
    pub is_pack: bool,
    #[serde(default)]
    pub allowed_quantities: Option<Vec<i64>>,
    #[serde(default = "default_true")]
    pub apply_vip_discount: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SseHelloEvent {
    pub user: UserProfile,
    pub products: Vec<StockCompact>,
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SseStockEvent {
    pub products: Vec<StockCompact>,
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SseOrderEvent {
    pub order_id: String,
    pub status: String,
    pub product_id: String,
    pub quantity: i64,
    pub total: String,
    pub at: i64,
}
