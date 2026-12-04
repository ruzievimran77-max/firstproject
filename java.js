/* FuelParts KZ — Catalog, Smart Search, Vehicle Picker, Cart, Checkout & Supabase Auth */

const DEFAULT_SEO = {
    title: "FuelParts KZ — Автозапчасти, топливные насосы и датчики с подбором по авто",
    description: "Интернет-магазин автозапчастей FuelParts KZ в Алматы и Казахстане: топливные насосы, датчики кислорода, фильтры, свечные провода. Умный поиск по OEM-номеру, артикулу, марке, модели, году и двигателю автомобиля."
};

const CATALOG_CACHE_KEY = "fuelpartsProductsCache_v2";
const CATALOG_CACHE_TTL_MS = 10 * 60 * 1000;
const PRODUCT_FALLBACK_SVG = "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240"><rect width="240" height="240" fill="#f7f8f8"/><circle cx="120" cy="112" r="42" fill="#e6e9eb"/><path d="M102 112h36M120 94v36" stroke="#b0b6ba" stroke-width="5" stroke-linecap="round"/><text x="120" y="182" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" fill="#8c9296">Нет фото</text></svg>'
);

let products = [
    { id: 105880851, category: "pumps", partCategory: "Топливные насосы", brand: "MASUMA", name: "Топливный насос MASUMA MPU-109", article: "MPU-109", oemNumbers: ["23221-50100"], analogNumbers: ["MPU-109"], isOriginal: "Аналог", compatibilityStatus: "Подтверждено", price: 8500, badge: "Хит", image: "https://resources.cdn-kaspi.kz/img/m/p/hd9/hfe/64443595259934.jpg?format=gallery-large", gallery: ["https://resources.cdn-kaspi.kz/img/m/p/hd9/hfe/64443595259934.jpg?format=gallery-large"], description: "Электрический топливный насос MASUMA MPU-109 для автомобилей Mitsubishi и Toyota 1997–2009 годов выпуска.", compatibility: [{ make: "Mitsubishi", model: "Montero / Pajero", yearFrom: 1997, yearTo: 2009, fuelType: "Бензин", verified: true }, { make: "Toyota", model: "Land Cruiser Prado", yearFrom: 1997, yearTo: 2009, fuelType: "Бензин", verified: true }] },
    { id: 101891000, category: "pumps", partCategory: "Топливные насосы", brand: "MASUMA", name: "Топливный насос MASUMA MPU-108", article: "MPU-108", oemNumbers: ["23220-21131", "23220-21132"], analogNumbers: ["MPU-108"], isOriginal: "Аналог", compatibilityStatus: "Подтверждено", price: 8500, badge: "", image: "https://resources.cdn-kaspi.kz/img/m/p/pac/p96/80210672.png?format=gallery-large", gallery: ["https://resources.cdn-kaspi.kz/img/m/p/pac/p96/80210672.png?format=gallery-large"], description: "Топливный насос MASUMA MPU-108 для Toyota Corolla и Vitz 2006–2015.", compatibility: [{ make: "Toyota", model: "Corolla", yearFrom: 2006, yearTo: 2015, fuelType: "Бензин", verified: true }, { make: "Toyota", model: "Vitz", yearFrom: 2006, yearTo: 2015, fuelType: "Бензин", verified: true }] },
    { id: 106106930, category: "pumps", partCategory: "Топливные насосы", brand: "MASUMA", name: "Топливный насос MASUMA MPU-102", article: "MPU-102", oemNumbers: ["23221-50060", "23221-46140"], analogNumbers: ["MPU-102"], isOriginal: "Аналог", compatibilityStatus: "Подтверждено", price: 11000, badge: "", image: "https://resources.cdn-kaspi.kz/img/m/p/p30/pbc/85354865.jpeg?format=gallery-large", gallery: ["https://resources.cdn-kaspi.kz/img/m/p/p30/pbc/85354865.jpeg?format=gallery-large"], description: "Топливный насос MASUMA MPU-102 для Lexus GS 300/IS 300 и Toyota Land Cruiser/Tundra 1994–2005.", compatibility: [{ make: "Toyota", model: "Land Cruiser", yearFrom: 1994, yearTo: 2005, fuelType: "Бензин", verified: true }, { make: "Lexus", model: "GS 300 / IS 300", yearFrom: 1994, yearTo: 2005, fuelType: "Бензин", verified: true }] }
];

const fallbackProducts = [...products];
let catalogLoaded = false;
let catalogSource = "fallback";
let lastCatalogRefreshAt = 0;

let cart = (() => {
    try {
        const raw = JSON.parse(localStorage.getItem("fuelpartsCart") || "[]");
        return Array.isArray(raw) ? raw.flatMap(item => {
            if (!item || typeof item !== "object") return [];
            const id = Number(item.id);
            const quantity = Number(item.quantity);
            if (!Number.isSafeInteger(id) || id < 1 || !Number.isInteger(quantity) || quantity < 1) return [];
            const rawPrice = item.price != null ? item.price : item.cachedPrice;
            const price = rawPrice == null ? null : Number(rawPrice);
            return [{
                id,
                quantity: Math.min(99, quantity),
                cachedPrice: Number.isFinite(price) && price >= 0 ? price : null,
                name: String(item.name || "").slice(0, 250),
                article: String(item.article || "").slice(0, 100),
                image: String(item.image || "").slice(0, 1000)
            }];
        }) : [];
    } catch (_) {
        return [];
    }
})();
let favorites = (() => {
    try {
        const raw = JSON.parse(localStorage.getItem("fuelpartsFavorites") || "[]");
        return new Set((Array.isArray(raw) ? raw : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0));
    } catch (_) {
        return new Set();
    }
})();
let supabaseClient = null;
let accountUser = null;
let accountProfile = { display_name: "", avatar_url: "", phone: "", default_address: "" };
let isAdminUser = false;
let accountMode = "login";
let activeDashboardTab = "profile";
let accountHydrating = false;
let accountWriteQueue = Promise.resolve();
let savedVehicles = [];
let accountOrders = [];
let accountRecoveryActive = false;
let accountLoadPendingUser = null;
let lastAccountSyncAt = 0;
let checkoutSubmitting = false;
let checkoutIdempotencyKey = "";

let activeCategory = "all";
let favoritesOnly = false;
let catalogPageSize = 12;
let catalogCurrentPage = 1;
let lastSearchMeta = { partialFallback: false, query: "" };

function debounce(fn, wait = 150) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), wait);
    };
}

function sanitizeMediaUrl(url) {
    const clean = String(url || "").trim();
    if (!clean) return "";
    if (/^https:\/\//i.test(clean) || /^http:\/\//i.test(clean)) return clean;
    if (/^\/[^/]/.test(clean) || /^assets\//i.test(clean)) return clean;
    return "";
}

window.fuelpartsImgError = function (img) {
    if (!img || img.dataset.fallbackApplied === "1") return;
    img.dataset.fallbackApplied = "1";
    img.src = PRODUCT_FALLBACK_SVG;
};

function generateIdempotencyKey() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
        return `ord_${window.crypto.randomUUID()}`;
    }
    return `ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function getCheckoutIdempotencyKey() {
    if (checkoutIdempotencyKey) return checkoutIdempotencyKey;

    const userId = accountUser?.id || "";
    const cartFingerprint = JSON.stringify(cart
        .map(item => [Number(item.id), Number(item.quantity)])
        .sort((a, b) => a[0] - b[0]));
    try {
        const saved = JSON.parse(sessionStorage.getItem("fuelpartsPendingOrder") || "null");
        if (saved?.key && saved.userId === userId && saved.cartFingerprint === cartFingerprint) {
            checkoutIdempotencyKey = saved.key;
            return checkoutIdempotencyKey;
        }
    } catch (_) {}

    checkoutIdempotencyKey = generateIdempotencyKey();
    try {
        sessionStorage.setItem("fuelpartsPendingOrder", JSON.stringify({
            key: checkoutIdempotencyKey,
            userId,
            cartFingerprint
        }));
    } catch (_) {}
    return checkoutIdempotencyKey;
}

function clearCheckoutIdempotencyKey() {
    checkoutIdempotencyKey = "";
    try {
        sessionStorage.removeItem("fuelpartsPendingOrder");
    } catch (_) {}
}

function normalizePhoneDigits(phone) {
    return String(phone || "").replace(/\D/g, "");
}

function isValidPhone(phone) {
    const digits = normalizePhoneDigits(phone);
    return digits.length >= 10 && digits.length <= 15;
}

function syncStickyHeaderHeight() {
    const header = document.querySelector(".header");
    if (!header) return;
    document.documentElement.style.setProperty("--header-h", `${header.offsetHeight}px`);
}

// --- Transliteration, Slugs & Code Normalization ---

function transliterate(text) {
    const map = {
        а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ё:"e",ж:"zh",з:"z",и:"i",й:"y",
        к:"k",л:"l",м:"m",н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",
        х:"h",ц:"c",ч:"ch",ш:"sh",щ:"sch",ъ:"",ы:"y",ь:"",э:"e",ю:"yu",я:"ya"
    };
    return String(text || "").toLowerCase().split("").map(char => map[char] || char).join("");
}

function normalizeCode(str) {
    return String(str || "").toUpperCase().replace(/[^A-Z0-9А-ЯЁ]/g, "");
}

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function getProductSlug(product) {
    if (product?.seo?.slug) return product.seo.slug;
    const base = transliterate(product.name || "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
    return base ? `${base}-${product.id}` : `product-${product.id}`;
}

function getProductBySlug(slug) {
    if (!slug) return null;
    const exact = products.find(product => getProductSlug(product) === slug);
    if (exact) return exact;
    const idTail = /-(\d+)$/.exec(slug) || /^product-(\d+)$/.exec(slug);
    if (idTail) {
        const byId = products.find(product => product.id === Number(idTail[1]));
        if (byId) return byId;
    }
    const compactSlug = slug.replace(/[^a-z0-9]/gi, "").toLowerCase();
    return products.find(product =>
        getProductSlug(product).replace(/[^a-z0-9]/gi, "").toLowerCase() === compactSlug
    ) || null;
}

// --- Data Normalization & Enrich Helpers ---

function repairMojibake(text) {
    if (!text || !/[ÐÑ]/.test(text)) return text;
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const repaired = decodeURIComponent(escape(text));
            if (repaired && repaired !== text && /[А-Яа-яЁё]/.test(repaired)) {
                text = repaired;
            } else {
                break;
            }
        } catch (_) {
            break;
        }
    }
    return text.replace(/РЎ/g, "С").replace(/Рї/g, "п").replace(/Р/gu, "").replace(/\uFFFD/g, "");
}

function inferPartCategory(name, category) {
    const n = String(name || "").toLowerCase();
    if (/фильтр|фильт /.test(n)) return "Топливные фильтры";
    if (/шланг|трубк/.test(n)) return "Шланги сцепления";
    if (/корпус масляного/.test(n)) return "Корпуса масляных фильтров";
    if (/поддон кпп|поддона кпп/.test(n)) return "Поддоны и прокладки АКПП";
    if (/катушка зажигания/.test(n)) return "Катушки зажигания";
    if (/свечные провода/.test(n)) return "Свечные провода";
    if (/датчик кислорода/.test(n)) return "Датчики кислорода";
    if (/датчик уровня топлива/.test(n)) return "Датчики уровня топлива";
    if (/термостат/.test(n)) return "Термостаты";
    if (/клапан отопителя/.test(n)) return "Клапаны отопителя";
    if (/шланг сцепления/.test(n)) return "Шланги сцепления";
    if (/подогреватель/.test(n)) return "Подогреватели топлива";
    if (/крышка топливного бака/.test(n)) return "Крышки топливного бака";
    if (/обманка лямбда/.test(n)) return "Обманки лямбда-зонда";
    if (/лебедка|строп|компрессорный/.test(n)) return "Автоаксессуары и спецоборудование";
    if (/рулевой кардан|цепной комплект/.test(n)) return "Ходовая и ГРМ";
    if (category === "pumps" || /насос/.test(n)) return "Топливные насосы";
    if (category === "sensors") return "Датчики кислорода";
    if (category === "ignition") return "Свечные провода";
    return "Аксессуары и комплектующие";
}

function inferOriginality(brand) {
    const b = String(brand || "").trim().toLowerCase();
    if (b === "subaru" || b === "mitsubishi") return "Оригинал";
    if (["continental", "pierburg", "mahle", "zf parts"].includes(b)) return "Оригинал / OEM-поставщик";
    if (!b || b === "без бренда") return "Требует проверки";
    return "Аналог";
}

function extractArticleFromName(name) {
    const trimmed = String(name || "").trim();
    if (!trimmed) return "";
    const tm = /(TM\s*97\s*97)/i.exec(trimmed);
    if (tm) return "TM 97 97";
    const complex = /([A-Z0-9]{2,}(?:-[A-Z0-9]{2,})+|\d{5}-\d{6}-\d{2}|2322043070\/KS17A)/i.exec(trimmed);
    if (complex) return complex[1];
    const tokens = trimmed.split(/\s+/);
    for (let i = tokens.length - 1; i >= 0; i--) {
        if (/^[A-Za-z0-9./-]{3,}$/.test(tokens[i]) && /\d/.test(tokens[i]) && !/^(12|24|13500LBS)$/i.test(tokens[i])) {
            return tokens[i];
        }
    }
    return /^[A-Za-z0-9./-]{3,}$/.test(tokens[tokens.length - 1] || "") ? tokens[tokens.length - 1] : "";
}

function normalizeCompatibilityRow(row) {
    if (!row || typeof row !== "object") return null;
    const make = String(row.make || "").trim();
    const model = String(row.model || "").trim();
    if (!make && !model) return null;
    const yearFrom = row.yearFrom !== "" && row.yearFrom != null ? Number(row.yearFrom) : null;
    const yearTo = row.yearTo !== "" && row.yearTo != null ? Number(row.yearTo) : null;
    return {
        make,
        model,
        generation: String(row.generation || "").trim(),
        yearFrom: Number.isFinite(yearFrom) ? yearFrom : null,
        yearTo: Number.isFinite(yearTo) ? yearTo : null,
        bodyType: String(row.bodyType || "").trim(),
        engineCode: String(row.engineCode || "").trim(),
        engineGeneration: String(row.engineGeneration || "").trim(),
        engineVolume: String(row.engineVolume || "").trim(),
        fuelType: String(row.fuelType || "").trim(),
        power: String(row.power || "").trim(),
        note: String(row.note || "").trim(),
        verified: row.verified !== false
    };
}

function buildSpecifications(item) {
    const specs = [];
    if (item.article) specs.push(["Артикул", item.article]);
    if (item.brand) specs.push(["Производитель", item.brand]);
    if (item.partCategory) specs.push(["Категория запчасти", item.partCategory]);
    if (item.isOriginal) specs.push(["Тип запчасти", item.isOriginal]);
    if (item.oemNumbers?.length) specs.push(["Номера OEM", item.oemNumbers.join(", ")]);
    if (item.analogNumbers?.length) specs.push(["Аналоги", item.analogNumbers.join(", ")]);

    const compat = item.compatibility || [];
    const makes = [...new Set(compat.map(c => c.make).filter(Boolean))];
    const models = [...new Set(compat.map(c => c.model).filter(Boolean))];
    const years = [...new Set(compat.filter(c => c.yearFrom).map(c => c.yearTo ? `${c.yearFrom}–${c.yearTo}` : `от ${c.yearFrom}`))];
    const engines = [...new Set(compat.map(c => c.engineCode).filter(Boolean))];
    const volumes = [...new Set(compat.map(c => c.engineVolume).filter(Boolean))];
    const fuels = [...new Set(compat.map(c => c.fuelType).filter(Boolean))];
    const bodies = [...new Set(compat.map(c => c.bodyType).filter(Boolean))];
    const powers = [...new Set(compat.map(c => c.power).filter(Boolean))];

    if (makes.length) specs.push(["Марка автомобиля", makes.join(", ")]);
    if (models.length) specs.push(["Модель автомобиля", models.join(", ")]);
    if (years.length) specs.push(["Годы выпуска", years.join("; ")]);
    if (bodies.length) specs.push(["Тип кузова", bodies.join(", ")]);
    if (engines.length) specs.push(["Двигатель / код", engines.join(", ")]);
    if (volumes.length) specs.push(["Объём двигателя", volumes.join(", ")]);
    if (fuels.length) specs.push(["Тип топлива", fuels.join(", ")]);
    if (powers.length) specs.push(["Мощность двигателя", powers.join(", ")]);

    // Preserve extra custom specs not auto-generated
    const autoKeys = new Set(specs.map(s => s[0]));
    autoKeys.add("Статус совместимости");
    (item.specifications || []).forEach(pair => {
        if (Array.isArray(pair) && pair.length >= 2 && !autoKeys.has(pair[0]) && pair[1]) {
            specs.push([pair[0], pair[1]]);
        }
    });
    specs.push(["Статус совместимости", item.compatibilityStatus || "Требует проверки"]);
    return specs;
}

function buildSearchIndex(product) {
    const compatParts = (product.compatibility || []).map(c => [
        c.make, c.model, c.generation, c.bodyType,
        c.engineCode, c.engineGeneration, c.engineVolume,
        c.fuelType, c.power, c.note,
        c.yearFrom || "", c.yearTo || ""
    ].join(" ")).join(" ");

    const specsText = (product.specifications || []).map(s => s.join(" ")).join(" ");
    const oemList = product.oemNumbers || [];
    const analogList = product.analogNumbers || [];
    const rawText = [
        product.name, product.partName, product.brand, product.article,
        product.partCategory, product.isOriginal, product.compatibilityStatus,
        oemList.join(" "), analogList.join(" "),
        compatParts, specsText, product.description
    ].join(" ").toLowerCase();

    const compactCodes = [
        normalizeCode(product.article),
        ...oemList.map(normalizeCode),
        ...analogList.map(normalizeCode)
    ].filter(Boolean);

    return {
        rawText,
        translitText: transliterate(rawText),
        compactCodes,
        tokens: [...new Set(rawText.split(/[^a-zа-яё0-9.]+/i).filter(t => t.length >= 2))]
    };
}

function mapDbProductRow(row) {
    if (!row || typeof row !== "object") return null;
    return {
        schemaVersion: row.schema_version ?? 2,
        id: row.id,
        name: row.name,
        partName: row.part_name || row.name,
        brand: row.brand,
        price: row.price != null ? Number(row.price) : null,
        category: row.category,
        partCategory: row.part_category,
        article: row.article,
        oemNumbers: row.oem_numbers,
        analogNumbers: row.analog_numbers,
        isOriginal: row.is_original,
        compatibilityStatus: row.compatibility_status,
        compatibility: row.compatibility,
        badge: row.badge,
        image: row.image,
        gallery: row.gallery,
        description: row.description,
        specifications: row.specifications,
        stock: row.stock,
        trackStock: row.track_stock,
        isActive: row.is_active,
        rating: row.rating,
        reviews: row.reviews,
        kaspiUrl: row.kaspi_url,
        seo: row.seo
    };
}

function normalizeProduct(item, index = 0) {
    const id = Number(item.id || Date.now() + index);
    const fallback = fallbackProducts.find(p => p.id === id);
    const name = repairMojibake(item.name || item.title || fallback?.name || "");
    const brand = repairMojibake(item.brand || fallback?.brand || "");
    const category = item.category || fallback?.category || "accessories";
    const partCategory = item.partCategory || item.part_category || inferPartCategory(name, category);
    const article = String(item.article || item.sku || extractArticleFromName(name) || "").trim();
    const oemNumbers = Array.isArray(item.oemNumbers)
        ? item.oemNumbers.map(s => String(s).trim()).filter(Boolean)
        : (typeof item.oemNumbers === "string" ? item.oemNumbers.split(/[,;]+/).map(s => s.trim()).filter(Boolean) : []);
    const analogNumbers = Array.isArray(item.analogNumbers)
        ? item.analogNumbers.map(s => String(s).trim()).filter(Boolean)
        : (typeof item.analogNumbers === "string" ? item.analogNumbers.split(/[,;]+/).map(s => s.trim()).filter(Boolean) : []);
    const isOriginal = item.isOriginal || item.is_original || inferOriginality(brand);
    const compatibility = Array.isArray(item.compatibility)
        ? item.compatibility.map(normalizeCompatibilityRow).filter(Boolean)
        : (fallback?.compatibility || []);
    let compatibilityStatus = item.compatibilityStatus || item.compatibility_status;
    if (!compatibilityStatus) {
        compatibilityStatus = compatibility.length ? "Подтверждено" : "Требует проверки";
    }
    const price = item.price == null || item.price === "" ? null : Number(item.price);
    const rawImg = item.image || (Array.isArray(item.gallery) ? item.gallery[0] : "") || fallback?.image || "";
    const image = sanitizeMediaUrl(rawImg);
    const gallery = Array.isArray(item.gallery) && item.gallery.length
        ? item.gallery.map(sanitizeMediaUrl).filter(Boolean)
        : (image ? [image] : []);
    const rawStock = item.stock == null || item.stock === "" ? 1 : Number(item.stock);
    const stock = Number.isFinite(rawStock) ? Math.max(0, Math.floor(rawStock)) : 1;

    const normalized = {
        schemaVersion: 2,
        id,
        name,
        partName: item.partName || item.part_name || name,
        brand,
        price: Number.isFinite(price) && price >= 0 ? price : null,
        category,
        partCategory,
        article,
        oemNumbers,
        analogNumbers,
        isOriginal,
        compatibilityStatus,
        compatibility,
        badge: item.badge || fallback?.badge || "",
        image,
        gallery,
        description: repairMojibake(item.description || fallback?.description || `${name}. Применимость к автомобилю требует проверки по VIN или каталогу.`),
        specifications: Array.isArray(item.specifications) ? item.specifications : [],
        stock,
        trackStock: Boolean(item.trackStock ?? item.track_stock ?? false),
        isActive: item.isActive ?? item.is_active ?? true,
        rating: Number(item.rating ?? 0),
        reviews: Number(item.reviews ?? 0),
        kaspiUrl: sanitizeMediaUrl(item.kaspiUrl || item.kaspi_url || "")
    };

    normalized.specifications = buildSpecifications(normalized);
    const baseSlug = transliterate(normalized.name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const slug = item.seo?.slug || (baseSlug ? `${baseSlug}-${id}` : `product-${id}`);
    const makes = [...new Set(compatibility.map(c => c.make).filter(Boolean))];
    const models = [...new Set(compatibility.map(c => c.model).filter(Boolean))];
    normalized.seo = {
        slug,
        title: item.seo?.title || `${normalized.name} — купить в Алматы и Казахстане | FuelParts KZ`,
        description: item.seo?.description || `${normalized.name} (${brand}).${oemNumbers.length ? ` OEM: ${oemNumbers.join(", ")}.` : ""}${makes.length ? ` Подходит для ${makes.join(", ")} (${models.join(", ")}).` : " Проверка совместимости по VIN."}${normalized.price != null ? ` Цена: ${normalized.price} ₸.` : ""}`
    };
    normalized._search = buildSearchIndex(normalized);
    return normalized;
}

function normalizeCatalog(items) {
    const seenIds = new Set();
    const result = [];
    (items || []).forEach((item, idx) => {
        if (!item) return;
        const p = normalizeProduct(item, idx);
        if (!p.name || p.isActive === false || seenIds.has(p.id)) return;
        seenIds.add(p.id);
        result.push(p);
    });
    return result;
}

// --- Smart Search & Fuzzy Matching Engine ---

const SYNONYM_GROUPS = [
    ["бензонасос", "топливный насос", "насос", "модуль", "помпа"],
    ["лямбда", "лямбда-зонд", "зонд", "кислородный", "датчик кислорода"],
    ["мерседес", "мерс", "mercedes", "mercedes-benz", "mb"],
    ["бмв", "bmw"],
    ["фольксваген", "фв", "volkswagen", "vw"],
    ["ауди", "audi"],
    ["шкода", "skoda"],
    ["сеат", "seat"],
    ["порше", "porsche"],
    ["тойота", "toyota"],
    ["лексус", "lexus"],
    ["субару", "subaru"],
    ["хендай", "хундай", "хёндай", "hyundai"],
    ["киа", "kia"],
    ["ниссан", "nissan"],
    ["инфинити", "infiniti"],
    ["митсубиси", "мицубиси", "mitsubishi"],
    ["ленд ровер", "land rover", "range rover", "рендж ровер"],
    ["хонда", "honda"],
    ["форд", "ford"],
    ["чери", "chery"],
    ["джили", "geely"],
    ["газ", "газель", "gaz"],
    ["фильтр", "фильт"],
    ["акпп", "кпп", "коробка", "поддон"],
    ["бензин", "petrol", "gasoline", "tsi", "tfsi", "fsi", "gdi", "mpi"],
    ["дизель", "diesel", "tdi", "crd"]
];

const SYNONYM_MAP = (() => {
    const map = new Map();
    SYNONYM_GROUPS.forEach(group => {
        group.forEach(term => {
            map.set(term, group);
        });
    });
    return map;
})();

function fixKeyboardLayout(str) {
    const en = "qwertyuiop[]asdfghjkl;'zxcvbnm,.";
    const ru = "йцукенгшщзхъфывапролджэячсмитьбю";
    let converted = "";
    let changed = false;
    for (const ch of str.toLowerCase()) {
        const ruIdx = ru.indexOf(ch);
        if (ruIdx !== -1) {
            converted += en[ruIdx];
            changed = true;
            continue;
        }
        const enIdx = en.indexOf(ch);
        if (enIdx !== -1) {
            converted += ru[enIdx];
            changed = true;
            continue;
        }
        converted += ch;
    }
    return changed ? converted : "";
}

function damerauLevenshtein(a, b) {
    const m = a.length, n = b.length;
    if (Math.abs(m - n) > 2) return 99;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + cost);
            }
        }
    }
    return dp[m][n];
}

function matchYearInCompat(compat, year) {
    if (!compat.length) return false;
    return compat.some(c => {
        if (!c.yearFrom && !c.yearTo) return false;
        const from = c.yearFrom || 1900;
        const to = c.yearTo || 2030;
        return year >= from && year <= to;
    });
}

function expandTokenVariants(token) {
    const t = token.toLowerCase();
    const variants = new Set([t]);
    const layoutSwapped = fixKeyboardLayout(t);
    if (layoutSwapped) variants.add(layoutSwapped);
    for (const v of [...variants]) {
        const synGroup = SYNONYM_MAP.get(v);
        if (synGroup) synGroup.forEach(s => variants.add(s));
        // Prefix match for common brand typos / abbreviations
        if (v.length >= 4) {
            SYNONYM_GROUPS.forEach(group => {
                group.forEach(term => {
                    if (term.startsWith(v) || (v.length >= 5 && damerauLevenshtein(v, term) <= 1)) {
                        group.forEach(s => variants.add(s));
                    }
                });
            });
        }
    }
    return [...variants];
}

function scoreProductQuery(product, rawQuery) {
    const query = rawQuery.trim().toLowerCase();
    if (!query) return { score: 0, matchedTokens: 0, totalTokens: 0 };

    const idx = product._search || buildSearchIndex(product);
    const compactQuery = normalizeCode(query);
    let score = 0;

    // 1. Direct OEM / Article / Analog match
    if (compactQuery.length >= 4) {
        if (idx.compactCodes.some(c => c === compactQuery)) score += 300;
        else if (idx.compactCodes.some(c => c.includes(compactQuery) || compactQuery.includes(c))) score += 160;
    }
    if (idx.rawText.includes(query)) score += 100;

    // 2. Tokenized search (multi-parameter: make + model + year + engine + part)
    const tokens = query.split(/\s+/).filter(Boolean);
    let matchedTokens = 0;

    for (const token of tokens) {
        let tokenScore = 0;
        const compactTok = normalizeCode(token);

        // Year token
        if (/^(19\d{2}|20[0-3]\d)$/.test(token)) {
            const yr = Number(token);
            if (matchYearInCompat(product.compatibility || [], yr)) {
                tokenScore = 65;
            } else if (idx.rawText.includes(token)) {
                tokenScore = 40;
            }
        }

        // Code token (OEM / Article / Analog)
        if (!tokenScore && compactTok.length >= 4 && /\d/.test(compactTok)) {
            if (idx.compactCodes.some(c => c === compactTok)) tokenScore = 220;
            else if (idx.compactCodes.some(c => c.includes(compactTok))) tokenScore = 130;
        }

        // Direct substring or synonym match
        if (!tokenScore) {
            const variants = expandTokenVariants(token);
            for (const v of variants) {
                if (idx.rawText.includes(v)) {
                    tokenScore = Math.max(tokenScore, v === token ? 60 : 48);
                    break;
                }
                const tr = transliterate(v);
                if (tr.length >= 3 && idx.translitText.includes(tr)) {
                    tokenScore = Math.max(tokenScore, 36);
                }
            }
        }

        // Fuzzy typo tolerance on indexed tokens
        if (!tokenScore && token.length >= 4) {
            const maxDist = token.length >= 7 ? 2 : 1;
            const tLower = token.toLowerCase();
            for (const candidate of idx.tokens) {
                if (Math.abs(candidate.length - tLower.length) <= maxDist && damerauLevenshtein(tLower, candidate) <= maxDist) {
                    tokenScore = 24;
                    break;
                }
            }
        }

        if (tokenScore > 0) {
            matchedTokens += 1;
            score += tokenScore;
        }
    }

    return { score, matchedTokens, totalTokens: tokens.length };
}

// --- Compatibility Filtering Helpers ---

function getProductYearsRange(product) {
    const compat = product.compatibility || [];
    return compat.map(c => ({ from: c.yearFrom, to: c.yearTo }));
}

function productMatchesVehicle(product, { make, model, year, engine }) {
    const compat = product.compatibility || [];
    if (!compat.length) return false;
    return compat.some(c => {
        if (make && make !== "all" && c.make !== make) return false;
        if (model && model !== "all" && c.model !== model) return false;
        if (year) {
            const y = Number(year);
            if (!c.yearFrom && !c.yearTo) return false;
            const from = c.yearFrom || 1900;
            const to = c.yearTo || 2030;
            if (y < from || y > to) return false;
        }
        if (engine && engine !== "all") {
            const engText = `${c.engineCode || ""} ${c.engineGeneration || ""} ${c.engineVolume || ""} ${c.fuelType || ""}`.toLowerCase();
            if (!engText.includes(engine.toLowerCase())) return false;
        }
        return true;
    });
}

// --- Populate Filters & 4-Step Vehicle Picker ---

function populateAllFilters() {
    // Brands
    const brandSelect = document.getElementById("brandFilter");
    const prevBrand = brandSelect.value;
    const brands = [...new Set(products.map(p => p.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ru"));
    brandSelect.innerHTML = `<option value="all">Все производители</option>` +
        brands.map(b => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join("");
    if (brands.includes(prevBrand)) brandSelect.value = prevBrand;

    // Part Categories
    const partCatSelect = document.getElementById("partCategoryFilter");
    const prevPartCat = partCatSelect.value;
    const partCats = [...new Set(products.map(p => p.partCategory).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ru"));
    partCatSelect.innerHTML = `<option value="all">Все категории</option>` +
        partCats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    if (partCats.includes(prevPartCat)) partCatSelect.value = prevPartCat;

    // Vehicle Makes (both catalog makeFilter and pickerMake)
    const makes = [...new Set(products.flatMap(p => (p.compatibility || []).map(c => c.make)).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, "ru"));

    const makeFilter = document.getElementById("makeFilter");
    const prevMake = makeFilter.value;
    makeFilter.innerHTML = `<option value="all">Все марки</option>` +
        makes.map(m => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join("");
    if (makes.includes(prevMake)) makeFilter.value = prevMake;

    const pickerMake = document.getElementById("pickerMake");
    const prevPickerMake = pickerMake.value;
    pickerMake.innerHTML = `<option value="">Выберите марку</option>` +
        makes.map(m => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join("");
    if (makes.includes(prevPickerMake)) pickerMake.value = prevPickerMake;

    populateModelSelect(makeFilter.value, "modelFilter", "all", "Все модели");
    populateEngineFilter();
    updatePickerModels();
}

function populateModelSelect(selectedMake, targetId, defaultVal, defaultLabel) {
    const select = document.getElementById(targetId);
    const prev = select.value;
    const models = [...new Set(
        products.flatMap(p => (p.compatibility || [])
            .filter(c => !selectedMake || selectedMake === "all" || c.make === selectedMake)
            .map(c => c.model))
            .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b, "ru"));

    select.innerHTML = `<option value="${escapeHtml(defaultVal)}">${escapeHtml(defaultLabel)}</option>` +
        models.map(m => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join("");
    if (models.includes(prev)) select.value = prev;
}

function populateEngineFilter() {
    const select = document.getElementById("engineFilter");
    const prev = select.value;
    const engines = new Set();
    products.forEach(p => {
        (p.compatibility || []).forEach(c => {
            if (c.engineCode) {
                c.engineCode.split("/").forEach(part => {
                    const clean = part.trim();
                    if (clean) engines.add(clean);
                });
            }
            if (c.fuelType) {
                c.fuelType.split("/").forEach(part => {
                    const clean = part.trim();
                    if (clean) engines.add(clean);
                });
            }
            if (c.engineVolume) {
                c.engineVolume.split("/").forEach(part => {
                    const clean = part.trim();
                    if (clean) engines.add(clean);
                });
            }
        });
    });
    const list = [...engines].sort((a, b) => a.localeCompare(b, "ru"));
    select.innerHTML = `<option value="all">Любой двигатель</option>` +
        list.map(e => `<option value="${escapeHtml(e)}">${escapeHtml(e)}</option>`).join("");
    if (list.includes(prev)) select.value = prev;
}

// --- 4-Step Vehicle Picker Cascade ---

function updatePickerModels() {
    const make = document.getElementById("pickerMake").value;
    const modelSelect = document.getElementById("pickerModel");
    if (!make) {
        modelSelect.disabled = true;
        modelSelect.innerHTML = `<option value="">Сначала марка</option>`;
        updatePickerYears();
        return;
    }
    const modelMap = new Map();
    products.forEach(p => {
        (p.compatibility || []).forEach(c => {
            if (c.make === make && c.model) {
                if (!modelMap.has(c.model)) modelMap.set(c.model, new Set());
                if (c.generation) modelMap.get(c.model).add(c.generation);
            }
        });
    });
    const models = [...modelMap.keys()].sort((a, b) => a.localeCompare(b, "ru"));
    modelSelect.disabled = false;
    modelSelect.innerHTML = `<option value="">Любая модель</option>` + models.map(m => {
        const gens = [...modelMap.get(m)].slice(0, 2).join(", ");
        const label = gens ? `${m} (${gens})` : m;
        return `<option value="${escapeHtml(m)}">${escapeHtml(label)}</option>`;
    }).join("");
    updatePickerYears();
}

function updatePickerYears() {
    const make = document.getElementById("pickerMake").value;
    const model = document.getElementById("pickerModel").value;
    const yearSelect = document.getElementById("pickerYear");
    if (!make) {
        yearSelect.disabled = true;
        yearSelect.innerHTML = `<option value="">Любой год</option>`;
        updatePickerEngines();
        return;
    }
    const years = new Set();
    products.forEach(p => {
        (p.compatibility || []).forEach(c => {
            if (c.make !== make) return;
            if (model && c.model !== model) return;
            if (c.yearFrom) {
                const start = Math.max(1980, Number(c.yearFrom));
                const end = Math.min(2026, Number(c.yearTo || 2025));
                for (let y = start; y <= end; y++) years.add(y);
            }
        });
    });
    const sorted = [...years].sort((a, b) => b - a);
    yearSelect.disabled = false;
    yearSelect.innerHTML = `<option value="">Любой год</option>` +
        sorted.map(y => `<option value="${y}">${y}</option>`).join("");
    updatePickerEngines();
}

function updatePickerEngines() {
    const make = document.getElementById("pickerMake").value;
    const model = document.getElementById("pickerModel").value;
    const year = document.getElementById("pickerYear").value;
    const engSelect = document.getElementById("pickerEngine");
    if (!make) {
        engSelect.disabled = true;
        engSelect.innerHTML = `<option value="">Любой двигатель</option>`;
        return;
    }
    const engines = new Set();
    products.forEach(p => {
        (p.compatibility || []).forEach(c => {
            if (c.make !== make) return;
            if (model && c.model !== model) return;
            if (year) {
                const y = Number(year);
                if (c.yearFrom && y < c.yearFrom) return;
                if (c.yearTo && y > c.yearTo) return;
                if (!c.yearFrom && !c.yearTo) return;
            }
            const parts = [];
            if (c.engineCode) c.engineCode.split("/").forEach(x => engines.add(x.trim()));
            if (c.engineVolume) c.engineVolume.split("/").forEach(x => engines.add(x.trim()));
            if (c.fuelType) c.fuelType.split("/").forEach(x => engines.add(x.trim()));
        });
    });
    const list = [...engines].filter(Boolean).sort((a, b) => a.localeCompare(b, "ru"));
    engSelect.disabled = false;
    engSelect.innerHTML = `<option value="">Любой двигатель</option>` +
        list.map(e => `<option value="${escapeHtml(e)}">${escapeHtml(e)}</option>`).join("");
}

function applyVehiclePicker(scrollToCatalog = true) {
    const make = document.getElementById("pickerMake").value;
    const model = document.getElementById("pickerModel").value;
    const year = document.getElementById("pickerYear").value;
    const engine = document.getElementById("pickerEngine").value;

    document.getElementById("makeFilter").value = make || "all";
    populateModelSelect(make || "all", "modelFilter", "all", "Все модели");
    document.getElementById("modelFilter").value = model || "all";
    document.getElementById("yearFilter").value = year || "";
    document.getElementById("engineFilter").value = engine || "all";

    catalogCurrentPage = 1;
    const visible = getVisibleProducts();
    renderProducts(visible);
    observeProducts();

    const banner = document.getElementById("activeVehicleBanner");
    const resetBtn = document.getElementById("pickerReset");
    if (make) {
        const parts = [make, model, year, engine].filter(Boolean);
        banner.hidden = false;
        banner.innerHTML = `
            <div>
                <strong>Подобранные запчасти для:</strong> ${escapeHtml(parts.join(" • "))}
                <span class="active-vehicle-banner__count">Найдено: ${visible.length}</span>
            </div>
            <div class="active-vehicle-banner__actions">
                <button type="button" id="bannerSaveVehicle" class="banner-save-btn">Сохранить авто в гараж</button>
                <button type="button" id="bannerResetVehicle">Сбросить подбор</button>
            </div>
        `;
        resetBtn.hidden = false;
        if (scrollToCatalog) {
            document.getElementById("catalog").scrollIntoView({ behavior: "smooth", block: "start" });
        }
    } else {
        banner.hidden = true;
        resetBtn.hidden = true;
    }
}

function resetVehiclePicker() {
    document.getElementById("pickerMake").value = "";
    updatePickerModels();
    document.getElementById("makeFilter").value = "all";
    populateModelSelect("all", "modelFilter", "all", "Все модели");
    document.getElementById("modelFilter").value = "all";
    document.getElementById("yearFilter").value = "";
    document.getElementById("engineFilter").value = "all";
    document.getElementById("activeVehicleBanner").hidden = true;
    document.getElementById("pickerReset").hidden = true;
    catalogCurrentPage = 1;
    renderProducts(getVisibleProducts());
    observeProducts();
}

// --- Main Catalog Filtering & Rendering ---

function getVisibleProducts() {
    const query = document.getElementById("searchInput").value.trim();
    const minPrice = Number(document.getElementById("priceMin").value);
    const maxPrice = Number(document.getElementById("priceMax").value);
    const brand = document.getElementById("brandFilter").value;
    const make = document.getElementById("makeFilter").value;
    const model = document.getElementById("modelFilter").value;
    const year = document.getElementById("yearFilter").value.trim();
    const engine = document.getElementById("engineFilter").value;
    const partCategory = document.getElementById("partCategoryFilter").value;
    const originality = document.getElementById("originalityFilter").value;
    const compatStatus = document.getElementById("compatStatusFilter").value;
    const vehicleText = document.getElementById("vehicleFilter").value.trim().toLowerCase();

    lastSearchMeta = { partialFallback: false, query };

    // First apply structured catalog filters
    const categoryPartNames = {
        pumps: ["Топливные насосы"],
        fuelFilters: ["Топливные фильтры"],
        sensors: ["Датчики кислорода"],
        fuelLevelSensors: ["Датчики уровня топлива"],
        hoses: ["Шланги сцепления", "Шланги и трубки"],
        ignition: ["Свечные провода"],
        ignitionCoils: ["Катушки зажигания"],
        thermostats: ["Термостаты"],
        lambda: ["Обманки лямбда-зонда"],
        fuelCaps: ["Крышки топливного бака"],
        fuelHeaters: ["Подогреватели топлива"],
        heaterValves: ["Клапаны отопителя"],
        oilPans: ["Поддоны и прокладки АКПП"],
        chassis: ["Ходовая и ГРМ"],
        accessories: ["Аксессуары и комплектующие", "Автоаксессуары и спецоборудование"]
    };

    let filtered = products.filter(product => {
        if (favoritesOnly && !favorites.has(product.id)) return false;
        if (activeCategory !== "all") {
            const partNames = categoryPartNames[activeCategory];
            if (partNames) {
                if (!partNames.includes(product.partCategory)) return false;
            } else if (product.category !== activeCategory) {
                return false;
            }
        }
        if (partCategory !== "all" && product.partCategory !== partCategory) return false;
        if (brand !== "all" && product.brand !== brand) return false;
        if (originality !== "all" && product.isOriginal !== originality) return false;
        if (compatStatus !== "all" && product.compatibilityStatus !== compatStatus) return false;
        if (minPrice && product.price != null && product.price < minPrice) return false;
        if (maxPrice && product.price != null && product.price > maxPrice) return false;

        if (make !== "all" || model !== "all" || year || engine !== "all") {
            if (!productMatchesVehicle(product, { make, model, year, engine })) return false;
        }
        if (vehicleText) {
            const idx = product._search || buildSearchIndex(product);
            const variants = expandTokenVariants(vehicleText);
            if (!variants.some(v => idx.rawText.includes(v))) return false;
        }
        return true;
    });

    // Apply Smart Search Query scoring
    const scoreMap = new Map();
    if (query) {
        const scored = filtered.map(p => ({ p, res: scoreProductQuery(p, query) }));
        const strictMatches = scored.filter(x => x.res.score > 0 && x.res.matchedTokens >= x.res.totalTokens);

        if (strictMatches.length > 0) {
            filtered = strictMatches.map(x => {
                scoreMap.set(x.p.id, x.res.score);
                return x.p;
            });
        } else {
            const tokensCount = query.split(/\s+/).filter(Boolean).length;
            const minRequired = tokensCount >= 2 ? Math.max(1, tokensCount - 1) : 1;
            const partialMatches = scored.filter(x => x.res.score >= 30 && x.res.matchedTokens >= minRequired);
            if (partialMatches.length > 0) {
                lastSearchMeta.partialFallback = true;
                filtered = partialMatches.map(x => {
                    scoreMap.set(x.p.id, x.res.score);
                    return x.p;
                });
            } else {
                filtered = [];
            }
        }
    }

    const sort = document.getElementById("sortProducts").value;
    if (sort === "relevance" || (query && sort === "default")) {
        return [...filtered].sort((a, b) => (scoreMap.get(b.id) || 0) - (scoreMap.get(a.id) || 0));
    }
    if (sort === "priceAsc") return [...filtered].sort((a, b) => (a.price ?? 9e9) - (b.price ?? 9e9));
    if (sort === "priceDesc") return [...filtered].sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
    if (sort === "popular") return [...filtered].sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.reviews || 0) - (a.reviews || 0));
    if (sort === "name") return [...filtered].sort((a, b) => a.name.localeCompare(b.name, "ru"));
    return filtered;
}

function renderActiveFilterChips() {
    const container = document.getElementById("activeFilterChips");
    const chips = [];
    const push = (label, key) => chips.push(`<button type="button" class="filter-chip" data-clear-filter="${key}">${escapeHtml(label)} <span>×</span></button>`);

    const q = document.getElementById("searchInput").value.trim();
    if (q) push(`Поиск: ${q}`, "search");
    if (favoritesOnly) push("Только избранное", "favorites");
    if (activeCategory !== "all") {
        const activeBtn = document.querySelector(`.filter[data-category="${activeCategory}"]`);
        push(`Раздел: ${activeBtn ? activeBtn.textContent : activeCategory}`, "category");
    }
    const make = document.getElementById("makeFilter").value;
    if (make !== "all") push(`Марка: ${make}`, "make");
    const model = document.getElementById("modelFilter").value;
    if (model !== "all") push(`Модель: ${model}`, "model");
    const year = document.getElementById("yearFilter").value.trim();
    if (year) push(`Год: ${year}`, "year");
    const engine = document.getElementById("engineFilter").value;
    if (engine !== "all") push(`Двигатель: ${engine}`, "engine");
    const partCat = document.getElementById("partCategoryFilter").value;
    if (partCat !== "all") push(`Категория: ${partCat}`, "partCategory");
    const brand = document.getElementById("brandFilter").value;
    if (brand !== "all") push(`Производитель: ${brand}`, "brand");
    const orig = document.getElementById("originalityFilter").value;
    if (orig !== "all") push(`Тип: ${orig}`, "originality");
    const status = document.getElementById("compatStatusFilter").value;
    if (status !== "all") push(`Совместимость: ${status}`, "compatStatus");
    const pMin = document.getElementById("priceMin").value;
    const pMax = document.getElementById("priceMax").value;
    if (pMin || pMax) push(`Цена: ${pMin || "0"}–${pMax || "∞"} ₸`, "price");
    const vf = document.getElementById("vehicleFilter").value.trim();
    if (vf) push(`Авто: ${vf}`, "vehicleFilter");

    container.hidden = chips.length === 0;
    container.innerHTML = chips.join("");
    document.getElementById("resetCatalogFilters").hidden = chips.length === 0 && document.getElementById("sortProducts").value === "default";
}

function getCompatPreviewHtml(product) {
    const compat = product.compatibility || [];
    if (compat.length > 0) {
        const first = compat[0];
        const yrs = first.yearFrom ? (first.yearTo ? ` (${first.yearFrom}–${first.yearTo})` : ` (от ${first.yearFrom})`) : "";
        const more = compat.length > 1 ? ` <b>+${compat.length - 1}</b>` : "";
        return `<div class="product__compat product__compat--ok" title="Подтвержденная совместимость">✓ ${escapeHtml(first.make)} ${escapeHtml(first.model)}${escapeHtml(yrs)}${more}</div>`;
    }
    if (product.compatibilityStatus === "Универсальный") {
        return `<div class="product__compat product__compat--univ">● Универсальная деталь</div>`;
    }
    return `<div class="product__compat product__compat--check">⚠ Совместимость: Требует проверки</div>`;
}

function getOriginalityBadgeClass(orig) {
    if (orig === "Оригинал") return "badge-orig";
    if (orig === "Оригинал / OEM-поставщик") return "badge-oem";
    if (orig === "Аналог") return "badge-analog";
    return "badge-check";
}

function formatPrice(price) {
    return new Intl.NumberFormat("kk-KZ").format(price) + " ₸";
}

function renderCatalogSkeletons(count = 8) {
    const productGrid = document.getElementById("products");
    if (!productGrid) return;
    document.getElementById("productCount").textContent = "Загрузка каталога…";
    document.getElementById("pagination").innerHTML = "";
    productGrid.innerHTML = Array.from({ length: count }, () => `
        <article class="product product--skeleton" aria-hidden="true">
            <div class="product__image skeleton-box"></div>
            <div class="product__info">
                <div class="skeleton-line skeleton-line--sm"></div>
                <div class="skeleton-line skeleton-line--lg"></div>
                <div class="skeleton-line skeleton-line--md"></div>
                <div class="skeleton-line skeleton-line--btn"></div>
            </div>
        </article>
    `).join("");
}

function renderCatalogError(message = "Не удалось загрузить каталог товаров") {
    const productGrid = document.getElementById("products");
    if (!productGrid) return;
    document.getElementById("productCount").textContent = "Ошибка загрузки";
    document.getElementById("pagination").innerHTML = "";
    productGrid.innerHTML = `
        <div class="catalog-empty catalog-empty--error">
            <strong>Ошибка соединения</strong>
            <p>${escapeHtml(message)}. Проверьте подключение к интернету и повторите попытку.</p>
            <button type="button" id="retryLoadCatalog">Повторить загрузку</button>
        </div>
    `;
}

function getStockDisplay(product) {
    const available = product.stock > 0 && product.isActive !== false;
    if (!available) {
        return { available: false, className: "product__stock--out", label: "○ Нет в наличии" };
    }
    if (product.trackStock) {
        return { available: true, className: "", label: `● В наличии (${product.stock} шт.)` };
    }
    return { available: true, className: "product__stock--pending", label: "◷ Наличие уточнит менеджер" };
}

function renderProducts(items = products) {
    const productGrid = document.getElementById("products");
    const countWord = items.length === 1 ? "товар" : (items.length >= 2 && items.length <= 4 ? "товара" : "товаров");
    document.getElementById("productCount").textContent = `${items.length} ${countWord}`;

    const matchNote = document.getElementById("searchMatchNote");
    if (lastSearchMeta.partialFallback && items.length > 0) {
        matchNote.hidden = false;
        matchNote.textContent = "Точного совпадения по всем словам нет — показаны ближайшие подходящие варианты";
    } else {
        matchNote.hidden = true;
    }

    renderActiveFilterChips();

    if (!items.length) {
        productGrid.innerHTML = `
            <div class="catalog-empty">
                <strong>Ничего не найдено</strong>
                <p>Попробуйте указать только марку/модель или OEM-артикул, либо сбросьте фильтры.</p>
                <button type="button" id="emptyResetCatalog">Сбросить фильтры</button>
            </div>
        `;
        document.getElementById("pagination").innerHTML = "";
        return;
    }

    const totalPages = Math.max(1, Math.ceil(items.length / catalogPageSize));
    if (catalogCurrentPage > totalPages) catalogCurrentPage = totalPages;
    const start = (catalogCurrentPage - 1) * catalogPageSize;
    const visibleItems = items.slice(start, start + catalogPageSize);

    productGrid.innerHTML = visibleItems.map((product, index) => {
        const slug = getProductSlug(product);
        const oemPreview = product.oemNumbers?.[0] || "";
        const stockDisplay = getStockDisplay(product);
        const inStock = stockDisplay.available;
        const canOrder = inStock && product.price != null && product.price > 0;
        const imgSrc = sanitizeMediaUrl(product.image) || PRODUCT_FALLBACK_SVG;
        return `
        <article class="product${inStock ? "" : " product--out"}" data-product-id="${product.id}">
            <div class="product__image">
                <div class="product__badges">
                    ${product.badge ? `<span class="product__badge">${escapeHtml(product.badge)}</span>` : ""}
                    <span class="product__orig-badge ${getOriginalityBadgeClass(product.isOriginal)}">${escapeHtml(product.isOriginal === "Оригинал / OEM-поставщик" ? "OEM" : product.isOriginal)}</span>
                </div>
                <button class="product__favorite ${favorites.has(product.id) ? "active" : ""}" type="button" data-favorite="${product.id}" aria-label="В избранное">${favorites.has(product.id) ? "♥" : "♡"}</button>
                <img class="product__photo" src="${escapeHtml(imgSrc)}" alt="${escapeHtml(product.name)}" width="300" height="220" loading="${index < 4 ? "eager" : "lazy"}" fetchpriority="${index < 4 ? "high" : "auto"}" decoding="async" onerror="window.fuelpartsImgError(this)">
            </div>
            <div class="product__info">
                <div class="product__meta-row">
                    <span class="product__brand">${escapeHtml(product.brand || "—")}</span>
                    ${product.article ? `<span class="product__sku" title="Артикул">${escapeHtml(product.article)}</span>` : ""}
                </div>
                <h3 class="product__name">${escapeHtml(product.name || "Название уточняется")}</h3>
                <div class="product__submeta">
                    <span class="product__cat-tag">${escapeHtml(product.partCategory)}</span>
                    ${oemPreview && oemPreview !== product.article ? `<span class="product__oem-tag">OEM: ${escapeHtml(oemPreview)}</span>` : ""}
                </div>
                ${getCompatPreviewHtml(product)}
                <div class="product__bottom">
                    <div>
                        <div class="product__price">${product.price != null ? formatPrice(product.price) : "Цена по запросу"}</div>
                        <span class="product__stock${stockDisplay.className ? ` ${stockDisplay.className}` : ""}">${stockDisplay.label}</span>
                    </div>
                    <div>
                        <a class="product__details" href="?product=${encodeURIComponent(slug)}" data-details="${product.id}">Подробнее</a>
                        <button class="product__cart" type="button" data-id="${product.id}" ${canOrder ? "" : "disabled"} aria-label="${inStock ? "Добавить в корзину" : "Нет в наличии"}">${inStock ? "В корзину" : "Нет в наличии"}</button>
                    </div>
                </div>
            </div>
        </article>`;
    }).join("");
    renderPagination(items.length);
}

function renderPagination(totalItems) {
    const pagination = document.getElementById("pagination");
    const totalPages = Math.ceil(totalItems / catalogPageSize);
    if (totalPages <= 1) {
        pagination.innerHTML = "";
        return;
    }
    const pages = [];
    const maxVisible = window.innerWidth <= 430 ? 3 : 5;
    let startPage = Math.max(1, catalogCurrentPage - Math.floor(maxVisible / 2));
    let endPage = startPage + maxVisible - 1;
    if (endPage > totalPages) {
        endPage = totalPages;
        startPage = Math.max(1, endPage - maxVisible + 1);
    }
    for (let page = startPage; page <= endPage; page++) pages.push(page);

    pagination.innerHTML = `
        <button type="button" data-catalog-page="${catalogCurrentPage - 1}" ${catalogCurrentPage === 1 ? "disabled" : ""} aria-label="Назад">Назад</button>
        ${startPage > 1 ? `<button type="button" data-catalog-page="1">1</button><span>…</span>` : ""}
        ${pages.map(page => `<button type="button" class="${page === catalogCurrentPage ? "active" : ""}" data-catalog-page="${page}" ${page === catalogCurrentPage ? 'aria-current="page"' : ""}>${page}</button>`).join("")}
        ${endPage < totalPages ? `<span>…</span><button type="button" data-catalog-page="${totalPages}">${totalPages}</button>` : ""}
        <button type="button" data-catalog-page="${catalogCurrentPage + 1}" ${catalogCurrentPage === totalPages ? "disabled" : ""} aria-label="Вперёд">Вперёд</button>
    `;
}

// --- Search Suggestions Dropdown ---

function renderSearchSuggestions() {
    const input = document.getElementById("searchInput");
    const box = document.getElementById("searchSuggestions");
    const clearBtn = document.getElementById("searchClear");
    const query = input.value.trim();
    clearBtn.hidden = !query;

    if (query.length < 2) {
        box.hidden = true;
        box.innerHTML = "";
        return;
    }

    const scored = products
        .map(p => ({ p, res: scoreProductQuery(p, query) }))
        .filter(x => x.res.score > 0)
        .sort((a, b) => b.res.score - a.res.score || b.res.matchedTokens - a.res.matchedTokens);

    const topProducts = scored.slice(0, 6).map(x => x.p);

    // Collect quick vehicle / OEM suggestions
    const qLower = query.toLowerCase();
    const matchedVehicles = new Set();
    products.forEach(p => {
        (p.compatibility || []).forEach(c => {
            const label = `${c.make} ${c.model}${c.generation ? ` ${c.generation}` : ""}`;
            if (label.toLowerCase().includes(qLower) || expandTokenVariants(qLower).some(v => label.toLowerCase().includes(v))) {
                matchedVehicles.add(label);
            }
        });
    });

    if (!topProducts.length && !matchedVehicles.size) {
        box.hidden = false;
        box.innerHTML = `<div class="suggestions-empty">Ничего не найдено по «${escapeHtml(query)}». Попробуйте ввести OEM-номер, артикул или марку авто.</div>`;
        return;
    }

    const vehicleHtml = matchedVehicles.size ? `
        <div class="suggestions-group">
            <div class="suggestions-group__title">Подходящие автомобили</div>
            <div class="suggestions-pills">
                ${[...matchedVehicles].slice(0, 5).map(v => `<button type="button" class="suggestion-pill" data-suggest-query="${escapeHtml(v)}">🚗 ${escapeHtml(v)}</button>`).join("")}
            </div>
        </div>` : "";

    const productsHtml = topProducts.length ? `
        <div class="suggestions-group">
            <div class="suggestions-group__title">Товары (${scored.length})</div>
            ${topProducts.map(p => {
                const firstCompat = p.compatibility?.[0];
                const compatText = firstCompat ? `${firstCompat.make} ${firstCompat.model}` : p.compatibilityStatus;
                return `
                <button type="button" class="suggestion-item" data-suggest-product="${p.id}">
                    <img src="${escapeHtml(p.image)}" alt="">
                    <div class="suggestion-item__info">
                        <strong>${escapeHtml(p.name)}</strong>
                        <span>${escapeHtml(p.brand)} ${p.article ? `• ${escapeHtml(p.article)}` : ""} • ${escapeHtml(compatText)}</span>
                    </div>
                    <b class="suggestion-item__price">${p.price != null ? formatPrice(p.price) : "По запросу"}</b>
                </button>`;
            }).join("")}
        </div>` : "";

    box.hidden = false;
    box.innerHTML = vehicleHtml + productsHtml;
}

// --- SEO & Schema.org Structured Data ---

function updateSeoForCatalog() {
    document.title = DEFAULT_SEO.title;
    document.getElementById("metaDescription")?.setAttribute("content", DEFAULT_SEO.description);
    document.getElementById("ogTitle")?.setAttribute("content", DEFAULT_SEO.title);
    document.getElementById("ogDescription")?.setAttribute("content", DEFAULT_SEO.description);
    const canonical = document.getElementById("canonicalLink");
    if (canonical) canonical.setAttribute("href", window.location.origin + window.location.pathname);

    const schemaEl = document.getElementById("productSchema");
    if (schemaEl) {
        schemaEl.textContent = JSON.stringify({
            "@context": "https://schema.org",
            "@type": "AutoPartsStore",
            "name": "FuelParts KZ",
            "description": DEFAULT_SEO.description,
            "telephone": "+77087577834",
            "address": { "@type": "PostalAddress", "addressLocality": "Алматы", "addressCountry": "KZ" }
        });
    }
}

function updateSeoForProduct(product) {
    const title = product.seo?.title || `${product.name} — FuelParts KZ`;
    const desc = product.seo?.description || product.description;
    document.title = title;
    document.getElementById("metaDescription")?.setAttribute("content", desc);
    document.getElementById("ogTitle")?.setAttribute("content", title);
    document.getElementById("ogDescription")?.setAttribute("content", desc);

    const url = new URL(window.location.href);
    url.searchParams.set("product", getProductSlug(product));
    document.getElementById("canonicalLink")?.setAttribute("href", url.toString());

    const additionalProperties = [
        { "@type": "PropertyValue", "name": "Тип запчасти", "value": product.isOriginal },
        { "@type": "PropertyValue", "name": "Статус совместимости", "value": product.compatibilityStatus }
    ];
    if (product.oemNumbers?.length) {
        additionalProperties.push({ "@type": "PropertyValue", "name": "OEM", "value": product.oemNumbers.join(", ") });
    }
    if (product.compatibility?.length) {
        additionalProperties.push({
            "@type": "PropertyValue",
            "name": "Совместимые автомобили",
            "value": product.compatibility.map(c => `${c.make} ${c.model}${c.generation ? ` ${c.generation}` : ""}`).join("; ")
        });
    }

    const offer = {
        "@type": "Offer",
        "url": url.toString(),
        "priceCurrency": "KZT",
        "price": product.price != null ? product.price : 0
    };
    if (product.trackStock) {
        offer.availability = product.stock > 0
            ? "https://schema.org/InStock"
            : "https://schema.org/OutOfStock";
    }

    const schema = {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": product.name,
        "sku": product.article || String(product.id),
        "mpn": product.oemNumbers?.[0] || product.article || String(product.id),
        "category": product.partCategory,
        "image": getProductGallery(product),
        "description": desc,
        "brand": { "@type": "Brand", "name": product.brand || "FuelParts" },
        "additionalProperty": additionalProperties,
        "offers": offer
    };
    if (product.rating > 0 && product.reviews > 0) {
        schema.aggregateRating = {
            "@type": "AggregateRating",
            "ratingValue": product.rating,
            "reviewCount": product.reviews
        };
    }
    const schemaEl = document.getElementById("productSchema");
    if (schemaEl) schemaEl.textContent = JSON.stringify(schema).replace(/</g, "\\u003c");
}

// --- Product Detail Page ---

function getProductGallery(product) {
    return [...new Set([product.image, ...(product.gallery || [])].filter(Boolean))];
}

function openProductPage(productId) {
    const product = products.find(item => item.id === productId);
    if (!product) return;
    const slug = getProductSlug(product);
    const url = new URL(window.location.href);
    url.searchParams.set("product", slug);
    window.history.pushState({ productId }, "", url);
    renderProductPage(product);
}

function backToCatalog() {
    const url = new URL(window.location.href);
    url.searchParams.delete("product");
    window.history.pushState({}, "", url);
    renderCatalogPage();
}

function renderCatalogPage() {
    document.getElementById("productPage").hidden = true;
    document.getElementById("catalogMain").hidden = false;
    updateSeoForCatalog();
    window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderCompatibilityRowHtml(c) {
    const years = c.yearFrom ? (c.yearTo ? `${c.yearFrom}–${c.yearTo}` : `от ${c.yearFrom}`) : "Требует проверки";
    const metaTags = [
        c.bodyType ? `Кузов: ${c.bodyType}` : "",
        c.engineCode ? `Двигатель: ${c.engineCode}` : "",
        c.engineGeneration ? `Поколение ДВС: ${c.engineGeneration}` : "",
        c.engineVolume ? `Объём: ${c.engineVolume}` : "",
        c.fuelType ? `Топливо: ${c.fuelType}` : "",
        c.power ? `Мощность: ${c.power}` : "",
        c.note || ""
    ].filter(Boolean);

    return `
    <div class="compat-item">
        <div class="compat-item__main">
            <strong>${escapeHtml(c.make)} ${escapeHtml(c.model)}${c.generation ? ` <span class="compat-gen">${escapeHtml(c.generation)}</span>` : ""}</strong>
            <span class="compat-years">${escapeHtml(years)}</span>
        </div>
        ${metaTags.length ? `<div class="compat-item__tags">${metaTags.map(t => `<span>${escapeHtml(t)}</span>`).join("")}</div>` : ""}
    </div>`;
}

function renderCompatibilitySection(product) {
    const compat = product.compatibility || [];
    const status = product.compatibilityStatus || "Требует проверки";
    const statusBadgeClass = status === "Подтверждено" ? "compat-status--ok" : (status === "Универсальный" ? "compat-status--univ" : "compat-status--check");

    if (status === "Универсальный" && !compat.length) {
        return `
        <section class="product-detail__section compatibility-block">
            <div class="compatibility-block__head">
                <h2>Совместимость с автомобилями</h2>
                <span class="compat-status ${statusBadgeClass}">● Универсальная деталь</span>
            </div>
            <p class="compat-note">Подходит для широкого спектра легковых и коммерческих автомобилей с соответствующими параметрами подключения. При необходимости уточните параметры по VIN.</p>
        </section>`;
    }

    if (!compat.length) {
        const waText = encodeURIComponent(`Здравствуйте! Прошу проверить совместимость товара: ${product.name} (Артикул: ${product.article || product.id})`);
        return `
        <section class="product-detail__section compatibility-block">
            <div class="compatibility-block__head">
                <h2>Совместимость с автомобилями</h2>
                <span class="compat-status compat-status--check">⚠ Требует проверки</span>
            </div>
            <p class="compat-note">Для данной позиции точный список совместимых автомобилей не подтверждён в базе. Не рекомендуется подбирать без сверки по VIN-коду или оригинальному каталогу.</p>
            <div class="compat-actions">
                <a class="compat-vin-btn" href="https://wa.me/77087577834?text=${waText}" target="_blank" rel="noopener">Проверить по VIN в WhatsApp</a>
            </div>
        </section>`;
    }

    const previewCount = 3;
    const initialRows = compat.slice(0, previewCount);
    const hiddenRows = compat.slice(previewCount);

    return `
    <section class="product-detail__section compatibility-block">
        <div class="compatibility-block__head">
            <h2>Совместимость с автомобилями</h2>
            <span class="compat-status ${statusBadgeClass}">✓ ${escapeHtml(status)} (${compat.length})</span>
        </div>
        <div class="compat-list">
            ${initialRows.map(renderCompatibilityRowHtml).join("")}
        </div>
        ${hiddenRows.length ? `
            <div class="compat-list compat-list--extra" id="extraCompatList" hidden>
                ${hiddenRows.map(renderCompatibilityRowHtml).join("")}
            </div>
            <button type="button" class="compat-toggle-btn" id="toggleAllCompatBtn" data-total-compat="${compat.length}">
                Показать все совместимые автомобили (${compat.length})
            </button>
        ` : ""}
    </section>`;
}

function renderProductPage(product) {
    if (!product) {
        document.getElementById("catalogMain").hidden = true;
        document.getElementById("productPage").hidden = false;
        document.getElementById("productPageContent").innerHTML = `
            <div class="product-detail__section">
                <h2>Товар не найден</h2>
                <p>Такой товар отсутствует в каталоге.</p>
                <button type="button" class="product-detail__add" data-back-catalog>Вернуться в каталог</button>
            </div>
        `;
        return;
    }

    updateSeoForProduct(product);

    // Similar products: prioritize same vehicle make, then same partCategory/category
    const myMakes = new Set((product.compatibility || []).map(c => c.make));
    const similar = products
        .filter(item => item.id !== product.id)
        .map(item => {
            let rel = 0;
            if (item.partCategory === product.partCategory) rel += 2;
            if (item.category === product.category) rel += 1;
            if ((item.compatibility || []).some(c => myMakes.has(c.make))) rel += 3;
            return { item, rel };
        })
        .sort((a, b) => b.rel - a.rel)
        .slice(0, 4)
        .map(x => x.item);

    const gallery = getProductGallery(product);
    const specifications = product.specifications || [];
    const stockDisplay = getStockDisplay(product);
    const inStock = stockDisplay.available;
    const canOrder = inStock && product.price != null && product.price > 0;
    const maxQty = product.trackStock ? Math.max(1, product.stock) : 99;
    const isFav = favorites.has(product.id);

    document.getElementById("catalogMain").hidden = true;
    document.getElementById("productPage").hidden = false;

    document.getElementById("productPageContent").innerHTML = `
        <div class="product-page-topbar">
            <button class="product-back-button" type="button" data-back-catalog>
                <span aria-hidden="true">←</span> Назад в каталог
            </button>
            <button class="product-detail__fav ${isFav ? "active" : ""}" type="button" data-detail-fav="${product.id}">
                ${isFav ? "♥ В избранном" : "♡ В избранное"}
            </button>
        </div>
        <nav class="product-breadcrumbs" aria-label="Навигационная цепочка">
            <a href="#" data-back-catalog>Главная</a><span>/</span>
            <a href="#" data-back-catalog>${escapeHtml(product.partCategory)}</a><span>/</span>
            <strong>${escapeHtml(product.name)}</strong>
        </nav>
        <div class="product-detail">
            <div class="product-detail__gallery">
                <div class="product-detail__main-image" data-zoom-image>
                    <img id="productMainImage" src="${escapeHtml(gallery[0] || PRODUCT_FALLBACK_SVG)}" alt="${escapeHtml(product.name)}" onerror="window.fuelpartsImgError(this)">
                </div>
                ${gallery.length > 1 ? `
                    <div class="product-detail__thumbs">
                        ${gallery.map((image, index) => `
                            <button class="product-detail__thumb ${index === 0 ? "active" : ""}" type="button" data-main-image="${escapeHtml(image)}" aria-label="Показать фотографию товара">
                                <img src="${escapeHtml(image)}" alt="" onerror="window.fuelpartsImgError(this)">
                            </button>
                        `).join("")}
                    </div>
                ` : ""}
            </div>
            <div class="product-detail__info">
                <div class="product-detail__badges">
                    <span class="product-detail__brand">${escapeHtml(product.brand)}</span>
                    <span class="product__orig-badge ${getOriginalityBadgeClass(product.isOriginal)}">${escapeHtml(product.isOriginal)}</span>
                    <span class="product__cat-tag">${escapeHtml(product.partCategory)}</span>
                </div>
                <h1>${escapeHtml(product.name)}</h1>
                <div class="product-detail__codes">
                    ${product.article ? `<div><span>Артикул:</span> <strong class="code-copy" data-copy-code="${escapeHtml(product.article)}" title="Нажмите, чтобы скопировать">${escapeHtml(product.article)}</strong></div>` : ""}
                    ${product.oemNumbers?.length ? `<div><span>OEM:</span> ${product.oemNumbers.map(o => `<button type="button" class="oem-search-chip" data-search-code="${escapeHtml(o)}">${escapeHtml(o)}</button>`).join(" ")}</div>` : ""}
                    ${product.analogNumbers?.length ? `<div><span>Аналоги:</span> ${product.analogNumbers.map(a => `<button type="button" class="oem-search-chip oem-search-chip--analog" data-search-code="${escapeHtml(a)}">${escapeHtml(a)}</button>`).join(" ")}</div>` : ""}
                </div>
                ${product.reviews > 0 ? `<div class="product-detail__rating">★ ${product.rating} (${product.reviews} отзывов)</div>` : ""}
                <div class="product-detail__price">${product.price != null ? formatPrice(product.price) : "Цена по запросу"}</div>
                <span class="product-detail__stock${stockDisplay.className ? ` ${stockDisplay.className}` : ""}">${stockDisplay.label}</span>
                <p class="product-detail__short">${escapeHtml(product.description)}</p>
                <div class="product-detail__delivery">
                    <strong>Доставка:</strong> по Алматы за 1–2 дня<br>
                    Доступен самовывоз и отправка по Казахстану
                </div>
                <div class="product-detail__quantity">
                    <span>Количество</span>
                    <div class="quantity-control" data-max-qty="${maxQty}">
                        <button type="button" data-quantity-minus aria-label="Уменьшить количество">−</button>
                        <output id="productQuantity">1</output>
                        <button type="button" data-quantity-plus aria-label="Увеличить количество" ${canOrder ? "" : "disabled"}>+</button>
                    </div>
                </div>
                <div class="product-detail__actions">
                    <button class="product-detail__add" type="button" data-detail-add="${product.id}" ${canOrder ? "" : "disabled"}>${inStock ? "Добавить в корзину" : "Нет в наличии"}</button>
                    <button class="product-detail__buy" type="button" data-detail-buy="${product.id}" ${canOrder ? "" : "disabled"}>Купить сейчас</button>
                </div>
            </div>
        </div>
        <div class="product-detail__sections">
            ${renderCompatibilitySection(product)}
            <section class="product-detail__section">
                <h2>Описание</h2>
                <p>${escapeHtml(product.description)}</p>
            </section>
            ${specifications.length ? `
                <section class="product-detail__section product-specifications">
                    <h2>Характеристики и параметры</h2>
                    <dl>
                        ${specifications.map(([name, value]) => `
                            <div>
                                <dt>${escapeHtml(name)}</dt>
                                <dd>${escapeHtml(value)}</dd>
                            </div>
                        `).join("")}
                    </dl>
                </section>
            ` : ""}
        </div>
        ${similar.length ? `
            <section class="similar-products">
                <h2>Похожие и совместимые товары</h2>
                <div class="products">
                    ${similar.map(item => {
                        const sInStock = item.stock > 0 && item.isActive !== false && item.price != null && item.price > 0;
                        return `
                        <article class="product" data-similar-id="${item.id}">
                            <div class="product__image">
                                ${item.badge ? `<span class="product__badge">${escapeHtml(item.badge)}</span>` : ""}
                                <img class="product__photo" src="${escapeHtml(sanitizeMediaUrl(item.image) || PRODUCT_FALLBACK_SVG)}" alt="${escapeHtml(item.name)}" loading="lazy" decoding="async" onerror="window.fuelpartsImgError(this)">
                            </div>
                            <div class="product__info">
                                <div class="product__brand">${escapeHtml(item.brand)}</div>
                                <h3 class="product__name">${escapeHtml(item.name)}</h3>
                                ${getCompatPreviewHtml(item)}
                                <div class="product__bottom">
                                    <div class="product__price">${item.price != null ? formatPrice(item.price) : "По запросу"}</div>
                                    <button class="product__cart" type="button" data-similar-buy="${item.id}" ${sInStock ? "" : "disabled"}>${sInStock ? "В корзину" : "Нет в наличии"}</button>
                                </div>
                            </div>
                        </article>`;
                    }).join("")}
                </div>
            </section>
        ` : ""}
    `;
    window.scrollTo({ top: 0, behavior: "smooth" });
}

// --- Cart, Checkout & Modals ---

function getSlimCartPayload() {
    return cart.map(item => {
        const product = products.find(p => p.id === item.id);
        const unitPrice = product && product.price != null ? Number(product.price) : (Number(item.cachedPrice) || 0);
        return {
            id: item.id,
            quantity: item.quantity,
            name: String(product?.name || item.name || "").slice(0, 250),
            article: String(product?.article || item.article || "").slice(0, 100),
            price: unitPrice,
            image: sanitizeMediaUrl(product?.image || item.image || "")
        };
    });
}

function resolveCartEntry(cartItem) {
    const product = products.find(p => p.id === Number(cartItem.id));
    if (!product) {
        return {
            id: Number(cartItem.id),
            quantity: Number(cartItem.quantity) || 1,
            name: cartItem.name || `Товар #${cartItem.id}`,
            article: cartItem.article || "",
            image: sanitizeMediaUrl(cartItem.image) || PRODUCT_FALLBACK_SVG,
            price: cartItem.cachedPrice ?? null,
            available: !catalogLoaded,
            priceChanged: false,
            issueReason: catalogLoaded ? "Товар больше не найден в каталоге" : ""
        };
    }
    const inStock = product.stock > 0 && product.isActive !== false;
    const hasPrice = product.price != null && product.price > 0;
    const maxQty = product.trackStock ? product.stock : 99;
    let issueReason = "";
    if (product.isActive === false) issueReason = "Снят с продажи";
    else if (!inStock) issueReason = "Нет в наличии";
    else if (!hasPrice) issueReason = "Цена уточняется у менеджера";
    else if (product.trackStock && cartItem.quantity > product.stock) issueReason = `Доступно только ${product.stock} шт.`;

    const priceChanged = catalogLoaded && cartItem.cachedPrice != null && product.price != null && Math.abs(cartItem.cachedPrice - product.price) > 0.01;
    return {
        id: product.id,
        quantity: Number(cartItem.quantity) || 1,
        name: product.name,
        article: product.article || "",
        image: sanitizeMediaUrl(product.image) || PRODUCT_FALLBACK_SVG,
        price: product.price,
        maxQty,
        stock: product.stock,
        trackStock: product.trackStock,
        available: inStock && hasPrice && (!product.trackStock || cartItem.quantity <= product.stock),
        priceChanged,
        issueReason
    };
}

function addToCart(productId, qtyToAdd = 1, openDrawerAfter = true) {
    const product = products.find(item => item.id === Number(productId));
    if (!product) return false;
    if (product.isActive === false || product.stock <= 0) {
        showToast("Товар временно отсутствует в наличии");
        return false;
    }
    if (product.price == null || product.price <= 0) {
        showToast("Цена этого товара уточняется у менеджера");
        return false;
    }
    const maxAllowed = product.trackStock ? Math.min(99, product.stock) : 99;
    const existing = cart.find(item => item.id === product.id);
    const nextQty = (existing ? existing.quantity : 0) + qtyToAdd;
    if (nextQty > maxAllowed) {
        showToast(`Доступное максимальное количество: ${maxAllowed} шт.`);
        return false;
    }
    if (existing) {
        existing.quantity = nextQty;
        existing.cachedPrice = product.price;
        existing.name = product.name;
        existing.article = product.article || "";
        existing.image = product.image || "";
    } else {
        cart.push({
            id: product.id,
            quantity: Math.max(1, Math.min(maxAllowed, qtyToAdd)),
            cachedPrice: product.price,
            name: product.name,
            article: product.article || "",
            image: product.image || ""
        });
    }
    clearCheckoutIdempotencyKey();
    renderCart();
    const cartAction = document.getElementById("cartButton");
    cartAction.classList.remove("bump");
    void cartAction.offsetWidth;
    cartAction.classList.add("bump");
    if (openDrawerAfter) openCart();
    else showToast("Добавлено в корзину");
    return true;
}

function updateCartItemQuantity(productId, delta) {
    const entry = cart.find(item => item.id === Number(productId));
    if (!entry) return;
    const resolved = resolveCartEntry(entry);
    const maxAllowed = resolved.maxQty || 99;
    const nextQty = entry.quantity + delta;
    if (nextQty <= 0) {
        cart = cart.filter(item => item.id !== Number(productId));
        clearCheckoutIdempotencyKey();
        renderCart();
        return;
    }
    if (delta > 0 && nextQty > maxAllowed) {
        showToast(`Максимум доступно: ${maxAllowed} шт.`);
        return;
    }
    entry.quantity = Math.min(99, nextQty);
    clearCheckoutIdempotencyKey();
    renderCart();
}

function persistCart() {
    const slim = getSlimCartPayload();
    try {
        localStorage.setItem("fuelpartsCart", JSON.stringify(slim));
    } catch (_) {}
    if (supabaseClient && accountUser && !accountHydrating) {
        const userId = accountUser.id;
        queueAccountWrite(async () => {
            const { error } = await supabaseClient.from("saved_carts").upsert(
                { user_id: userId, items: slim },
                { onConflict: "user_id" }
            );
            if (error) throw error;
        }, "Не удалось сохранить корзину в аккаунте");
    }
}

function persistFavorites() {
    try {
        localStorage.setItem("fuelpartsFavorites", JSON.stringify([...favorites]));
    } catch (_) {}
    if (supabaseClient && accountUser && !accountHydrating) {
        const productIds = [...favorites];
        queueAccountWrite(async () => {
            const { error } = await supabaseClient.rpc("replace_my_favorites", {
                p_product_ids: productIds
            });
            if (error) throw error;
        }, "Не удалось сохранить избранное в аккаунте");
    }
}

function renderCart(skipPersist = false) {
    if (!skipPersist) persistCart();
    const resolvedItems = cart.map(resolveCartEntry);
    const count = resolvedItems.reduce((sum, item) => sum + item.quantity, 0);
    document.getElementById("cartCount").textContent = count;
    document.getElementById("cartTitleCount").textContent = `(${count})`;
    document.getElementById("clearCartButton").disabled = cart.length === 0;

    const total = resolvedItems.reduce((sum, item) => sum + (item.price || 0) * item.quantity, 0);
    document.getElementById("cartTotal").textContent = formatPrice(total);

    const hasIssues = resolvedItems.some(item => !item.available);
    const anyPriceChanged = resolvedItems.some(item => item.priceChanged);
    const checkoutBtn = document.getElementById("checkoutButton");
    if (checkoutBtn) {
        checkoutBtn.disabled = cart.length === 0 || hasIssues;
    }

    const alertsBox = document.getElementById("cartAlerts");
    if (alertsBox) {
        if (hasIssues) {
            alertsBox.hidden = false;
            alertsBox.innerHTML = `
                <span>Некоторые товары в корзине недоступны или превышают остаток.</span>
                <button type="button" id="removeUnavailableCartBtn">Убрать недоступные</button>
            `;
        } else if (anyPriceChanged) {
            alertsBox.hidden = false;
            alertsBox.innerHTML = `<span>Цены в корзине обновлены согласно актуальному каталогу.</span>`;
        } else {
            alertsBox.hidden = true;
            alertsBox.innerHTML = "";
        }
    }

    const cartItems = document.getElementById("cartItems");
    if (!resolvedItems.length) {
        cartItems.innerHTML = `<div class="cart-empty">
            <svg class="cart-empty__icon" width="58" height="58" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M3 4h2l2.4 10.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.6L20.5 8H6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                <circle cx="9.5" cy="19" r="1.5" fill="currentColor"/>
                <circle cx="17" cy="19" r="1.5" fill="currentColor"/>
            </svg>
            <p>Корзина пока пуста</p>
        </div>`;
        return;
    }
    cartItems.innerHTML = resolvedItems.map(item => `
        <div class="cart-item${item.available ? "" : " cart-item--issue"}">
            <div class="cart-item__thumb">
                <img class="cart-item__photo" src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}" onerror="window.fuelpartsImgError(this)">
            </div>
            <div class="cart-item__meta">
                <h4>${escapeHtml(item.name)}</h4>
                ${item.article ? `<span class="cart-item__sku">Арт: ${escapeHtml(item.article)}</span>` : ""}
                <strong>${item.price != null ? formatPrice(item.price * item.quantity) : "По запросу"}</strong>
                ${item.available && item.trackStock === false ? `<span class="cart-item__pending">Наличие подтвердит менеджер</span>` : ""}
                ${item.issueReason ? `<span class="cart-item__warning">⚠ ${escapeHtml(item.issueReason)}</span>` : ""}
                <div class="cart-item__qty">
                    <button type="button" data-cart-dec="${item.id}" aria-label="Уменьшить количество">−</button>
                    <span>${item.quantity}</span>
                    <button type="button" data-cart-inc="${item.id}" aria-label="Увеличить количество">+</button>
                </div>
            </div>
            <button class="cart-item__remove" type="button" data-remove="${item.id}" aria-label="Удалить">×</button>
        </div>
    `).join("");
}

function openCart() {
    renderCart(true);
    document.getElementById("cartPanel").classList.add("open");
    document.getElementById("cartOverlay").classList.add("open");
    document.body.classList.add("modal-open");
}

function closeCart() {
    document.getElementById("cartPanel").classList.remove("open");
    document.getElementById("cartOverlay").classList.remove("open");
    if (!document.getElementById("checkoutModal").classList.contains("open")) {
        document.body.classList.remove("modal-open");
    }
}

let toastTimer;
function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function showCheckoutError(message) {
    const el = document.getElementById("checkoutError");
    if (!el) return;
    if (!message) {
        el.hidden = true;
        el.textContent = "";
    } else {
        el.hidden = false;
        el.textContent = message;
    }
}

function updateCheckoutDeliveryUI() {
    const deliverySelect = document.getElementById("checkoutDelivery");
    const addressInput = document.getElementById("checkoutAddress");
    const addressField = document.getElementById("checkoutAddressField");
    if (!deliverySelect || !addressInput || !addressField) return;
    const isPickup = deliverySelect.value === "Самовывоз";
    addressInput.required = !isPickup;
    addressInput.placeholder = isPickup
        ? "Необязательно — адрес точки самовывоза уточнит менеджер"
        : "Город, улица, дом, кв.";
}

function openCheckout() {
    if (!cart.length) {
        showToast("Корзина пуста");
        return;
    }
    const resolvedItems = cart.map(resolveCartEntry);
    const badItem = resolvedItems.find(item => !item.available);
    if (badItem) {
        showToast(badItem.issueReason || "Проверьте наличие товаров в корзине");
        openCart();
        return;
    }
    if (!supabaseClient || !accountUser) {
        try { sessionStorage.setItem("fuelpartsPendingCheckout", "1"); } catch (_) {}
        showToast("Войдите в аккаунт для оформления заказа");
        openAccountModal();
        return;
    }
    try { sessionStorage.removeItem("fuelpartsPendingCheckout"); } catch (_) {}

    getCheckoutIdempotencyKey();
    showCheckoutError("");

    const summaryEl = document.getElementById("checkoutItemsSummary");
    if (summaryEl) {
        summaryEl.innerHTML = resolvedItems.map(item => `
            <div class="checkout-summary__row">
                <span>${escapeHtml(item.name)} × ${item.quantity}</span>
                <b>${formatPrice(item.price * item.quantity)}</b>
            </div>
        `).join("");
    }
    const total = resolvedItems.reduce((sum, item) => sum + (item.price || 0) * item.quantity, 0);
    document.getElementById("checkoutTotal").textContent = formatPrice(total);

    const nameInput = document.getElementById("checkoutName");
    const phoneInput = document.getElementById("checkoutPhone");
    const addressInput = document.getElementById("checkoutAddress");
    const latestOrder = accountOrders[0];
    if (nameInput && !nameInput.value.trim()) {
        nameInput.value = accountProfile.display_name || accountUser.user_metadata?.full_name || accountUser.user_metadata?.name || "";
    }
    if (phoneInput && !phoneInput.value.trim()) {
        phoneInput.value = accountProfile.phone || latestOrder?.phone || "";
    }
    if (addressInput && !addressInput.value.trim()) {
        addressInput.value = accountProfile.default_address || "";
    }
    updateCheckoutDeliveryUI();

    closeCart();
    document.getElementById("checkoutOverlay").classList.add("open");
    document.getElementById("checkoutModal").classList.add("open");
    document.body.classList.add("modal-open");
}

function closeCheckout() {
    document.getElementById("checkoutOverlay").classList.remove("open");
    document.getElementById("checkoutModal").classList.remove("open");
    document.body.classList.remove("modal-open");
}

function openOrderSuccessModal(result) {
    const orderIdShort = String(result.order_id || "").slice(0, 8).toUpperCase();
    const details = document.getElementById("orderSuccessDetails");
    const subtitle = document.getElementById("orderSuccessSubtitle");
    if (subtitle) {
        subtitle.textContent = result.deduplicated
            ? `Заявка №${orderIdShort} уже была создана ранее и сохранена в вашем кабинете.`
            : `Заказ №${orderIdShort} успешно сохранён. Менеджер свяжется с вами для подтверждения.`;
    }
    if (details) {
        const items = Array.isArray(result.items) ? result.items : [];
        details.innerHTML = `
            <div class="order-success-row"><span>Номер заказа:</span><strong>№${escapeHtml(orderIdShort)}</strong></div>
            <div class="order-success-row"><span>Статус заказа:</span><strong>Заявка получена</strong></div>
            <div class="order-success-row"><span>Статус оплаты:</span><strong>Ожидает подтверждения</strong></div>
            <div class="order-success-row"><span>Итого (сервер):</span><strong>${formatPrice(Number(result.total) || 0)}</strong></div>
            ${items.length ? `<ul class="order-success-items">${items.map(i => `<li>${escapeHtml(i.name)} × ${i.quantity} — ${formatPrice((Number(i.unit_price) || 0) * i.quantity)}</li>`).join("")}</ul>` : ""}
        `;
    }
    document.getElementById("orderSuccessOverlay").classList.add("open");
    document.getElementById("orderSuccessModal").classList.add("open");
    document.body.classList.add("modal-open");
}

function closeOrderSuccessModal() {
    document.getElementById("orderSuccessOverlay").classList.remove("open");
    document.getElementById("orderSuccessModal").classList.remove("open");
    document.body.classList.remove("modal-open");
}

function openClearCartConfirm() {
    document.getElementById("clearCartOverlay").classList.add("open");
    document.getElementById("clearCartModal").classList.add("open");
    document.body.classList.add("modal-open");
    document.getElementById("cancelClearCart").focus();
}

function closeClearCartConfirm() {
    document.getElementById("clearCartOverlay").classList.remove("open");
    document.getElementById("clearCartModal").classList.remove("open");
    if (!document.getElementById("cartPanel").classList.contains("open")) {
        document.body.classList.remove("modal-open");
    }
}

function closeProductModal() {
    document.getElementById("productModalOverlay").classList.remove("open");
    document.getElementById("productModal").classList.remove("open");
    document.body.classList.remove("modal-open");
}

// --- Load Catalog (Supabase primary + cache + catalog.json fallback) ---

function readCachedCatalog() {
    try {
        const raw = localStorage.getItem(CATALOG_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.items) || !parsed.items.length) return null;
        return parsed;
    } catch (_) {
        return null;
    }
}

function writeCachedCatalog(items, source) {
    try {
        const compact = items.map(({ _search, specifications, ...rest }) => ({
            ...rest,
            specifications: (specifications || []).slice(0, 20)
        }));
        localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({
            ts: Date.now(),
            source,
            items: compact
        }));
    } catch (_) {}
}

async function fetchCatalogFromSupabase() {
    if (!supabaseClient) return null;
    const { data, error } = await supabaseClient
        .from("products")
        .select("id,schema_version,name,part_name,brand,price,category,part_category,article,oem_numbers,analog_numbers,is_original,compatibility_status,compatibility,badge,image,gallery,description,specifications,stock,track_stock,is_active,rating,reviews,kaspi_url,seo")
        .eq("is_active", true)
        .order("id", { ascending: true })
        .range(0, 999);
    if (error) throw error;
    if (!Array.isArray(data) || !data.length) return [];
    return data.map(mapDbProductRow).filter(Boolean);
}

async function fetchCatalogFromStaticJson() {
    const response = await fetch("catalog.json", { cache: "default" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
}

function applyLoadedCatalog(rawItems, source) {
    products = normalizeCatalog(rawItems);
    catalogLoaded = true;
    catalogSource = source;
    lastCatalogRefreshAt = Date.now();
    // Re-sync cached prices & availability in cart
    let changed = false;
    cart.forEach(item => {
        const p = products.find(candidate => candidate.id === item.id);
        if (p) {
            if (item.name !== p.name || item.image !== p.image) {
                item.name = p.name;
                item.image = p.image || "";
                changed = true;
            }
        }
    });
    if (changed) renderCart(true);
    else {
        const count = cart.reduce((sum, item) => sum + item.quantity, 0);
        document.getElementById("cartCount").textContent = count;
    }
    if (accountUser) renderAccountDashboard();
    populateAllFilters();
    renderProducts(getVisibleProducts());
    observeProducts();
    routeFromUrl();
}

async function loadCatalog(options = {}) {
    const { forceRemote = false, quiet = false } = options;
    const cached = readCachedCatalog();

    if (!quiet && cached && !catalogLoaded) {
        applyLoadedCatalog(cached.items, `${cached.source}-cache`);
    } else if (!quiet && !catalogLoaded) {
        renderCatalogSkeletons(8);
    }

    const cacheFresh = cached && (Date.now() - cached.ts) < CATALOG_CACHE_TTL_MS;
    if (!forceRemote && cacheFresh && supabaseClient && cached.source === "supabase") {
        return;
    }

    let remoteItems = null;
    let remoteSource = "";
    try {
        if (supabaseClient) {
            const dbItems = await fetchCatalogFromSupabase();
            if (Array.isArray(dbItems) && dbItems.length > 0) {
                remoteItems = dbItems;
                remoteSource = "supabase";
            }
        }
    } catch (err) {
        console.warn("Supabase catalog unavailable, trying static catalog.json", err);
    }

    if (!remoteItems) {
        try {
            const jsonItems = await fetchCatalogFromStaticJson();
            if (Array.isArray(jsonItems) && jsonItems.length > 0) {
                remoteItems = jsonItems;
                remoteSource = "json";
            }
        } catch (err) {
            console.warn("Failed to load catalog.json", err);
        }
    }

    if (remoteItems && remoteItems.length > 0) {
        writeCachedCatalog(remoteItems, remoteSource);
        applyLoadedCatalog(remoteItems, remoteSource);
    } else if (!catalogLoaded && cached?.items?.length) {
        applyLoadedCatalog(cached.items, "offline-cache");
        showToast("Показана сохранённая копия каталога (офлайн)");
    } else if (!catalogLoaded) {
        renderCatalogError("Проверьте интернет-соединение");
    }
}

function observeProducts() {
    document.querySelectorAll(".product").forEach((card, index) => {
        card.classList.remove("is-visible");
        card.style.animationDelay = `${(index % 4) * 60}ms`;
        requestAnimationFrame(() => card.classList.add("is-visible"));
    });
}

// --- Reset Filters ---

function resetCatalogFilters() {
    activeCategory = "all";
    favoritesOnly = false;
    catalogCurrentPage = 1;
    document.getElementById("searchInput").value = "";
    document.getElementById("searchClear").hidden = true;
    document.getElementById("searchSuggestions").hidden = true;
    document.getElementById("priceMin").value = "";
    document.getElementById("priceMax").value = "";
    document.getElementById("brandFilter").value = "all";
    document.getElementById("makeFilter").value = "all";
    populateModelSelect("all", "modelFilter", "all", "Все модели");
    document.getElementById("modelFilter").value = "all";
    document.getElementById("yearFilter").value = "";
    document.getElementById("engineFilter").value = "all";
    document.getElementById("partCategoryFilter").value = "all";
    document.getElementById("originalityFilter").value = "all";
    document.getElementById("compatStatusFilter").value = "all";
    document.getElementById("vehicleFilter").value = "";
    document.getElementById("sortProducts").value = "default";
    document.getElementById("pickerMake").value = "";
    updatePickerModels();
    document.getElementById("activeVehicleBanner").hidden = true;
    document.getElementById("pickerReset").hidden = true;
    document.querySelectorAll(".filter").forEach(item => item.classList.toggle("active", item.dataset.category === "all"));
    renderProducts(getVisibleProducts());
    observeProducts();
}

// --- Event Listeners ---

document.getElementById("filters").addEventListener("click", event => {
    const button = event.target.closest(".filter");
    if (!button) return;
    favoritesOnly = false;
    catalogCurrentPage = 1;
    document.querySelectorAll(".filter").forEach(item => item.classList.remove("active"));
    button.classList.add("active");
    activeCategory = button.dataset.category;
    renderProducts(getVisibleProducts());
    observeProducts();
});

document.getElementById("searchForm").addEventListener("submit", event => {
    event.preventDefault();
    document.getElementById("searchSuggestions").hidden = true;
    catalogCurrentPage = 1;
    if (!document.getElementById("productPage").hidden) backToCatalog();
    renderProducts(getVisibleProducts());
    observeProducts();
    document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
});

const handleSearchInputDebounced = debounce(() => {
    catalogCurrentPage = 1;
    renderSearchSuggestions();
    renderProducts(getVisibleProducts());
    observeProducts();
}, 150);

document.getElementById("searchInput").addEventListener("input", handleSearchInputDebounced);

document.getElementById("searchInput").addEventListener("focus", () => {
    if (document.getElementById("searchInput").value.trim().length >= 2) {
        renderSearchSuggestions();
    }
});

document.getElementById("searchClear").addEventListener("click", () => {
    document.getElementById("searchInput").value = "";
    document.getElementById("searchSuggestions").hidden = true;
    document.getElementById("searchClear").hidden = true;
    catalogCurrentPage = 1;
    renderProducts(getVisibleProducts());
    observeProducts();
});

document.getElementById("searchSuggestions").addEventListener("click", event => {
    const prodBtn = event.target.closest("[data-suggest-product]");
    if (prodBtn) {
        document.getElementById("searchSuggestions").hidden = true;
        openProductPage(Number(prodBtn.dataset.suggestProduct));
        return;
    }
    const queryBtn = event.target.closest("[data-suggest-query]");
    if (queryBtn) {
        document.getElementById("searchInput").value = queryBtn.dataset.suggestQuery;
        document.getElementById("searchSuggestions").hidden = true;
        catalogCurrentPage = 1;
        if (!document.getElementById("productPage").hidden) backToCatalog();
        renderProducts(getVisibleProducts());
        observeProducts();
        document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    }
});

document.addEventListener("click", event => {
    if (!event.target.closest("#searchWrap")) {
        document.getElementById("searchSuggestions").hidden = true;
    }
});

// Quick examples in Vehicle Picker
document.getElementById("pickerQuickExamples").addEventListener("click", event => {
    const btn = event.target.closest("[data-quick-query]");
    if (!btn) return;
    document.getElementById("searchInput").value = btn.dataset.quickQuery;
    document.getElementById("searchClear").hidden = false;
    catalogCurrentPage = 1;
    renderProducts(getVisibleProducts());
    observeProducts();
    document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
});

// 4-step Vehicle Picker listeners
document.getElementById("pickerMake").addEventListener("change", updatePickerModels);
document.getElementById("pickerModel").addEventListener("change", updatePickerYears);
document.getElementById("pickerYear").addEventListener("change", updatePickerEngines);
document.getElementById("pickerApply").addEventListener("click", () => applyVehiclePicker(true));
document.getElementById("pickerReset").addEventListener("click", resetVehiclePicker);
document.getElementById("activeVehicleBanner").addEventListener("click", async event => {
    if (event.target.closest("#bannerResetVehicle")) {
        resetVehiclePicker();
        return;
    }
    if (event.target.closest("#bannerSaveVehicle")) {
        if (!accountUser || !supabaseClient) {
            showToast("Войдите в аккаунт, чтобы сохранить автомобиль");
            openAccountModal();
            return;
        }
        const make = document.getElementById("pickerMake").value.trim();
        const model = document.getElementById("pickerModel").value.trim() || "Все модели";
        const yearVal = document.getElementById("pickerYear").value.trim();
        const engine = document.getElementById("pickerEngine").value.trim();
        if (!make) return;
        try {
            const { data: vehicle, error } = await supabaseClient.from("saved_vehicles")
                .insert({
                    user_id: accountUser.id,
                    make,
                    model,
                    year: yearVal ? Number(yearVal) : null,
                    engine
                })
                .select("id,make,model,year,engine,created_at")
                .single();
            if (error) throw error;
            savedVehicles.unshift(vehicle);
            renderAccountDashboard();
            showToast("Автомобиль сохранён в гараж");
        } catch (err) {
            showToast(`Не удалось сохранить авто: ${err.message || ""}`.trim());
        }
    }
});

// Catalog Filters listeners
document.getElementById("makeFilter").addEventListener("change", event => {
    populateModelSelect(event.target.value, "modelFilter", "all", "Все модели");
    catalogCurrentPage = 1;
    renderProducts(getVisibleProducts());
    observeProducts();
});

["modelFilter", "engineFilter", "partCategoryFilter", "brandFilter", "originalityFilter", "compatStatusFilter", "sortProducts"].forEach(id => {
    document.getElementById(id).addEventListener("change", () => {
        catalogCurrentPage = 1;
        renderProducts(getVisibleProducts());
        observeProducts();
    });
});

const handleTextFilterDebounced = debounce(() => {
    catalogCurrentPage = 1;
    renderProducts(getVisibleProducts());
    observeProducts();
}, 180);

["yearFilter", "priceMin", "priceMax", "vehicleFilter"].forEach(id => {
    document.getElementById(id).addEventListener("input", handleTextFilterDebounced);
});

document.getElementById("activeFilterChips").addEventListener("click", event => {
    const chip = event.target.closest("[data-clear-filter]");
    if (!chip) return;
    const key = chip.dataset.clearFilter;
    if (key === "search") document.getElementById("searchInput").value = "";
    if (key === "favorites") favoritesOnly = false;
    if (key === "category") {
        activeCategory = "all";
        document.querySelectorAll(".filter").forEach(i => i.classList.toggle("active", i.dataset.category === "all"));
    }
    if (key === "make") {
        document.getElementById("makeFilter").value = "all";
        populateModelSelect("all", "modelFilter", "all", "Все модели");
    }
    if (key === "model") document.getElementById("modelFilter").value = "all";
    if (key === "year") document.getElementById("yearFilter").value = "";
    if (key === "engine") document.getElementById("engineFilter").value = "all";
    if (key === "partCategory") document.getElementById("partCategoryFilter").value = "all";
    if (key === "brand") document.getElementById("brandFilter").value = "all";
    if (key === "originality") document.getElementById("originalityFilter").value = "all";
    if (key === "compatStatus") document.getElementById("compatStatusFilter").value = "all";
    if (key === "price") {
        document.getElementById("priceMin").value = "";
        document.getElementById("priceMax").value = "";
    }
    if (key === "vehicleFilter") document.getElementById("vehicleFilter").value = "";
    catalogCurrentPage = 1;
    renderProducts(getVisibleProducts());
    observeProducts();
});

document.getElementById("resetCatalogFilters").addEventListener("click", resetCatalogFilters);

document.getElementById("pagination").addEventListener("click", event => {
    const button = event.target.closest("[data-catalog-page]");
    if (!button || button.disabled) return;
    const page = Number(button.dataset.catalogPage);
    if (!Number.isInteger(page) || page < 1) return;
    catalogCurrentPage = page;
    renderProducts(getVisibleProducts());
    observeProducts();
    document.getElementById("catalog").scrollIntoView({ behavior: "smooth", block: "start" });
});

function toggleFavoriteProduct(id) {
    const numId = Number(id);
    if (!Number.isSafeInteger(numId) || numId < 1) return;
    if (favorites.has(numId)) favorites.delete(numId);
    else favorites.add(numId);
    persistFavorites();
    document.getElementById("favoriteIcon").textContent = favorites.size ? "♥" : "♡";
    showToast(favorites.has(numId) ? "Добавлено в избранное" : "Удалено из избранного");
    renderAccountDashboard();
}

document.getElementById("products").addEventListener("click", event => {
    if (event.target.closest("#retryLoadCatalog")) {
        loadCatalog({ forceRemote: true });
        return;
    }
    if (event.target.closest("#emptyResetCatalog")) {
        resetCatalogFilters();
        return;
    }

    const detailsLink = event.target.closest("[data-details]");
    if (detailsLink) {
        event.preventDefault();
        openProductPage(Number(detailsLink.dataset.details));
        return;
    }

    const favoriteButton = event.target.closest("[data-favorite]");
    if (favoriteButton) {
        toggleFavoriteProduct(favoriteButton.dataset.favorite);
        renderProducts(getVisibleProducts());
        observeProducts();
        return;
    }

    const cartButton = event.target.closest(".product__cart");
    if (cartButton) {
        addToCart(Number(cartButton.dataset.id), 1, true);
        return;
    }

    const card = event.target.closest("[data-product-id]");
    if (card) openProductPage(Number(card.dataset.productId));
});

// Product Page Interactions
document.getElementById("productPageContent").addEventListener("click", event => {
    if (event.target.closest("[data-back-catalog]")) {
        event.preventDefault();
        backToCatalog();
        return;
    }

    const detailFav = event.target.closest("[data-detail-fav]");
    if (detailFav) {
        const id = Number(detailFav.dataset.detailFav);
        toggleFavoriteProduct(id);
        const isFav = favorites.has(id);
        detailFav.classList.toggle("active", isFav);
        detailFav.textContent = isFav ? "♥ В избранном" : "♡ В избранное";
        renderProducts(getVisibleProducts());
        return;
    }

    const toggleCompat = event.target.closest("#toggleAllCompatBtn");
    if (toggleCompat) {
        const extra = document.getElementById("extraCompatList");
        if (extra) {
            const isHidden = extra.hidden;
            extra.hidden = !isHidden;
            toggleCompat.textContent = isHidden
                ? "Свернуть список автомобилей"
                : `Показать все совместимые автомобили (${toggleCompat.dataset.totalCompat})`;
        }
        return;
    }

    const searchCodeBtn = event.target.closest("[data-search-code]");
    if (searchCodeBtn) {
        document.getElementById("searchInput").value = searchCodeBtn.dataset.searchCode;
        document.getElementById("searchClear").hidden = false;
        backToCatalog();
        catalogCurrentPage = 1;
        renderProducts(getVisibleProducts());
        observeProducts();
        document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
        return;
    }

    const copyBtn = event.target.closest("[data-copy-code]");
    if (copyBtn) {
        navigator.clipboard?.writeText(copyBtn.dataset.copyCode).catch(() => {});
        showToast(`Скопировано: ${copyBtn.dataset.copyCode}`);
        return;
    }

    const minus = event.target.closest("[data-quantity-minus]");
    if (minus) {
        const output = document.getElementById("productQuantity");
        output.textContent = Math.max(1, Number(output.textContent) - 1);
        return;
    }

    const plus = event.target.closest("[data-quantity-plus]");
    if (plus) {
        const output = document.getElementById("productQuantity");
        const control = plus.closest(".quantity-control");
        const maxQty = Number(control?.dataset.maxQty) || 99;
        output.textContent = Math.min(maxQty, Number(output.textContent) + 1);
        return;
    }

    const addButton = event.target.closest("[data-detail-add]");
    if (addButton) {
        const quantity = Number(document.getElementById("productQuantity").textContent) || 1;
        addToCart(Number(addButton.dataset.detailAdd), quantity, true);
        return;
    }

    const buyButton = event.target.closest("[data-detail-buy]");
    if (buyButton) {
        const quantity = Number(document.getElementById("productQuantity").textContent) || 1;
        if (addToCart(Number(buyButton.dataset.detailBuy), quantity, false)) {
            openCheckout();
        }
        return;
    }

    const thumb = event.target.closest("[data-main-image]");
    if (thumb) {
        document.querySelectorAll("[data-main-image]").forEach(item => item.classList.remove("active"));
        thumb.classList.add("active");
        document.getElementById("productMainImage").src = thumb.dataset.mainImage;
        return;
    }

    const zoom = event.target.closest("[data-zoom-image]");
    if (zoom) {
        const image = document.getElementById("productMainImage");
        document.getElementById("imageZoomed").src = image.src;
        document.getElementById("imageZoomed").alt = image.alt;
        document.getElementById("imageZoomOverlay").classList.add("open");
        document.body.classList.add("modal-open");
        return;
    }

    const similar = event.target.closest("[data-similar-id]");
    if (similar && !event.target.closest("[data-similar-buy]")) {
        openProductPage(Number(similar.dataset.similarId));
        return;
    }

    const similarBuy = event.target.closest("[data-similar-buy]");
    if (similarBuy) {
        addToCart(Number(similarBuy.dataset.similarBuy), 1, true);
    }
});

// Cart, Nav & Global Listeners
document.getElementById("closeProductModal").addEventListener("click", closeProductModal);
document.getElementById("productModalOverlay").addEventListener("click", closeProductModal);

document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    if (document.getElementById("imageZoomOverlay").classList.contains("open")) {
        document.getElementById("imageZoomOverlay").classList.remove("open");
        document.body.classList.remove("modal-open");
        return;
    }
    if (document.getElementById("orderSuccessModal")?.classList.contains("open")) {
        closeOrderSuccessModal();
        return;
    }
    if (document.getElementById("checkoutModal").classList.contains("open")) {
        closeCheckout();
        return;
    }
    if (document.getElementById("clearCartModal").classList.contains("open")) {
        closeClearCartConfirm();
        return;
    }
    if (document.getElementById("cartPanel").classList.contains("open")) {
        closeCart();
        return;
    }
    if (document.getElementById("productModal").classList.contains("open")) {
        closeProductModal();
        return;
    }
    if (document.getElementById("accountModal").classList.contains("open")) {
        closeAccountModal();
    }
});

document.getElementById("cartItems").addEventListener("click", event => {
    const decButton = event.target.closest("[data-cart-dec]");
    if (decButton) {
        updateCartItemQuantity(Number(decButton.dataset.cartDec), -1);
        return;
    }
    const incButton = event.target.closest("[data-cart-inc]");
    if (incButton) {
        updateCartItemQuantity(Number(incButton.dataset.cartInc), 1);
        return;
    }
    const removeButton = event.target.closest("[data-remove]");
    if (!removeButton) return;
    cart = cart.filter(item => item.id !== Number(removeButton.dataset.remove));
    clearCheckoutIdempotencyKey();
    renderCart();
});

document.getElementById("cartAlerts")?.addEventListener("click", event => {
    if (event.target.closest("#removeUnavailableCartBtn")) {
        cart = cart.filter(item => resolveCartEntry(item).available);
        clearCheckoutIdempotencyKey();
        renderCart();
        showToast("Недоступные позиции удалены из корзины");
    }
});

document.getElementById("cartButton").addEventListener("click", openCart);
document.getElementById("closeCart").addEventListener("click", closeCart);
document.getElementById("cartOverlay").addEventListener("click", closeCart);

document.getElementById("logoLink").addEventListener("click", event => {
    event.preventDefault();
    if (!document.getElementById("productPage").hidden) {
        backToCatalog();
        return;
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
});

document.getElementById("footerLogoLink").addEventListener("click", event => {
    event.preventDefault();
    if (!document.getElementById("productPage").hidden) backToCatalog();
    window.scrollTo({ top: 0, behavior: "smooth" });
});

document.getElementById("showAll").addEventListener("click", event => {
    event.preventDefault();
    resetCatalogFilters();
});

document.getElementById("favoriteButton").addEventListener("click", () => {
    if (!favorites.size) {
        showToast("В избранном пока пусто");
        return;
    }
    favoritesOnly = !favoritesOnly;
    catalogCurrentPage = 1;
    if (!document.getElementById("productPage").hidden) backToCatalog();
    renderProducts(getVisibleProducts());
    observeProducts();
    document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    showToast(favoritesOnly ? `Показано избранное: ${favorites.size}` : "Показаны все товары");
});

document.getElementById("checkoutButton").addEventListener("click", openCheckout);
document.getElementById("clearCartButton").addEventListener("click", () => {
    if (!cart.length) return;
    openClearCartConfirm();
});
document.getElementById("cancelClearCart").addEventListener("click", closeClearCartConfirm);
document.getElementById("confirmClearCart").addEventListener("click", () => {
    cart = [];
    clearCheckoutIdempotencyKey();
    renderCart();
    closeClearCartConfirm();
    showToast("Корзина очищена");
});
document.getElementById("clearCartOverlay").addEventListener("click", closeClearCartConfirm);
document.getElementById("closeCheckout").addEventListener("click", closeCheckout);
document.getElementById("checkoutOverlay").addEventListener("click", closeCheckout);
document.getElementById("checkoutDelivery")?.addEventListener("change", updateCheckoutDeliveryUI);

document.getElementById("checkoutForm").addEventListener("submit", event => {
    event.preventDefault();
    submitOrderRequest(event.currentTarget);
});

document.getElementById("closeOrderSuccess")?.addEventListener("click", closeOrderSuccessModal);
document.getElementById("orderSuccessOverlay")?.addEventListener("click", closeOrderSuccessModal);
document.getElementById("orderSuccessContinue")?.addEventListener("click", closeOrderSuccessModal);
document.getElementById("orderSuccessGoOrders")?.addEventListener("click", () => {
    closeOrderSuccessModal();
    openAccountModal("orders");
});

const headerEl = document.querySelector(".header");
const scrollProgress = document.getElementById("scrollProgress");
const backToTop = document.getElementById("backToTop");

window.addEventListener("scroll", () => {
    const scrollTop = window.scrollY;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    headerEl.classList.toggle("scrolled", scrollTop > 36);
    backToTop.classList.toggle("visible", scrollTop > 600);
    scrollProgress.style.width = `${maxScroll > 0 ? (scrollTop / maxScroll) * 100 : 0}%`;
    syncStickyHeaderHeight();
}, { passive: true });

window.addEventListener("resize", syncStickyHeaderHeight, { passive: true });
syncStickyHeaderHeight();

backToTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

const revealTargets = document.querySelectorAll(
    ".vehicle-picker, .catalog-filters-panel, .section-heading, .advantages article, .service-grid article"
);

revealTargets.forEach(element => element.classList.add("reveal-ready"));

if ("IntersectionObserver" in window) {
    const revealObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add("reveal-visible");
            revealObserver.unobserve(entry.target);
        });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px" });

    revealTargets.forEach(element => revealObserver.observe(element));
} else {
    revealTargets.forEach(element => element.classList.add("reveal-visible"));
}

document.getElementById("closeImageZoom").addEventListener("click", () => {
    document.getElementById("imageZoomOverlay").classList.remove("open");
    document.body.classList.remove("modal-open");
});

document.getElementById("imageZoomOverlay").addEventListener("click", event => {
    if (event.target.id === "imageZoomOverlay") {
        document.getElementById("imageZoomOverlay").classList.remove("open");
        document.body.classList.remove("modal-open");
    }
});

function routeFromUrl() {
    const slug = new URL(window.location.href).searchParams.get("product");
    if (!slug) {
        renderCatalogPage();
        return;
    }
    const product = getProductBySlug(slug);
    renderProductPage(product);
}

window.addEventListener("popstate", routeFromUrl);

document.getElementById("favoriteIcon").textContent = favorites.size ? "♥" : "♡";
renderCart(true);
(async function initApp() {
    initSupabaseClient();
    await Promise.allSettled([
        loadCatalog(),
        initializeAccount()
    ]);
})();

// --- Supabase Account, Saved Data & Order Requests ---

function showAccountMessage(message, type = "") {
    const element = document.getElementById("accountMessage");
    if (!element) return;
    element.textContent = message;
    element.className = `account-message is-visible${type ? ` is-${type}` : ""}`;
}

function clearAccountMessage() {
    const element = document.getElementById("accountMessage");
    if (!element) return;
    element.textContent = "";
    element.className = "account-message";
}

function queueAccountWrite(write, failureMessage) {
    accountWriteQueue = accountWriteQueue
        .then(write)
        .catch(error => {
            console.error(failureMessage, error);
            const msg = `${failureMessage}. ${error.message || ""}`.trim();
            showAccountMessage(msg, "error");
            if (!document.getElementById("accountModal")?.classList.contains("open")) {
                showToast(failureMessage);
            }
        });
}

function setAdminLinksVisibility(visible) {
    const navAdmin = document.getElementById("navAdminLink");
    const modalAdmin = document.getElementById("accountAdminLink");
    if (navAdmin) navAdmin.hidden = !visible;
    if (modalAdmin) modalAdmin.hidden = !visible;
}

function getEffectiveDisplayName() {
    if (!accountUser) return "";
    return (
        accountProfile.display_name ||
        accountUser.user_metadata?.full_name ||
        accountUser.user_metadata?.name ||
        accountUser.email ||
        ""
    );
}

function getEffectiveAvatarUrl() {
    if (!accountUser) return "";
    const url =
        accountProfile.avatar_url ||
        accountUser.user_metadata?.avatar_url ||
        accountUser.user_metadata?.picture ||
        "";
    return url.startsWith("https://") ? url : "";
}

function applyHeaderAndUserbarIdentity() {
    const label = document.getElementById("accountButtonLabel");
    const avatar = document.getElementById("accountButtonAvatar");
    const icon = document.getElementById("accountButtonIcon");
    const barAvatar = document.getElementById("profileAvatarBar");
    const barName = document.getElementById("accountUserbarName");
    const barEmail = document.getElementById("accountUserbarEmail");
    const displayName = getEffectiveDisplayName();
    const avatarUrl = getEffectiveAvatarUrl();

    if (accountUser && avatarUrl) {
        avatar.src = avatarUrl;
        avatar.hidden = false;
        avatar.onerror = () => {
            avatar.hidden = true;
            avatar.removeAttribute("src");
            icon.hidden = false;
        };
        icon.hidden = true;
    } else {
        avatar.removeAttribute("src");
        avatar.hidden = true;
        icon.hidden = false;
    }
    label.textContent = accountUser ? (displayName || "Кабинет") : "Войти";

    if (barName) barName.textContent = displayName || "Личный кабинет";
    if (barEmail) barEmail.textContent = accountUser?.email || "";
    if (barAvatar) {
        if (accountUser && avatarUrl) {
            barAvatar.src = avatarUrl;
            barAvatar.hidden = false;
            barAvatar.onerror = () => {
                barAvatar.hidden = true;
                barAvatar.removeAttribute("src");
            };
        } else {
            barAvatar.removeAttribute("src");
            barAvatar.hidden = true;
        }
    }
}

function updateAccountButton() {
    applyHeaderAndUserbarIdentity();
}

function switchDashboardTab(tabName = "profile") {
    activeDashboardTab = tabName;
    document.querySelectorAll("[data-dash-tab]").forEach(btn => {
        const active = btn.dataset.dashTab === tabName;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll("[data-dash-panel]").forEach(panel => {
        panel.hidden = panel.dataset.dashPanel !== tabName;
    });
}

function setAccountView() {
    const showDashboard = Boolean(accountUser && !accountRecoveryActive);
    document.getElementById("accountAuthView").hidden = showDashboard;
    document.getElementById("accountDashboard").hidden = !showDashboard;
    setAdminLinksVisibility(showDashboard && isAdminUser);
    document.getElementById("accountTitle").textContent = showDashboard
        ? "Личный кабинет"
        : accountMode === "reset"
            ? "Восстановление пароля"
            : accountMode === "recovery"
                ? "Новый пароль"
                : accountMode === "signup"
                    ? "Создание аккаунта"
                    : "Вход в аккаунт";
}

function openAccountModal(tabName = null) {
    if (tabName && accountUser) {
        switchDashboardTab(tabName);
    }
    document.getElementById("accountOverlay").classList.add("open");
    document.getElementById("accountModal").classList.add("open");
    document.body.classList.add("modal-open");
    setAccountView();
}

function closeAccountModal() {
    document.getElementById("accountOverlay").classList.remove("open");
    document.getElementById("accountModal").classList.remove("open");
    document.body.classList.remove("modal-open");
}

function setAccountMode(mode) {
    accountMode = mode;
    const isSignup = mode === "signup";
    const isRecovery = mode === "recovery";
    document.getElementById("accountNameField").hidden = !isSignup;
    document.getElementById("accountName").required = isSignup;
    document.getElementById("accountPasswordField").hidden = mode === "reset";
    document.getElementById("accountPassword").required = mode !== "reset";
    document.getElementById("accountPassword").autocomplete = isSignup || isRecovery ? "new-password" : "current-password";
    document.getElementById("forgotPassword").hidden = mode !== "login";
    document.getElementById("accountBackToLogin").hidden = mode !== "reset";
    document.getElementById("accountLoginTab").classList.toggle("active", mode === "login");
    document.getElementById("accountSignupTab").classList.toggle("active", isSignup);
    document.getElementById("accountLoginTab").setAttribute("aria-selected", String(mode === "login"));
    document.getElementById("accountSignupTab").setAttribute("aria-selected", String(isSignup));
    document.querySelector(".account-tabs").hidden = isRecovery || mode === "reset";
    document.getElementById("googleSignIn").hidden = isRecovery || mode === "reset";
    document.querySelector(".account-divider").hidden = isRecovery || mode === "reset";
    document.getElementById("accountSubmit").textContent = isSignup
        ? "Зарегистрироваться"
        : isRecovery
            ? "Сохранить новый пароль"
            : mode === "reset"
                ? "Отправить ссылку"
                : "Войти";
    document.getElementById("accountPassword").value = "";
    setAccountView();
    clearAccountMessage();
}

function getAccountRedirectUrl() {
    const config = window.FUELPARTS_SUPABASE_CONFIG || {};
    const currentUrl = new URL(window.location.href);
    const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(currentUrl.hostname);
    const configuredUrl = String(config.siteUrl || "").trim().replace(/\/+$/, "");

    if (isLoopback && configuredUrl) {
        return `${configuredUrl}${currentUrl.pathname === "/" ? "/" : currentUrl.pathname}`;
    }
    return `${currentUrl.origin}${currentUrl.pathname}`;
}

function getAuthErrorMessage(error) {
    if (!error) return "Не удалось выполнить запрос. Попробуйте ещё раз.";
    if (error.code === "invalid_credentials") return "Неверный email или пароль.";
    if (error.code === "email_not_confirmed") return "Сначала подтвердите email по ссылке из письма.";
    if (error.code === "user_already_exists") return "Аккаунт с таким email уже существует.";
    if (error.code === "weak_password") return "Пароль слишком простой. Используйте не менее 8 символов.";
    if (error.code === "access_denied") return "Вход через Google был отменён или отклонён.";
    if (error.code === "provider_disabled") return "Google авторизация не включена в настройках Supabase.";
    if (error.code === "bad_oauth_state") return "Не удалось подтвердить OAuth-сессию. Повторите вход через Google.";
    return error.message || "Не удалось выполнить запрос. Попробуйте ещё раз.";
}

function initSupabaseClient() {
    if (supabaseClient) return supabaseClient;
    const config = window.FUELPARTS_SUPABASE_CONFIG || {};
    if (!window.supabase || !config.url || !config.anonKey) {
        return null;
    }
    supabaseClient = window.supabase.createClient(config.url, config.anonKey, {
        auth: {
            flowType: "pkce",
            autoRefreshToken: true,
            persistSession: true,
            detectSessionInUrl: true
        }
    });
    return supabaseClient;
}

function inspectAndCleanOAuthUrl() {
    try {
        const url = new URL(window.location.href);
        const oauthError = url.searchParams.get("error");
        const oauthErrorDesc = url.searchParams.get("error_description");
        const hasAuthParams = url.searchParams.has("code") || url.searchParams.has("error") || url.searchParams.has("error_description");
        if (oauthError || oauthErrorDesc) {
            openAccountModal();
            showAccountMessage(getAuthErrorMessage({ code: oauthError, message: oauthErrorDesc }), "error");
        }
        if (hasAuthParams) {
            ["code", "state", "error", "error_code", "error_description"].forEach(k => url.searchParams.delete(k));
            window.history.replaceState(window.history.state || {}, "", url.toString());
        }
    } catch (_) {}
}

async function checkAdminStatusOnServer() {
    if (!supabaseClient || !accountUser) {
        isAdminUser = false;
        setAdminLinksVisibility(false);
        return false;
    }
    try {
        const { data, error } = await supabaseClient.rpc("get_my_admin_status");
        if (error) {
            isAdminUser = false;
        } else {
            isAdminUser = Boolean(data?.is_admin);
        }
    } catch (_) {
        isAdminUser = false;
    }
    setAdminLinksVisibility(Boolean(accountUser && isAdminUser));
    return isAdminUser;
}

async function initializeAccount() {
    const client = initSupabaseClient();
    if (!client) {
        showAccountMessage("Авторизация пока не настроена. Добавьте Project URL и публичный anon key в supabase-config.js, затем примените SQL-миграцию.", "error");
        return;
    }

    let initialHandled = false;

    client.auth.onAuthStateChange((event, session) => {
        const previousUserId = accountUser?.id;
        accountUser = session?.user || null;
        accountRecoveryActive = event === "PASSWORD_RECOVERY";
        updateAccountButton();
        setAccountView();

        if (event === "SIGNED_IN" && accountUser && !accountRecoveryActive && initialHandled) {
            showAccountMessage("Вход выполнен.", "success");
        }

        if (accountUser && !accountRecoveryActive) {
            const userId = accountUser.id;
            if (initialHandled && accountHydrationUserId !== userId) {
                window.setTimeout(() => {
                    if (accountUser?.id === userId && accountHydrationUserId !== userId) {
                        loadAccountData(accountUser);
                    }
                }, 0);
            }
        } else if (!accountUser && previousUserId) {
            clearAccountLocalData();
        }

        if (event === "PASSWORD_RECOVERY") {
            setAccountMode("recovery");
            openAccountModal();
            showAccountMessage("Введите новый пароль для аккаунта.");
        }
    });

    const { data, error } = await client.auth.getSession();
    inspectAndCleanOAuthUrl();
    initialHandled = true;
    if (error) {
        showAccountMessage(getAuthErrorMessage(error), "error");
        return;
    }
    accountUser = data.session?.user || null;
    updateAccountButton();
    setAccountView();
    if (accountUser) {
        await loadAccountData(accountUser);
    }
}

function clearAccountLocalData() {
    accountHydrationVersion++;
    accountHydrating = false;
    accountLoadPendingUser = null;
    isAdminUser = false;
    accountProfile = { display_name: "", avatar_url: "", phone: "", default_address: "" };
    setAdminLinksVisibility(false);
    localStorage.removeItem("fuelpartsAccountOwner");
    localStorage.removeItem("fuelpartsCart");
    localStorage.removeItem("fuelpartsFavorites");
    try { sessionStorage.removeItem("fuelpartsPendingCheckout"); } catch (_) {}
    accountHydrationUserId = null;
    cart = [];
    favorites = new Set();
    savedVehicles = [];
    accountOrders = [];
    clearCheckoutIdempotencyKey();
    renderCart(true);
    document.getElementById("favoriteIcon").textContent = "♡";
    updateAccountButton();
    renderAccountDashboard();
}

function mergeCartItems(remoteItems, guestItems) {
    const merged = new Map();
    [...remoteItems, ...guestItems].forEach(item => {
        const id = Number(item.id);
        const quantity = Number(item.quantity);
        if (!Number.isSafeInteger(id) || id < 1 || !Number.isInteger(quantity) || quantity < 1) return;
        const existing = merged.get(id);
        if (existing) {
            existing.quantity = Math.min(99, existing.quantity + quantity);
        } else {
            const product = products.find(candidate => candidate.id === id);
            merged.set(id, {
                id,
                quantity: Math.min(99, quantity),
                cachedPrice: product?.price != null ? product.price : (item.price != null ? Number(item.price) : null),
                name: product?.name || String(item.name || ""),
                article: product?.article || String(item.article || ""),
                image: product?.image || sanitizeMediaUrl(item.image || "")
            });
        }
    });
    return [...merged.values()];
}

async function fetchProfileSafely(userId) {
    const full = await supabaseClient
        .from("profiles")
        .select("display_name,avatar_url,phone,default_address")
        .eq("id", userId)
        .maybeSingle();
    if (!full.error) return full;
    // Graceful fallback if phone/default_address migration isn't applied yet
    return await supabaseClient
        .from("profiles")
        .select("display_name,avatar_url")
        .eq("id", userId)
        .maybeSingle();
}

async function fetchOrdersSafely(userId) {
    const full = await supabaseClient
        .from("orders")
        .select("id,customer_name,phone,address,delivery,payment,payment_status,comment,items,total,status,created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
    if (!full.error) return full;
    return await supabaseClient
        .from("orders")
        .select("id,customer_name,phone,address,delivery,payment,comment,items,total,status,created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
}

let accountHydrationUserId = null;
let accountHydrationVersion = 0;

async function loadAccountData(user, options = {}) {
    const { silent = false } = options;
    if (!supabaseClient || !user) return;
    if (accountHydrating) {
        if (accountUser?.id !== user.id) accountLoadPendingUser = user;
        return;
    }
    accountHydrating = true;
    const loadVersion = ++accountHydrationVersion;
    const previousOwner = localStorage.getItem("fuelpartsAccountOwner");
    const guestCart = previousOwner ? [] : cart;
    const guestFavorites = previousOwner ? [] : [...favorites];
    try {
        const [results] = await Promise.all([
            Promise.all([
                fetchProfileSafely(user.id),
                supabaseClient.from("saved_carts").select("items").eq("user_id", user.id).maybeSingle(),
                supabaseClient.from("favorites").select("product_id").eq("user_id", user.id),
                supabaseClient.from("saved_vehicles").select("id,make,model,year,engine,created_at").eq("user_id", user.id).order("created_at", { ascending: false }),
                fetchOrdersSafely(user.id)
            ]),
            checkAdminStatusOnServer()
        ]);
        if (loadVersion !== accountHydrationVersion || accountUser?.id !== user.id) return;
        const failed = results.find(result => result.error);
        if (failed) throw failed.error;

        const [profileResult, cartResult, favoritesResult, vehiclesResult, ordersResult] = results;
        const savedCart = Array.isArray(cartResult.data?.items) ? cartResult.data.items : [];
        const remoteFavorites = favoritesResult.data.map(item => Number(item.product_id)).filter(Number.isSafeInteger);
        const sameAccount = previousOwner === user.id;
        cart = mergeCartItems(savedCart, sameAccount ? [] : guestCart);
        favorites = new Set(sameAccount ? remoteFavorites : [...remoteFavorites, ...guestFavorites]);
        savedVehicles = vehiclesResult.data || [];
        accountOrders = ordersResult.data || [];
        lastAccountSyncAt = Date.now();
        localStorage.setItem("fuelpartsAccountOwner", user.id);
        try {
            localStorage.setItem("fuelpartsCart", JSON.stringify(getSlimCartPayload()));
            localStorage.setItem("fuelpartsFavorites", JSON.stringify([...favorites]));
        } catch (_) {}

        const profile = profileResult.data || {};
        accountProfile = {
            display_name: profile.display_name || user.user_metadata?.full_name || user.user_metadata?.name || "",
            avatar_url: profile.avatar_url || user.user_metadata?.avatar_url || user.user_metadata?.picture || "",
            phone: profile.phone || "",
            default_address: profile.default_address || ""
        };
        document.getElementById("profileEmail").value = user.email || "";
        document.getElementById("profileName").value = accountProfile.display_name;
        const profilePhoneEl = document.getElementById("profilePhone");
        if (profilePhoneEl) profilePhoneEl.value = accountProfile.phone;
        const profileAddrEl = document.getElementById("profileAddress");
        if (profileAddrEl) profileAddrEl.value = accountProfile.default_address;
        document.getElementById("profileAvatar").value = accountProfile.avatar_url;
        updateProfileAvatar(accountProfile.avatar_url);
        applyHeaderAndUserbarIdentity();

        document.getElementById("favoriteIcon").textContent = favorites.size ? "♥" : "♡";
        renderCart(true);
        if (!silent && catalogLoaded) {
            renderProducts(getVisibleProducts());
        }
        renderAccountDashboard();
        accountHydrationUserId = user.id;
        accountHydrating = false;
        if (!sameAccount && (guestCart.length || guestFavorites.length)) {
            persistCart();
            persistFavorites();
        }

        // Seamless checkout resume after login / Google OAuth
        let wantsCheckout = false;
        try { wantsCheckout = sessionStorage.getItem("fuelpartsPendingCheckout") === "1"; } catch (_) {}
        if (wantsCheckout && cart.length > 0 && !accountRecoveryActive) {
            try { sessionStorage.removeItem("fuelpartsPendingCheckout"); } catch (_) {}
            closeAccountModal();
            openCheckout();
        }
    } catch (error) {
        if (loadVersion === accountHydrationVersion && accountUser?.id === user.id) {
            accountHydrationUserId = null;
            console.error("Не удалось загрузить данные аккаунта", error);
            if (!silent) {
                showAccountMessage(`Не удалось загрузить данные аккаунта. Проверьте применение миграции Supabase. ${error.message || ""}`.trim(), "error");
            }
        }
    } finally {
        if (loadVersion === accountHydrationVersion) {
            accountHydrating = false;
            const pendingUser = accountLoadPendingUser;
            accountLoadPendingUser = null;
            if (pendingUser && accountUser?.id === pendingUser.id) {
                window.setTimeout(() => loadAccountData(pendingUser), 0);
            }
        }
    }
}

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !supabaseClient || !accountUser || accountHydrating) return;
    const now = Date.now();
    if (now - lastAccountSyncAt > 25000) {
        loadAccountData(accountUser, { silent: true });
    }
    if (now - lastCatalogRefreshAt > CATALOG_CACHE_TTL_MS) {
        loadCatalog({ forceRemote: true, quiet: true });
    }
});

function renderAccountDashboard() {
    const vehicles = document.getElementById("savedVehiclesList");
    if (!vehicles) return;
    vehicles.innerHTML = savedVehicles.length ? savedVehicles.map(vehicle => `
        <div class="account-list-item">
            <div class="account-list-item__info">
                <strong>${escapeHtml([vehicle.make, vehicle.model].filter(Boolean).join(" "))}</strong>
                <small>${escapeHtml([vehicle.year, vehicle.engine].filter(Boolean).join(" · ") || "Автомобиль")}</small>
            </div>
            <button type="button" data-use-vehicle="${escapeHtml(vehicle.id)}">Подобрать</button>
            <button type="button" data-delete-vehicle="${escapeHtml(vehicle.id)}" aria-label="Удалить автомобиль">Удалить</button>
        </div>
    `).join("") : `<p class="account-empty">Сохранённых автомобилей пока нет.</p>`;

    const favoritesList = document.getElementById("accountFavoritesList");
    favoritesList.innerHTML = favorites.size ? [...favorites].map(id => {
        const product = products.find(item => item.id === Number(id));
        if (!product) {
            return `<div class="account-list-item"><div class="account-list-item__info"><strong>Товар ${escapeHtml(id)}</strong><small>Товара сейчас нет в каталоге</small></div><button type="button" data-remove-account-favorite="${escapeHtml(id)}">Убрать</button></div>`;
        }
        const canOrder = product.stock > 0 && product.price != null && product.price > 0;
        return `<div class="account-list-item">
            <img class="account-list-item__image" src="${escapeHtml(sanitizeMediaUrl(product.image) || PRODUCT_FALLBACK_SVG)}" alt="" onerror="window.fuelpartsImgError(this)">
            <div class="account-list-item__info"><strong>${escapeHtml(product.name)}</strong><small>${product.price != null ? formatPrice(product.price) : "Цена уточняется"}</small></div>
            <button type="button" data-cart-favorite="${product.id}" ${canOrder ? "" : "disabled"}>В корзину</button>
            <button type="button" data-open-favorite="${product.id}">Открыть</button>
            <button type="button" data-remove-account-favorite="${product.id}" aria-label="Убрать из избранного">Убрать</button>
        </div>`;
    }).join("") : `<p class="account-empty">Избранные товары появятся здесь.</p>`;

    const statusLabels = {
        new: "Новый (заявка получена)",
        processing: "В обработке",
        confirmed: "Подтверждён",
        shipped: "Отправлен",
        completed: "Завершён",
        cancelled: "Отменён"
    };
    const paymentStatusLabels = {
        awaiting_confirmation: "Ожидает подтверждения",
        unpaid: "Не оплачен",
        pending_payment: "Ожидает оплаты",
        paid: "Оплачен",
        refunded: "Возврат"
    };
    const ordersList = document.getElementById("accountOrdersList");
    ordersList.innerHTML = accountOrders.length ? accountOrders.map(order => {
        const items = Array.isArray(order.items) ? order.items : [];
        const summary = items.map(item => `${item.name} × ${item.quantity}`).join(", ");
        const date = new Date(order.created_at).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
        const shortId = String(order.id || "").slice(0, 8).toUpperCase();
        const payText = order.payment_status ? (paymentStatusLabels[order.payment_status] || order.payment_status) : "Ожидает подтверждения";
        return `<div class="account-list-item account-order account-order--detailed">
            <div class="account-list-item__info">
                <div class="account-order__head">
                    <strong>Заказ №${escapeHtml(shortId)} от ${escapeHtml(date)}</strong>
                    <span class="account-list-item__status status--${escapeHtml(order.status || "new")}">${escapeHtml(statusLabels[order.status] || "Статус уточняется")}</span>
                </div>
                <div class="account-order__meta">
                    <span>Сумма: <b>${formatPrice(order.total)}</b></span>
                    ${order.delivery ? `<span>Доставка: ${escapeHtml(order.delivery)}</span>` : ""}
                    ${order.payment ? `<span>Оплата: ${escapeHtml(order.payment)} (${escapeHtml(payText)})</span>` : ""}
                </div>
                <small>${escapeHtml(summary)}</small>
            </div>
            <button type="button" data-repeat-order="${escapeHtml(order.id)}">Повторить заказ</button>
        </div>`;
    }).join("") : `<p class="account-empty">Заказов пока нет. Здесь появятся только реально оформленные заказы.</p>`;
}

function updateProfileAvatar(url) {
    const preview = document.getElementById("profileAvatarPreview");
    if (!url || !url.startsWith("https://")) {
        preview.removeAttribute("src");
        preview.hidden = true;
        return;
    }
    preview.src = url;
    preview.hidden = false;
    preview.onerror = () => {
        preview.removeAttribute("src");
        preview.hidden = true;
    };
}

async function submitOrderRequest(form) {
    if (checkoutSubmitting) return;
    if (!accountUser || !supabaseClient) {
        try { sessionStorage.setItem("fuelpartsPendingCheckout", "1"); } catch (_) {}
        showAccountMessage("Войдите в аккаунт, чтобы оформить заказ.", "error");
        closeCheckout();
        openAccountModal();
        return;
    }
    if (!cart.length) {
        showCheckoutError("Корзина пуста. Добавьте товары перед оформлением.");
        return;
    }

    const resolvedItems = cart.map(resolveCartEntry);
    const issue = resolvedItems.find(item => !item.available);
    if (issue) {
        showCheckoutError(`Проверьте корзину: ${issue.name} — ${issue.issueReason}`);
        return;
    }

    const formData = new FormData(form);
    const customerName = String(formData.get("name") || "").trim();
    const phone = String(formData.get("phone") || "").trim();
    const delivery = String(formData.get("delivery") || "").trim();
    let address = String(formData.get("address") || "").trim();
    const payment = String(formData.get("payment") || "").trim();
    const comment = String(formData.get("comment") || "").trim();

    if (customerName.length < 2 || customerName.length > 80) {
        showCheckoutError("Укажите корректное имя (минимум 2 символа).");
        document.getElementById("checkoutName")?.focus();
        return;
    }
    if (!isValidPhone(phone)) {
        showCheckoutError("Укажите корректный номер телефона (минимум 10 цифр, например +7 700 123 45 67).");
        document.getElementById("checkoutPhone")?.focus();
        return;
    }
    if (delivery !== "Самовывоз" && address.length < 4) {
        showCheckoutError("Укажите адрес доставки (город, улица, дом).");
        document.getElementById("checkoutAddress")?.focus();
        return;
    }
    if (delivery === "Самовывоз" && !address) {
        address = "Самовывоз — г. Алматы";
    }

    showCheckoutError("");
    const button = document.getElementById("checkoutSubmitBtn") || form.querySelector('button[type="submit"]');
    checkoutSubmitting = true;
    if (button) button.disabled = true;

    try {
        await accountWriteQueue;
        const idempotencyKey = getCheckoutIdempotencyKey();
        const rpcItems = resolvedItems.map(item => ({
            product_id: Number(item.id),
            quantity: Number(item.quantity)
        }));
        const expectedTotal = Math.round(resolvedItems.reduce((sum, item) => sum + (Number(item.price) || 0) * item.quantity, 0) * 100) / 100;

        const { data, error } = await supabaseClient.rpc("create_order_request", {
            p_customer_name: customerName,
            p_phone: phone,
            p_address: address,
            p_delivery: delivery,
            p_payment: payment,
            p_comment: comment,
            p_items: rpcItems,
            p_expected_total: expectedTotal,
            p_idempotency_key: idempotencyKey
        });
        if (error) throw error;

        const orderResult = typeof data === "object" && data !== null
            ? data
            : { order_id: data, total: expectedTotal, status: "new", payment_status: "awaiting_confirmation", items: resolvedItems };

        cart = [];
        clearCheckoutIdempotencyKey();
        try { localStorage.setItem("fuelpartsCart", "[]"); } catch (_) {}
        renderCart(true);
        form.reset();
        closeCheckout();
        await Promise.allSettled([
            loadAccountData(accountUser, { silent: true }),
            loadCatalog({ forceRemote: true, quiet: true })
        ]);
        openOrderSuccessModal(orderResult);
    } catch (error) {
        console.error("Не удалось оформить заказ", error);
        const message = String(error?.message || "");
        if (/изменилась|отсутствует|не найден|недостаточно|снят/i.test(message)) {
            await loadCatalog({ forceRemote: true, quiet: true });
            renderCart(true);
            const updatedTotal = cart.map(resolveCartEntry).reduce((s, i) => s + (i.price || 0) * i.quantity, 0);
            document.getElementById("checkoutTotal").textContent = formatPrice(updatedTotal);
        }
        showCheckoutError(message || "Не удалось оформить заказ. Проверьте соединение и повторите попытку.");
        showToast("Ошибка оформления заказа");
    } finally {
        checkoutSubmitting = false;
        if (button) button.disabled = false;
    }
}

document.getElementById("accountButton").addEventListener("click", () => openAccountModal());
document.getElementById("closeAccount").addEventListener("click", closeAccountModal);
document.getElementById("accountOverlay").addEventListener("click", closeAccountModal);
document.getElementById("accountLoginTab").addEventListener("click", () => setAccountMode("login"));
document.getElementById("accountSignupTab").addEventListener("click", () => setAccountMode("signup"));

document.querySelectorAll("[data-dash-tab]").forEach(btn => {
    btn.addEventListener("click", () => switchDashboardTab(btn.dataset.dashTab));
});

document.getElementById("toggleAccountPassword").addEventListener("click", event => {
    const password = document.getElementById("accountPassword");
    const showing = password.type === "text";
    password.type = showing ? "password" : "text";
    event.currentTarget.textContent = showing ? "Показать" : "Скрыть";
    event.currentTarget.setAttribute("aria-label", showing ? "Показать пароль" : "Скрыть пароль");
});

document.getElementById("forgotPassword").addEventListener("click", () => {
    setAccountMode("reset");
    showAccountMessage("Укажите email — мы отправим ссылку для восстановления пароля.");
});

document.getElementById("accountBackToLogin").addEventListener("click", () => {
    setAccountMode("login");
    document.getElementById("accountPassword").focus();
});

document.getElementById("accountForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!supabaseClient) {
        showAccountMessage("Supabase не настроен. Заполните supabase-config.js и примените SQL-миграцию.", "error");
        return;
    }
    const button = document.getElementById("accountSubmit");
    button.disabled = true;
    clearAccountMessage();
    const email = document.getElementById("accountEmail").value.trim();
    const password = document.getElementById("accountPassword").value;
    try {
        if (accountMode === "signup") {
            const displayName = document.getElementById("accountName").value.trim();
            const { data, error } = await supabaseClient.auth.signUp({
                email,
                password,
                options: { data: { full_name: displayName }, emailRedirectTo: getAccountRedirectUrl() }
            });
            if (error) throw error;
            if (data.session) {
                showAccountMessage("Аккаунт создан.", "success");
            } else {
                showAccountMessage("Проверьте почту и подтвердите email, чтобы завершить регистрацию.", "success");
            }
        } else if (accountMode === "reset") {
            const { error } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: getAccountRedirectUrl() });
            if (error) throw error;
            showAccountMessage("Если аккаунт с таким email существует, на него отправлена ссылка для восстановления пароля.", "success");
        } else if (accountMode === "recovery") {
            const { error } = await supabaseClient.auth.updateUser({ password });
            if (error) throw error;
            accountRecoveryActive = false;
            setAccountMode("login");
            setAccountView();
            if (accountUser) loadAccountData(accountUser);
            showAccountMessage("Пароль обновлён. Теперь вы можете войти с новым паролем.", "success");
        } else {
            const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
            if (error) throw error;
            showAccountMessage("Вход выполнен.", "success");
        }
    } catch (error) {
        showAccountMessage(getAuthErrorMessage(error), "error");
    } finally {
        button.disabled = false;
    }
});

document.getElementById("googleSignIn").addEventListener("click", async event => {
    if (!supabaseClient) {
        showAccountMessage("Supabase не настроен. Заполните supabase-config.js и включите Google в Supabase Auth.", "error");
        return;
    }
    const button = event.currentTarget;
    button.disabled = true;
    try {
        const { error } = await supabaseClient.auth.signInWithOAuth({
            provider: "google",
            options: { redirectTo: getAccountRedirectUrl() }
        });
        if (error) throw error;
    } catch (error) {
        showAccountMessage(getAuthErrorMessage(error), "error");
    } finally {
        button.disabled = false;
    }
});

document.getElementById("profileForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!accountUser || !supabaseClient) return;
    const name = document.getElementById("profileName").value.trim();
    const phone = (document.getElementById("profilePhone")?.value || "").trim();
    const defaultAddress = (document.getElementById("profileAddress")?.value || "").trim();
    const avatar = document.getElementById("profileAvatar").value.trim() || null;
    if (avatar && !avatar.startsWith("https://")) {
        showAccountMessage("Ссылка на фотографию должна начинаться с https://.", "error");
        return;
    }
    if (phone && !isValidPhone(phone)) {
        showAccountMessage("Введите корректный телефон (не менее 10 цифр) или оставьте поле пустым.", "error");
        return;
    }
    try {
        let { error } = await supabaseClient.from("profiles")
            .upsert(
                { id: accountUser.id, display_name: name, avatar_url: avatar, phone, default_address: defaultAddress },
                { onConflict: "id" }
            );
        if (error && /phone|default_address/i.test(error.message || "")) {
            ({ error } = await supabaseClient.from("profiles")
                .upsert({ id: accountUser.id, display_name: name, avatar_url: avatar }, { onConflict: "id" }));
        }
        if (error) throw error;
        accountProfile = { display_name: name, avatar_url: avatar || "", phone, default_address: defaultAddress };
        updateProfileAvatar(avatar || "");
        applyHeaderAndUserbarIdentity();
        showAccountMessage("Профиль сохранён.", "success");
    } catch (error) {
        showAccountMessage(`Не удалось сохранить профиль. ${error.message || ""}`.trim(), "error");
    }
});

document.getElementById("accountSecurityForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!accountUser || !supabaseClient) return;
    const passwordInput = document.getElementById("accountNewPassword");
    try {
        const { error } = await supabaseClient.auth.updateUser({ password: passwordInput.value });
        if (error) throw error;
        passwordInput.value = "";
        showAccountMessage("Пароль аккаунта изменён.", "success");
    } catch (error) {
        showAccountMessage(getAuthErrorMessage(error), "error");
    }
});

document.getElementById("vehicleForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!accountUser || !supabaseClient) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const yearValue = String(data.get("year") || "").trim();
    try {
        const { data: vehicle, error } = await supabaseClient.from("saved_vehicles")
            .insert({
                user_id: accountUser.id,
                make: String(data.get("make") || "").trim(),
                model: String(data.get("model") || "").trim(),
                year: yearValue ? Number(yearValue) : null,
                engine: String(data.get("engine") || "").trim()
            })
            .select("id,make,model,year,engine,created_at")
            .single();
        if (error) throw error;
        savedVehicles.unshift(vehicle);
        form.reset();
        renderAccountDashboard();
        showAccountMessage("Автомобиль сохранён.", "success");
    } catch (error) {
        showAccountMessage(`Не удалось сохранить автомобиль. ${error.message || ""}`.trim(), "error");
    }
});

document.getElementById("savedVehiclesList").addEventListener("click", async event => {
    const deleteButton = event.target.closest("[data-delete-vehicle]");
    if (deleteButton) {
        try {
            const { error } = await supabaseClient.from("saved_vehicles")
                .delete().eq("id", deleteButton.dataset.deleteVehicle).eq("user_id", accountUser.id);
            if (error) throw error;
            savedVehicles = savedVehicles.filter(vehicle => vehicle.id !== deleteButton.dataset.deleteVehicle);
            renderAccountDashboard();
        } catch (error) {
            showAccountMessage(`Не удалось удалить автомобиль. ${error.message || ""}`.trim(), "error");
        }
        return;
    }
    const useButton = event.target.closest("[data-use-vehicle]");
    if (useButton) {
        const vehicle = savedVehicles.find(item => item.id === useButton.dataset.useVehicle);
        if (!vehicle) return;
        const filter = document.getElementById("vehicleFilter");
        filter.value = [vehicle.make, vehicle.model, vehicle.year, vehicle.engine].filter(Boolean).join(" ");
        filter.dispatchEvent(new Event("input", { bubbles: true }));
        closeAccountModal();
        if (!document.getElementById("productPage").hidden) backToCatalog();
        document.getElementById("catalog").scrollIntoView({ behavior: "smooth" });
    }
});

document.getElementById("accountFavoritesList").addEventListener("click", event => {
    const cartFavButton = event.target.closest("[data-cart-favorite]");
    if (cartFavButton) {
        const ok = addToCart(Number(cartFavButton.dataset.cartFavorite), 1, true);
        if (ok) closeAccountModal();
        return;
    }
    const removeButton = event.target.closest("[data-remove-account-favorite]");
    if (removeButton) {
        favorites.delete(Number(removeButton.dataset.removeAccountFavorite));
        persistFavorites();
        renderProducts(getVisibleProducts());
        document.getElementById("favoriteIcon").textContent = favorites.size ? "♥" : "♡";
        renderAccountDashboard();
        return;
    }
    const openButton = event.target.closest("[data-open-favorite]");
    if (openButton) {
        closeAccountModal();
        openProductPage(Number(openButton.dataset.openFavorite));
    }
});

document.getElementById("accountOrdersList").addEventListener("click", event => {
    const repeatButton = event.target.closest("[data-repeat-order]");
    if (!repeatButton) return;
    const order = accountOrders.find(item => item.id === repeatButton.dataset.repeatOrder);
    if (!order || !Array.isArray(order.items)) return;
    let addedCount = 0;
    let skippedNames = [];
    order.items.forEach(savedItem => {
        const id = Number(savedItem.product_id);
        const quantity = Number(savedItem.quantity);
        if (!Number.isSafeInteger(id) || !Number.isInteger(quantity) || quantity < 1) return;
        const product = products.find(item => item.id === id);
        if (!product || product.isActive === false || product.stock <= 0 || product.price == null || product.price <= 0) {
            skippedNames.push(savedItem.name || `ID ${id}`);
            return;
        }
        const maxQty = product.trackStock ? Math.min(99, product.stock) : 99;
        const existing = cart.find(cartItem => cartItem.id === id);
        const nextQty = Math.min(maxQty, (existing ? existing.quantity : 0) + quantity);
        if (existing) {
            existing.quantity = nextQty;
            existing.cachedPrice = product.price;
            existing.name = product.name;
            existing.image = product.image || "";
        } else {
            cart.push({
                id: product.id,
                quantity: Math.min(maxQty, quantity),
                cachedPrice: product.price,
                name: product.name,
                article: product.article || "",
                image: product.image || ""
            });
        }
        addedCount++;
    });
    if (addedCount > 0) {
        clearCheckoutIdempotencyKey();
        renderCart();
        closeAccountModal();
        openCart();
        if (skippedNames.length) {
            showToast(`Добавлены доступные товары. Нет в наличии: ${skippedNames.length}`);
        }
    } else {
        showToast("Товары из этого заказа сейчас отсутствуют в наличии");
    }
});

document.getElementById("accountSignOut").addEventListener("click", async () => {
    if (!supabaseClient) return;
    try {
        await accountWriteQueue;
        const { error } = await supabaseClient.auth.signOut();
        if (error) throw error;
        closeAccountModal();
        showToast("Вы вышли из аккаунта");
    } catch (error) {
        showAccountMessage(`Не удалось выйти из аккаунта. ${error.message || ""}`.trim(), "error");
    }
});
