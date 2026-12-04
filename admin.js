/* FuelParts KZ — Protected Admin Panel (/admin) */

const ADMIN_STATUS_META = {
    new: { label: "Новый", cls: "status--new" },
    processing: { label: "В обработке", cls: "status--processing" },
    confirmed: { label: "Подтверждён", cls: "status--confirmed" },
    shipped: { label: "Отправлен", cls: "status--shipped" },
    completed: { label: "Завершён", cls: "status--completed" },
    cancelled: { label: "Отменён", cls: "status--cancelled" }
};

const PAYMENT_STATUS_META = {
    awaiting_confirmation: "Ожидает подтверждения",
    unpaid: "Не оплачен",
    pending_payment: "Ожидает оплаты",
    paid: "Оплачен",
    refunded: "Возврат"
};

let adminSupabase = null;
let adminSessionUser = null;
let adminVerified = false;
let activeSection = "stats";

let statsData = null;
let ordersState = { page: 1, limit: 20, total: 0, items: [] };
let productsAll = [];
let productsPage = 1;
const productsPageSize = 20;
let usersState = { page: 1, limit: 25, total: 0, items: [] };
let pendingDeleteProduct = null;

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function sanitizeMediaUrl(url) {
    const clean = String(url || "").trim();
    if (!clean) return "";
    if (/^https:\/\//i.test(clean) || /^http:\/\//i.test(clean)) return clean;
    if (/^\/[^/]/.test(clean) || /^assets\//i.test(clean)) return clean;
    return "";
}

function formatPrice(value) {
    if (value == null || !Number.isFinite(Number(value))) return "—";
    return new Intl.NumberFormat("kk-KZ").format(Number(value)) + " ₸";
}

function formatDateTime(iso) {
    if (!iso) return "—";
    return new Date(iso).toLocaleString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function debounce(fn, delay = 200) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), delay);
    };
}

let toastTimer;
function showToast(message) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function showGateMessage(msg, isError = true) {
    const el = document.getElementById("adminGateMessage");
    if (!el) return;
    if (!msg) {
        el.hidden = true;
        el.textContent = "";
    } else {
        el.hidden = false;
        el.textContent = msg;
        el.className = `admin-gate__message ${isError ? "is-error" : "is-success"}`;
    }
}

function setGateView(state) {
    const loading = document.getElementById("adminGateLoading");
    const authScreen = document.getElementById("adminAuthScreen");
    const workspace = document.getElementById("adminWorkspace");
    const loginBlock = document.getElementById("adminLoginBlock");
    const forbiddenBlock = document.getElementById("adminForbiddenBlock");
    const titleEl = document.getElementById("adminGateTitle");

    loading.hidden = state !== "loading";
    authScreen.hidden = state !== "login" && state !== "forbidden";
    workspace.hidden = state !== "workspace";

    if (state === "login") {
        titleEl.textContent = "Вход в админ-панель";
        loginBlock.hidden = false;
        forbiddenBlock.hidden = true;
    } else if (state === "forbidden") {
        titleEl.textContent = "Доступ запрещён (403)";
        loginBlock.hidden = true;
        forbiddenBlock.hidden = false;
        document.getElementById("adminCurrentEmail").textContent = adminSessionUser?.email || "—";
    }
}

function inspectOAuthUrl() {
    try {
        const url = new URL(window.location.href);
        const err = url.searchParams.get("error");
        const desc = url.searchParams.get("error_description");
        const hasParams = url.searchParams.has("code") || url.searchParams.has("error") || url.searchParams.has("error_description");
        if (err || desc) {
            showGateMessage(desc || "Ошибка авторизации Google", true);
        }
        if (hasParams) {
            ["code", "state", "error", "error_code", "error_description"].forEach(k => url.searchParams.delete(k));
            window.history.replaceState({}, "", url.toString());
        }
    } catch (_) {}
}

function invalidateStorefrontCatalogCache() {
    try {
        localStorage.removeItem("fuelpartsProductsCache_v2");
    } catch (_) {}
}

async function verifyAndEnterWorkspace(user) {
    adminSessionUser = user || null;
    adminVerified = false;

    if (!adminSupabase) {
        setGateView("login");
        showGateMessage("Supabase не настроен в supabase-config.js.", true);
        return;
    }

    if (!adminSessionUser) {
        setGateView("login");
        return;
    }

    setGateView("loading");
    try {
        const { data, error } = await adminSupabase.rpc("get_my_admin_status");
        if (error) throw error;
        if (!data?.is_admin) {
            setGateView("forbidden");
            return;
        }
        adminVerified = true;
        document.getElementById("adminTopEmail").textContent = adminSessionUser.email || "";
        setGateView("workspace");
        await loadAllAdminData();
    } catch (error) {
        console.error("Ошибка проверки прав администратора", error);
        setGateView("forbidden");
        showGateMessage(`Не удалось подтвердить права на сервере: ${error.message || "проверьте SQL-миграцию."}`, true);
    }
}

async function initAdmin() {
    const config = window.FUELPARTS_SUPABASE_CONFIG || {};
    if (!window.supabase || !config.url || !config.anonKey) {
        setGateView("login");
        showGateMessage("Не найдены параметры Supabase в supabase-config.js.", true);
        return;
    }

    adminSupabase = window.supabase.createClient(config.url, config.anonKey, {
        auth: {
            flowType: "pkce",
            autoRefreshToken: true,
            persistSession: true,
            detectSessionInUrl: true
        }
    });

    let initialDone = false;
    adminSupabase.auth.onAuthStateChange((event, session) => {
        if (!initialDone) return;
        const user = session?.user || null;
        if (event === "SIGNED_OUT" || !user) {
            adminVerified = false;
            adminSessionUser = null;
            setGateView("login");
        } else if (user.id !== adminSessionUser?.id) {
            verifyAndEnterWorkspace(user);
        }
    });

    const { data, error } = await adminSupabase.auth.getSession();
    inspectOAuthUrl();
    initialDone = true;
    if (error) {
        setGateView("login");
        showGateMessage(error.message || "Ошибка чтения сессии", true);
        return;
    }
    await verifyAndEnterWorkspace(data.session?.user || null);
}

// --- Data Loaders (All Server-Gated) ---

async function loadAllAdminData() {
    if (!adminVerified) return;
    await Promise.allSettled([
        loadStats(),
        loadOrders(),
        loadProducts(),
        loadUsers()
    ]);
}

async function loadStats() {
    try {
        const { data, error } = await adminSupabase.rpc("admin_get_dashboard_stats");
        if (error) throw error;
        statsData = data || {};
        renderStats();
        const seedBanner = document.getElementById("adminSeedBanner");
        if (seedBanner) {
            seedBanner.hidden = (Number(statsData.total_products) || 0) > 0;
        }
    } catch (error) {
        showToast(`Ошибка загрузки статистики: ${error.message || ""}`);
    }
}

function renderStats() {
    const s = statsData || {};
    const kpiGrid = document.getElementById("adminKpiGrid");
    const breakdown = document.getElementById("adminStatusBreakdown");
    if (kpiGrid) {
        kpiGrid.innerHTML = `
            <article class="admin-kpi-card admin-kpi-card--accent">
                <span>Общая сумма заказов</span>
                <strong>${formatPrice(s.total_revenue || 0)}</strong>
                <small>Без учёта отменённых · Выполнено: ${formatPrice(s.completed_revenue || 0)}</small>
            </article>
            <article class="admin-kpi-card">
                <span>Всего заказов</span>
                <strong>${Number(s.total_orders || 0)}</strong>
                <small>Новых: ${Number(s.new_orders || 0)} · В работе: ${Number(s.processing_orders || 0)}</small>
            </article>
            <article class="admin-kpi-card">
                <span>Пользователей</span>
                <strong>${Number(s.total_users || 0)}</strong>
                <small>Зарегистрированных в системе</small>
            </article>
            <article class="admin-kpi-card">
                <span>Товаров в базе</span>
                <strong>${Number(s.total_products || 0)}</strong>
                <small>Активных: ${Number(s.active_products || 0)} · Нет в наличии: ${Number(s.out_of_stock_products || 0)}</small>
            </article>
        `;
    }
    if (breakdown) {
        const rows = [
            { key: "new", count: s.new_orders || 0 },
            { key: "processing", count: s.processing_orders || 0 },
            { key: "confirmed", count: s.confirmed_orders || 0 },
            { key: "shipped", count: s.shipped_orders || 0 },
            { key: "completed", count: s.completed_orders || 0 },
            { key: "cancelled", count: s.cancelled_orders || 0 }
        ];
        breakdown.innerHTML = `
            <h3>Заказы по статусам</h3>
            <div class="admin-status-grid">
                ${rows.map(r => {
                    const meta = ADMIN_STATUS_META[r.key];
                    return `<button type="button" class="admin-status-pill-card" data-jump-order-status="${r.key}">
                        <span class="account-list-item__status ${meta.cls}">${escapeHtml(meta.label)}</span>
                        <strong>${Number(r.count)}</strong>
                    </button>`;
                }).join("")}
            </div>
        `;
    }
}

async function loadOrders() {
    const container = document.getElementById("adminOrdersContainer");
    const status = document.getElementById("adminOrderStatusFilter")?.value || "all";
    const search = document.getElementById("adminOrderSearch")?.value.trim() || "";
    const offset = (ordersState.page - 1) * ordersState.limit;
    if (container) container.innerHTML = `<div class="admin-loading">Загрузка заказов…</div>`;
    try {
        const { data, error } = await adminSupabase.rpc("admin_list_orders", {
            p_status: status,
            p_search: search,
            p_limit: ordersState.limit,
            p_offset: offset
        });
        if (error) throw error;
        ordersState.total = Number(data?.total_count || 0);
        ordersState.items = Array.isArray(data?.orders) ? data.orders : [];
        renderOrders();
    } catch (error) {
        if (container) container.innerHTML = `<div class="admin-error">Ошибка: ${escapeHtml(error.message || "не удалось загрузить заказы")}</div>`;
    }
}

function renderOrders() {
    const container = document.getElementById("adminOrdersContainer");
    const pager = document.getElementById("adminOrdersPagination");
    if (!container) return;

    if (!ordersState.items.length) {
        container.innerHTML = `<p class="account-empty">Заказы по заданным критериям не найдены.</p>`;
        if (pager) pager.innerHTML = "";
        return;
    }

    container.innerHTML = `
        <div class="admin-cards-list">
            ${ordersState.items.map(order => {
                const st = ADMIN_STATUS_META[order.status] || { label: order.status, cls: "" };
                const shortId = String(order.id || "").slice(0, 8).toUpperCase();
                const items = Array.isArray(order.items) ? order.items : [];
                const itemsText = items.map(i => `${i.name} × ${i.quantity}`).join(", ");
                return `
                <article class="admin-record-card">
                    <div class="admin-record-card__main">
                        <div class="admin-record-card__top">
                            <strong>Заказ №${escapeHtml(shortId)}</strong>
                            <span class="account-list-item__status ${st.cls}">${escapeHtml(st.label)}</span>
                            <span class="admin-date">${escapeHtml(formatDateTime(order.created_at))}</span>
                        </div>
                        <div class="admin-record-card__info">
                            <span><b>Клиент:</b> ${escapeHtml(order.customer_name)}</span>
                            <span><b>Телефон:</b> ${escapeHtml(order.phone)}</span>
                            ${order.customer_email ? `<span><b>Email:</b> ${escapeHtml(order.customer_email)}</span>` : ""}
                            <span><b>Доставка:</b> ${escapeHtml(order.delivery)}</span>
                        </div>
                        <div class="admin-record-card__items">${escapeHtml(itemsText)}</div>
                    </div>
                    <div class="admin-record-card__side">
                        <strong class="admin-record-card__total">${formatPrice(order.total)}</strong>
                        <select class="admin-inline-select" data-quick-order-status="${escapeHtml(order.id)}" aria-label="Изменить статус заказа">
                            ${Object.entries(ADMIN_STATUS_META).map(([key, meta]) =>
                                `<option value="${key}" ${order.status === key ? "selected" : ""}>${escapeHtml(meta.label)}</option>`
                            ).join("")}
                        </select>
                        <button type="button" class="admin-btn-secondary" data-view-order="${escapeHtml(order.id)}">Подробнее</button>
                    </div>
                </article>`;
            }).join("")}
        </div>
    `;

    renderSimplePagination(pager, ordersState.page, ordersState.limit, ordersState.total, "order");
}

function openOrderDetailModal(orderId) {
    const order = ordersState.items.find(o => o.id === orderId);
    if (!order) return;
    const shortId = String(order.id || "").slice(0, 8).toUpperCase();
    const items = Array.isArray(order.items) ? order.items : [];
    const payLabel = PAYMENT_STATUS_META[order.payment_status] || order.payment_status || "Ожидает подтверждения";

    document.getElementById("adminOrderModalTitle").textContent = `Заказ №${shortId}`;
    document.getElementById("adminOrderModalBody").innerHTML = `
        <div class="admin-order-detail-grid">
            <div><span>ID:</span><code>${escapeHtml(order.id)}</code></div>
            <div><span>Создан:</span><strong>${escapeHtml(formatDateTime(order.created_at))}</strong></div>
            <div><span>Клиент:</span><strong>${escapeHtml(order.customer_name)}</strong></div>
            <div><span>Телефон:</span><a href="tel:${escapeHtml(order.phone)}">${escapeHtml(order.phone)}</a></div>
            <div><span>Email:</span><strong>${escapeHtml(order.customer_email || "—")}</strong></div>
            <div><span>Доставка:</span><strong>${escapeHtml(order.delivery)}</strong></div>
            <div><span>Адрес:</span><strong>${escapeHtml(order.address)}</strong></div>
            <div><span>Оплата:</span><strong>${escapeHtml(order.payment)} (${escapeHtml(payLabel)})</strong></div>
            ${order.comment ? `<div class="full"><span>Комментарий:</span><p>${escapeHtml(order.comment)}</p></div>` : ""}
        </div>
        <div class="admin-order-status-bar">
            <label>Статус заказа:
                <select id="modalOrderStatusSelect">
                    ${Object.entries(ADMIN_STATUS_META).map(([key, meta]) =>
                        `<option value="${key}" ${order.status === key ? "selected" : ""}>${escapeHtml(meta.label)}</option>`
                    ).join("")}
                </select>
            </label>
            <button type="button" class="admin-btn-primary" id="saveModalOrderStatusBtn" data-order-id="${escapeHtml(order.id)}">Сохранить статус</button>
        </div>
        <h3>Состав заказа (${items.length})</h3>
        <div class="admin-order-items-table">
            ${items.map(i => `
                <div class="admin-order-item-row">
                    <div>
                        <strong>${escapeHtml(i.name)}</strong>
                        <small>ID: ${escapeHtml(i.product_id)}${i.article ? ` · Арт: ${escapeHtml(i.article)}` : ""}</small>
                    </div>
                    <span>${Number(i.quantity)} × ${formatPrice(i.unit_price)}</span>
                    <b>${formatPrice((Number(i.unit_price) || 0) * Number(i.quantity || 1))}</b>
                </div>
            `).join("")}
        </div>
        <div class="admin-order-grand-total"><span>Итого по заказу:</span><strong>${formatPrice(order.total)}</strong></div>
    `;
    document.getElementById("adminOrderOverlay").classList.add("open");
    document.getElementById("adminOrderModal").classList.add("open");
    document.body.classList.add("modal-open");
}

function closeOrderDetailModal() {
    document.getElementById("adminOrderOverlay").classList.remove("open");
    document.getElementById("adminOrderModal").classList.remove("open");
    document.body.classList.remove("modal-open");
}

async function updateOrderStatus(orderId, newStatus) {
    try {
        const { error } = await adminSupabase.rpc("admin_update_order_status", {
            p_order_id: orderId,
            p_status: newStatus
        });
        if (error) throw error;
        invalidateStorefrontCatalogCache();
        showToast("Статус заказа обновлён");
        await Promise.all([loadOrders(), loadStats(), loadProducts()]);
    } catch (error) {
        showToast(`Не удалось обновить статус: ${error.message || ""}`);
        await loadOrders();
    }
}

async function loadProducts() {
    const container = document.getElementById("adminProductsContainer");
    if (container && !productsAll.length) {
        container.innerHTML = `<div class="admin-loading">Загрузка товаров из Supabase…</div>`;
    }
    try {
        const { data, error } = await adminSupabase
            .from("products")
            .select("*")
            .order("id", { ascending: true })
            .range(0, 999);
        if (error) throw error;
        productsAll = Array.isArray(data) ? data : [];
        renderProductsTable();
    } catch (error) {
        if (container) container.innerHTML = `<div class="admin-error">Ошибка загрузки товаров: ${escapeHtml(error.message || "")}</div>`;
    }
}

function getFilteredAdminProducts() {
    const q = (document.getElementById("adminProductSearch")?.value || "").trim().toLowerCase();
    const cat = document.getElementById("adminProductCategoryFilter")?.value || "all";
    const stockFilter = document.getElementById("adminProductStockFilter")?.value || "all";

    return productsAll.filter(p => {
        if (cat !== "all" && p.category !== cat) return false;
        if (stockFilter === "in_stock" && (!p.is_active || Number(p.stock) <= 0)) return false;
        if (stockFilter === "out_of_stock" && Number(p.stock) > 0) return false;
        if (stockFilter === "inactive" && p.is_active) return false;
        if (!q) return true;
        const hay = [
            p.id, p.name, p.brand, p.article, p.part_category,
            JSON.stringify(p.oem_numbers || []), JSON.stringify(p.analog_numbers || [])
        ].join(" ").toLowerCase();
        return hay.includes(q);
    });
}

function renderProductsTable() {
    const container = document.getElementById("adminProductsContainer");
    const pager = document.getElementById("adminProductsPagination");
    if (!container) return;

    const filtered = getFilteredAdminProducts();
    if (!filtered.length) {
        container.innerHTML = `<p class="account-empty">Товаров по текущему фильтру не найдено.</p>`;
        if (pager) pager.innerHTML = "";
        return;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / productsPageSize));
    if (productsPage > totalPages) productsPage = totalPages;
    const slice = filtered.slice((productsPage - 1) * productsPageSize, productsPage * productsPageSize);

    container.innerHTML = `
        <div class="admin-cards-list">
            ${slice.map(p => `
                <article class="admin-record-card admin-product-row${p.is_active ? "" : " is-inactive"}" data-admin-prod-row="${p.id}">
                    <img class="admin-prod-thumb" src="${escapeHtml(sanitizeMediaUrl(p.image))}" alt="" onerror="this.style.visibility='hidden'">
                    <div class="admin-record-card__main">
                        <div class="admin-record-card__top">
                            <strong>${escapeHtml(p.name)}</strong>
                            <span class="admin-id-pill">ID ${p.id}</span>
                            ${p.is_active ? "" : `<span class="account-list-item__status status--cancelled">Скрыт</span>`}
                            ${Number(p.stock) <= 0 ? `<span class="account-list-item__status status--cancelled">Нет в наличии</span>` : ""}
                        </div>
                        <div class="admin-record-card__info">
                            <span><b>Бренд:</b> ${escapeHtml(p.brand || "—")}</span>
                            <span><b>Арт:</b> ${escapeHtml(p.article || "—")}</span>
                            <span><b>Категория:</b> ${escapeHtml(p.part_category || p.category)}</span>
                        </div>
                    </div>
                    <div class="admin-product-quick">
                        <label>Цена (₸)
                            <input type="number" min="0" step="1" data-quick-price="${p.id}" value="${p.price != null ? Number(p.price) : ""}">
                        </label>
                        <label>Остаток
                            <input type="number" min="0" step="1" data-quick-stock="${p.id}" value="${Number(p.stock ?? 0)}">
                        </label>
                        <button type="button" class="admin-btn-secondary" data-save-quick-prod="${p.id}">Сохранить</button>
                    </div>
                    <div class="admin-product-actions">
                        <button type="button" class="admin-btn-secondary" data-edit-product="${p.id}">Редактировать</button>
                        <button type="button" class="admin-btn-danger" data-delete-product="${p.id}">Удалить</button>
                    </div>
                </article>
            `).join("")}
        </div>
    `;

    renderSimplePagination(pager, productsPage, productsPageSize, filtered.length, "product");
}

function renderCompatFormRow(c = {}) {
    return `
    <div class="admin-compat-row">
        <input type="text" data-cf="make" value="${escapeHtml(c.make || "")}" placeholder="Марка">
        <input type="text" data-cf="model" value="${escapeHtml(c.model || "")}" placeholder="Модель">
        <input type="text" data-cf="generation" value="${escapeHtml(c.generation || "")}" placeholder="Поколение">
        <input type="number" data-cf="yearFrom" value="${c.yearFrom || ""}" placeholder="Год от">
        <input type="number" data-cf="yearTo" value="${c.yearTo || ""}" placeholder="Год до">
        <input type="text" data-cf="engineCode" value="${escapeHtml(c.engineCode || "")}" placeholder="Код ДВС">
        <input type="text" data-cf="engineVolume" value="${escapeHtml(c.engineVolume || "")}" placeholder="Объём">
        <input type="text" data-cf="fuelType" value="${escapeHtml(c.fuelType || "")}" placeholder="Топливо">
        <button type="button" class="admin-remove-row" data-remove-compat-row aria-label="Удалить">×</button>
    </div>`;
}

function openProductEditorModal(productId = null) {
    const p = productId ? productsAll.find(item => item.id === Number(productId)) : null;
    document.getElementById("adminProductModalTitle").textContent = p ? `Редактирование ID ${p.id}` : "Новый товар";
    const oems = Array.isArray(p?.oem_numbers) ? p.oem_numbers.join(", ") : "";
    const analogs = Array.isArray(p?.analog_numbers) ? p.analog_numbers.join(", ") : "";
    const compat = Array.isArray(p?.compatibility) ? p.compatibility : [];

    document.getElementById("adminProductModalBody").innerHTML = `
        <form id="adminProductForm" class="admin-form" data-editing-id="${p ? p.id : ""}">
            <div class="admin-form-grid">
                <label>Название товара *<input type="text" name="name" required maxlength="250" value="${escapeHtml(p?.name || "")}"></label>
                <label>Бренд<input type="text" name="brand" maxlength="120" value="${escapeHtml(p?.brand || "")}"></label>
                <label>Артикул<input type="text" name="article" maxlength="100" value="${escapeHtml(p?.article || "")}"></label>
                <label>Цена (₸)<input type="number" name="price" min="0" step="1" value="${p?.price != null ? Number(p.price) : ""}"></label>
                <label>Количество на складе<input type="number" name="stock" min="0" step="1" value="${Number(p?.stock ?? 1)}"></label>
                <label>Раздел каталога
                    <select name="category">
                        <option value="pumps" ${p?.category === "pumps" ? "selected" : ""}>Топливные насосы (pumps)</option>
                        <option value="sensors" ${p?.category === "sensors" ? "selected" : ""}>Датчики кислорода (sensors)</option>
                        <option value="ignition" ${p?.category === "ignition" ? "selected" : ""}>Свечные провода (ignition)</option>
                        <option value="accessories" ${!p || p?.category === "accessories" ? "selected" : ""}>Фильтры и аксессуары (accessories)</option>
                    </select>
                </label>
                <label>Категория детали<input type="text" name="part_category" maxlength="120" value="${escapeHtml(p?.part_category || "Аксессуары и комплектующие")}"></label>
                <label>Оригинал / Аналог
                    <select name="is_original">
                        <option value="Аналог" ${p?.is_original === "Аналог" ? "selected" : ""}>Аналог</option>
                        <option value="Оригинал" ${p?.is_original === "Оригинал" ? "selected" : ""}>Оригинал</option>
                        <option value="Оригинал / OEM-поставщик" ${p?.is_original === "Оригинал / OEM-поставщик" ? "selected" : ""}>Оригинал / OEM-поставщик</option>
                        <option value="Требует проверки" ${!p || p?.is_original === "Требует проверки" ? "selected" : ""}>Требует проверки</option>
                    </select>
                </label>
                <label>Статус совместимости
                    <select name="compatibility_status">
                        <option value="Подтверждено" ${p?.compatibility_status === "Подтверждено" ? "selected" : ""}>Подтверждено</option>
                        <option value="Универсальный" ${p?.compatibility_status === "Универсальный" ? "selected" : ""}>Универсальный</option>
                        <option value="Требует проверки" ${!p || p?.compatibility_status === "Требует проверки" ? "selected" : ""}>Требует проверки</option>
                    </select>
                </label>
                <label>Бейдж (напр. Хит)<input type="text" name="badge" maxlength="40" value="${escapeHtml(p?.badge || "")}"></label>
                <label>URL изображения (HTTPS)<input type="url" name="image" maxlength="1000" value="${escapeHtml(p?.image || "")}"></label>
                <label>OEM-номера (через запятую)<input type="text" name="oem_numbers" value="${escapeHtml(oems)}"></label>
                <label>Аналоги (через запятую)<input type="text" name="analog_numbers" value="${escapeHtml(analogs)}"></label>
            </div>
            <div class="admin-checkbox-row">
                <label class="admin-check"><input type="checkbox" name="is_active" ${p?.is_active !== false ? "checked" : ""}> Товар активен и отображается на витрине</label>
                <label class="admin-check"><input type="checkbox" name="track_stock" ${p?.track_stock ? "checked" : ""}> Строгий учёт остатка (списывать количество при заказе)</label>
            </div>
            <label>Описание<textarea name="description" rows="3" maxlength="4000">${escapeHtml(p?.description || "")}</textarea></label>
            <div class="admin-compat-section">
                <div class="admin-compat-section__head">
                    <h3>Совместимые автомобили</h3>
                    <button type="button" id="addEditorCompatRow" class="admin-btn-secondary">+ Добавить авто</button>
                </div>
                <div id="editorCompatRows">
                    ${compat.map(renderCompatFormRow).join("")}
                </div>
            </div>
            <div class="admin-form-actions">
                <button type="submit" class="admin-btn-primary">Сохранить товар</button>
                <button type="button" class="admin-btn-secondary" id="cancelProductModalBtn">Отмена</button>
            </div>
        </form>
    `;
    document.getElementById("adminProductOverlay").classList.add("open");
    document.getElementById("adminProductModal").classList.add("open");
    document.body.classList.add("modal-open");
}

function closeProductEditorModal() {
    document.getElementById("adminProductOverlay").classList.remove("open");
    document.getElementById("adminProductModal").classList.remove("open");
    document.body.classList.remove("modal-open");
}

function openDeleteModal(product) {
    pendingDeleteProduct = product;
    document.getElementById("adminDeleteDesc").textContent = `Товар «${product.name}» (ID ${product.id}) будет удалён из базы Supabase.`;
    document.getElementById("adminDeleteOverlay").classList.add("open");
    document.getElementById("adminDeleteModal").classList.add("open");
    document.body.classList.add("modal-open");
}

function closeDeleteModal() {
    pendingDeleteProduct = null;
    document.getElementById("adminDeleteOverlay").classList.remove("open");
    document.getElementById("adminDeleteModal").classList.remove("open");
    document.body.classList.remove("modal-open");
}

async function seedCatalogFromStaticFile(overwrite = false) {
    try {
        const res = await fetch("catalog.json", { cache: "no-store" });
        if (!res.ok) throw new Error("Не удалось прочитать catalog.json");
        const items = await res.json();
        if (!Array.isArray(items) || !items.length) throw new Error("catalog.json пуст");

        showToast("Загрузка товаров в Supabase…");
        const chunkSize = 150;
        let totalSaved = 0;
        for (let i = 0; i < items.length; i += chunkSize) {
            const chunk = items.slice(i, i + chunkSize);
            const { data, error } = await adminSupabase.rpc("admin_bulk_seed_products", {
                p_products: chunk,
                p_overwrite: overwrite
            });
            if (error) throw error;
            totalSaved += Number(data || 0);
        }
        invalidateStorefrontCatalogCache();
        showToast(`Синхронизация завершена: добавлено/обновлено ${totalSaved}`);
        await Promise.all([loadProducts(), loadStats()]);
    } catch (error) {
        showToast(`Ошибка синхронизации: ${error.message || ""}`);
    }
}

async function loadUsers() {
    const container = document.getElementById("adminUsersContainer");
    const pager = document.getElementById("adminUsersPagination");
    const search = document.getElementById("adminUserSearch")?.value.trim() || "";
    const offset = (usersState.page - 1) * usersState.limit;
    if (container) container.innerHTML = `<div class="admin-loading">Загрузка пользователей…</div>`;
    try {
        const { data, error } = await adminSupabase.rpc("admin_list_users", {
            p_search: search,
            p_limit: usersState.limit,
            p_offset: offset
        });
        if (error) throw error;
        usersState.total = Number(data?.total_count || 0);
        usersState.items = Array.isArray(data?.users) ? data.users : [];
        if (!container) return;
        if (!usersState.items.length) {
            container.innerHTML = `<p class="account-empty">Пользователи не найдены.</p>`;
            if (pager) pager.innerHTML = "";
            return;
        }
        container.innerHTML = `
            <div class="admin-cards-list">
                ${usersState.items.map(u => `
                    <article class="admin-record-card">
                        <div class="admin-record-card__main">
                            <div class="admin-record-card__top">
                                <strong>${escapeHtml(u.display_name || u.email || "Без имени")}</strong>
                                <span class="account-list-item__status ${u.role === "admin" ? "status--confirmed" : "status--processing"}">${u.role === "admin" ? "Администратор" : "Покупатель"}</span>
                                <span class="admin-date">${u.email_confirmed ? "✓ Email подтверждён" : "○ Не подтверждён"}</span>
                            </div>
                            <div class="admin-record-card__info">
                                <span><b>Email:</b> ${escapeHtml(u.email || "—")}</span>
                                ${u.phone ? `<span><b>Телефон:</b> ${escapeHtml(u.phone)}</span>` : ""}
                                <span><b>Регистрация:</b> ${escapeHtml(formatDateTime(u.created_at))}</span>
                                <span><b>Последний вход:</b> ${escapeHtml(formatDateTime(u.last_sign_in_at))}</span>
                            </div>
                        </div>
                        <div class="admin-record-card__side">
                            <strong>Заказов: ${Number(u.orders_count || 0)}</strong>
                            <span>Сумма: ${formatPrice(u.total_spent || 0)}</span>
                        </div>
                    </article>
                `).join("")}
            </div>
        `;
        renderSimplePagination(pager, usersState.page, usersState.limit, usersState.total, "user");
    } catch (error) {
        if (container) container.innerHTML = `<div class="admin-error">Ошибка: ${escapeHtml(error.message || "")}</div>`;
    }
}

function renderSimplePagination(el, currentPage, pageSize, total, kind) {
    if (!el) return;
    const totalPages = Math.ceil(total / pageSize);
    if (totalPages <= 1) {
        el.innerHTML = "";
        return;
    }
    const pages = [];
    const start = Math.max(1, currentPage - 2);
    const end = Math.min(totalPages, start + 4);
    for (let i = start; i <= end; i++) pages.push(i);
    el.innerHTML = `
        <button type="button" data-admin-page="${currentPage - 1}" data-page-kind="${kind}" ${currentPage <= 1 ? "disabled" : ""}>Назад</button>
        ${pages.map(p => `<button type="button" class="${p === currentPage ? "active" : ""}" data-admin-page="${p}" data-page-kind="${kind}">${p}</button>`).join("")}
        <button type="button" data-admin-page="${currentPage + 1}" data-page-kind="${kind}" ${currentPage >= totalPages ? "disabled" : ""}>Вперёд</button>
    `;
}

function switchAdminSection(name) {
    activeSection = name;
    document.querySelectorAll("[data-admin-section]").forEach(btn => {
        const active = btn.dataset.adminSection === name;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".admin-panel-section").forEach(sec => {
        sec.hidden = sec.dataset.section !== name;
    });
}

// --- Event Bindings ---

document.getElementById("toggleAdminPass")?.addEventListener("click", event => {
    const input = document.getElementById("adminPasswordInput");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    event.currentTarget.textContent = show ? "Скрыть" : "Показать";
});

document.getElementById("adminGoogleLogin")?.addEventListener("click", async () => {
    if (!adminSupabase) return;
    try {
        const config = window.FUELPARTS_SUPABASE_CONFIG || {};
        const currentUrl = new URL(window.location.href);
        const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(currentUrl.hostname);
        const configuredUrl = String(config.siteUrl || "").trim().replace(/\/+$/, "");
        const redirectUrl = isLoopback && configuredUrl
            ? `${configuredUrl}/admin`
            : `${currentUrl.origin}/admin`;
        const { error } = await adminSupabase.auth.signInWithOAuth({
            provider: "google",
            options: { redirectTo: redirectUrl }
        });
        if (error) throw error;
    } catch (error) {
        showGateMessage(error.message || "Не удалось запустить Google OAuth", true);
    }
});

document.getElementById("adminLoginForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    if (!adminSupabase) return;
    const btn = document.getElementById("adminLoginSubmit");
    btn.disabled = true;
    showGateMessage("");
    try {
        const { data, error } = await adminSupabase.auth.signInWithPassword({
            email: document.getElementById("adminEmailInput").value.trim(),
            password: document.getElementById("adminPasswordInput").value
        });
        if (error) throw error;
        await verifyAndEnterWorkspace(data.user);
    } catch (error) {
        showGateMessage(error.message || "Неверный email или пароль", true);
    } finally {
        btn.disabled = false;
    }
});

async function handleAdminSignOut() {
    if (!adminSupabase) return;
    await adminSupabase.auth.signOut();
    adminVerified = false;
    adminSessionUser = null;
    setGateView("login");
}

document.getElementById("adminGateSignOut")?.addEventListener("click", handleAdminSignOut);
document.getElementById("adminSignOutBtn")?.addEventListener("click", handleAdminSignOut);
document.getElementById("adminRefreshAll")?.addEventListener("click", () => {
    loadAllAdminData();
    showToast("Данные обновлены");
});

document.querySelectorAll("[data-admin-section]").forEach(btn => {
    btn.addEventListener("click", () => switchAdminSection(btn.dataset.adminSection));
});

document.getElementById("adminStatusBreakdown")?.addEventListener("click", event => {
    const card = event.target.closest("[data-jump-order-status]");
    if (!card) return;
    document.getElementById("adminOrderStatusFilter").value = card.dataset.jumpOrderStatus;
    ordersState.page = 1;
    switchAdminSection("orders");
    loadOrders();
});

document.getElementById("adminOrderSearch")?.addEventListener("input", debounce(() => {
    ordersState.page = 1;
    loadOrders();
}, 240));

document.getElementById("adminOrderStatusFilter")?.addEventListener("change", () => {
    ordersState.page = 1;
    loadOrders();
});

document.getElementById("adminOrdersContainer")?.addEventListener("change", event => {
    const sel = event.target.closest("[data-quick-order-status]");
    if (sel) updateOrderStatus(sel.dataset.quickOrderStatus, sel.value);
});

document.getElementById("adminOrdersContainer")?.addEventListener("click", event => {
    const viewBtn = event.target.closest("[data-view-order]");
    if (viewBtn) openOrderDetailModal(viewBtn.dataset.viewOrder);
});

document.getElementById("adminOrderModalBody")?.addEventListener("click", async event => {
    const saveBtn = event.target.closest("#saveModalOrderStatusBtn");
    if (!saveBtn) return;
    const status = document.getElementById("modalOrderStatusSelect").value;
    saveBtn.disabled = true;
    await updateOrderStatus(saveBtn.dataset.orderId, status);
    saveBtn.disabled = false;
    closeOrderDetailModal();
});

document.getElementById("closeAdminOrderModal")?.addEventListener("click", closeOrderDetailModal);
document.getElementById("adminOrderOverlay")?.addEventListener("click", closeOrderDetailModal);

document.getElementById("adminProductSearch")?.addEventListener("input", debounce(() => {
    productsPage = 1;
    renderProductsTable();
}, 180));

document.getElementById("adminProductCategoryFilter")?.addEventListener("change", () => {
    productsPage = 1;
    renderProductsTable();
});

document.getElementById("adminProductStockFilter")?.addEventListener("change", () => {
    productsPage = 1;
    renderProductsTable();
});

document.getElementById("adminAddProductBtn")?.addEventListener("click", () => openProductEditorModal(null));
document.getElementById("seedCatalogToDbBtn")?.addEventListener("click", () => seedCatalogFromStaticFile(false));
document.getElementById("adminSyncJsonBtn")?.addEventListener("click", () => seedCatalogFromStaticFile(false));
document.getElementById("adminExportJsonBtn")?.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(productsAll, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "supabase-products-backup.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
});

document.getElementById("adminProductsContainer")?.addEventListener("click", async event => {
    const quickSave = event.target.closest("[data-save-quick-prod]");
    if (quickSave) {
        const id = Number(quickSave.dataset.saveQuickProd);
        const orig = productsAll.find(p => p.id === id);
        if (!orig) return;
        const priceVal = document.querySelector(`[data-quick-price="${id}"]`)?.value;
        const stockVal = document.querySelector(`[data-quick-stock="${id}"]`)?.value;
        quickSave.disabled = true;
        try {
            const payload = {
                ...orig,
                price: priceVal !== "" ? Number(priceVal) : null,
                stock: Math.max(0, Number(stockVal || 0))
            };
            const { data, error } = await adminSupabase.rpc("admin_upsert_product", { p_product: payload });
            if (error) throw error;
            const idx = productsAll.findIndex(p => p.id === id);
            if (idx !== -1 && data) productsAll[idx] = data;
            invalidateStorefrontCatalogCache();
            renderProductsTable();
            await loadStats();
            showToast("Цена и остаток сохранены");
        } catch (error) {
            showToast(`Ошибка сохранения: ${error.message || ""}`);
        } finally {
            quickSave.disabled = false;
        }
        return;
    }

    const editBtn = event.target.closest("[data-edit-product]");
    if (editBtn) {
        openProductEditorModal(Number(editBtn.dataset.editProduct));
        return;
    }

    const delBtn = event.target.closest("[data-delete-product]");
    if (delBtn) {
        const prod = productsAll.find(p => p.id === Number(delBtn.dataset.deleteProduct));
        if (prod) openDeleteModal(prod);
    }
});

document.getElementById("adminProductModalBody")?.addEventListener("click", event => {
    if (event.target.id === "addEditorCompatRow") {
        document.getElementById("editorCompatRows")?.insertAdjacentHTML("beforeend", renderCompatFormRow({}));
        return;
    }
    const rm = event.target.closest("[data-remove-compat-row]");
    if (rm) {
        rm.closest(".admin-compat-row")?.remove();
        return;
    }
    if (event.target.id === "cancelProductModalBtn") {
        closeProductEditorModal();
    }
});

document.getElementById("adminProductModalBody")?.addEventListener("submit", async event => {
    const form = event.target.closest("#adminProductForm");
    if (!form) return;
    event.preventDefault();
    const editingId = form.dataset.editingId ? Number(form.dataset.editingId) : null;
    const orig = editingId ? (productsAll.find(p => p.id === editingId) || {}) : {};
    const fd = new FormData(form);
    const compat = [...document.querySelectorAll("#editorCompatRows .admin-compat-row")].map(row => {
        const g = f => row.querySelector(`[data-cf="${f}"]`)?.value.trim() || "";
        const make = g("make");
        const model = g("model");
        if (!make && !model) return null;
        return {
            make,
            model,
            generation: g("generation"),
            yearFrom: g("yearFrom") ? Number(g("yearFrom")) : null,
            yearTo: g("yearTo") ? Number(g("yearTo")) : null,
            engineCode: g("engineCode"),
            engineVolume: g("engineVolume"),
            fuelType: g("fuelType"),
            verified: true
        };
    }).filter(Boolean);

    const payload = {
        ...orig,
        id: editingId || undefined,
        name: String(fd.get("name") || "").trim(),
        part_name: String(fd.get("name") || "").trim(),
        brand: String(fd.get("brand") || "").trim(),
        article: String(fd.get("article") || "").trim(),
        price: fd.get("price") !== "" ? Number(fd.get("price")) : null,
        stock: Math.max(0, Number(fd.get("stock") || 0)),
        category: String(fd.get("category") || "accessories"),
        part_category: String(fd.get("part_category") || "").trim(),
        is_original: String(fd.get("is_original") || "Требует проверки"),
        compatibility_status: String(fd.get("compatibility_status") || "Требует проверки"),
        badge: String(fd.get("badge") || "").trim(),
        image: sanitizeMediaUrl(fd.get("image")),
        gallery: sanitizeMediaUrl(fd.get("image")) ? [sanitizeMediaUrl(fd.get("image"))] : (orig.gallery || []),
        oem_numbers: String(fd.get("oem_numbers") || "").split(/[,;]+/).map(s => s.trim()).filter(Boolean),
        analog_numbers: String(fd.get("analog_numbers") || "").split(/[,;]+/).map(s => s.trim()).filter(Boolean),
        description: String(fd.get("description") || "").trim(),
        compatibility: compat,
        is_active: form.querySelector('[name="is_active"]').checked,
        track_stock: form.querySelector('[name="track_stock"]').checked
    };

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    try {
        const { error } = await adminSupabase.rpc("admin_upsert_product", { p_product: payload });
        if (error) throw error;
        invalidateStorefrontCatalogCache();
        closeProductEditorModal();
        await Promise.all([loadProducts(), loadStats()]);
        showToast(editingId ? "Товар обновлён" : "Товар добавлен");
    } catch (error) {
        showToast(`Ошибка сохранения товара: ${error.message || ""}`);
    } finally {
        submitBtn.disabled = false;
    }
});

document.getElementById("closeAdminProductModal")?.addEventListener("click", closeProductEditorModal);
document.getElementById("adminProductOverlay")?.addEventListener("click", closeProductEditorModal);

document.getElementById("cancelAdminDelete")?.addEventListener("click", closeDeleteModal);
document.getElementById("adminDeleteOverlay")?.addEventListener("click", closeDeleteModal);
document.getElementById("confirmAdminDelete")?.addEventListener("click", async () => {
    if (!pendingDeleteProduct) return;
    const btn = document.getElementById("confirmAdminDelete");
    btn.disabled = true;
    try {
        const { error } = await adminSupabase.rpc("admin_delete_product", {
            p_product_id: pendingDeleteProduct.id
        });
        if (error) throw error;
        invalidateStorefrontCatalogCache();
        closeDeleteModal();
        await Promise.all([loadProducts(), loadStats()]);
        showToast("Товар удалён");
    } catch (error) {
        showToast(`Не удалось удалить: ${error.message || ""}`);
    } finally {
        btn.disabled = false;
    }
});

document.getElementById("adminUserSearch")?.addEventListener("input", debounce(() => {
    usersState.page = 1;
    loadUsers();
}, 240));

document.addEventListener("click", event => {
    const pgBtn = event.target.closest("[data-admin-page]");
    if (!pgBtn || pgBtn.disabled) return;
    const page = Number(pgBtn.dataset.adminPage);
    const kind = pgBtn.dataset.pageKind;
    if (!Number.isInteger(page) || page < 1) return;
    if (kind === "order") {
        ordersState.page = page;
        loadOrders();
    } else if (kind === "product") {
        productsPage = page;
        renderProductsTable();
    } else if (kind === "user") {
        usersState.page = page;
        loadUsers();
    }
});

document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    if (document.getElementById("adminDeleteModal")?.classList.contains("open")) closeDeleteModal();
    else if (document.getElementById("adminProductModal")?.classList.contains("open")) closeProductEditorModal();
    else if (document.getElementById("adminOrderModal")?.classList.contains("open")) closeOrderDetailModal();
});

initAdmin();
