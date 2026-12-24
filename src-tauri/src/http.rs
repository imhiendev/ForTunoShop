// c:\Users\ADMIN\Downloads\ForTunoShop\src-tauri\src\http.rs
// Language: Rust | Runtime: tokio + reqwest HTTP/2 | Target: TunoBot v1 API Client & Rate Governor
use crate::types::{BankDepositRecord, DepositRecord, MeResponse, OrderRecord, ProductsResponse};
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE};
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use uuid::Uuid;

const WINDOW: Duration = Duration::from_secs(60);
const POLL_SOFT_CAP: usize = 900;
const PRIORITY_HARD_CAP: usize = 1140;

#[derive(Debug, Clone)]
pub struct ApiError {
    pub status: u16,
    pub message: String,
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        if self.status > 0 {
            write!(f, "[HTTP {}] {}", self.status, self.message)
        } else {
            write!(f, "{}", self.message)
        }
    }
}

pub struct RateGovernor {
    stamps: Mutex<VecDeque<Instant>>,
}

impl RateGovernor {
    pub fn new() -> Self {
        Self {
            stamps: Mutex::new(VecDeque::with_capacity(1200)),
        }
    }

    fn prune(q: &mut VecDeque<Instant>, now: Instant) {
        while let Some(&front) = q.front() {
            if now.saturating_duration_since(front) >= WINDOW {
                q.pop_front();
            } else {
                break;
            }
        }
    }

    pub fn used_in_window(&self) -> u32 {
        let now = Instant::now();
        let Ok(mut q) = self.stamps.lock() else {
            return 0;
        };
        Self::prune(&mut q, now);
        q.len() as u32
    }

    pub fn try_acquire_poll(&self) -> bool {
        let now = Instant::now();
        let Ok(mut q) = self.stamps.lock() else {
            return false;
        };
        Self::prune(&mut q, now);
        if q.len() >= POLL_SOFT_CAP {
            return false;
        }
        q.push_back(now);
        true
    }

    pub fn acquire_priority(&self) -> Result<(), ApiError> {
        let now = Instant::now();
        let mut q = self.stamps.lock().map_err(|_| ApiError {
            status: 0,
            message: "Rate limiter lock poisoned".to_string(),
        })?;
        Self::prune(&mut q, now);
        if q.len() >= PRIORITY_HARD_CAP {
            return Err(ApiError {
                status: 429,
                message: "Đang sát giới hạn 1200 req/phút của server — tạm dừng bắn vài giây để tránh bị khóa IP.".to_string(),
            });
        }
        q.push_back(now);
        Ok(())
    }
}

#[derive(Clone)]
pub struct TunoClient {
    base_url: String,
    api_key: String,
    client: reqwest::Client,
    sse_client: reqwest::Client,
    governor: Arc<RateGovernor>,
}

impl TunoClient {
    pub fn new(base_url: &str, api_key: &str) -> Result<Self, String> {
        let clean_url = normalize_base_url(base_url)?;
        let clean_key = api_key.trim().to_string();
        if clean_key.is_empty() {
            return Err("API key không được để trống.".to_string());
        }

        let mut default_headers = HeaderMap::new();
        let auth_val = HeaderValue::from_str(&format!("Bearer {}", clean_key))
            .map_err(|_| "API key chứa ký tự không hợp lệ.".to_string())?;
        default_headers.insert(AUTHORIZATION, auth_val);

        let client = reqwest::Client::builder()
            .default_headers(default_headers.clone())
            .user_agent("TunoShopSniper/1.0")
            .gzip(true)
            .tcp_nodelay(true)
            .pool_max_idle_per_host(8)
            .pool_idle_timeout(Duration::from_secs(90))
            .http2_adaptive_window(true)
            .http2_keep_alive_interval(Some(Duration::from_secs(15)))
            .http2_keep_alive_timeout(Duration::from_secs(10))
            .http2_keep_alive_while_idle(true)
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| format!("HTTP client init failed: {e}"))?;

        let sse_client = reqwest::Client::builder()
            .default_headers(default_headers)
            .user_agent("TunoShopSniper/1.0")
            .tcp_nodelay(true)
            .connect_timeout(Duration::from_secs(10))
            .build()
            .map_err(|e| format!("SSE client init failed: {e}"))?;

        Ok(Self {
            base_url: clean_url,
            api_key: clean_key,
            client,
            sse_client,
            governor: Arc::new(RateGovernor::new()),
        })
    }

    pub fn api_key(&self) -> &str {
        &self.api_key
    }

    pub fn rate_used(&self) -> u32 {
        self.governor.used_in_window()
    }

    async fn parse_json<T: serde::de::DeserializeOwned>(resp: reqwest::Response) -> Result<T, ApiError> {
        let status = resp.status().as_u16();
        let text = resp.text().await.map_err(|e| ApiError {
            status,
            message: format!("Lỗi đọc phản hồi: {e}"),
        })?;
        if !(200..300).contains(&status) {
            let msg = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(|s| s.to_string()))
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| {
                    if text.trim().is_empty() {
                        format!("Server trả về mã {status}")
                    } else {
                        text.chars().take(240).collect()
                    }
                });
            return Err(ApiError {
                status,
                message: msg,
            });
        }
        serde_json::from_str::<T>(&text).map_err(|e| ApiError {
            status,
            message: format!("Không parse được JSON từ server: {e}"),
        })
    }

    pub async fn get_me(&self, is_poll: bool) -> Result<(MeResponse, u64), ApiError> {
        if is_poll {
            if !self.governor.try_acquire_poll() {
                return Err(ApiError {
                    status: 429,
                    message: "Local poll rate cap reached".to_string(),
                });
            }
        } else {
            self.governor.acquire_priority()?;
        }
        let t0 = Instant::now();
        let resp = self
            .client
            .get(format!("{}/api/v1/me", self.base_url))
            .send()
            .await
            .map_err(map_net_err)?;
        let latency = t0.elapsed().as_millis() as u64;
        let data = Self::parse_json::<MeResponse>(resp).await?;
        Ok((data, latency))
    }

    pub async fn get_products(&self, qty: Option<i64>, is_poll: bool) -> Result<(ProductsResponse, u64), ApiError> {
        if is_poll {
            if !self.governor.try_acquire_poll() {
                return Err(ApiError {
                    status: 429,
                    message: "Local poll rate cap reached".to_string(),
                });
            }
        } else {
            self.governor.acquire_priority()?;
        }
        let mut url = format!("{}/api/v1/products", self.base_url);
        if let Some(q) = qty.filter(|&v| v > 1) {
            url.push_str(&format!("?qty={q}"));
        }
        let t0 = Instant::now();
        let resp = self.client.get(url).send().await.map_err(map_net_err)?;
        let latency = t0.elapsed().as_millis() as u64;
        let data = Self::parse_json::<ProductsResponse>(resp).await?;
        Ok((data, latency))
    }

    pub async fn get_orders(&self) -> Result<Vec<OrderRecord>, ApiError> {
        self.governor.acquire_priority()?;
        #[derive(serde::Deserialize)]
        struct OrdersResp {
            #[serde(default)]
            orders: Vec<OrderRecord>,
        }
        let resp = self
            .client
            .get(format!("{}/api/v1/orders", self.base_url))
            .timeout(Duration::from_secs(30))
            .send()
            .await
            .map_err(map_net_err)?;
        Ok(Self::parse_json::<OrdersResp>(resp).await?.orders)
    }

    pub async fn get_order(&self, order_id: &str, is_poll: bool) -> Result<OrderRecord, ApiError> {
        if is_poll {
            if !self.governor.try_acquire_poll() {
                return Err(ApiError {
                    status: 429,
                    message: "Local poll rate cap reached".to_string(),
                });
            }
        } else {
            self.governor.acquire_priority()?;
        }
        #[derive(serde::Deserialize)]
        struct OneOrderResp {
            order: OrderRecord,
        }
        let resp = self
            .client
            .get(format!("{}/api/v1/orders/{}", self.base_url, order_id))
            .timeout(Duration::from_secs(20))
            .send()
            .await
            .map_err(map_net_err)?;
        Ok(Self::parse_json::<OneOrderResp>(resp).await?.order)
    }

    /// Places an order with deterministic `Idempotency-Key` safe retries on network/502/503/504 errors.
    pub async fn place_order(
        &self,
        product_id: Option<&str>,
        sku: Option<&str>,
        quantity: i64,
        format_id: Option<&str>,
        promo_code: Option<&str>,
    ) -> Result<(OrderRecord, u64), ApiError> {
        let idem_key = Uuid::new_v4().to_string();
        let mut payload = serde_json::Map::new();
        if let Some(pid) = product_id.filter(|s| !s.trim().is_empty()) {
            payload.insert("productId".to_string(), json!(pid.trim()));
        } else if let Some(s) = sku.filter(|s| !s.trim().is_empty()) {
            payload.insert("sku".to_string(), json!(s.trim()));
        } else {
            return Err(ApiError {
                status: 400,
                message: "Thiếu productId hoặc sku.".to_string(),
            });
        }
        payload.insert("quantity".to_string(), json!(quantity));
        if let Some(fmt) = format_id.filter(|s| !s.trim().is_empty()) {
            payload.insert("formatId".to_string(), json!(fmt.trim()));
        }
        if let Some(promo) = promo_code.filter(|s| !s.trim().is_empty()) {
            payload.insert("promoCode".to_string(), json!(promo.trim()));
        }
        let body = Value::Object(payload);

        #[derive(serde::Deserialize)]
        struct CreateOrderResp {
            order: OrderRecord,
        }

        let mut last_err = ApiError {
            status: 0,
            message: "Không thể gửi đơn hàng".to_string(),
        };

        for attempt in 0..=2 {
            self.governor.acquire_priority()?;
            let t0 = Instant::now();
            let send_res = self
                .client
                .post(format!("{}/api/v1/orders", self.base_url))
                .header("Idempotency-Key", &idem_key)
                .header(CONTENT_TYPE, "application/json")
                .timeout(Duration::from_secs(125))
                .json(&body)
                .send()
                .await;

            match send_res {
                Ok(resp) => {
                    let latency = t0.elapsed().as_millis() as u64;
                    match Self::parse_json::<CreateOrderResp>(resp).await {
                        Ok(parsed) => return Ok((parsed.order, latency)),
                        Err(err) => {
                            let should_retry = attempt < 2 && matches!(err.status, 502 | 503 | 504);
                            last_err = err;
                            if !should_retry {
                                return Err(last_err);
                            }
                        }
                    }
                }
                Err(net_err) => {
                    last_err = map_net_err(net_err);
                    if attempt >= 2 {
                        return Err(last_err);
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(120 * (attempt as u64 + 1))).await;
        }
        Err(last_err)
    }

    pub async fn get_deposits(&self) -> Result<Vec<DepositRecord>, ApiError> {
        self.governor.acquire_priority()?;
        #[derive(serde::Deserialize)]
        struct DepList {
            #[serde(default)]
            deposits: Vec<DepositRecord>,
        }
        let resp = self
            .client
            .get(format!("{}/api/v1/deposits", self.base_url))
            .send()
            .await
            .map_err(map_net_err)?;
        Ok(Self::parse_json::<DepList>(resp).await?.deposits)
    }

    pub async fn create_deposit(&self, usdt: &str, wallet_code: Option<&str>) -> Result<DepositRecord, ApiError> {
        self.governor.acquire_priority()?;
        let idem_key = Uuid::new_v4().to_string();
        let mut payload = serde_json::Map::new();
        payload.insert("usdt".to_string(), json!(usdt.trim()));
        if let Some(wc) = wallet_code.filter(|s| !s.trim().is_empty()) {
            payload.insert("walletCode".to_string(), json!(wc.trim()));
        }
        #[derive(serde::Deserialize)]
        struct OneDep {
            deposit: DepositRecord,
        }
        let resp = self
            .client
            .post(format!("{}/api/v1/deposits", self.base_url))
            .header("Idempotency-Key", idem_key)
            .json(&Value::Object(payload))
            .send()
            .await
            .map_err(map_net_err)?;
        Ok(Self::parse_json::<OneDep>(resp).await?.deposit)
    }

    pub async fn refresh_deposit(&self, deposit_id: &str) -> Result<DepositRecord, ApiError> {
        self.governor.acquire_priority()?;
        #[derive(serde::Deserialize)]
        struct OneDep {
            deposit: DepositRecord,
        }
        let resp = self
            .client
            .post(format!("{}/api/v1/deposits/{}/refresh", self.base_url, deposit_id))
            .json(&json!({}))
            .send()
            .await
            .map_err(map_net_err)?;
        Ok(Self::parse_json::<OneDep>(resp).await?.deposit)
    }

    pub async fn get_bank_deposits(&self) -> Result<Vec<BankDepositRecord>, ApiError> {
        self.governor.acquire_priority()?;
        #[derive(serde::Deserialize)]
        struct BankDepList {
            #[serde(default)]
            deposits: Vec<BankDepositRecord>,
        }
        let resp = self
            .client
            .get(format!("{}/api/v1/bank-deposits", self.base_url))
            .send()
            .await
            .map_err(map_net_err)?;
        Ok(Self::parse_json::<BankDepList>(resp).await?.deposits)
    }

    pub async fn get_bank_deposit(&self, deposit_id: &str, is_poll: bool) -> Result<BankDepositRecord, ApiError> {
        if is_poll {
            if !self.governor.try_acquire_poll() {
                return Err(ApiError {
                    status: 429,
                    message: "Local poll rate cap reached".to_string(),
                });
            }
        } else {
            self.governor.acquire_priority()?;
        }
        #[derive(serde::Deserialize)]
        struct OneBankDep {
            deposit: BankDepositRecord,
        }
        let resp = self
            .client
            .get(format!("{}/api/v1/bank-deposits/{}", self.base_url, deposit_id))
            .send()
            .await
            .map_err(map_net_err)?;
        Ok(Self::parse_json::<OneBankDep>(resp).await?.deposit)
    }

    pub async fn create_bank_deposit(&self, amount: i64) -> Result<BankDepositRecord, ApiError> {
        self.governor.acquire_priority()?;
        let idem_key = Uuid::new_v4().to_string();
        #[derive(serde::Deserialize)]
        struct OneBankDep {
            deposit: BankDepositRecord,
        }
        let resp = self
            .client
            .post(format!("{}/api/v1/bank-deposits", self.base_url))
            .header("Idempotency-Key", idem_key)
            .json(&json!({ "amount": amount }))
            .send()
            .await
            .map_err(map_net_err)?;
        Ok(Self::parse_json::<OneBankDep>(resp).await?.deposit)
    }

    pub async fn cancel_bank_deposit(&self, deposit_id: &str) -> Result<(), ApiError> {
        self.governor.acquire_priority()?;
        let resp = self
            .client
            .post(format!("{}/api/v1/bank-deposits/{}/cancel", self.base_url, deposit_id))
            .json(&json!({}))
            .send()
            .await
            .map_err(map_net_err)?;
        let _ = Self::parse_json::<Value>(resp).await?;
        Ok(())
    }

    pub async fn refresh_bank_deposit(&self, deposit_id: &str) -> Result<BankDepositRecord, ApiError> {
        self.governor.acquire_priority()?;
        #[derive(serde::Deserialize)]
        struct OneBankDep {
            deposit: BankDepositRecord,
        }
        let resp = self
            .client
            .post(format!("{}/api/v1/bank-deposits/{}/refresh", self.base_url, deposit_id))
            .json(&json!({}))
            .send()
            .await
            .map_err(map_net_err)?;
        Ok(Self::parse_json::<OneBankDep>(resp).await?.deposit)
    }

    pub async fn open_sse_stream(&self) -> Result<(reqwest::Response, u64), ApiError> {
        self.governor.acquire_priority()?;
        let t0 = Instant::now();
        let resp = self
            .sse_client
            .get(format!("{}/api/v1/events", self.base_url))
            .header(ACCEPT, "text/event-stream")
            .send()
            .await
            .map_err(map_net_err)?;
        let latency = t0.elapsed().as_millis() as u64;
        let status = resp.status().as_u16();
        if status != 200 {
            let text = resp.text().await.unwrap_or_default();
            let msg = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(|s| s.to_string()))
                .unwrap_or_else(|| format!("SSE HTTP {status}"));
            return Err(ApiError {
                status,
                message: msg,
            });
        }
        Ok((resp, latency))
    }
}

fn map_net_err(e: reqwest::Error) -> ApiError {
    ApiError {
        status: 0,
        message: if e.is_timeout() {
            "Kết nối hết thời gian chờ (timeout).".to_string()
        } else if e.is_connect() {
            format!("Không thể kết nối tới server: {e}")
        } else {
            format!("Lỗi mạng: {e}")
        },
    }
}

pub fn normalize_base_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Ok(crate::types::DEFAULT_BASE_URL.to_string());
    }
    let with_scheme = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    let parsed = reqwest::Url::parse(&with_scheme)
        .map_err(|_| "URL server không hợp lệ (vd: https://tunoshop.site).".to_string())?;
    let host = parsed.host_str().ok_or("URL thiếu tên miền.")?;
    let mut origin = format!("{}://{}", parsed.scheme(), host);
    if let Some(port) = parsed.port() {
        origin.push_str(&format!(":{port}"));
    }
    Ok(origin)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_url_strips_paths() {
        assert_eq!(normalize_base_url("").unwrap(), "https://tunoshop.site");
        assert_eq!(normalize_base_url("tunoshop.site/api/v1/me").unwrap(), "https://tunoshop.site");
        assert_eq!(normalize_base_url("http://127.0.0.1:3000/").unwrap(), "http://127.0.0.1:3000");
    }

    #[test]
    fn rate_governor_reserves_priority_headroom_above_poll_cap() {
        let gov = RateGovernor::new();
        for _ in 0..POLL_SOFT_CAP {
            assert!(gov.try_acquire_poll());
        }
        assert!(!gov.try_acquire_poll());
        // Priority purchase still succeeds even after polling hits soft cap
        assert!(gov.acquire_priority().is_ok());
    }
}
