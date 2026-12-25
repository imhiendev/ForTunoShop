// c:\Users\ADMIN\Downloads\ForTunoShop\src-tauri\src\lib.rs
// Language: Rust | Runtime: Tauri v2 | Target: Windows/macOS Desktop Command Bridge
mod crypto;
mod db;
mod engine;
mod http;
mod types;

use crate::db::LocalDb;
use crate::engine::{
    evaluate_snipers, export_order_to_dir, export_orders_to_path, export_session_to_dir,
    start_session_workers, SessionRuntime,
};
use crate::http::{normalize_base_url, TunoClient};
use crate::types::{
    AppSettings, BalancePushEvent, BankDepositRecord, CreateSniperInput, DepositRecord,
    FastBuyRequest, FastBuyResponse, LoginResponse, MeResponse, OrderRecord, ProductsResponse,
    ProfileSummary, RealtimeStatus, SniperLogEntry, SniperTask,
};
use chrono::Utc;
use std::path::Path;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::RwLock;
use uuid::Uuid;

pub struct AppState {
    db: Arc<LocalDb>,
    settings: Arc<RwLock<AppSettings>>,
    session: RwLock<Option<Arc<SessionRuntime>>>,
}

impl AppState {
    async fn require_session(&self) -> Result<Arc<SessionRuntime>, String> {
        self.session
            .read()
            .await
            .clone()
            .ok_or_else(|| "Chưa đăng nhập API key.".to_string())
    }
}

#[tauri::command]
async fn list_profiles(state: State<'_, AppState>) -> Result<Vec<ProfileSummary>, String> {
    state.db.list_profiles()
}

#[tauri::command]
async fn delete_profile(state: State<'_, AppState>, profile_id: String) -> Result<(), String> {
    if let Some(sess) = state.session.read().await.clone() {
        if sess.profile_id == profile_id {
            sess.shutdown();
            *state.session.write().await = None;
        }
    }
    state.db.delete_profile(&profile_id)
}

#[tauri::command]
async fn login_with_api_key(
    app: AppHandle,
    state: State<'_, AppState>,
    api_key: String,
    base_url: Option<String>,
    label: Option<String>,
    profile_id: Option<String>,
) -> Result<LoginResponse, String> {
    let clean_url = normalize_base_url(base_url.as_deref().unwrap_or(types::DEFAULT_BASE_URL))?;
    let client = TunoClient::new(&clean_url, &api_key)?;

    let (me, latency_ms) = client.get_me(false).await.map_err(|e| e.message)?;
    let (catalog, _) = client.get_products(None, false).await.map_err(|e| e.message)?;
    let server_orders = client.get_orders().await.unwrap_or_default();

    let pid = profile_id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("u:{}:{}", me.user.id, clean_url));
    let display_label = label
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            if !me.user.username.is_empty() {
                format!("@{}", me.user.username)
            } else if !me.user.name.is_empty() {
                me.user.name.clone()
            } else {
                "Tài khoản TunoShop".to_string()
            }
        });

    let profile = state.db.upsert_profile(
        &pid,
        &display_label,
        &clean_url,
        client.api_key(),
        &me.user.id,
        &me.user.username,
        &me.user.name,
    )?;

    state.db.upsert_orders(&pid, &server_orders)?;
    let merged_orders = state.db.list_orders(&pid, 2000)?;
    let tasks = state.db.list_sniper_tasks(&pid)?;
    let settings = state.settings.read().await.clone();

    // Cleanly tear down previous session if any
    if let Some(prev) = state.session.write().await.take() {
        prev.shutdown();
    }

    let runtime = SessionRuntime::new(
        pid.clone(),
        client,
        me.user.clone(),
        catalog.products.clone(),
        tasks.clone(),
    );
    {
        let mut st = runtime.status.write().await;
        st.latency_ms = Some(latency_ms);
    }

    *state.session.write().await = Some(runtime.clone());
    start_session_workers(app, state.db.clone(), state.settings.clone(), runtime);

    Ok(LoginResponse {
        profile,
        me,
        catalog,
        orders: merged_orders,
        tasks,
        settings,
    })
}

#[tauri::command]
async fn login_with_saved_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> Result<LoginResponse, String> {
    let Some((summary, api_key)) = state.db.get_profile_credentials(&profile_id)? else {
        return Err("Không tìm thấy hồ sơ đã lưu.".to_string());
    };
    login_with_api_key(
        app,
        state,
        api_key,
        Some(summary.base_url),
        Some(summary.label),
        Some(summary.id),
    )
    .await
}

#[tauri::command]
async fn logout(state: State<'_, AppState>) -> Result<(), String> {
    if let Some(prev) = state.session.write().await.take() {
        prev.shutdown();
    }
    Ok(())
}

#[tauri::command]
async fn refresh_me(state: State<'_, AppState>) -> Result<MeResponse, String> {
    let sess = state.require_session().await?;
    let (me, latency) = sess.client.get_me(false).await.map_err(|e| e.message)?;
    {
        let mut u = sess.user.write().await;
        *u = me.user.clone();
    }
    {
        let mut st = sess.status.write().await;
        st.latency_ms = Some(latency);
    }
    Ok(me)
}

#[tauri::command]
async fn refresh_catalog(
    state: State<'_, AppState>,
    qty: Option<i64>,
) -> Result<ProductsResponse, String> {
    let sess = state.require_session().await?;
    let (catalog, latency) = sess.client.get_products(qty, false).await.map_err(|e| e.message)?;
    sess.replace_products(catalog.products.clone()).await;
    {
        let mut st = sess.status.write().await;
        st.latency_ms = Some(latency);
    }
    Ok(catalog)
}

#[tauri::command]
async fn fast_buy(
    app: AppHandle,
    state: State<'_, AppState>,
    req: FastBuyRequest,
) -> Result<FastBuyResponse, String> {
    let sess = state.require_session().await?;
    if req.quantity < 1 || req.quantity > 5000 {
        return Err("Số lượng phải từ 1 đến 5.000.".to_string());
    }
    let (mut order, latency_ms) = sess
        .client
        .place_order(
            req.product_id.as_deref(),
            req.sku.as_deref(),
            req.quantity,
            req.format_id.as_deref(),
            req.promo_code.as_deref(),
        )
        .await
        .map_err(|e| e.message)?;

    let cfg = state.settings.read().await.clone();
    let mut exported_path: Option<String> = None;
    let should_export = req.auto_export.unwrap_or(cfg.auto_export_enabled);
    if should_export && order.status == "delivered" && !order.items.is_empty() {
        if let Some(dir) = cfg.auto_export_dir.as_deref().filter(|s| !s.trim().is_empty()) {
            if let Ok(p) = export_order_to_dir(&order, Path::new(dir)) {
                let ps = p.to_string_lossy().to_string();
                order.exported_path = Some(ps.clone());
                exported_path = Some(ps);
            }
        }
    }

    state.db.upsert_orders(&sess.profile_id, &[order.clone()])?;
    let _ = app.emit("orders:updated", &order);

    let new_balance = if let Ok(spent) = order.total.trim().parse::<i64>() {
        let mut u = sess.user.write().await;
        let nb = (u.balance_i64() - spent).max(0);
        u.balance = nb.to_string();
        let nb_str = nb.to_string();
        drop(u);
        let _ = app.emit(
            "realtime:balance",
            &BalancePushEvent {
                balance: nb_str.clone(),
                delta: Some((-spent).to_string()),
                kind: Some("purchase".to_string()),
                note: Some(format!("Mua nhanh {} x{}", order.product_name, order.quantity)),
                at: Utc::now().timestamp_millis(),
            },
        );
        Some(nb_str)
    } else {
        None
    };

    Ok(FastBuyResponse {
        order,
        latency_ms,
        exported_path,
        new_balance,
    })
}

#[tauri::command]
async fn sync_orders(state: State<'_, AppState>) -> Result<Vec<OrderRecord>, String> {
    let sess = state.require_session().await?;
    let server_orders = sess.client.get_orders().await.map_err(|e| e.message)?;
    state.db.upsert_orders(&sess.profile_id, &server_orders)?;
    state.db.list_orders(&sess.profile_id, 5000)
}

#[tauri::command]
async fn list_local_orders(state: State<'_, AppState>) -> Result<Vec<OrderRecord>, String> {
    let sess = state.require_session().await?;
    state.db.list_orders(&sess.profile_id, 5000)
}

#[tauri::command]
async fn refresh_single_order(
    app: AppHandle,
    state: State<'_, AppState>,
    order_id: String,
) -> Result<OrderRecord, String> {
    let sess = state.require_session().await?;
    let mut order = sess.client.get_order(&order_id, false).await.map_err(|e| e.message)?;
    let (existing_export, existing_sid, existing_tid) =
        state.db.get_order_local_meta(&order.id).unwrap_or((None, None, None));
    order.snipe_session_id = existing_sid;
    order.snipe_task_id = existing_tid;
    if existing_export.is_some() {
        order.exported_path = existing_export;
    }
    state.db.upsert_orders(&sess.profile_id, &[order.clone()])?;
    let cfg = state.settings.read().await.clone();
    if cfg.auto_export_enabled && order.status == "delivered" && !order.items.is_empty() {
        if let Some(dir) = cfg.auto_export_dir.as_deref().filter(|s| !s.trim().is_empty()) {
            if let Some(ref sid) = order.snipe_session_id {
                if let Ok(sess_orders) = state.db.list_orders_by_snipe_session(&sess.profile_id, sid) {
                    if let Ok(p) = export_session_to_dir(sid, &order.product_name, &sess_orders, Path::new(dir)) {
                        let ps = p.to_string_lossy().to_string();
                        let _ = state.db.set_session_exported_path(&sess.profile_id, sid, &ps);
                        order.exported_path = Some(ps);
                    }
                }
            } else if order.exported_path.is_none() {
                if let Ok(p) = export_order_to_dir(&order, Path::new(dir)) {
                    let ps = p.to_string_lossy().to_string();
                    let _ = state.db.set_order_exported_path(&order.id, &ps);
                    order.exported_path = Some(ps);
                }
            }
        }
    }
    let _ = app.emit("orders:updated", &order);
    Ok(order)
}

#[tauri::command]
async fn export_orders_file(
    state: State<'_, AppState>,
    order_ids: Vec<String>,
    dest_path: String,
    format: String,
) -> Result<usize, String> {
    let sess = state.require_session().await?;
    let mut orders = state.db.get_orders_by_ids(&sess.profile_id, &order_ids)?;
    if orders.is_empty() {
        return Err("Không tìm thấy đơn hàng nào để xuất.".to_string());
    }
    let first_sid = orders[0].snipe_session_id.clone();
    let same_session = orders.len() > 1
        && first_sid.is_some()
        && orders
            .iter()
            .all(|o| o.snipe_session_id.as_deref() == first_sid.as_deref());
    if same_session {
        orders.sort_by(|a, b| {
            a.created_at
                .cmp(&b.created_at)
                .then_with(|| a.local_saved_at.cmp(&b.local_saved_at))
        });
    }
    let count = export_orders_to_path(&orders, Path::new(&dest_path), &format)?;
    if orders.len() == 1 {
        let _ = state.db.set_order_exported_path(&orders[0].id, &dest_path);
    } else if same_session {
        if let Some(sid) = first_sid.as_deref() {
            let _ = state.db.set_session_exported_path(&sess.profile_id, sid, &dest_path);
        }
    }
    Ok(count)
}

#[tauri::command]
async fn create_sniper_task(
    app: AppHandle,
    state: State<'_, AppState>,
    input: CreateSniperInput,
) -> Result<Vec<SniperTask>, String> {
    let sess = state.require_session().await?;
    if input.target_qty < 1 || input.target_qty > 50_000 {
        return Err("Số lượng mục tiêu phải từ 1 đến 50.000.".to_string());
    }
    let batch_qty = input.batch_qty.unwrap_or(input.target_qty).clamp(1, 5000);
    let min_stock = input.min_stock.unwrap_or(1).clamp(1, 5000);
    let task = SniperTask {
        id: Uuid::new_v4().to_string(),
        product_id: input.product_id,
        sku: input.sku,
        product_name: input.product_name,
        enabled: input.enabled,
        target_qty: input.target_qty,
        bought_qty: 0,
        batch_qty,
        min_stock,
        buy_available: input.buy_available,
        max_unit_price: input.max_unit_price.filter(|&v| v > 0),
        format_id: input.format_id.filter(|s| !s.trim().is_empty()),
        promo_code: input.promo_code.filter(|s| !s.trim().is_empty()),
        auto_export: input.auto_export,
        stop_on_insufficient_balance: input.stop_on_insufficient_balance,
        status: if input.enabled {
            "watching".to_string()
        } else {
            "idle".to_string()
        },
        last_error: None,
        last_triggered_at: None,
        attempts: 0,
        orders_won: 0,
        session_id: Uuid::new_v4().to_string(),
        created_at: Utc::now().timestamp_millis(),
    };
    state.db.upsert_sniper_task(&sess.profile_id, &task)?;
    let snap = {
        let mut tasks = sess.tasks.write().await;
        tasks.insert(0, task.clone());
        tasks.clone()
    };
    let _ = app.emit("sniper:tasks", &snap);
    if task.enabled {
        evaluate_snipers(app, state.db.clone(), state.settings.clone(), sess).await;
    }
    Ok(snap)
}

#[tauri::command]
async fn toggle_sniper_task(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
    enabled: bool,
    reset_progress: Option<bool>,
) -> Result<Vec<SniperTask>, String> {
    let sess = state.require_session().await?;
    let snap = {
        let mut tasks = sess.tasks.write().await;
        let Some(t) = tasks.iter_mut().find(|x| x.id == task_id) else {
            return Err("Không tìm thấy tác vụ sniper.".to_string());
        };
        let mut start_new_session = reset_progress.unwrap_or(false);
        if start_new_session {
            t.bought_qty = 0;
            t.orders_won = 0;
            t.attempts = 0;
            t.last_error = None;
        }
        t.enabled = enabled;
        if enabled && t.bought_qty >= t.target_qty {
            t.bought_qty = 0;
            t.orders_won = 0;
            t.attempts = 0;
            start_new_session = true;
        }
        if start_new_session || t.session_id.trim().is_empty() {
            t.session_id = Uuid::new_v4().to_string();
        }
        t.status = if enabled {
            "watching".to_string()
        } else {
            "idle".to_string()
        };
        t.last_error = None;
        state.db.upsert_sniper_task(&sess.profile_id, t)?;
        tasks.clone()
    };
    let _ = app.emit("sniper:tasks", &snap);
    if enabled {
        evaluate_snipers(app, state.db.clone(), state.settings.clone(), sess).await;
    }
    Ok(snap)
}

#[tauri::command]
async fn delete_sniper_task(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
) -> Result<Vec<SniperTask>, String> {
    let sess = state.require_session().await?;
    state.db.delete_sniper_task(&sess.profile_id, &task_id)?;
    let snap = {
        let mut tasks = sess.tasks.write().await;
        tasks.retain(|x| x.id != task_id);
        tasks.clone()
    };
    let _ = app.emit("sniper:tasks", &snap);
    Ok(snap)
}

#[tauri::command]
async fn list_sniper_logs(state: State<'_, AppState>) -> Result<Vec<SniperLogEntry>, String> {
    let sess = state.require_session().await?;
    Ok(sess.list_logs().await)
}

#[tauri::command]
async fn get_realtime_status(state: State<'_, AppState>) -> Result<RealtimeStatus, String> {
    let Some(sess) = state.session.read().await.clone() else {
        return Ok(RealtimeStatus::default());
    };
    let mut st = sess.status.read().await.clone();
    st.rate_used_60s = sess.client.rate_used();
    Ok(st)
}

#[tauri::command]
async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    Ok(state.settings.read().await.clone())
}

#[tauri::command]
async fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let clamped = AppSettings {
        auto_export_dir: settings
            .auto_export_dir
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        auto_export_enabled: settings.auto_export_enabled,
        poll_interval_ms: settings.poll_interval_ms.clamp(250, 10_000),
        sound_enabled: settings.sound_enabled,
    };
    state.db.save_settings(&clamped)?;
    *state.settings.write().await = clamped.clone();
    Ok(clamped)
}

#[tauri::command]
async fn list_deposits(state: State<'_, AppState>) -> Result<Vec<DepositRecord>, String> {
    let sess = state.require_session().await?;
    sess.client.get_deposits().await.map_err(|e| e.message)
}

#[tauri::command]
async fn create_deposit(
    state: State<'_, AppState>,
    usdt: String,
    wallet_code: Option<String>,
) -> Result<DepositRecord, String> {
    let sess = state.require_session().await?;
    sess.client
        .create_deposit(&usdt, wallet_code.as_deref())
        .await
        .map_err(|e| e.message)
}

#[tauri::command]
async fn refresh_deposit(
    state: State<'_, AppState>,
    deposit_id: String,
) -> Result<DepositRecord, String> {
    let sess = state.require_session().await?;
    sess.client
        .refresh_deposit(&deposit_id)
        .await
        .map_err(|e| e.message)
}

#[tauri::command]
async fn list_bank_deposits(state: State<'_, AppState>) -> Result<Vec<BankDepositRecord>, String> {
    let sess = state.require_session().await?;
    sess.client.get_bank_deposits().await.map_err(|e| e.message)
}

#[tauri::command]
async fn get_bank_deposit(
    state: State<'_, AppState>,
    deposit_id: String,
    is_poll: Option<bool>,
) -> Result<BankDepositRecord, String> {
    let sess = state.require_session().await?;
    sess.client
        .get_bank_deposit(&deposit_id, is_poll.unwrap_or(false))
        .await
        .map_err(|e| e.message)
}

#[tauri::command]
async fn create_bank_deposit(
    state: State<'_, AppState>,
    amount: i64,
) -> Result<BankDepositRecord, String> {
    let sess = state.require_session().await?;
    if !(10_000..=300_000_000).contains(&amount) {
        return Err("Số tiền nạp bank từ 10.000₫ đến 300.000.000₫.".to_string());
    }
    sess.client
        .create_bank_deposit(amount)
        .await
        .map_err(|e| e.message)
}

#[tauri::command]
async fn cancel_bank_deposit(
    state: State<'_, AppState>,
    deposit_id: String,
) -> Result<(), String> {
    let sess = state.require_session().await?;
    sess.client
        .cancel_bank_deposit(&deposit_id)
        .await
        .map_err(|e| e.message)
}

#[tauri::command]
async fn refresh_bank_deposit(
    state: State<'_, AppState>,
    deposit_id: String,
) -> Result<BankDepositRecord, String> {
    let sess = state.require_session().await?;
    sess.client
        .refresh_bank_deposit(&deposit_id)
        .await
        .map_err(|e| e.message)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Resolve app_data_dir failed: {e}"))?;
            let db_path = data_dir.join("tunoshop_sniper.db");
            let db = Arc::new(LocalDb::open(&db_path)?);
            let settings = db.load_settings().unwrap_or_default();
            app.manage(AppState {
                db,
                settings: Arc::new(RwLock::new(settings)),
                session: RwLock::new(None),
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                if let Some(state) = window.try_state::<AppState>() {
                    if let Ok(guard) = state.session.try_read() {
                        if let Some(sess) = guard.as_ref() {
                            sess.shutdown();
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            list_profiles,
            delete_profile,
            login_with_api_key,
            login_with_saved_profile,
            logout,
            refresh_me,
            refresh_catalog,
            fast_buy,
            sync_orders,
            list_local_orders,
            refresh_single_order,
            export_orders_file,
            create_sniper_task,
            toggle_sniper_task,
            delete_sniper_task,
            list_sniper_logs,
            get_realtime_status,
            get_settings,
            update_settings,
            list_deposits,
            create_deposit,
            refresh_deposit,
            list_bank_deposits,
            get_bank_deposit,
            create_bank_deposit,
            cancel_bank_deposit,
            refresh_bank_deposit,
        ])
        .run(tauri::generate_context!())
        .expect("error while running TunoShop Sniper");
}
