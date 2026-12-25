// c:\Users\ADMIN\Downloads\ForTunoShop\src-tauri\src\engine.rs
// Language: Rust | Runtime: tokio + Tauri v2 Events | Target: Realtime SSE + Sniper + Pending Order Engine
use crate::db::LocalDb;
use crate::http::TunoClient;
use crate::types::{
    AppSettings, BalancePushEvent, OrderRecord, Product, RealtimeStatus, SniperLogEntry,
    SniperTask, SseBankDepositEvent, SseHelloEvent, SseOrderEvent, SseStockEvent, StockCompact,
    UserProfile,
};
use chrono::Utc;
use futures_util::StreamExt;
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::sync::{watch, Mutex, RwLock};
use uuid::Uuid;

const MAX_LOGS: usize = 300;

pub struct SessionRuntime {
    pub profile_id: String,
    pub client: TunoClient,
    pub user: RwLock<UserProfile>,
    pub products: RwLock<HashMap<String, Product>>,
    pub tasks: RwLock<Vec<SniperTask>>,
    pub buying_tasks: Mutex<HashSet<String>>,
    pub status: RwLock<RealtimeStatus>,
    pub logs: Mutex<VecDeque<SniperLogEntry>>,
    pub stop_tx: watch::Sender<bool>,
}

impl SessionRuntime {
    pub fn new(
        profile_id: String,
        client: TunoClient,
        user: UserProfile,
        products_list: Vec<Product>,
        tasks: Vec<SniperTask>,
    ) -> Arc<Self> {
        let (stop_tx, _stop_rx) = watch::channel(false);
        let mut map = HashMap::with_capacity(products_list.len());
        for p in products_list {
            map.insert(p.id.clone(), p);
        }
        Arc::new(Self {
            profile_id,
            client,
            user: RwLock::new(user),
            products: RwLock::new(map),
            tasks: RwLock::new(tasks),
            buying_tasks: Mutex::new(HashSet::new()),
            status: RwLock::new(RealtimeStatus::default()),
            logs: Mutex::new(VecDeque::with_capacity(MAX_LOGS)),
            stop_tx,
        })
    }

    pub fn shutdown(&self) {
        let _ = self.stop_tx.send(true);
    }

    pub async fn push_log(
        &self,
        app: &AppHandle,
        level: &str,
        task_id: Option<String>,
        sku: Option<String>,
        message: String,
        latency_ms: Option<u64>,
    ) {
        let entry = SniperLogEntry {
            id: Uuid::new_v4().to_string(),
            ts: Utc::now().timestamp_millis(),
            level: level.to_string(),
            task_id,
            sku,
            message,
            latency_ms,
        };
        {
            let mut logs = self.logs.lock().await;
            if logs.len() >= MAX_LOGS {
                logs.pop_front();
            }
            logs.push_back(entry.clone());
        }
        let _ = app.emit("sniper:log", &entry);
    }

    pub async fn list_logs(&self) -> Vec<SniperLogEntry> {
        let logs = self.logs.lock().await;
        logs.iter().cloned().collect()
    }

    pub async fn emit_status(&self, app: &AppHandle) {
        let mut st = self.status.write().await;
        st.rate_used_60s = self.client.rate_used();
        let snap = st.clone();
        drop(st);
        let _ = app.emit("realtime:status", &snap);
    }

    pub async fn has_armed_tasks(&self) -> bool {
        let tasks = self.tasks.read().await;
        tasks
            .iter()
            .any(|t| t.enabled && t.bought_qty < t.target_qty && t.status != "completed")
    }

    pub async fn apply_compact_stocks(&self, compact: &[StockCompact]) -> (Vec<Product>, bool) {
        let mut map = self.products.write().await;
        let mut updated = Vec::with_capacity(compact.len());
        let mut needs_catalog_refresh = false;
        let seen_ids: HashSet<&str> = compact.iter().map(|c| c.id.as_str()).collect();
        for c in compact {
            if let Some(existing) = map.get_mut(&c.id) {
                existing.stock = c.stock;
                existing.active = c.active;
                existing.is_pack = c.is_pack;
                existing.allowed_quantities = c.allowed_quantities.clone();
                // Detect base list price / sale change without clobbering user's personalized price
                let cur_list = existing.list_price.as_deref().unwrap_or(&existing.price);
                if (!c.price.is_empty() && c.price != cur_list) || existing.sale_price != c.sale_price {
                    needs_catalog_refresh = true;
                }
                updated.push(existing.clone());
            } else {
                needs_catalog_refresh = true;
                let prod = Product {
                    id: c.id.clone(),
                    sku: c.sku.clone(),
                    name: c.name.clone(),
                    name_en: String::new(),
                    description: String::new(),
                    description_en: String::new(),
                    category: c.category.clone(),
                    category_en: String::new(),
                    price: c.price.clone(),
                    list_price: None,
                    unit_price: Some(c.price.clone()),
                    stock: c.stock,
                    sold: 0,
                    active: c.active,
                    price_tiers: c.price_tiers.clone(),
                    format_enabled: c.format_enabled,
                    muse_live_check: c.muse_live_check,
                    warranty_hours: 24,
                    sale_price: c.sale_price.clone(),
                    sale_until: c.sale_until.clone(),
                    sale_percent: c.sale_percent,
                    on_sale: c.on_sale,
                    apply_vip_discount: c.apply_vip_discount,
                    is_pack: c.is_pack,
                    allowed_quantities: c.allowed_quantities.clone(),
                    cookie_format_supported: c.muse_live_check,
                    custom_price: false,
                    discount_percent: None,
                };
                map.insert(prod.id.clone(), prod.clone());
                updated.push(prod);
            }
        }
        // Mark products removed/deactivated on server as inactive so snipers never fire on stale entries
        for (id, prod) in map.iter_mut() {
            if !seen_ids.contains(id.as_str()) && prod.active {
                prod.active = false;
                prod.stock = 0;
                updated.push(prod.clone());
            }
        }
        (updated, needs_catalog_refresh)
    }

    pub async fn replace_products(&self, products_list: Vec<Product>) {
        let mut map = self.products.write().await;
        map.clear();
        for p in products_list {
            map.insert(p.id.clone(), p);
        }
    }
}

pub fn sanitize_filename(input: &str) -> String {
    let cleaned: String = input
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('_');
    if trimmed.is_empty() {
        "order".to_string()
    } else {
        trimmed.chars().take(48).collect()
    }
}

pub fn export_order_to_dir(order: &OrderRecord, dir: &Path) -> Result<PathBuf, String> {
    if order.items.is_empty() {
        return Err("Đơn hàng chưa có dữ liệu items để xuất.".to_string());
    }
    std::fs::create_dir_all(dir).map_err(|e| format!("Không tạo được thư mục xuất file: {e}"))?;
    let prod = sanitize_filename(&order.product_name);
    let short_id: String = order.id.chars().take(8).collect();
    let filename = format!("{prod}_x{}_{short_id}.txt", order.quantity);
    let path = dir.join(filename);
    let content = format!("{}\n", order.items.join("\n"));
    std::fs::write(&path, content.as_bytes())
        .map_err(|e| format!("Ghi file đơn hàng thất bại: {e}"))?;
    Ok(path)
}

pub fn export_session_to_dir(
    session_id: &str,
    label: &str,
    orders: &[OrderRecord],
    dir: &Path,
) -> Result<PathBuf, String> {
    let mut lines: Vec<&str> = Vec::new();
    for o in orders {
        for item in &o.items {
            lines.push(item.as_str());
        }
    }
    if lines.is_empty() {
        return Err("Phiên snipe chưa có dữ liệu items để xuất.".to_string());
    }
    std::fs::create_dir_all(dir).map_err(|e| format!("Không tạo được thư mục xuất file: {e}"))?;
    let safe_label = sanitize_filename(label);
    let short_sid: String = session_id.chars().take(8).collect();
    let filename = format!("snipe_{safe_label}_{short_sid}.txt");
    let path = dir.join(filename);
    let content = format!("{}\n", lines.join("\n"));
    let tmp = dir.join(format!(".snipe_{short_sid}_{}.tmp", Uuid::new_v4().simple()));
    if std::fs::write(&tmp, content.as_bytes()).is_ok() {
        if std::fs::rename(&tmp, &path).is_ok() {
            return Ok(path);
        }
        let _ = std::fs::remove_file(&tmp);
    }
    std::fs::write(&path, content.as_bytes())
        .map_err(|e| format!("Ghi file gom phiên thất bại: {e}"))?;
    Ok(path)
}

pub fn export_orders_to_path(orders: &[OrderRecord], path: &Path, format: &str) -> Result<usize, String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Không tạo được thư mục đích: {e}"))?;
        }
    }
    let fmt = format.trim().to_lowercase();
    let mut item_count = 0usize;
    let output = match fmt.as_str() {
        "json" => {
            item_count = orders.iter().map(|o| o.items.len()).sum();
            serde_json::to_string_pretty(orders)
                .map_err(|e| format!("Lỗi chuyển JSON: {e}"))?
        }
        "csv" => {
            let mut lines = vec!["order_id,created_at,product_name,status,total_vnd,item".to_string()];
            for o in orders {
                if o.items.is_empty() {
                    lines.push(format!(
                        "{},{},{},{},{},\"\"",
                        csv_esc(&o.id),
                        csv_esc(&o.created_at),
                        csv_esc(&o.product_name),
                        csv_esc(&o.status),
                        csv_esc(&o.total),
                    ));
                } else {
                    for item in &o.items {
                        item_count += 1;
                        lines.push(format!(
                            "{},{},{},{},{},{}",
                            csv_esc(&o.id),
                            csv_esc(&o.created_at),
                            csv_esc(&o.product_name),
                            csv_esc(&o.status),
                            csv_esc(&o.total),
                            csv_esc(item),
                        ));
                    }
                }
            }
            lines.join("\n")
        }
        _ => {
            let mut all_lines = Vec::new();
            for o in orders {
                for item in &o.items {
                    item_count += 1;
                    all_lines.push(item.as_str());
                }
            }
            if all_lines.is_empty() {
                String::new()
            } else {
                format!("{}\n", all_lines.join("\n"))
            }
        }
    };
    std::fs::write(path, output.as_bytes()).map_err(|e| format!("Ghi file thất bại: {e}"))?;
    Ok(item_count)
}

fn csv_esc(s: &str) -> String {
    let escaped = s.replace('"', "\"\"");
    format!("\"{escaped}\"")
}

pub fn start_session_workers(
    app: AppHandle,
    db: Arc<LocalDb>,
    settings: Arc<RwLock<AppSettings>>,
    runtime: Arc<SessionRuntime>,
) {
    // 1. SSE Realtime Stream Task
    {
        let app_c = app.clone();
        let db_c = db.clone();
        let settings_c = settings.clone();
        let rt_c = runtime.clone();
        tokio::spawn(async move {
            run_sse_loop(app_c, db_c, settings_c, rt_c).await;
        });
    }

    // 2. Adaptive Fallback Polling + Pending Order Reconciler
    {
        let app_c = app.clone();
        let db_c = db.clone();
        let settings_c = settings.clone();
        let rt_c = runtime.clone();
        tokio::spawn(async move {
            run_poll_and_reconcile_loop(app_c, db_c, settings_c, rt_c).await;
        });
    }
}

async fn run_sse_loop(
    app: AppHandle,
    db: Arc<LocalDb>,
    settings: Arc<RwLock<AppSettings>>,
    rt: Arc<SessionRuntime>,
) {
    let mut stop_rx = rt.stop_tx.subscribe();
    let mut backoff_ms: u64 = 1000;

    loop {
        if *stop_rx.borrow() {
            break;
        }
        {
            let mut st = rt.status.write().await;
            if !st.sse_supported {
                st.mode = "polling".to_string();
                st.connected = true;
                drop(st);
                rt.emit_status(&app).await;
                break;
            }
            st.mode = "connecting".to_string();
            st.connected = false;
        }
        rt.emit_status(&app).await;

        let connect_res = tokio::select! {
            _ = stop_rx.changed() => break,
            res = rt.client.open_sse_stream() => res,
        };

        match connect_res {
            Ok((resp, latency_ms)) => {
                backoff_ms = 1000;
                {
                    let mut st = rt.status.write().await;
                    st.mode = "sse".to_string();
                    st.connected = true;
                    st.latency_ms = Some(latency_ms);
                    st.last_event_at = Some(Utc::now().timestamp_millis());
                    st.error = None;
                }
                rt.emit_status(&app).await;
                rt.push_log(
                    &app,
                    "info",
                    None,
                    None,
                    format!("Đã kết nối luồng SSE realtime ({latency_ms}ms) — phát hiện hàng về 0ms."),
                    Some(latency_ms),
                )
                .await;

                let mut stream = resp.bytes_stream();
                let mut buf = String::new();

                loop {
                    let next_chunk = tokio::select! {
                        _ = stop_rx.changed() => break,
                        chunk = stream.next() => chunk,
                    };
                    let Some(chunk_res) = next_chunk else {
                        break;
                    };
                    match chunk_res {
                        Ok(bytes) => {
                            let text = String::from_utf8_lossy(&bytes);
                            buf.push_str(&text);
                            // Normalize CRLF -> LF for reliable frame splitting
                            if buf.contains('\r') {
                                buf = buf.replace('\r', "");
                            }
                            while let Some(pos) = buf.find("\n\n") {
                                let raw_frame = buf[..pos].to_string();
                                buf.drain(..pos + 2);
                                handle_sse_frame(&app, &db, &settings, &rt, &raw_frame).await;
                            }
                        }
                        Err(e) => {
                            let mut st = rt.status.write().await;
                            st.connected = false;
                            st.mode = "reconnecting".to_string();
                            st.error = Some(format!("Mất kết nối SSE: {e}"));
                            drop(st);
                            rt.emit_status(&app).await;
                            break;
                        }
                    }
                }
            }
            Err(err) => {
                if err.status == 404 || err.status == 405 {
                    let mut st = rt.status.write().await;
                    st.sse_supported = false;
                    st.mode = "polling".to_string();
                    st.connected = true;
                    st.error = None;
                    drop(st);
                    rt.emit_status(&app).await;
                    rt.push_log(
                        &app,
                        "warn",
                        None,
                        None,
                        "Server chưa bật /api/v1/events — tự động chuyển sang chế độ Adaptive Polling.".to_string(),
                        None,
                    )
                    .await;
                    break;
                }
                if err.status == 401 || err.status == 403 {
                    let mut st = rt.status.write().await;
                    st.connected = false;
                    st.mode = "auth_error".to_string();
                    st.error = Some(err.message.clone());
                    drop(st);
                    rt.emit_status(&app).await;
                    rt.push_log(
                        &app,
                        "error",
                        None,
                        None,
                        format!("Lỗi xác thực API key: {}", err.message),
                        None,
                    )
                    .await;
                    break;
                }
                {
                    let mut st = rt.status.write().await;
                    st.connected = false;
                    st.mode = "reconnecting".to_string();
                    st.error = Some(err.message.clone());
                }
                rt.emit_status(&app).await;
            }
        }

        if *stop_rx.borrow() {
            break;
        }
        tokio::select! {
            _ = stop_rx.changed() => break,
            _ = tokio::time::sleep(std::time::Duration::from_millis(backoff_ms)) => {}
        }
        backoff_ms = (backoff_ms * 2).min(10_000);
    }
}

async fn handle_sse_frame(
    app: &AppHandle,
    db: &Arc<LocalDb>,
    settings: &Arc<RwLock<AppSettings>>,
    rt: &Arc<SessionRuntime>,
    raw: &str,
) {
    let mut event_name = String::from("message");
    let mut data_lines: Vec<&str> = Vec::new();
    let mut got_comment = false;

    for line in raw.lines() {
        if line.is_empty() {
            continue;
        }
        if line.starts_with(':') {
            got_comment = true;
            continue;
        }
        if let Some(rest) = line.strip_prefix("event:") {
            event_name = rest.trim().to_string();
        } else if let Some(rest) = line.strip_prefix("data:") {
            data_lines.push(rest.trim());
        }
    }

    let now = Utc::now().timestamp_millis();
    {
        let mut st = rt.status.write().await;
        st.last_event_at = Some(now);
        st.rate_used_60s = rt.client.rate_used();
    }

    if data_lines.is_empty() {
        if got_comment {
            rt.emit_status(app).await;
        }
        return;
    }
    let json_payload = data_lines.join("\n");

    match event_name.as_str() {
        "hello" => {
            if let Ok(hello) = serde_json::from_str::<SseHelloEvent>(&json_payload) {
                {
                    let mut u = rt.user.write().await;
                    *u = hello.user.clone();
                }
                let (updated, need_refresh) = rt.apply_compact_stocks(&hello.products).await;
                let _ = app.emit(
                    "realtime:balance",
                    &BalancePushEvent {
                        balance: hello.user.balance.clone(),
                        delta: None,
                        kind: Some("sync".to_string()),
                        note: None,
                        at: hello.at,
                    },
                );
                let _ = app.emit("realtime:stock", &updated);
                if need_refresh {
                    let app_c = app.clone();
                    let rt_c = rt.clone();
                    tokio::spawn(async move {
                        if let Ok((cat, _)) = rt_c.client.get_products(None, true).await {
                            rt_c.replace_products(cat.products.clone()).await;
                            let _ = app_c.emit("realtime:stock", &cat.products);
                        }
                    });
                }
                evaluate_snipers(app.clone(), db.clone(), settings.clone(), rt.clone()).await;
            }
        }
        "stock" => {
            if let Ok(ev) = serde_json::from_str::<SseStockEvent>(&json_payload) {
                let (updated, need_refresh) = rt.apply_compact_stocks(&ev.products).await;
                let _ = app.emit("realtime:stock", &updated);
                if need_refresh {
                    let app_c = app.clone();
                    let rt_c = rt.clone();
                    tokio::spawn(async move {
                        if let Ok((cat, _)) = rt_c.client.get_products(None, true).await {
                            rt_c.replace_products(cat.products.clone()).await;
                            let _ = app_c.emit("realtime:stock", &cat.products);
                        }
                    });
                }
                evaluate_snipers(app.clone(), db.clone(), settings.clone(), rt.clone()).await;
            }
        }
        "balance" => {
            if let Ok(ev) = serde_json::from_str::<BalancePushEvent>(&json_payload) {
                {
                    let mut u = rt.user.write().await;
                    u.balance = ev.balance.clone();
                }
                let _ = app.emit("realtime:balance", &ev);
                // Balance top-up might unblock a paused/armed sniper task
                evaluate_snipers(app.clone(), db.clone(), settings.clone(), rt.clone()).await;
            }
        }
        "order" => {
            if let Ok(ev) = serde_json::from_str::<SseOrderEvent>(&json_payload) {
                if !ev.order_id.is_empty() {
                    let app_c = app.clone();
                    let db_c = db.clone();
                    let settings_c = settings.clone();
                    let rt_c = rt.clone();
                    tokio::spawn(async move {
                        if let Ok(mut ord) = rt_c.client.get_order(&ev.order_id, true).await {
                            let (existing_export, existing_sid, existing_tid) =
                                db_c.get_order_local_meta(&ord.id).unwrap_or((None, None, None));
                            ord.snipe_session_id = existing_sid;
                            ord.snipe_task_id = existing_tid;
                            if existing_export.is_some() {
                                ord.exported_path = existing_export;
                            }
                            let _ = db_c.upsert_orders(&rt_c.profile_id, &[ord.clone()]);

                            // Skip single-order export while an in-flight sniper task for this product is finishing
                            let sniper_inflight = {
                                let inflight = rt_c.buying_tasks.lock().await;
                                if inflight.is_empty() {
                                    false
                                } else {
                                    let tasks = rt_c.tasks.read().await;
                                    tasks.iter().any(|t| t.product_id == ord.product_id && inflight.contains(&t.id))
                                }
                            };

                            if !sniper_inflight && ord.status == "delivered" && !ord.items.is_empty() {
                                let cfg = settings_c.read().await.clone();
                                if cfg.auto_export_enabled {
                                    if let Some(dir) = cfg.auto_export_dir.as_deref().filter(|s| !s.trim().is_empty()) {
                                        if let Some(ref sid) = ord.snipe_session_id {
                                            if let Ok(sess_orders) = db_c.list_orders_by_snipe_session(&rt_c.profile_id, sid) {
                                                if let Ok(saved) = export_session_to_dir(sid, &ord.product_name, &sess_orders, Path::new(dir)) {
                                                    let ps = saved.to_string_lossy().to_string();
                                                    let _ = db_c.set_session_exported_path(&rt_c.profile_id, sid, &ps);
                                                    ord.exported_path = Some(ps);
                                                }
                                            }
                                        } else if ord.exported_path.is_none() {
                                            if let Ok(saved) = export_order_to_dir(&ord, Path::new(dir)) {
                                                let ps = saved.to_string_lossy().to_string();
                                                let _ = db_c.set_order_exported_path(&ord.id, &ps);
                                                ord.exported_path = Some(ps);
                                            }
                                        }
                                    }
                                }
                            }
                            let _ = app_c.emit("orders:updated", &ord);
                        }
                    });
                }
            }
        }
        "bank_deposit" => {
            if let Ok(ev) = serde_json::from_str::<SseBankDepositEvent>(&json_payload) {
                let _ = app.emit("realtime:bank_deposit", &ev);
            }
        }
        _ => {}
    }
}

async fn run_poll_and_reconcile_loop(
    app: AppHandle,
    db: Arc<LocalDb>,
    settings: Arc<RwLock<AppSettings>>,
    rt: Arc<SessionRuntime>,
) {
    let mut stop_rx = rt.stop_tx.subscribe();
    let mut last_stock_poll = tokio::time::Instant::now();
    let mut last_me_poll = tokio::time::Instant::now();
    let mut last_pending_poll = tokio::time::Instant::now();

    loop {
        if *stop_rx.borrow() {
            break;
        }
        let cfg = settings.read().await.clone();
        let armed = rt.has_armed_tasks().await;
        let sse_live = {
            let st = rt.status.read().await;
            st.mode == "sse" && st.connected
        };

        let stock_interval_ms = if sse_live {
            15_000
        } else if armed {
            cfg.poll_interval_ms.clamp(250, 10_000)
        } else {
            4_000
        };

        let me_interval_ms = if sse_live { 30_000 } else { 5_000 };
        let now = tokio::time::Instant::now();

        if now.duration_since(last_stock_poll).as_millis() as u64 >= stock_interval_ms {
            last_stock_poll = now;
            if let Ok((catalog, latency_ms)) = rt.client.get_products(None, true).await {
                rt.replace_products(catalog.products.clone()).await;
                {
                    let mut st = rt.status.write().await;
                    st.latency_ms = Some(latency_ms);
                    st.last_event_at = Some(Utc::now().timestamp_millis());
                    if !st.sse_supported {
                        st.mode = "polling".to_string();
                        st.connected = true;
                    }
                }
                rt.emit_status(&app).await;
                let _ = app.emit("realtime:stock", &catalog.products);
                evaluate_snipers(app.clone(), db.clone(), settings.clone(), rt.clone()).await;
            }
        }

        if now.duration_since(last_me_poll).as_millis() as u64 >= me_interval_ms {
            last_me_poll = now;
            if let Ok((me, _)) = rt.client.get_me(true).await {
                let prev_bal = rt.user.read().await.balance.clone();
                let next_bal = me.user.balance.clone();
                {
                    let mut u = rt.user.write().await;
                    *u = me.user.clone();
                }
                if prev_bal != next_bal {
                    let _ = app.emit(
                        "realtime:balance",
                        &BalancePushEvent {
                            balance: next_bal,
                            delta: None,
                            kind: Some("poll".to_string()),
                            note: None,
                            at: Utc::now().timestamp_millis(),
                        },
                    );
                }
            }
        }

        if now.duration_since(last_pending_poll).as_secs() >= 5 {
            last_pending_poll = now;
            if let Ok(pending_ids) = db.list_pending_order_ids(&rt.profile_id) {
                for oid in pending_ids {
                    if *stop_rx.borrow() {
                        break;
                    }
                    let Ok(mut ord) = rt.client.get_order(&oid, true).await else {
                        break;
                    };
                    if ord.status != "pending" && ord.status != "placing" && ord.status != "reconciling" {
                        let (existing_export, existing_sid, existing_tid) =
                            db.get_order_local_meta(&ord.id).unwrap_or((None, None, None));
                        ord.snipe_session_id = existing_sid;
                        ord.snipe_task_id = existing_tid;
                        if existing_export.is_some() {
                            ord.exported_path = existing_export;
                        }
                        let _ = db.upsert_orders(&rt.profile_id, &[ord.clone()]);
                        if cfg.auto_export_enabled && ord.status == "delivered" && !ord.items.is_empty() {
                            if let Some(dir) = cfg.auto_export_dir.as_deref().filter(|s| !s.trim().is_empty()) {
                                if let Some(ref sid) = ord.snipe_session_id {
                                    if let Ok(sess_orders) = db.list_orders_by_snipe_session(&rt.profile_id, sid) {
                                        if let Ok(saved) = export_session_to_dir(sid, &ord.product_name, &sess_orders, Path::new(dir)) {
                                            let ps = saved.to_string_lossy().to_string();
                                            let _ = db.set_session_exported_path(&rt.profile_id, sid, &ps);
                                            ord.exported_path = Some(ps);
                                        }
                                    }
                                } else if ord.exported_path.is_none() {
                                    if let Ok(saved) = export_order_to_dir(&ord, Path::new(dir)) {
                                        let ps = saved.to_string_lossy().to_string();
                                        let _ = db.set_order_exported_path(&ord.id, &ps);
                                        ord.exported_path = Some(ps);
                                    }
                                }
                            }
                        }
                        let _ = app.emit("orders:updated", &ord);
                    }
                }
            }
        }

        tokio::select! {
            _ = stop_rx.changed() => break,
            _ = tokio::time::sleep(std::time::Duration::from_millis(200)) => {}
        }
    }
}

pub fn evaluate_snipers(
    app: AppHandle,
    db: Arc<LocalDb>,
    settings: Arc<RwLock<AppSettings>>,
    rt: Arc<SessionRuntime>,
) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send>> {
    Box::pin(async move {
    let tasks_snapshot = rt.tasks.read().await.clone();
    if tasks_snapshot.is_empty() {
        return;
    }
    let products_snapshot = rt.products.read().await.clone();
    let user_snapshot = rt.user.read().await.clone();
    let balance = user_snapshot.balance_i64();

    for task in tasks_snapshot {
        if !task.enabled || task.bought_qty >= task.target_qty {
            continue;
        }
        {
            let inflight = rt.buying_tasks.lock().await;
            if inflight.contains(&task.id) {
                continue;
            }
        }
        let Some(prod) = products_snapshot.get(&task.product_id) else {
            continue;
        };
        if !prod.active || prod.stock <= 0 || prod.stock < task.min_stock {
            continue;
        }
        let remaining = (task.target_qty - task.bought_qty).max(0);
        let batch_cap = task.batch_qty.clamp(1, 5000).min(remaining);

        let desired_qty = if prod.is_pack {
            if let Some(ref allowed) = prod.allowed_quantities {
                let mut valid: Vec<i64> = allowed
                    .iter()
                    .copied()
                    .filter(|&q| q > 0 && q <= batch_cap && q <= prod.stock)
                    .collect();
                valid.sort_unstable();
                match valid.last().copied() {
                    Some(q) => q,
                    None => continue,
                }
            } else {
                continue;
            }
        } else if task.buy_available {
            batch_cap.min(prod.stock)
        } else if prod.stock >= batch_cap {
            batch_cap
        } else {
            continue;
        };

        if desired_qty <= 0 {
            continue;
        }

        let unit_price = prod.unit_price_for_qty(desired_qty);
        if let Some(max_p) = task.max_unit_price {
            if max_p > 0 && unit_price > max_p {
                continue;
            }
        }

        let mut final_qty = desired_qty;
        if unit_price > 0 && balance < unit_price.saturating_mul(final_qty) {
            let safe_unit = prod.unit_price_for_qty(1).max(unit_price);
            let affordable = balance / safe_unit;
            let scaled_unit = prod.unit_price_for_qty(affordable);
            let within_cap = task.max_unit_price.map_or(true, |cap| cap <= 0 || scaled_unit <= cap);
            if task.buy_available && !prod.is_pack && affordable >= task.min_stock.max(1) && within_cap {
                final_qty = affordable.min(final_qty);
            } else {
                if task.stop_on_insufficient_balance {
                    let mut tasks_w = rt.tasks.write().await;
                    if let Some(t) = tasks_w.iter_mut().find(|x| x.id == task.id) {
                        t.enabled = false;
                        t.status = "paused".to_string();
                        t.last_error = Some(format!(
                            "Số dư không đủ ({balance}₫ < {}₫). Đã tự dừng task.",
                            unit_price.saturating_mul(final_qty)
                        ));
                        let _ = db.upsert_sniper_task(&rt.profile_id, t);
                    }
                    let snap = tasks_w.clone();
                    drop(tasks_w);
                    let _ = app.emit("sniper:tasks", &snap);
                    rt.push_log(
                        &app,
                        "warn",
                        Some(task.id.clone()),
                        Some(task.sku.clone()),
                        format!(
                            "Dừng snipe {}: không đủ số dư (cần {}₫, hiện có {}₫).",
                            task.sku,
                            unit_price.saturating_mul(final_qty),
                            balance
                        ),
                        None,
                    )
                    .await;
                }
                continue;
            }
        }

        {
            let mut inflight = rt.buying_tasks.lock().await;
            if inflight.contains(&task.id) {
                continue;
            }
            inflight.insert(task.id.clone());
        }

        // Mark buying state
        {
            let mut tasks_w = rt.tasks.write().await;
            if let Some(t) = tasks_w.iter_mut().find(|x| x.id == task.id) {
                t.status = "buying".to_string();
                t.attempts += 1;
                t.last_triggered_at = Some(Utc::now().timestamp_millis());
                let _ = db.upsert_sniper_task(&rt.profile_id, t);
            }
            let snap = tasks_w.clone();
            drop(tasks_w);
            let _ = app.emit("sniper:tasks", &snap);
        }

        let app_c = app.clone();
        let db_c = db.clone();
        let settings_c = settings.clone();
        let rt_c = rt.clone();
        let task_c = task.clone();
        let prod_stock_seen = prod.stock;

        tokio::spawn(async move {
            rt_c.push_log(
                &app_c,
                "info",
                Some(task_c.id.clone()),
                Some(task_c.sku.clone()),
                format!(
                    "Phát hiện {} có {} hàng -> bắn mua x{}...",
                    task_c.sku, prod_stock_seen, final_qty
                ),
                None,
            )
            .await;

            let res = rt_c
                .client
                .place_order(
                    Some(&task_c.product_id),
                    Some(&task_c.sku),
                    final_qty,
                    task_c.format_id.as_deref(),
                    task_c.promo_code.as_deref(),
                )
                .await;

            match res {
                Ok((mut order, latency_ms)) => {
                    let session_id = if task_c.session_id.trim().is_empty() {
                        task_c.id.clone()
                    } else {
                        task_c.session_id.clone()
                    };
                    order.snipe_session_id = Some(session_id.clone());
                    order.snipe_task_id = Some(task_c.id.clone());

                    // Save tagged order first so session-merged export sees every order in this run
                    let _ = db_c.upsert_orders(&rt_c.profile_id, &[order.clone()]);

                    let cfg = settings_c.read().await.clone();
                    let want_export = task_c.auto_export || cfg.auto_export_enabled;
                    let mut saved_path: Option<String> = None;
                    if want_export && order.status == "delivered" && !order.items.is_empty() {
                        if let Some(dir) = cfg.auto_export_dir.as_deref().filter(|s| !s.trim().is_empty()) {
                            let sess_orders = db_c
                                .list_orders_by_snipe_session(&rt_c.profile_id, &session_id)
                                .unwrap_or_else(|_| vec![order.clone()]);
                            match export_session_to_dir(&session_id, &task_c.sku, &sess_orders, Path::new(dir)) {
                                Ok(p) => {
                                    let ps = p.to_string_lossy().to_string();
                                    let _ = db_c.set_session_exported_path(&rt_c.profile_id, &session_id, &ps);
                                    order.exported_path = Some(ps.clone());
                                    saved_path = Some(ps);
                                }
                                Err(e) => {
                                    rt_c.push_log(
                                        &app_c,
                                        "warn",
                                        Some(task_c.id.clone()),
                                        Some(task_c.sku.clone()),
                                        format!("Không tự lưu được file phiên: {e}"),
                                        None,
                                    )
                                    .await;
                                }
                            }
                        }
                    }

                    let _ = app_c.emit("orders:updated", &order);

                    // Optimistically update local balance immediately; SSE/poll will reconcile exact value
                    if let Ok(spent) = order.total.trim().parse::<i64>() {
                        let mut u = rt_c.user.write().await;
                        let next_b = (u.balance_i64() - spent).max(0);
                        u.balance = next_b.to_string();
                        drop(u);
                        let _ = app_c.emit(
                            "realtime:balance",
                            &BalancePushEvent {
                                balance: next_b.to_string(),
                                delta: Some((-spent).to_string()),
                                kind: Some("purchase".to_string()),
                                note: Some(format!("Snipe {} x{}", task_c.sku, order.quantity)),
                                at: Utc::now().timestamp_millis(),
                            },
                        );
                    }

                    let mut still_remaining = false;
                    {
                        let mut tasks_w = rt_c.tasks.write().await;
                        if let Some(t) = tasks_w.iter_mut().find(|x| x.id == task_c.id) {
                            t.bought_qty += order.quantity;
                            t.orders_won += 1;
                            t.last_error = None;
                            if t.bought_qty >= t.target_qty {
                                t.enabled = false;
                                t.status = "completed".to_string();
                            } else {
                                t.status = if t.enabled { "watching".to_string() } else { "idle".to_string() };
                                still_remaining = t.enabled;
                            }
                            let _ = db_c.upsert_sniper_task(&rt_c.profile_id, t);
                        }
                        let snap = tasks_w.clone();
                        drop(tasks_w);
                        let _ = app_c.emit("sniper:tasks", &snap);
                    }

                    let short_id: String = order.id.chars().take(8).collect();
                    let short_sid: String = session_id.chars().take(6).collect();
                    let extra = saved_path
                        .map(|p| format!(" · đã gộp vào {p}"))
                        .unwrap_or_default();
                    rt_c.push_log(
                        &app_c,
                        "success",
                        Some(task_c.id.clone()),
                        Some(task_c.sku.clone()),
                        format!(
                            "CHỐT ĐƠN #{short_id} [phiên #{short_sid}]: {} x{} ({}₫) trong {latency_ms}ms{extra}",
                            task_c.sku, order.quantity, order.total
                        ),
                        Some(latency_ms),
                    )
                    .await;

                    {
                        let mut inflight = rt_c.buying_tasks.lock().await;
                        inflight.remove(&task_c.id);
                    }

                    // Refresh stock immediately if still need more qty
                    if still_remaining {
                        if let Ok((cat, _)) = rt_c.client.get_products(None, false).await {
                            rt_c.replace_products(cat.products.clone()).await;
                            let _ = app_c.emit("realtime:stock", &cat.products);
                            tokio::spawn(evaluate_snipers(app_c, db_c, settings_c, rt_c));
                        }
                    }
                }
                Err(err) => {
                    let insufficient = err.message.contains("Số dư") || err.message.to_lowercase().contains("balance");
                    {
                        let mut tasks_w = rt_c.tasks.write().await;
                        if let Some(t) = tasks_w.iter_mut().find(|x| x.id == task_c.id) {
                            t.last_error = Some(err.message.clone());
                            if insufficient && t.stop_on_insufficient_balance {
                                t.enabled = false;
                                t.status = "paused".to_string();
                            } else {
                                t.status = if t.enabled { "watching".to_string() } else { "idle".to_string() };
                            }
                            let _ = db_c.upsert_sniper_task(&rt_c.profile_id, t);
                        }
                        let snap = tasks_w.clone();
                        drop(tasks_w);
                        let _ = app_c.emit("sniper:tasks", &snap);
                    }
                    rt_c.push_log(
                        &app_c,
                        if err.status == 409 { "warn" } else { "error" },
                        Some(task_c.id.clone()),
                        Some(task_c.sku.clone()),
                        format!("Bắn {} x{} thất bại: {}", task_c.sku, final_qty, err),
                        None,
                    )
                    .await;

                    // Brief cooldown before releasing task lock to avoid tight 409 spin
                    tokio::time::sleep(std::time::Duration::from_millis(if err.status == 429 { 2000 } else { 400 })).await;
                    let mut inflight = rt_c.buying_tasks.lock().await;
                    inflight.remove(&task_c.id);
                }
            }
        });
    }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_order(id: &str, items: &[&str]) -> OrderRecord {
        OrderRecord {
            id: id.into(),
            product_id: "p1".into(),
            product_name: "Muse Acc".into(),
            user_id: "u1".into(),
            quantity: items.len() as i64,
            unit_price: "5000".into(),
            total: (items.len() as i64 * 5000).to_string(),
            discount_amount: "0".into(),
            promo_code: None,
            status: "delivered".into(),
            deliver_by: None,
            created_at: "2026-12-25T00:00:00Z".into(),
            items: items.iter().map(|s| s.to_string()).collect(),
            format: None,
            cookie_format: None,
            local_saved_at: Some(100),
            exported_path: None,
            snipe_session_id: Some("sess-abcdef12".into()),
            snipe_task_id: Some("task-1".into()),
        }
    }

    #[test]
    fn export_session_merges_multiple_orders_into_single_file() {
        let dir = std::env::temp_dir().join(format!("tunoshop_sess_exp_{}", Uuid::new_v4()));
        let o1 = sample_order("ord-1", &["acc1|p1", "acc2|p2"]);
        let o2 = sample_order("ord-2", &["acc3|p3"]);

        let p1 = export_session_to_dir("sess-abcdef12", "MUSE-1", &[o1.clone()], &dir).expect("first write");
        let p2 = export_session_to_dir("sess-abcdef12", "MUSE-1", &[o1, o2], &dir).expect("merged write");

        assert_eq!(p1, p2);
        assert_eq!(p2.file_name().unwrap().to_string_lossy(), "snipe_MUSE-1_sess-abc.txt");
        let content = std::fs::read_to_string(&p2).expect("read merged");
        assert_eq!(content, "acc1|p1\nacc2|p2\nacc3|p3\n");

        // Ensure no leftover .tmp files in target dir
        let count = std::fs::read_dir(&dir).unwrap().count();
        assert_eq!(count, 1);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
