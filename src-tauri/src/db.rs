// c:\Users\ADMIN\Downloads\ForTunoShop\src-tauri\src\db.rs
// Language: Rust | Runtime: SQLite (rusqlite bundled) | Target: Local Encrypted Profile, Order Archive & Sniper DB
use crate::crypto::{decrypt_secret, encrypt_secret, key_prefix};
use crate::types::{AppSettings, OrderFormat, OrderRecord, ProfileSummary, SniperTask};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;
use std::sync::Mutex;

pub struct LocalDb {
    conn: Mutex<Connection>,
}

impl LocalDb {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("Cannot create data dir: {e}"))?;
        }
        let conn = Connection::open(path).map_err(|e| format!("SQLite open failed: {e}"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
        }
        conn.pragma_update(None, "journal_mode", "WAL")
            .map_err(|e| format!("WAL pragma failed: {e}"))?;
        conn.pragma_update(None, "foreign_keys", "ON")
            .map_err(|e| format!("FK pragma failed: {e}"))?;
        conn.busy_timeout(std::time::Duration::from_secs(5))
            .map_err(|e| format!("Busy timeout failed: {e}"))?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.migrate()?;
        Ok(db)
    }

    fn migrate(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS profiles (
                id TEXT PRIMARY KEY,
                label TEXT NOT NULL,
                base_url TEXT NOT NULL,
                encrypted_api_key TEXT NOT NULL,
                key_prefix TEXT NOT NULL,
                user_id TEXT NOT NULL,
                username TEXT NOT NULL DEFAULT '',
                name TEXT NOT NULL DEFAULT '',
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS orders (
                id TEXT PRIMARY KEY,
                profile_id TEXT NOT NULL,
                product_id TEXT NOT NULL,
                product_name TEXT NOT NULL,
                quantity INTEGER NOT NULL,
                unit_price TEXT NOT NULL,
                total TEXT NOT NULL,
                discount_amount TEXT NOT NULL DEFAULT '0',
                promo_code TEXT,
                status TEXT NOT NULL DEFAULT 'delivered',
                deliver_by TEXT,
                created_at TEXT NOT NULL,
                items_json TEXT NOT NULL DEFAULT '[]',
                format_json TEXT,
                cookie_format TEXT,
                local_saved_at INTEGER NOT NULL,
                exported_path TEXT,
                snipe_session_id TEXT,
                snipe_task_id TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_orders_profile_created ON orders(profile_id, created_at DESC);

            CREATE TABLE IF NOT EXISTS sniper_tasks (
                id TEXT PRIMARY KEY,
                profile_id TEXT NOT NULL,
                product_id TEXT NOT NULL,
                sku TEXT NOT NULL,
                product_name TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 0,
                target_qty INTEGER NOT NULL,
                bought_qty INTEGER NOT NULL DEFAULT 0,
                batch_qty INTEGER NOT NULL,
                min_stock INTEGER NOT NULL DEFAULT 1,
                buy_available INTEGER NOT NULL DEFAULT 1,
                max_unit_price INTEGER,
                format_id TEXT,
                promo_code TEXT,
                auto_export INTEGER NOT NULL DEFAULT 1,
                stop_on_insufficient_balance INTEGER NOT NULL DEFAULT 1,
                status TEXT NOT NULL DEFAULT 'idle',
                last_error TEXT,
                last_triggered_at INTEGER,
                attempts INTEGER NOT NULL DEFAULT 0,
                orders_won INTEGER NOT NULL DEFAULT 0,
                session_id TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_sniper_profile ON sniper_tasks(profile_id, created_at DESC);

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            "#,
        )
        .map_err(|e| format!("SQLite migrate failed: {e}"))?;

        Self::ensure_column(&conn, "orders", "snipe_session_id", "TEXT")?;
        Self::ensure_column(&conn, "orders", "snipe_task_id", "TEXT")?;
        Self::ensure_column(&conn, "sniper_tasks", "session_id", "TEXT NOT NULL DEFAULT ''")?;
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_orders_snipe_session ON orders(profile_id, snipe_session_id)",
            [],
        )
        .map_err(|e| format!("Create snipe session index failed: {e}"))?;
        conn.execute(
            "UPDATE sniper_tasks SET session_id = id WHERE session_id = ''",
            [],
        )
        .map_err(|e| format!("Backfill sniper session_id failed: {e}"))?;
        Ok(())
    }

    fn ensure_column(conn: &Connection, table: &str, column: &str, definition: &str) -> Result<(), String> {
        let mut stmt = conn
            .prepare(&format!("PRAGMA table_info({table})"))
            .map_err(|e| format!("Inspect table {table} failed: {e}"))?;
        let exists = stmt
            .query_map([], |r| r.get::<_, String>(1))
            .map_err(|e| format!("Read columns of {table} failed: {e}"))?
            .filter_map(Result::ok)
            .any(|name| name == column);
        if !exists {
            conn.execute(
                &format!("ALTER TABLE {table} ADD COLUMN {column} {definition}"),
                [],
            )
            .map_err(|e| format!("Add column {table}.{column} failed: {e}"))?;
        }
        Ok(())
    }

    pub fn upsert_profile(
        &self,
        id: &str,
        label: &str,
        base_url: &str,
        api_key: &str,
        user_id: &str,
        username: &str,
        name: &str,
    ) -> Result<ProfileSummary, String> {
        let encrypted = encrypt_secret(api_key)?;
        let prefix = key_prefix(api_key);
        let now = Utc::now().timestamp_millis();
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            r#"
            INSERT INTO profiles(id, label, base_url, encrypted_api_key, key_prefix, user_id, username, name, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
            ON CONFLICT(id) DO UPDATE SET
                label = excluded.label,
                base_url = excluded.base_url,
                encrypted_api_key = excluded.encrypted_api_key,
                key_prefix = excluded.key_prefix,
                user_id = excluded.user_id,
                username = excluded.username,
                name = excluded.name,
                updated_at = excluded.updated_at
            "#,
            params![id, label, base_url, encrypted, prefix, user_id, username, name, now],
        )
        .map_err(|e| format!("Save profile failed: {e}"))?;

        Ok(ProfileSummary {
            id: id.to_string(),
            label: label.to_string(),
            base_url: base_url.to_string(),
            key_prefix: prefix,
            user_id: user_id.to_string(),
            username: username.to_string(),
            name: name.to_string(),
            updated_at: now,
        })
    }

    pub fn list_profiles(&self) -> Result<Vec<ProfileSummary>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, label, base_url, key_prefix, user_id, username, name, updated_at FROM profiles ORDER BY updated_at DESC",
            )
            .map_err(|e| format!("Query profiles failed: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ProfileSummary {
                    id: r.get(0)?,
                    label: r.get(1)?,
                    base_url: r.get(2)?,
                    key_prefix: r.get(3)?,
                    user_id: r.get(4)?,
                    username: r.get(5)?,
                    name: r.get(6)?,
                    updated_at: r.get(7)?,
                })
            })
            .map_err(|e| format!("Map profiles failed: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("Read profile row failed: {e}"))?);
        }
        Ok(out)
    }

    pub fn get_profile_credentials(&self, id: &str) -> Result<Option<(ProfileSummary, String)>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let row: Option<(ProfileSummary, String)> = conn
            .query_row(
                "SELECT id, label, base_url, key_prefix, user_id, username, name, updated_at, encrypted_api_key FROM profiles WHERE id = ?1",
                params![id],
                |r| {
                    Ok((
                        ProfileSummary {
                            id: r.get(0)?,
                            label: r.get(1)?,
                            base_url: r.get(2)?,
                            key_prefix: r.get(3)?,
                            user_id: r.get(4)?,
                            username: r.get(5)?,
                            name: r.get(6)?,
                            updated_at: r.get(7)?,
                        },
                        r.get::<_, String>(8)?,
                    ))
                },
            )
            .optional()
            .map_err(|e| format!("Get profile failed: {e}"))?;
        match row {
            Some((summary, enc)) => {
                let key = decrypt_secret(&enc)?;
                Ok(Some((summary, key)))
            }
            None => Ok(None),
        }
    }

    pub fn delete_profile(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute("DELETE FROM profiles WHERE id = ?1", params![id])
            .map_err(|e| format!("Delete profile failed: {e}"))?;
        conn.execute("DELETE FROM sniper_tasks WHERE profile_id = ?1", params![id])
            .map_err(|e| format!("Delete profile tasks failed: {e}"))?;
        Ok(())
    }

    pub fn upsert_orders(&self, profile_id: &str, orders: &[OrderRecord]) -> Result<(), String> {
        if orders.is_empty() {
            return Ok(());
        }
        let now = Utc::now().timestamp_millis();
        let mut conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| format!("Begin tx failed: {e}"))?;
        {
            let mut stmt = tx
                .prepare(
                    r#"
                    INSERT INTO orders(
                        id, profile_id, product_id, product_name, quantity, unit_price, total,
                        discount_amount, promo_code, status, deliver_by, created_at,
                        items_json, format_json, cookie_format, local_saved_at, exported_path,
                        snipe_session_id, snipe_task_id
                    )
                    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)
                    ON CONFLICT(id) DO UPDATE SET
                        product_name = excluded.product_name,
                        status = excluded.status,
                        deliver_by = excluded.deliver_by,
                        items_json = CASE
                            WHEN excluded.items_json <> '[]' THEN excluded.items_json
                            ELSE orders.items_json
                        END,
                        format_json = COALESCE(excluded.format_json, orders.format_json),
                        cookie_format = COALESCE(excluded.cookie_format, orders.cookie_format),
                        exported_path = COALESCE(excluded.exported_path, orders.exported_path),
                        snipe_session_id = COALESCE(excluded.snipe_session_id, orders.snipe_session_id),
                        snipe_task_id = COALESCE(excluded.snipe_task_id, orders.snipe_task_id)
                    "#,
                )
                .map_err(|e| format!("Prepare upsert order failed: {e}"))?;

            for o in orders {
                let items_json =
                    serde_json::to_string(&o.items).unwrap_or_else(|_| "[]".to_string());
                let format_json = o
                    .format
                    .as_ref()
                    .and_then(|f| serde_json::to_string(f).ok());
                stmt.execute(params![
                    o.id,
                    profile_id,
                    o.product_id,
                    o.product_name,
                    o.quantity,
                    o.unit_price,
                    o.total,
                    o.discount_amount,
                    o.promo_code,
                    o.status,
                    o.deliver_by,
                    o.created_at,
                    items_json,
                    format_json,
                    o.cookie_format,
                    o.local_saved_at.unwrap_or(now),
                    o.exported_path,
                    o.snipe_session_id,
                    o.snipe_task_id,
                ])
                .map_err(|e| format!("Upsert order failed: {e}"))?;
            }
        }
        tx.commit().map_err(|e| format!("Commit orders failed: {e}"))?;
        Ok(())
    }

    pub fn set_order_exported_path(&self, order_id: &str, path: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "UPDATE orders SET exported_path = ?1 WHERE id = ?2",
            params![path, order_id],
        )
        .map_err(|e| format!("Update exported_path failed: {e}"))?;
        Ok(())
    }

    pub fn set_session_exported_path(
        &self,
        profile_id: &str,
        session_id: &str,
        path: &str,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "UPDATE orders SET exported_path = ?1 WHERE profile_id = ?2 AND snipe_session_id = ?3",
            params![path, profile_id, session_id],
        )
        .map_err(|e| format!("Update session exported_path failed: {e}"))?;
        Ok(())
    }

    pub fn get_order_local_meta(
        &self,
        order_id: &str,
    ) -> Result<(Option<String>, Option<String>, Option<String>), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let row: Option<(Option<String>, Option<String>, Option<String>)> = conn
            .query_row(
                "SELECT exported_path, snipe_session_id, snipe_task_id FROM orders WHERE id = ?1",
                params![order_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(|e| format!("Query order meta failed: {e}"))?;
        Ok(match row {
            Some((exp, sid, tid)) => (
                exp.filter(|s| !s.trim().is_empty()),
                sid.filter(|s| !s.trim().is_empty()),
                tid.filter(|s| !s.trim().is_empty()),
            ),
            None => (None, None, None),
        })
    }

    fn map_order_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<OrderRecord> {
        let items_raw: String = r.get(11)?;
        let format_raw: Option<String> = r.get(12)?;
        let items: Vec<String> = serde_json::from_str(&items_raw).unwrap_or_default();
        let format: Option<OrderFormat> = format_raw.and_then(|s| serde_json::from_str(&s).ok());
        Ok(OrderRecord {
            id: r.get(0)?,
            product_id: r.get(1)?,
            product_name: r.get(2)?,
            user_id: String::new(),
            quantity: r.get(3)?,
            unit_price: r.get(4)?,
            total: r.get(5)?,
            discount_amount: r.get(6)?,
            promo_code: r.get(7)?,
            status: r.get(8)?,
            deliver_by: r.get(9)?,
            created_at: r.get(10)?,
            items,
            format,
            cookie_format: r.get(13)?,
            local_saved_at: r.get(14)?,
            exported_path: r.get(15)?,
            snipe_session_id: r.get(16)?,
            snipe_task_id: r.get(17)?,
        })
    }

    pub fn list_orders(&self, profile_id: &str, limit: usize) -> Result<Vec<OrderRecord>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                r#"
                SELECT id, product_id, product_name, quantity, unit_price, total,
                       discount_amount, promo_code, status, deliver_by, created_at,
                       items_json, format_json, cookie_format, local_saved_at, exported_path,
                       snipe_session_id, snipe_task_id
                FROM orders
                WHERE profile_id = ?1
                ORDER BY created_at DESC, local_saved_at DESC
                LIMIT ?2
                "#,
            )
            .map_err(|e| format!("Query orders failed: {e}"))?;
        let rows = stmt
            .query_map(params![profile_id, limit as i64], Self::map_order_row)
            .map_err(|e| format!("Map orders failed: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("Read order row failed: {e}"))?);
        }
        Ok(out)
    }

    pub fn list_orders_by_snipe_session(
        &self,
        profile_id: &str,
        session_id: &str,
    ) -> Result<Vec<OrderRecord>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                r#"
                SELECT id, product_id, product_name, quantity, unit_price, total,
                       discount_amount, promo_code, status, deliver_by, created_at,
                       items_json, format_json, cookie_format, local_saved_at, exported_path,
                       snipe_session_id, snipe_task_id
                FROM orders
                WHERE profile_id = ?1 AND snipe_session_id = ?2
                ORDER BY created_at ASC, local_saved_at ASC
                "#,
            )
            .map_err(|e| format!("Query session orders failed: {e}"))?;
        let rows = stmt
            .query_map(params![profile_id, session_id], Self::map_order_row)
            .map_err(|e| format!("Map session orders failed: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("Read session order row failed: {e}"))?);
        }
        Ok(out)
    }

    pub fn get_orders_by_ids(&self, profile_id: &str, ids: &[String]) -> Result<Vec<OrderRecord>, String> {
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut out = Vec::with_capacity(ids.len());
        for chunk in ids.chunks(400) {
            let placeholders: Vec<String> = (0..chunk.len()).map(|i| format!("?{}", i + 2)).collect();
            let sql = format!(
                r#"
                SELECT id, product_id, product_name, quantity, unit_price, total,
                       discount_amount, promo_code, status, deliver_by, created_at,
                       items_json, format_json, cookie_format, local_saved_at, exported_path,
                       snipe_session_id, snipe_task_id
                FROM orders
                WHERE profile_id = ?1 AND id IN ({})
                ORDER BY created_at DESC, local_saved_at DESC
                "#,
                placeholders.join(",")
            );
            let mut stmt = conn.prepare(&sql).map_err(|e| format!("Prepare orders by ids failed: {e}"))?;
            let mut bind: Vec<&dyn rusqlite::ToSql> = Vec::with_capacity(chunk.len() + 1);
            bind.push(&profile_id);
            for id in chunk {
                bind.push(id);
            }
            let rows = stmt
                .query_map(bind.as_slice(), Self::map_order_row)
                .map_err(|e| format!("Query orders by ids failed: {e}"))?;
            for row in rows {
                out.push(row.map_err(|e| format!("Read order row failed: {e}"))?);
            }
        }
        Ok(out)
    }

    pub fn list_pending_order_ids(&self, profile_id: &str) -> Result<Vec<String>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id FROM orders WHERE profile_id = ?1 AND status IN ('pending', 'placing', 'reconciling') ORDER BY created_at DESC LIMIT 50",
            )
            .map_err(|e| format!("Query pending orders failed: {e}"))?;
        let rows = stmt
            .query_map(params![profile_id], |r| r.get::<_, String>(0))
            .map_err(|e| format!("Map pending orders failed: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("Read pending row failed: {e}"))?);
        }
        Ok(out)
    }

    pub fn upsert_sniper_task(&self, profile_id: &str, task: &SniperTask) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let sid = if task.session_id.trim().is_empty() {
            task.id.as_str()
        } else {
            task.session_id.as_str()
        };
        conn.execute(
            r#"
            INSERT INTO sniper_tasks(
                id, profile_id, product_id, sku, product_name, enabled, target_qty, bought_qty,
                batch_qty, min_stock, buy_available, max_unit_price, format_id, promo_code,
                auto_export, stop_on_insufficient_balance, status, last_error,
                last_triggered_at, attempts, orders_won, session_id, created_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23)
            ON CONFLICT(id) DO UPDATE SET
                product_id = excluded.product_id,
                sku = excluded.sku,
                product_name = excluded.product_name,
                enabled = excluded.enabled,
                target_qty = excluded.target_qty,
                bought_qty = excluded.bought_qty,
                batch_qty = excluded.batch_qty,
                min_stock = excluded.min_stock,
                buy_available = excluded.buy_available,
                max_unit_price = excluded.max_unit_price,
                format_id = excluded.format_id,
                promo_code = excluded.promo_code,
                auto_export = excluded.auto_export,
                stop_on_insufficient_balance = excluded.stop_on_insufficient_balance,
                status = excluded.status,
                last_error = excluded.last_error,
                last_triggered_at = excluded.last_triggered_at,
                attempts = excluded.attempts,
                orders_won = excluded.orders_won,
                session_id = excluded.session_id
            "#,
            params![
                task.id,
                profile_id,
                task.product_id,
                task.sku,
                task.product_name,
                task.enabled as i64,
                task.target_qty,
                task.bought_qty,
                task.batch_qty,
                task.min_stock,
                task.buy_available as i64,
                task.max_unit_price,
                task.format_id,
                task.promo_code,
                task.auto_export as i64,
                task.stop_on_insufficient_balance as i64,
                task.status,
                task.last_error,
                task.last_triggered_at,
                task.attempts as i64,
                task.orders_won as i64,
                sid,
                task.created_at,
            ],
        )
        .map_err(|e| format!("Upsert sniper task failed: {e}"))?;
        Ok(())
    }

    pub fn list_sniper_tasks(&self, profile_id: &str) -> Result<Vec<SniperTask>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                r#"
                SELECT id, product_id, sku, product_name, enabled, target_qty, bought_qty,
                       batch_qty, min_stock, buy_available, max_unit_price, format_id, promo_code,
                       auto_export, stop_on_insufficient_balance, status, last_error,
                       last_triggered_at, attempts, orders_won, session_id, created_at
                FROM sniper_tasks
                WHERE profile_id = ?1
                ORDER BY created_at DESC
                "#,
            )
            .map_err(|e| format!("Query sniper tasks failed: {e}"))?;
        let rows = stmt
            .query_map(params![profile_id], |r| {
                let id: String = r.get(0)?;
                let raw_sid: String = r.get(20)?;
                let session_id = if raw_sid.trim().is_empty() { id.clone() } else { raw_sid };
                Ok(SniperTask {
                    id,
                    product_id: r.get(1)?,
                    sku: r.get(2)?,
                    product_name: r.get(3)?,
                    enabled: r.get::<_, i64>(4)? != 0,
                    target_qty: r.get(5)?,
                    bought_qty: r.get(6)?,
                    batch_qty: r.get(7)?,
                    min_stock: r.get(8)?,
                    buy_available: r.get::<_, i64>(9)? != 0,
                    max_unit_price: r.get(10)?,
                    format_id: r.get(11)?,
                    promo_code: r.get(12)?,
                    auto_export: r.get::<_, i64>(13)? != 0,
                    stop_on_insufficient_balance: r.get::<_, i64>(14)? != 0,
                    status: r.get(15)?,
                    last_error: r.get(16)?,
                    last_triggered_at: r.get(17)?,
                    attempts: r.get::<_, i64>(18)?.max(0) as u64,
                    orders_won: r.get::<_, i64>(19)?.max(0) as u64,
                    session_id,
                    created_at: r.get(21)?,
                })
            })
            .map_err(|e| format!("Map sniper tasks failed: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("Read sniper task failed: {e}"))?);
        }
        Ok(out)
    }

    pub fn delete_sniper_task(&self, profile_id: &str, task_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "DELETE FROM sniper_tasks WHERE profile_id = ?1 AND id = ?2",
            params![profile_id, task_id],
        )
        .map_err(|e| format!("Delete sniper task failed: {e}"))?;
        Ok(())
    }

    pub fn load_settings(&self) -> Result<AppSettings, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'app_settings'",
                [],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("Load settings failed: {e}"))?;
        match raw {
            Some(json) => Ok(serde_json::from_str(&json).unwrap_or_default()),
            None => Ok(AppSettings::default()),
        }
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<(), String> {
        let json = serde_json::to_string(settings)
            .map_err(|e| format!("Serialize settings failed: {e}"))?;
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO settings(key, value) VALUES('app_settings', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![json],
        )
        .map_err(|e| format!("Save settings failed: {e}"))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn order_upsert_preserves_items_and_exported_path() {
        let dir = std::env::temp_dir().join(format!("tunoshop_test_{}", uuid::Uuid::new_v4()));
        let db_path = dir.join("test.db");
        let db = LocalDb::open(&db_path).expect("open db");

        let ord = OrderRecord {
            id: "ord-1".into(),
            product_id: "prod-1".into(),
            product_name: "Muse Acc".into(),
            user_id: "u1".into(),
            quantity: 2,
            unit_price: "5000".into(),
            total: "10000".into(),
            discount_amount: "0".into(),
            promo_code: None,
            status: "delivered".into(),
            deliver_by: None,
            created_at: "2026-12-24T00:00:00Z".into(),
            items: vec!["line1".into(), "line2".into()],
            format: None,
            cookie_format: None,
            local_saved_at: Some(100),
            exported_path: Some("C:\\Orders\\ord-1.txt".into()),
            snipe_session_id: Some("sess-1".into()),
            snipe_task_id: Some("task-1".into()),
        };
        db.upsert_orders("p1", &[ord]).expect("upsert initial");

        // Re-upsert from SSE/server without exported_path, snipe_session_id and empty items must not clobber local archive
        let server_echo = OrderRecord {
            id: "ord-1".into(),
            product_id: "prod-1".into(),
            product_name: "Muse Acc".into(),
            user_id: "u1".into(),
            quantity: 2,
            unit_price: "5000".into(),
            total: "10000".into(),
            discount_amount: "0".into(),
            promo_code: None,
            status: "delivered".into(),
            deliver_by: None,
            created_at: "2026-12-24T00:00:00Z".into(),
            items: vec![],
            format: None,
            cookie_format: None,
            local_saved_at: None,
            exported_path: None,
            snipe_session_id: None,
            snipe_task_id: None,
        };
        db.upsert_orders("p1", &[server_echo]).expect("upsert echo");

        let list = db.list_orders("p1", 10).expect("list");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].items, vec!["line1", "line2"]);
        assert_eq!(list[0].snipe_session_id.as_deref(), Some("sess-1"));
        assert_eq!(list[0].snipe_task_id.as_deref(), Some("task-1"));
        let (exp, sid, tid) = db.get_order_local_meta("ord-1").unwrap();
        assert_eq!(exp.as_deref(), Some("C:\\Orders\\ord-1.txt"));
        assert_eq!(sid.as_deref(), Some("sess-1"));
        assert_eq!(tid.as_deref(), Some("task-1"));

        let by_sess = db.list_orders_by_snipe_session("p1", "sess-1").expect("by sess");
        assert_eq!(by_sess.len(), 1);

        drop(db);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrates_legacy_db_without_snipe_session_columns() {
        let dir = std::env::temp_dir().join(format!("tunoshop_legacy_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("mkdir");
        let db_path = dir.join("legacy.db");
        {
            let conn = Connection::open(&db_path).expect("open raw");
            conn.execute_batch(
                r#"
                CREATE TABLE orders (
                    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, product_id TEXT NOT NULL,
                    product_name TEXT NOT NULL, quantity INTEGER NOT NULL, unit_price TEXT NOT NULL,
                    total TEXT NOT NULL, discount_amount TEXT NOT NULL DEFAULT '0', promo_code TEXT,
                    status TEXT NOT NULL DEFAULT 'delivered', deliver_by TEXT, created_at TEXT NOT NULL,
                    items_json TEXT NOT NULL DEFAULT '[]', format_json TEXT, cookie_format TEXT,
                    local_saved_at INTEGER NOT NULL, exported_path TEXT
                );
                CREATE TABLE sniper_tasks (
                    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, product_id TEXT NOT NULL,
                    sku TEXT NOT NULL, product_name TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
                    target_qty INTEGER NOT NULL, bought_qty INTEGER NOT NULL DEFAULT 0,
                    batch_qty INTEGER NOT NULL, min_stock INTEGER NOT NULL DEFAULT 1,
                    buy_available INTEGER NOT NULL DEFAULT 1, max_unit_price INTEGER,
                    format_id TEXT, promo_code TEXT, auto_export INTEGER NOT NULL DEFAULT 1,
                    stop_on_insufficient_balance INTEGER NOT NULL DEFAULT 1,
                    status TEXT NOT NULL DEFAULT 'idle', last_error TEXT, last_triggered_at INTEGER,
                    attempts INTEGER NOT NULL DEFAULT 0, orders_won INTEGER NOT NULL DEFAULT 0,
                    created_at INTEGER NOT NULL
                );
                INSERT INTO sniper_tasks(id, profile_id, product_id, sku, product_name, target_qty, batch_qty, created_at)
                VALUES ('t-old', 'p1', 'prod-1', 'SKU1', 'Prod 1', 10, 5, 100);
                "#,
            )
            .expect("seed legacy");
        }
        let db = LocalDb::open(&db_path).expect("migrate legacy db");
        let tasks = db.list_sniper_tasks("p1").expect("list migrated tasks");
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].session_id, "t-old");
        drop(db);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
