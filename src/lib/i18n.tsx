// c:\Users\ADMIN\Downloads\ForTunoShop\src\lib\i18n.tsx
// Language: TypeScript (React 19) | Runtime: WebView2 | Target: Zero-Dependency VI/EN i18n Provider
import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { AccountFormat, Product, VipTier } from './types';

export type Lang = 'vi' | 'en';

const STORAGE_KEY = 'tunoshop_lang';

const VI = {
  // Common
  'common.copy': 'Copy',
  'common.copied': 'Đã copy',
  'common.refresh': 'Làm mới',
  'common.update': 'Cập nhật',
  'common.on': 'Bật',
  'common.off': 'Tắt',
  'common.optional': 'Tùy chọn',
  'common.general': 'Chung',
  'common.member': 'Thành viên',

  // Login
  'login.subtitle': 'Mua nhanh qua API, canh kho SSE và lưu đơn cục bộ',
  'login.apiKeyLabel': 'API Key từ Bot',
  'login.apiKeyRequired': 'Dán API key lấy từ lệnh /apikey trong bot Telegram.',
  'login.hideKey': 'Ẩn API key',
  'login.showKey': 'Hiện API key',
  'login.hideServer': 'Ẩn cấu hình máy chủ',
  'login.serverSummary': 'Máy chủ: {url} · Nhấn để đổi',
  'login.serverUrl': 'Server URL',
  'login.profileLabel': 'Tên gợi nhớ',
  'login.profilePlaceholder': 'VD: Acc chính',
  'login.submitting': 'Đang xác thực API key...',
  'login.submit': 'Đăng nhập',
  'login.securityNote':
    'API key được lưu bảo vệ cục bộ trên máy bạn. Mọi lệnh mua bắn trực tiếp qua HTTP/2 từ máy bạn tới shop.',
  'login.savedProfiles': 'Tài khoản đã lưu',
  'login.noProfiles': 'Chưa lưu tài khoản nào',
  'login.noProfilesHintPre': 'Mở bot Telegram, gõ',
  'login.noProfilesHintPost': 'rồi dán khóa vào ô bên trái để đăng nhập lần đầu.',
  'login.deleteProfile': 'Xóa hồ sơ {label}',

  // TopBar
  'nav.aria': 'Điều hướng chính',
  'nav.shop': 'Mua nhanh',
  'nav.sniper': 'Auto-Snipe',
  'nav.orders': 'Đơn hàng',
  'nav.wallet': 'Ví & Nạp',
  'top.balance': 'Số dư',
  'top.conn.sse': 'SSE',
  'top.conn.poll': 'Poll',
  'top.conn.authError': 'Lỗi key',
  'top.conn.connecting': 'Đang nối',
  'top.refreshTitle': 'Làm mới số dư, tồn kho và đơn hàng',
  'top.logoutTitle': 'Đăng xuất / Đổi API key',
  'top.langTitle': 'Đổi ngôn ngữ (VI / EN)',

  // App toasts
  'toast.refreshedAll': 'Đã làm mới số dư, tồn kho và đơn hàng.',
  'toast.orderSuccess': 'Mua thành công #{id} ({ms}ms).',

  // ShopTab
  'shop.searchPlaceholder': 'Tìm tên sản phẩm hoặc SKU...',
  'shop.allCategories': 'Tất cả danh mục',
  'shop.inStockOnly': 'Còn hàng',
  'shop.col.product': 'Sản phẩm',
  'shop.col.price': 'Đơn giá',
  'shop.col.stock': 'Tồn kho',
  'shop.col.snipe': 'Snipe',
  'shop.emptyFilter': 'Không có sản phẩm nào khớp bộ lọc hiện tại.',
  'shop.hasWholesale': 'Có giá sỉ',
  'shop.snipeTitle': 'Canh hàng {sku}',
  'shop.warranty': 'Bảo hành {hours}h',
  'shop.stockBadge': 'Kho {n}',
  'shop.quantity': 'Số lượng',
  'shop.maxAvailable': 'Tối đa khả dụng',
  'shop.packQty': 'Gói {n}',
  'shop.deliveryFormat': 'Định dạng giao',
  'shop.promoCode': 'Mã giảm giá',
  'shop.unitPrice': 'Đơn giá',
  'shop.buying': 'Đang bắn API...',
  'shop.fastBuy': 'Bắn Mua Ngay (×{qty})',
  'shop.watchStock': 'Canh kho',
  'shop.emptyCatalog': 'Danh mục đang trống.',
  'shop.downloadTxt': 'Tải .txt',
  'shop.autoSaved': 'Đã tự lưu: {path}',
  'shop.moreLines': '... (+{n} dòng nữa — tải .txt để xem đủ)',
  'shop.pendingNotice': 'Đơn trạng thái {status} — đang tự động đồng bộ trong tab Đơn hàng.',

  // SniperTab
  'sniper.selectRequired': 'Chọn sản phẩm cần canh trước khi thêm tác vụ.',
  'sniper.createTitle': 'Tạo tác vụ Auto-Snipe',
  'sniper.productLabel': 'Sản phẩm canh kho',
  'sniper.stockWord': 'Kho',
  'sniper.targetQty': 'Tổng SL mục tiêu',
  'sniper.batchQty': 'Lô mỗi lần bắn',
  'sniper.minStock': 'Kho tối thiểu',
  'sniper.maxPrice': 'Trần đơn giá (VNĐ)',
  'sniper.unlimited': 'Không giới hạn',
  'sniper.buyAvailable': 'Mua vét theo tồn thực tế nếu kho về ít hơn mục tiêu',
  'sniper.autoExport': 'Tự động lưu file .txt ngay khi săn trúng',
  'sniper.stopNoBalance': 'Tự dừng task nếu ví không đủ tiền',
  'sniper.armImmediately': 'Bật canh & bắn ngay sau khi tạo',
  'sniper.saving': 'Đang lưu...',
  'sniper.addTask': 'Thêm tác vụ Auto-Snipe',
  'sniper.autoSaveTitle': 'Tự lưu & Polling dự phòng',
  'sniper.sound': 'Âm báo',
  'sniper.noDir': 'Chưa chọn thư mục tự lưu .txt',
  'sniper.folder': 'Thư mục',
  'sniper.pickDirTitle': 'Chọn thư mục tự động lưu file đơn hàng',
  'sniper.pollCycle': 'Chu kỳ Polling khi SSE gián đoạn',
  'sniper.tasksTitle': 'Tác vụ canh hàng',
  'sniper.sseTriggerHint': 'Kích hoạt ngay khi SSE nhận sự kiện restock',
  'sniper.noTasks': 'Chưa có tác vụ nào. Tạo ở bảng bên trái hoặc nhấn biểu tượng tâm ngắm ở tab Mua nhanh.',
  'sniper.status.watching': 'Đang canh',
  'sniper.status.buying': 'Đang bắn',
  'sniper.status.completed': 'Hoàn tất',
  'sniper.status.paused': 'Tạm dừng',
  'sniper.status.idle': 'Chờ',
  'sniper.progress': 'Tiến độ',
  'sniper.batch': 'Lô ×{n}',
  'sniper.buyAvailTag': 'Mua vét',
  'sniper.capTag': 'Trần {price}',
  'sniper.wonOrders': 'Trúng {n} đơn',
  'sniper.sessionTag': 'Phiên #{id}',
  'sniper.viewSession': 'Xem phiên',
  'sniper.downloadSession': 'Tải phiên .TXT',
  'sniper.exportedSessionToast': 'Đã xuất {n} dòng phiên #{id} ra {path}',
  'sniper.stop': 'Dừng',
  'sniper.start': 'Chạy',
  'sniper.resetTitle': 'Reset tiến độ về 0 và chạy lại',
  'sniper.deleteTitle': 'Xóa tác vụ',
  'sniper.logTitle': 'Nhật ký bắn API',
  'sniper.logWaiting': 'Đang chờ sự kiện từ server...',

  // OrdersTab
  'orders.syncedToast': 'Đã đồng bộ {n} đơn hàng vào máy.',
  'orders.updatedToast': 'Đã cập nhật đơn #{id} ({status}).',
  'orders.exportedToast': 'Đã xuất {n} dòng dữ liệu ra {path}',
  'orders.autoSaveEnabled': 'Đã bật tự động lưu đơn vào {dir}',
  'orders.searchPlaceholder': 'Tìm mã đơn, tên sản phẩm, hoặc nội dung tài khoản...',
  'orders.filterAll': 'Tất cả ({orders} đơn · {items} dòng)',
  'orders.filterDelivered': 'Đã giao',
  'orders.filterPending': 'Đang chờ / khác',
  'orders.sync': 'Đồng bộ',
  'orders.selectedCount': 'Chọn {n}:',
  'orders.mergeTxt': 'Gộp .TXT',
  'orders.autoSave': 'Auto-Save',
  'orders.autoSaveTitle': 'Bật tự động lưu .txt khi chốt đơn',
  'orders.folderLabel': 'Thư mục: {dir}',
  'orders.pickFolder': 'Chọn thư mục tự lưu',
  'orders.selectAll': 'Chọn tất cả ({n})',
  'orders.localArchive': 'Kho SQLite cục bộ',
  'orders.emptyFilter': 'Chưa có đơn hàng nào khớp bộ lọc.',
  'orders.linesCount': '({n} dòng)',
  'orders.delivered': 'Đã giao',
  'orders.copyUuid': 'Copy UUID đơn',
  'orders.reloadOrder': 'Tải lại đơn từ server',
  'orders.copyLines': 'Copy {n} dòng',
  'orders.downloadTxt': 'Tải .TXT',
  'orders.downloadCsv': 'Tải .CSV',
  'orders.downloadJson': 'Tải .JSON',
  'orders.savedAt': 'Đã lưu: {path}',
  'orders.pendingDetail': 'Đơn ở trạng thái {status} — chưa có dữ liệu giao hàng. Tool tự kiểm tra mỗi 5 giây.',
  'orders.copyLine': 'Copy dòng này',
  'orders.selectPrompt': 'Chọn một đơn hàng bên trái để xem nội dung và tải file.',
  'orders.loadingOrder': 'Đang tải đơn hàng...',
  'orders.showingLines': 'Đang hiện {shown}/{total} dòng · cuộn xuống để xem thêm',
  'orders.loadMore': 'Hiện thêm',
  'orders.groupSessions': 'Gom phiên Snipe',
  'orders.groupSessionsTitle': 'Gom các đơn bắn trong cùng một phiên Auto-Snipe thành một mục chung',
  'orders.sessionBadge': 'Snipe · {n} đơn',
  'orders.sessionHeaderSub': 'Phiên Snipe #{id} · {n} đơn lẻ',
  'orders.sessionAllPill': 'Tất cả ({n})',
  'orders.sessionRefreshedToast': 'Đã cập nhật {n} đơn trong phiên.',
  'orders.sessionPendingSummary': '{pending}/{total} đang chờ',

  // WalletTab
  'wallet.currentBalance': 'Số dư ví hiện tại',
  'wallet.lifetimeDeposit': 'Tổng nạp tích lũy: {amount}',
  'wallet.nextTier': 'Hạng tiếp theo: {name} (-{pct}%)',
  'wallet.remainingToNext': 'Còn {amount}',
  'wallet.methodBank': 'Chuyển khoản Bank QR',
  'wallet.methodUsdt': 'Nạp USDT (TinPay)',
  'wallet.bankAmountInvalid': 'Số tiền nạp bank từ 10.000₫ đến 300.000.000₫.',
  'wallet.bankAmountPlaceholder': 'Số tiền VNĐ (tối thiểu 10.000)',
  'wallet.createQr': 'Tạo mã QR',
  'wallet.bankCreatedToast': 'Đã tạo mã QR nạp {amount}.',
  'wallet.bankPaidToast': 'Nạp bank thành công +{amount}.',
  'wallet.bankPaidMemoToast': 'Nạp bank thành công +{amount} ({memo}).',
  'wallet.bankPendingToast': 'Chưa thấy giao dịch mới — hệ thống sẽ tự cộng ngay khi tiền về.',
  'wallet.bankCancelledToast': 'Đã hủy lệnh nạp bank.',
  'wallet.scanVietQr': 'Quét mã VietQR',
  'wallet.statusPaid': 'Đã cộng ví',
  'wallet.statusPending': 'Chờ chuyển khoản',
  'wallet.statusPaidShort': 'Đã nạp',
  'wallet.statusPendingShort': 'Chờ CK',
  'wallet.statusCancelled': 'Đã hủy',
  'wallet.expired': 'Hết hạn',
  'wallet.bankName': 'Ngân hàng',
  'wallet.accountName': 'Chủ TK',
  'wallet.accountNumber': 'Số TK',
  'wallet.amount': 'Số tiền',
  'wallet.memoHint': 'Nội dung CK (giữ nguyên để tự cộng ví):',
  'wallet.checkNow': 'Kiểm tra ngay',
  'wallet.cancelOrder': 'Hủy lệnh',
  'wallet.usdtPlaceholder': 'Số USDT (vd: 10)',
  'wallet.createUsdt': 'Tạo lệnh',
  'wallet.usdtCreatedToast': 'Đã tạo lệnh nạp {usdt} USDT.',
  'wallet.usdtPaidToast': 'Đã nhận thanh toán (+{amount}).',
  'wallet.bankHistory': 'Lệnh nạp Bank QR',
  'wallet.bankEmpty': 'Chưa có lệnh nạp Bank QR nào.',
  'wallet.usdtHistory': 'Lệnh nạp USDT',
  'wallet.usdtEmpty': 'Chưa có lệnh nạp USDT nào.',
  'wallet.payLink': 'Thanh toán',
  'wallet.reconcile': 'Đối soát',
  'wallet.ledgerTitle': 'Biến động số dư',
  'wallet.ledgerEmpty': 'Chưa có lịch sử giao dịch.',
  'wallet.balanceAfter': 'Còn {amount}',
} as const;

export type MessageKey = keyof typeof VI;

const EN: Record<MessageKey, string> = {
  // Common
  'common.copy': 'Copy',
  'common.copied': 'Copied',
  'common.refresh': 'Refresh',
  'common.update': 'Update',
  'common.on': 'On',
  'common.off': 'Off',
  'common.optional': 'Optional',
  'common.general': 'General',
  'common.member': 'Member',

  // Login
  'login.subtitle': 'Fast API checkout, SSE restock sniping & local order archive',
  'login.apiKeyLabel': 'Bot API Key',
  'login.apiKeyRequired': 'Paste the API key from /apikey in the Telegram bot.',
  'login.hideKey': 'Hide API key',
  'login.showKey': 'Show API key',
  'login.hideServer': 'Hide server settings',
  'login.serverSummary': 'Server: {url} · Click to change',
  'login.serverUrl': 'Server URL',
  'login.profileLabel': 'Profile label',
  'login.profilePlaceholder': 'e.g. Main account',
  'login.submitting': 'Verifying API key...',
  'login.submit': 'Sign in',
  'login.securityNote':
    'Your API key is stored locally and protected on your device. All orders are sent directly over HTTP/2 from your machine to the shop.',
  'login.savedProfiles': 'Saved profiles',
  'login.noProfiles': 'No saved profiles yet',
  'login.noProfilesHintPre': 'Open the Telegram bot, run',
  'login.noProfilesHintPost': 'and paste your key on the left to sign in.',
  'login.deleteProfile': 'Delete profile {label}',

  // TopBar
  'nav.aria': 'Primary navigation',
  'nav.shop': 'Fast Buy',
  'nav.sniper': 'Auto-Snipe',
  'nav.orders': 'Orders',
  'nav.wallet': 'Wallet & Top-up',
  'top.balance': 'Balance',
  'top.conn.sse': 'SSE',
  'top.conn.poll': 'Poll',
  'top.conn.authError': 'Auth err',
  'top.conn.connecting': 'Connecting',
  'top.refreshTitle': 'Refresh balance, stock and orders',
  'top.logoutTitle': 'Sign out / Switch API key',
  'top.langTitle': 'Switch language (VI / EN)',

  // App toasts
  'toast.refreshedAll': 'Refreshed balance, stock, and orders.',
  'toast.orderSuccess': 'Order #{id} completed ({ms}ms).',

  // ShopTab
  'shop.searchPlaceholder': 'Search product name or SKU...',
  'shop.allCategories': 'All categories',
  'shop.inStockOnly': 'In stock',
  'shop.col.product': 'Product',
  'shop.col.price': 'Unit Price',
  'shop.col.stock': 'Stock',
  'shop.col.snipe': 'Snipe',
  'shop.emptyFilter': 'No products match the current filter.',
  'shop.hasWholesale': 'Bulk tiers',
  'shop.snipeTitle': 'Watch stock for {sku}',
  'shop.warranty': '{hours}h warranty',
  'shop.stockBadge': 'Stock {n}',
  'shop.quantity': 'Quantity',
  'shop.maxAvailable': 'Max affordable',
  'shop.packQty': 'Pack {n}',
  'shop.deliveryFormat': 'Delivery format',
  'shop.promoCode': 'Promo code',
  'shop.unitPrice': 'Unit price',
  'shop.buying': 'Placing order...',
  'shop.fastBuy': 'Buy Now (×{qty})',
  'shop.watchStock': 'Snipe',
  'shop.emptyCatalog': 'Catalog is empty.',
  'shop.downloadTxt': 'Save .txt',
  'shop.autoSaved': 'Auto-saved: {path}',
  'shop.moreLines': '... (+{n} more lines — download .txt to view all)',
  'shop.pendingNotice': 'Order status {status} — syncing automatically in the Orders tab.',

  // SniperTab
  'sniper.selectRequired': 'Select a product before creating a sniper task.',
  'sniper.createTitle': 'New Auto-Snipe Task',
  'sniper.productLabel': 'Target product',
  'sniper.stockWord': 'Stock',
  'sniper.targetQty': 'Target qty',
  'sniper.batchQty': 'Batch size',
  'sniper.minStock': 'Min stock',
  'sniper.maxPrice': 'Max unit price (VND)',
  'sniper.unlimited': 'No limit',
  'sniper.buyAvailable': 'Buy available stock even when below batch size',
  'sniper.autoExport': 'Auto-save .txt file immediately on fill',
  'sniper.stopNoBalance': 'Auto-pause task when balance is insufficient',
  'sniper.armImmediately': 'Arm & start watching immediately',
  'sniper.saving': 'Saving...',
  'sniper.addTask': 'Add Auto-Snipe Task',
  'sniper.autoSaveTitle': 'Auto-Save & Fallback Polling',
  'sniper.sound': 'Alert sound',
  'sniper.noDir': 'No auto-save folder selected',
  'sniper.folder': 'Folder',
  'sniper.pickDirTitle': 'Choose auto-export folder for order files',
  'sniper.pollCycle': 'Fallback polling interval when SSE drops',
  'sniper.tasksTitle': 'Sniper Tasks',
  'sniper.sseTriggerHint': 'Triggers immediately on SSE restock event',
  'sniper.noTasks': 'No tasks yet. Create one on the left or click the crosshair icon in Fast Buy.',
  'sniper.status.watching': 'Watching',
  'sniper.status.buying': 'Buying',
  'sniper.status.completed': 'Completed',
  'sniper.status.paused': 'Paused',
  'sniper.status.idle': 'Idle',
  'sniper.progress': 'Progress',
  'sniper.batch': 'Batch ×{n}',
  'sniper.buyAvailTag': 'Sweep',
  'sniper.capTag': 'Cap {price}',
  'sniper.wonOrders': '{n} orders won',
  'sniper.sessionTag': 'Run #{id}',
  'sniper.viewSession': 'View run',
  'sniper.downloadSession': 'Save run .TXT',
  'sniper.exportedSessionToast': 'Exported {n} lines from run #{id} to {path}',
  'sniper.stop': 'Pause',
  'sniper.start': 'Start',
  'sniper.resetTitle': 'Reset progress to 0 and restart',
  'sniper.deleteTitle': 'Delete task',
  'sniper.logTitle': 'API Execution Log',
  'sniper.logWaiting': 'Waiting for server events...',

  // OrdersTab
  'orders.syncedToast': 'Synced {n} orders to local storage.',
  'orders.updatedToast': 'Updated order #{id} ({status}).',
  'orders.exportedToast': 'Exported {n} lines to {path}',
  'orders.autoSaveEnabled': 'Auto-save enabled for {dir}',
  'orders.searchPlaceholder': 'Search order ID, product name, or account content...',
  'orders.filterAll': 'All ({orders} orders · {items} lines)',
  'orders.filterDelivered': 'Delivered',
  'orders.filterPending': 'Pending / other',
  'orders.sync': 'Sync',
  'orders.selectedCount': '{n} selected:',
  'orders.mergeTxt': 'Merge .TXT',
  'orders.autoSave': 'Auto-Save',
  'orders.autoSaveTitle': 'Toggle automatic .txt export on delivered orders',
  'orders.folderLabel': 'Folder: {dir}',
  'orders.pickFolder': 'Choose auto-save folder',
  'orders.selectAll': 'Select all ({n})',
  'orders.localArchive': 'Local SQLite Archive',
  'orders.emptyFilter': 'No orders match the current filter.',
  'orders.linesCount': '({n} lines)',
  'orders.delivered': 'Delivered',
  'orders.copyUuid': 'Copy order UUID',
  'orders.reloadOrder': 'Reload order from server',
  'orders.copyLines': 'Copy {n} lines',
  'orders.downloadTxt': 'Save .TXT',
  'orders.downloadCsv': 'Save .CSV',
  'orders.downloadJson': 'Save .JSON',
  'orders.savedAt': 'Saved: {path}',
  'orders.pendingDetail': 'Order status is {status} — waiting for delivery. Checking automatically every 5s.',
  'orders.copyLine': 'Copy this line',
  'orders.selectPrompt': 'Select an order on the left to inspect lines and export.',
  'orders.loadingOrder': 'Loading order...',
  'orders.showingLines': 'Showing {shown}/{total} lines · scroll for more',
  'orders.loadMore': 'Load more',
  'orders.groupSessions': 'Group Snipe runs',
  'orders.groupSessionsTitle': 'Group orders from the same Auto-Snipe run into one entry',
  'orders.sessionBadge': 'Snipe · {n} orders',
  'orders.sessionHeaderSub': 'Snipe run #{id} · {n} sub-orders',
  'orders.sessionAllPill': 'All ({n})',
  'orders.sessionRefreshedToast': 'Refreshed {n} orders in this run.',
  'orders.sessionPendingSummary': '{pending}/{total} pending',

  // WalletTab
  'wallet.currentBalance': 'Current Balance',
  'wallet.lifetimeDeposit': 'Lifetime deposits: {amount}',
  'wallet.nextTier': 'Next tier: {name} (-{pct}%)',
  'wallet.remainingToNext': '{amount} remaining',
  'wallet.methodBank': 'Bank QR (VietQR)',
  'wallet.methodUsdt': 'USDT (TinPay)',
  'wallet.bankAmountInvalid': 'Bank top-up must be between 10,000 and 300,000,000 VND.',
  'wallet.bankAmountPlaceholder': 'Amount in VND (min 10,000)',
  'wallet.createQr': 'Generate QR',
  'wallet.bankCreatedToast': 'Created Bank QR for {amount}.',
  'wallet.bankPaidToast': 'Bank deposit credited +{amount}.',
  'wallet.bankPaidMemoToast': 'Bank deposit credited +{amount} ({memo}).',
  'wallet.bankPendingToast': 'No incoming transfer detected yet — credits automatically once received.',
  'wallet.bankCancelledToast': 'Bank deposit cancelled.',
  'wallet.scanVietQr': 'Scan VietQR Code',
  'wallet.statusPaid': 'Credited',
  'wallet.statusPending': 'Awaiting transfer',
  'wallet.statusPaidShort': 'Paid',
  'wallet.statusPendingShort': 'Pending',
  'wallet.statusCancelled': 'Cancelled',
  'wallet.expired': 'Expired',
  'wallet.bankName': 'Bank',
  'wallet.accountName': 'Account Name',
  'wallet.accountNumber': 'Account No.',
  'wallet.amount': 'Exact Amount',
  'wallet.memoHint': 'Transfer memo (must match exactly for auto-credit):',
  'wallet.checkNow': 'Check Now',
  'wallet.cancelOrder': 'Cancel',
  'wallet.usdtPlaceholder': 'USDT amount (e.g. 10)',
  'wallet.createUsdt': 'Create Deposit',
  'wallet.usdtCreatedToast': 'Created {usdt} USDT deposit.',
  'wallet.usdtPaidToast': 'Payment confirmed (+{amount}).',
  'wallet.bankHistory': 'Bank QR Deposits',
  'wallet.bankEmpty': 'No Bank QR deposits yet.',
  'wallet.usdtHistory': 'USDT Deposits',
  'wallet.usdtEmpty': 'No USDT deposits yet.',
  'wallet.payLink': 'Pay',
  'wallet.reconcile': 'Check',
  'wallet.ledgerTitle': 'Balance History',
  'wallet.ledgerEmpty': 'No ledger entries yet.',
  'wallet.balanceAfter': 'Bal {amount}',
};

const DICTS: Record<Lang, Record<MessageKey, string>> = { vi: VI, en: EN };

function detectInitialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'vi' || saved === 'en') return saved;
  } catch {
    // Ignore storage access errors
  }
  const nav = typeof navigator !== 'undefined' ? String(navigator.language || '').toLowerCase() : '';
  return nav.startsWith('vi') ? 'vi' : 'en';
}

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Lang>(detectInitialLang);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore
    }
    document.documentElement.lang = next;
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'vi' ? 'en' : 'vi');
  }, [lang, setLang]);

  const t = useCallback(
    (key: MessageKey, vars?: Record<string, string | number>): string => {
      let text = DICTS[lang][key] ?? VI[key] ?? key;
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          text = text.split(`{${k}}`).join(String(v));
        }
      }
      return text;
    },
    [lang],
  );

  const value = useMemo(() => ({ lang, setLang, toggleLang, t }), [lang, setLang, toggleLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}

export function localizedProductName(p: Product, lang: Lang): string {
  return lang === 'en' && p.name_en?.trim() ? p.name_en : p.name;
}

export function localizedProductDesc(p: Product, lang: Lang): string {
  return lang === 'en' && p.description_en?.trim() ? p.description_en : p.description;
}

export function localizedProductCategory(p: Product, lang: Lang): string {
  return lang === 'en' && p.category_en?.trim() ? p.category_en : p.category;
}

export function localizedFormatName(f: AccountFormat, lang: Lang): string {
  return lang === 'en' && f.nameEn?.trim() ? f.nameEn : f.name;
}

export function localizedVipName(tier: VipTier | null | undefined, lang: Lang): string {
  if (!tier) return lang === 'en' ? 'Member' : 'Thành viên';
  return lang === 'en' && tier.nameEn?.trim() ? tier.nameEn : tier.nameVi || tier.nameEn || '';
}
