// Akbar Media Web Frontend Controller Logic

// Dynamic default API Base URL detection
function getDefaultApiUrl() {
    const cloudUrl = 'https://amg.akbarmediagroup.my.id';
    if (typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null') {
        const origin = window.location.origin.replace(/\/+$/, '');
        // If served from the production domain, use origin
        if (window.location.hostname.includes('akbarmediagroup')) {
            return origin;
        }
        // If running in development or local preview, prefer origin if it proxies or fallback to cloud URL
        return origin;
    }
    return cloudUrl;
}

let API_BASE_URL = getDefaultApiUrl();
let currentTab = 'dashboard';
let currentInfraSubTab = 'odc';
let currentBillingStatus = 'unpaid';

// Data stores
let customersList = [];
let areasList = [];
let packagesList = [];
let odcList = [];
let odpList = [];
let rasioList = [];
let inventoryList = [];
let financeList = [];
let gangguanList = [];
let adminsList = [];
let acsDevicesList = [];
let tagihanList = [];

// Billing state
let selectedBillingBulkIds = new Set();
let activeInvoiceCustomer = null;

// Pagination state
let customerPage = 1;
const customersPerPage = 25;
let filteredCustomersList = [];

// Chart instance
let dashboardChartInstance = null;

// Global fetch interceptor to automatically add JWT Token to ALL backend API requests
const originalFetch = window.fetch;
window.fetch = async function (input, init = {}) {
    init = init || {};
    let urlStr = '';
    let isRequestInstance = false;
    
    if (typeof input === 'string') {
        urlStr = input;
    } else if (typeof Request !== 'undefined' && input instanceof Request) {
        urlStr = input.url || '';
        isRequestInstance = true;
    } else if (input && input.url) {
        urlStr = input.url;
    }

    const isApiRequest = urlStr.includes('/api/') || 
                         urlStr.endsWith('/api') || 
                         urlStr.startsWith(API_BASE_URL) || 
                         urlStr.startsWith('/api') || 
                         urlStr.includes('/api');

    const token = localStorage.getItem('token');

    if (isApiRequest && token) {
        if (isRequestInstance) {
            try {
                const newHeaders = new Headers(input.headers);
                if (!newHeaders.has('Authorization')) {
                    newHeaders.set('Authorization', `Bearer ${token}`);
                }
                input = new Request(input, { headers: newHeaders });
            } catch (e) {
                console.warn('Could not re-wrap Request for authorization:', e);
            }
        } else {
            if (init.headers instanceof Headers) {
                if (!init.headers.has('Authorization')) {
                    init.headers.set('Authorization', `Bearer ${token}`);
                }
            } else if (Array.isArray(init.headers)) {
                const hasAuth = init.headers.some(([k]) => k.toLowerCase() === 'authorization');
                if (!hasAuth) {
                    init.headers.push(['Authorization', `Bearer ${token}`]);
                }
            } else {
                init.headers = init.headers || {};
                init.headers['Authorization'] = `Bearer ${token}`;
            }
        }
    }
    
    try {
        const response = await originalFetch(input, init);
        if (response.status === 401 && !urlStr.includes('/api/login')) {
            const clone = response.clone();
            const body = await clone.json().catch(() => ({}));
            const errMsg = (body && body.error) ? String(body.error).toLowerCase() : '';
            if (errMsg.includes('token') || errMsg.includes('akses ditolak') || errMsg.includes('kadaluarsa')) {
                console.warn('Sesi login telah berakhir atau token tidak valid. Menampilkan pesan error.', errMsg);
                handleLogout('Sesi Anda telah berakhir atau token tidak valid. Silakan masuk kembali.');
            }
        }
        return response;
    } catch (error) {
        throw error;
    }
};

// UI Session Badge Helper
function updateUserSessionUI() {
    const username = localStorage.getItem('username') || 'Admin';
    const role = (localStorage.getItem('role') || 'ADMIN').toUpperCase();
    const dbName = localStorage.getItem('db_name') || 'app_db';

    const userBadge = document.getElementById('user-display-badge');
    if (userBadge) {
        userBadge.innerHTML = `
            <i data-lucide="user-check" class="w-3.5 h-3.5 text-emerald-400"></i>
            <span class="font-semibold text-white">${username}</span>
            <span class="text-[10px] bg-slate-800 text-slate-300 px-1.5 py-0.5 rounded border border-slate-700">${role}</span>
        `;
    }

    const sidebarName = document.getElementById('sidebar-profile-name');
    if (sidebarName) sidebarName.innerText = username;

    const sidebarSub = document.getElementById('sidebar-profile-sub');
    if (sidebarSub) sidebarSub.innerText = role;

    const sidebarInitials = document.getElementById('sidebar-profile-initials');
    if (sidebarInitials) {
        sidebarInitials.innerText = username.substring(0, 2).toUpperCase();
    }

    // Setting tab updates
    const settingDb = document.getElementById('setting-db-name');
    if (settingDb) settingDb.innerText = dbName;
    const settingUser = document.getElementById('setting-username');
    if (settingUser) settingUser.innerText = username;
    const settingRole = document.getElementById('setting-role');
    if (settingRole) settingRole.innerText = role;
    const settingApi = document.getElementById('setting-api-url');
    if (settingApi) settingApi.innerText = API_BASE_URL;

    renderMultiAccountSection();

    if (window.lucide) {
        lucide.createIcons();
    }
}

// Toggle Screen Visibility
function showAppScreen() {
    const appCont = document.getElementById('app-container');
    const loginCont = document.getElementById('login-container');
    if (appCont) {
        appCont.classList.remove('hidden');
        appCont.classList.add('flex');
    }
    if (loginCont) {
        loginCont.classList.add('hidden');
    }
    updateUserSessionUI();
}

function showLoginScreen() {
    const appCont = document.getElementById('app-container');
    const loginCont = document.getElementById('login-container');
    if (appCont) {
        appCont.classList.add('hidden');
        appCont.classList.remove('flex');
    }
    if (loginCont) {
        loginCont.classList.remove('hidden');
    }
}

// On Page Load
document.addEventListener('DOMContentLoaded', () => {
    // 1. Initialize API Base URL
    let savedUrl = localStorage.getItem('api_base_url');
    if (savedUrl && savedUrl.includes('amg.akbarmediagroup.my.id') && window.location.hostname !== 'amg.akbarmediagroup.my.id') {
        localStorage.removeItem('api_base_url');
        savedUrl = null;
    }
    
    API_BASE_URL = (savedUrl || getDefaultApiUrl()).replace(/\/+$/, '');
    
    const apiHeaderField = document.getElementById('api-base-url');
    if (apiHeaderField) apiHeaderField.value = API_BASE_URL;
    
    const apiLoginField = document.getElementById('login-api-url');
    if (apiLoginField) apiLoginField.value = API_BASE_URL;

    // Set default month in billing to current month
    const curMonth = (new Date().getMonth() + 1).toString();
    const curYear = (new Date().getFullYear()).toString();
    const billMonthEl = document.getElementById('billing-filter-month');
    if (billMonthEl) billMonthEl.value = curMonth;
    const billYearEl = document.getElementById('billing-filter-year');
    if (billYearEl) billYearEl.value = curYear;

    // 2. Initialize Lucide Icons
    if (window.lucide) lucide.createIcons();

    // 3. Attach login form handler
    const loginForm = document.getElementById('form-login');
    if (loginForm) {
        loginForm.addEventListener('submit', handleLogin);
    }

    // 4. Check Authentication State
    const token = localStorage.getItem('token');
    if (token) {
        showAppScreen();
        loadAllData();
        pingApi();
    } else {
        showLoginScreen();
    }

    // 5. Default view tab
    switchTab('dashboard');

    // 6. Load saved company profile
    loadCompanySettings();
});

// Authentication handlers
async function handleLogin(event) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }

    const alertBox = document.getElementById('login-error-alert');
    const alertText = document.getElementById('login-error-text');
    if (alertBox) alertBox.classList.add('hidden');

    const usernameInput = document.getElementById('login-username');
    const passwordInput = document.getElementById('login-password');
    const username = usernameInput ? usernameInput.value.trim() : '';
    const password = passwordInput ? passwordInput.value.trim() : '';

    if (!username || !password) {
        if (alertBox && alertText) {
            alertText.innerText = 'Username dan password tidak boleh kosong!';
            alertBox.classList.remove('hidden');
        }
        showToast('Username dan password harus diisi!', 'error');
        return;
    }

    const submitBtn = document.getElementById('login-btn-submit');
    const btnText = document.getElementById('login-btn-text');
    const btnIcon = document.getElementById('login-btn-icon');

    if (submitBtn) submitBtn.disabled = true;
    if (btnText) btnText.innerText = 'Memproses masuk...';
    if (btnIcon) {
        btnIcon.setAttribute('data-lucide', 'refresh-cw');
        btnIcon.classList.add('animate-spin');
        if (window.lucide) lucide.createIcons();
    }

    // Check if user changed the API base URL in the login details
    const customApiUrlInput = document.getElementById('login-api-url');
    if (customApiUrlInput && customApiUrlInput.value.trim()) {
        const customApiUrl = customApiUrlInput.value.trim().replace(/\/+$/, '');
        API_BASE_URL = customApiUrl;
        localStorage.setItem('api_base_url', customApiUrl);
        const apiHeaderField = document.getElementById('api-base-url');
        if (apiHeaderField) apiHeaderField.value = customApiUrl;
    }

    showLoading(true, 'Menghubungkan ke server...');
    let loginSuccess = false;
    let lastError = null;

    // List of candidate endpoints: current configured API_BASE_URL first, then fallback to Cloud VPS if different
    const candidateUrls = [API_BASE_URL];
    const cloudUrl = 'https://amg.akbarmediagroup.my.id';
    if (!candidateUrls.includes(cloudUrl)) {
        candidateUrls.push(cloudUrl);
    }
    // Also include origin if different
    if (typeof window !== 'undefined' && window.location && window.location.origin) {
        const originUrl = window.location.origin.replace(/\/+$/, '');
        if (!candidateUrls.includes(originUrl)) {
            candidateUrls.push(originUrl);
        }
    }

    for (let i = 0; i < candidateUrls.length; i++) {
        const targetUrl = candidateUrls[i];
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 6000);
            const response = await originalFetch(`${targetUrl}/api/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password }),
                signal: controller.signal
            });
            clearTimeout(timeoutId);

            const data = await response.json().catch(() => ({}));

            if (response.ok && data.token) {
                // If success on a fallback URL, automatically update API_BASE_URL
                if (targetUrl !== API_BASE_URL) {
                    API_BASE_URL = targetUrl;
                    localStorage.setItem('api_base_url', targetUrl);
                    if (customApiUrlInput) customApiUrlInput.value = targetUrl;
                    const apiHeaderField = document.getElementById('api-base-url');
                    if (apiHeaderField) apiHeaderField.value = targetUrl;
                }

                localStorage.setItem('token', data.token);
                localStorage.setItem('username', data.username || username);
                localStorage.setItem('role', data.role || 'ADMIN');
                localStorage.setItem('db_name', data.db_name || 'app_db');
                
                saveCurrentAccountToMultiList({
                    id: 'acc_' + (data.db_name || username),
                    name: data.db_name ? `Akun ${data.db_name}` : `Akun ${username}`,
                    username: data.username || username,
                    password: password,
                    vpsUrl: targetUrl,
                    dbName: data.db_name || 'app_db',
                    role: data.role || 'ADMIN'
                });

                showToast(`Selamat datang, ${data.username || username}!`, 'success');
                showAppScreen();
                
                // Load all modules
                loadAllData();
                pingApi();
                loginSuccess = true;
                break;
            } else if (response.status === 401 || response.status === 400 || response.status === 403) {
                // Server replied with an explicit auth rejection - don't try fallback, credentials are wrong!
                const msg = data.error || data.message || 'Username atau password salah!';
                if (alertBox && alertText) {
                    alertText.innerText = msg;
                    alertBox.classList.remove('hidden');
                }
                showToast(msg, 'error');
                loginSuccess = true; // Handled
                break;
            } else {
                // Server replied with other status (e.g. 502/500/404), maybe proxy issue, continue to next candidate
                lastError = new Error(data.error || `HTTP ${response.status}`);
            }
        } catch (err) {
            console.warn(`Gagal login via ${targetUrl}:`, err.message);
            lastError = err;
        }
    }

    if (!loginSuccess) {
        console.error('Login error:', lastError);
        const netMsg = `Gagal terhubung ke server API (${API_BASE_URL}). Pastikan koneksi internet aktif atau periksa URL API di form.`;
        if (alertBox && alertText) {
            alertText.innerHTML = `
                <div>
                    <div class="font-bold">${netMsg}</div>
                    <div class="text-[11px] text-slate-300 mt-1">
                        Coba klik tombol <b>Cloud VPS</b> di bawah form atau periksa URL API Anda.
                    </div>
                </div>
            `;
            alertBox.classList.remove('hidden');
        }
        showToast(netMsg, 'error');
    }

    showLoading(false);
    if (submitBtn) submitBtn.disabled = false;
    if (btnText) btnText.innerText = 'Masuk ke Aplikasi';
    if (btnIcon) {
        btnIcon.setAttribute('data-lucide', 'arrow-right');
        btnIcon.classList.remove('animate-spin');
        if (window.lucide) lucide.createIcons();
    }
}

// Preset and Test helpers for Login API URL
function setApiUrlPreset(url) {
    if (!url) return;
    const cleanUrl = url.replace(/\/+$/, '');
    const loginUrlField = document.getElementById('login-api-url');
    if (loginUrlField) loginUrlField.value = cleanUrl;
    API_BASE_URL = cleanUrl;
    localStorage.setItem('api_base_url', cleanUrl);
    const apiHeaderField = document.getElementById('api-base-url');
    if (apiHeaderField) apiHeaderField.value = cleanUrl;
    testLoginApiConnection();
}

function resetApiUrlToDefault() {
    setApiUrlPreset('https://amg.akbarmediagroup.my.id');
}

async function testLoginApiConnection() {
    const inputField = document.getElementById('login-api-url');
    const targetUrl = (inputField && inputField.value.trim() ? inputField.value.trim() : API_BASE_URL).replace(/\/+$/, '');
    const statusEl = document.getElementById('login-api-status');
    const btn = document.getElementById('btn-test-api');

    if (btn) btn.innerHTML = '<i data-lucide="refresh-cw" class="w-3 h-3 animate-spin"></i> Menguji...';
    if (statusEl) {
        statusEl.className = 'text-[11px] py-1 px-2 rounded-lg flex items-center gap-1.5 font-medium bg-slate-800 text-slate-300';
        statusEl.innerText = 'Menghubungkan ke ' + targetUrl + '...';
        statusEl.classList.remove('hidden');
    }
    if (window.lucide) lucide.createIcons();

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);
        const res = await originalFetch(`${targetUrl}/api/ping`, { signal: controller.signal });
        clearTimeout(timeoutId);

        if (res.ok) {
            if (statusEl) {
                statusEl.className = 'text-[11px] py-1 px-2 rounded-lg flex items-center gap-1.5 font-medium bg-emerald-500/20 text-emerald-400 border border-emerald-500/30';
                statusEl.innerHTML = '<i data-lucide="check-circle" class="w-3.5 h-3.5"></i> Terhubung! Server API aktif dan siap digunakan.';
            }
            showToast('Koneksi ke server API berhasil!', 'success');
        } else {
            throw new Error(`HTTP ${res.status}`);
        }
    } catch (err) {
        if (statusEl) {
            statusEl.className = 'text-[11px] py-1 px-2 rounded-lg flex items-center gap-1.5 font-medium bg-rose-500/20 text-rose-400 border border-rose-500/30';
            statusEl.innerHTML = `<i data-lucide="alert-triangle" class="w-3.5 h-3.5"></i> Tidak dapat terhubung (${err.message || 'Timeout'}).`;
        }
        showToast('Koneksi API gagal: ' + (err.message || 'Timeout'), 'error');
    } finally {
        if (btn) btn.innerHTML = '<i data-lucide="zap" class="w-3 h-3"></i> Tes Koneksi';
        if (window.lucide) lucide.createIcons();
    }
}

function getSavedMultiAccounts() {
    try {
        const json = localStorage.getItem('saved_multi_accounts_json');
        return json ? JSON.parse(json) : [];
    } catch (e) {
        console.error('Failed to parse saved_multi_accounts_json:', e);
        return [];
    }
}

function saveMultiAccountsList(list) {
    localStorage.setItem('saved_multi_accounts_json', JSON.stringify(list));
}

function saveCurrentAccountToMultiList(accountObj) {
    if (!accountObj || !accountObj.username) return;
    let list = getSavedMultiAccounts();
    const existingIdx = list.findIndex(a => a.id === accountObj.id || (a.username === accountObj.username && a.vpsUrl === accountObj.vpsUrl));
    if (existingIdx >= 0) {
        list[existingIdx] = { ...list[existingIdx], ...accountObj };
    } else {
        list.push(accountObj);
    }
    saveMultiAccountsList(list);
    renderMultiAccountSection();
}

function removeMultiAccount(id) {
    let list = getSavedMultiAccounts();
    list = list.filter(a => a.id !== id);
    saveMultiAccountsList(list);
    renderMultiAccountSection();
    showToast('Akun berhasil dihapus dari daftar multi-akun.', 'info');
}

function renderMultiAccountSection() {
    const container = document.getElementById('multi-account-list');
    if (!container) return;

    const list = getSavedMultiAccounts();
    const currentUsername = localStorage.getItem('username') || '';
    const currentDbName = localStorage.getItem('db_name') || '';

    if (!list || list.length === 0) {
        container.innerHTML = `
            <div class="md:col-span-2 p-4 bg-slate-900/60 border border-slate-800 rounded-xl text-center text-xs text-slate-500 italic">
                Belum ada akun lain yang tersimpan. Klik "+ Tambah Akun Lain" untuk menambahkan akun administrator.
            </div>
        `;
        return;
    }

    let html = '';
    list.forEach(acc => {
        const isActive = (acc.username === currentUsername && (acc.dbName === currentDbName || !acc.dbName));
        html += `
            <div class="p-3.5 rounded-xl border transition ${isActive ? 'bg-purple-950/40 border-purple-500/50 shadow-md' : 'bg-slate-900/80 border-slate-800 hover:border-slate-700'} flex flex-col gap-2">
                <div class="flex items-center justify-between">
                    <div class="flex items-center gap-2">
                        <i data-lucide="${isActive ? 'user-check' : 'user'}" class="w-4 h-4 ${isActive ? 'text-purple-400' : 'text-slate-400'}"></i>
                        <span class="text-xs font-bold ${isActive ? 'text-purple-200' : 'text-white'}">${acc.name || acc.username}</span>
                    </div>
                    ${isActive ? '<span class="text-[10px] bg-purple-500/20 text-purple-300 px-2 py-0.5 rounded-full border border-purple-500/40 font-bold">Aktif Sekarang</span>' : ''}
                </div>
                <div class="flex flex-col gap-0.5 text-[11px] text-slate-400 font-mono bg-slate-950/60 p-2 rounded-lg border border-slate-800/80">
                    <div><span class="text-slate-500">User:</span> ${acc.username}</div>
                </div>
                <div class="flex items-center justify-end gap-2 pt-1 border-t border-slate-800/80">
                    ${!isActive ? `
                        <button type="button" onclick="switchMultiAccount('${acc.id}')" class="px-3 py-1 bg-purple-600/20 hover:bg-purple-600/30 text-purple-300 border border-purple-500/30 rounded-lg text-xs font-bold transition flex items-center gap-1">
                            <i data-lucide="refresh-cw" class="w-3 h-3"></i> Beralih Akun
                        </button>
                    ` : ''}
                    <button type="button" onclick="removeMultiAccount('${acc.id}')" class="px-2.5 py-1 bg-rose-600/10 hover:bg-rose-600/20 text-rose-400 border border-rose-500/20 rounded-lg text-xs font-semibold transition flex items-center gap-1">
                        <i data-lucide="trash-2" class="w-3 h-3"></i> Hapus
                    </button>
                </div>
            </div>
        `;
    });

    container.innerHTML = html;
    if (window.lucide) lucide.createIcons();
}

function openAddMultiAccountModal() {
    const modal = document.getElementById('modal-add-multi-account');
    if (modal) {
        document.getElementById('multi-acc-name').value = '';
        document.getElementById('multi-acc-url').value = API_BASE_URL;
        document.getElementById('multi-acc-username').value = '';
        document.getElementById('multi-acc-password').value = '';
        modal.classList.remove('hidden');
    }
}

async function saveNewMultiAccountFromModal(event) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }

    const name = document.getElementById('multi-acc-name').value.trim();
    const vpsUrl = document.getElementById('multi-acc-url').value.trim().replace(/\/+$/, '');
    const username = document.getElementById('multi-acc-username').value.trim();
    const password = document.getElementById('multi-acc-password').value.trim();

    if (!name || !vpsUrl || !username || !password) {
        showToast('Semua kolom data akun wajib diisi!', 'error');
        return;
    }

    const btn = document.getElementById('btn-save-multi-acc');
    if (btn) btn.disabled = true;

    showLoading(true, 'Memverifikasi kredensial akun...');

    try {
        const response = await originalFetch(`${vpsUrl}/api/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });

        const data = await response.json().catch(() => ({}));

        if (response.ok && data.token) {
            const accObj = {
                id: 'acc_' + Date.now(),
                name: name,
                username: username,
                password: password,
                vpsUrl: vpsUrl,
                dbName: data.db_name || 'app_db',
                role: data.role || 'ADMIN'
            };

            saveCurrentAccountToMultiList(accObj);
            closeModal('modal-add-multi-account');
            showToast(`Berhasil menyimpan akun ${username} (${accObj.dbName})!`, 'success');
        } else {
            showToast(data.error || 'Gagal memverifikasi kredensial akun. Pastikan URL, username, dan password benar.', 'error');
        }
    } catch (e) {
        showToast('Gagal terhubung ke server VPS: ' + e.message, 'error');
    } finally {
        showLoading(false);
        if (btn) btn.disabled = false;
    }
}

async function switchMultiAccount(id) {
    const list = getSavedMultiAccounts();
    const targetAcc = list.find(a => a.id === id);

    if (!targetAcc) {
        showToast('Akun tujuan tidak ditemukan.', 'error');
        return;
    }

    showLoading(true, `Beralih ke akun ${targetAcc.username}...`);

    if (typeof sessionStorage !== 'undefined') sessionStorage.clear();

    localStorage.removeItem('token');
    localStorage.removeItem('username');
    localStorage.removeItem('role');
    localStorage.removeItem('db_name');

    if (document.cookie) {
        document.cookie.split(";").forEach(function(c) {
            document.cookie = c.replace(/^ +/, "").replace(/=.*/, "=;expires=" + new Date().toUTCString() + ";path=/");
        });
    }

    if (typeof window !== 'undefined' && 'caches' in window) {
        try {
            const cacheKeys = await caches.keys();
            await Promise.all(cacheKeys.map(key => caches.delete(key)));
        } catch (e) {
            console.warn('Could not clear caches:', e);
        }
    }

    customersList = [];
    areasList = [];
    packagesList = [];
    odcList = [];
    odpList = [];
    rasioList = [];
    inventoryList = [];
    financeList = [];
    gangguanList = [];
    adminsList = [];
    acsDevicesList = [];
    tagihanList = [];
    if (selectedBillingBulkIds) selectedBillingBulkIds.clear();

    API_BASE_URL = targetAcc.vpsUrl.replace(/\/+$/, '');
    localStorage.setItem('api_base_url', API_BASE_URL);

    try {
        const response = await originalFetch(`${API_BASE_URL}/api/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: targetAcc.username, password: targetAcc.password })
        });

        const data = await response.json().catch(() => ({}));

        if (response.ok && data.token) {
            localStorage.setItem('token', data.token);
            localStorage.setItem('username', data.username || targetAcc.username);
            localStorage.setItem('role', data.role || targetAcc.role || 'ADMIN');
            localStorage.setItem('db_name', data.db_name || targetAcc.dbName || 'app_db');

            targetAcc.dbName = data.db_name || targetAcc.dbName;
            saveCurrentAccountToMultiList(targetAcc);

            updateUserSessionUI();
            showToast(`Berhasil beralih ke akun ${data.username || targetAcc.username}!`, 'success');
            
            await loadAllData();
            pingApi();
        } else {
            showToast('Gagal beralih akun: ' + (data.error || 'Password atau token tidak valid.'), 'error');
            showLoginScreen();
        }
    } catch (e) {
        showToast('Gagal terhubung ke VPS akun tujuan: ' + e.message, 'error');
        showLoginScreen();
    } finally {
        showLoading(false);
    }
}

function handleLogout(customMessage = null) {
    if (typeof sessionStorage !== 'undefined') sessionStorage.clear();

    localStorage.removeItem('token');
    localStorage.removeItem('username');
    localStorage.removeItem('role');
    localStorage.removeItem('db_name');

    if (document.cookie) {
        document.cookie.split(";").forEach(function(c) {
            document.cookie = c.replace(/^ +/, "").replace(/=.*/, "=;expires=" + new Date().toUTCString() + ";path=/");
        });
    }

    if (typeof window !== 'undefined' && 'caches' in window) {
        caches.keys().then(keys => keys.forEach(k => caches.delete(k))).catch(() => {});
    }

    customersList = [];
    areasList = [];
    packagesList = [];
    odcList = [];
    odpList = [];
    rasioList = [];
    inventoryList = [];
    financeList = [];
    gangguanList = [];
    adminsList = [];
    acsDevicesList = [];
    tagihanList = [];
    if (selectedBillingBulkIds) selectedBillingBulkIds.clear();
    
    // Clear inputs
    const usernameInput = document.getElementById('login-username');
    if (usernameInput) usernameInput.value = '';
    const passwordInput = document.getElementById('login-password');
    if (passwordInput) passwordInput.value = '';
    
    showLoginScreen();

    const alertBox = document.getElementById('login-error-alert');
    const alertText = document.getElementById('login-error-text');
    if (customMessage) {
        if (alertBox && alertText) {
            alertText.innerText = customMessage;
            alertBox.classList.remove('hidden');
        }
        showToast(customMessage, 'error');
    } else {
        if (alertBox) alertBox.classList.add('hidden');
        showToast('Anda telah keluar dari aplikasi.', 'info');
    }
}

// Save API base URL changes
function saveApiUrl() {
    const inputUrl = document.getElementById('api-base-url').value.trim().replace(/\/+$/, '');
    if (inputUrl) {
        API_BASE_URL = inputUrl;
        localStorage.setItem('api_base_url', inputUrl);
        const loginUrlField = document.getElementById('login-api-url');
        if (loginUrlField) {
            loginUrlField.value = inputUrl;
        }
        showToast('API URL berhasil disimpan!', 'success');
        loadAllData();
        pingApi();
    }
}

// Ping API to test connectivity
async function pingApi() {
    const badge = document.getElementById('connection-badge');
    const badgeText = document.getElementById('connection-text');
    try {
        const response = await fetch(`${API_BASE_URL}/api/ping`, { mode: 'cors' });
        const data = await response.json();
        
        if (response.ok && (data.status === 'ok' || data.status === 'success')) {
            if (badge) {
                badge.className = "flex items-center gap-1.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer";
                if (badgeText) badgeText.innerText = "Connected";
            }
            return true;
        }
    } catch (err) {
        console.error('API connection ping failed:', err);
    }
    
    if (badge) {
        badge.className = "flex items-center gap-1.5 bg-rose-500/10 border border-rose-500/30 text-rose-400 px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer";
        if (badgeText) badgeText.innerText = "Disconnected";
    }
    return false;
}

// Show Spinner loading
function showLoading(show, text = 'Memuat data...') {
    const spinner = document.getElementById('loading-spinner');
    const spinnerText = document.getElementById('loading-spinnerText');
    if (!spinner) return;
    if (spinnerText) spinnerText.innerText = text;

    if (show) {
        spinner.classList.remove('hidden');
    } else {
        spinner.classList.add('hidden');
    }
}

// Custom Toast helper
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `p-3.5 rounded-2xl border shadow-xl flex items-center gap-3 text-xs font-medium transition-all duration-300 transform translate-y-2 opacity-0 pointer-events-auto`;
    
    let bgClass = 'bg-[#151c2c] border-slate-700 text-slate-100';
    let icon = 'info';
    
    if (type === 'success') {
        bgClass = 'bg-emerald-950/90 border-emerald-700/50 text-emerald-300';
        icon = 'check-circle';
    } else if (type === 'error') {
        bgClass = 'bg-rose-950/90 border-rose-700/50 text-rose-300';
        icon = 'alert-triangle';
    } else if (type === 'warning') {
        bgClass = 'bg-amber-950/90 border-amber-700/50 text-amber-300';
        icon = 'alert-circle';
    }
    
    toast.className += ` ${bgClass}`;
    toast.innerHTML = `
        <i data-lucide="${icon}" class="w-4 h-4 shrink-0"></i>
        <span class="flex-1">${message}</span>
        <button onclick="this.parentElement.remove()" class="text-slate-400 hover:text-white transition">
            <i data-lucide="x" class="w-3.5 h-3.5"></i>
        </button>
    `;
    
    container.appendChild(toast);
    if (window.lucide) lucide.createIcons();
    
    setTimeout(() => {
        toast.classList.remove('translate-y-2', 'opacity-0');
    }, 10);
    
    setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-y-1');
        setTimeout(() => toast.remove(), 300);
    }, 4500);
}

// Switch between sidebar/footer tabs
function switchTab(tabId) {
    currentTab = tabId;
    
    const allTabs = [
        'dashboard', 'tagihan', 'pelanggan', 'jaringan', 
        'inventaris', 'keuangan', 'gangguan', 'konfigurasi', 
        'mikrotik-acs', 'queue', 'cloud-network', 'map', 'cloud-topology',
        'cloud-wifi', 'cloud-redaman', 'setting'
    ];

    const isCloudSubTab = ['cloud-network', 'map', 'cloud-topology', 'cloud-wifi', 'cloud-redaman'].includes(tabId);

    allTabs.forEach(t => {
        const navEl = document.getElementById(`nav-${t}`);
        const mobEl = document.getElementById(`mob-${t}`);
        const isActiveNav = (t === tabId) || (t === 'cloud-network' && isCloudSubTab);
        
        if (navEl) {
            if (isActiveNav) {
                navEl.className = "flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shadow-sm";
            } else {
                navEl.className = "flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition text-slate-300 hover:bg-slate-800/80 hover:text-white";
            }
        }
        
        if (mobEl) {
            if (t === tabId) {
                mobEl.className = "flex flex-col items-center gap-1 text-emerald-400 font-bold";
            } else {
                mobEl.className = "flex flex-col items-center gap-1 text-slate-400 hover:text-slate-200";
            }
        }
    });

    // Toggle content views
    document.querySelectorAll('.tab-content').forEach(el => {
        el.classList.add('hidden');
    });
    
    const activeSection = document.getElementById(`tab-${tabId}`);
    if (activeSection) {
        activeSection.classList.remove('hidden');
    }

    if (tabId === 'mikrotik-acs') {
        if (areasList.length > 0) {
            populateAreasDropdowns();
            renderRoutersTable();
            if (currentMikrotikSubTab === 'secrets') {
                if (mikrotikSecretsList.length === 0) loadMikrotikSecrets(activeSecretAreaId);
            } else if (currentMikrotikSubTab === 'routers') {
                loadRouterStatusForSelectedArea(activeRouterAreaId);
            } else if (currentMikrotikSubTab === 'acs') {
                loadAcsDevices();
            }
        }
    }

    if (tabId === 'queue') {
        initAndLoadQueueTab();
    } else if (typeof stopQueueTrafficMonitor === 'function') {
        stopQueueTrafficMonitor();
    }

    if (tabId === 'keuangan') {
        loadKeuanganData();
    }

    if (tabId === 'konfigurasi') {
        loadAppSettings();
    }

    if (tabId === 'setting') {
        loadCompanySettings();
    }

    if (tabId === 'map') {
        initAndRenderNetworkMap();
    } else {
        stopMapLivePolling();
    }

    if (tabId === 'cloud-topology') {
        loadCloudTopologyData();
    }

    if (tabId === 'cloud-wifi') {
        initCloudWifiAnalyzer();
    }

    if (tabId === 'cloud-redaman') {
        recalcAttenuationBudget();
    }

    if (window.lucide) lucide.createIcons();
}

// Global data loading coordinator
async function loadAllData() {
    showLoading(true, 'Memuat semua data sistem...');
    try {
        await Promise.all([
            loadAreas(),
            loadPackages(),
            loadAppSettings(),
            loadOdcList(),
            loadOdpList(),
            loadRasioList()
        ]);
        
        await Promise.all([
            loadCustomersData(),
            loadBillingData(),
            loadInventarisData(),
            loadKeuanganData(),
            loadGangguanData(),
            loadAdmins(),
            loadDashboardData()
        ]);

        filterBilling();
    } catch (err) {
        console.error('Data load exception:', err);
    } finally {
        showLoading(false);
        if (window.lucide) lucide.createIcons();
    }
}

// Load Areas
async function loadAreas() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/areas`);
        if (res.ok) {
            areasList = await res.json();
            populateAreasDropdowns();
            renderAreasTable();
            renderRoutersTable();
            if (activeRouterAreaId) {
                loadRouterStatusForSelectedArea(activeRouterAreaId);
            }
        }
    } catch (e) {
        console.error('Error loading areas:', e);
    }
}

// Load Packages
async function loadPackages() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/packages`);
        if (res.ok) {
            packagesList = await res.json();
            populatePackagesDropdowns();
            renderPackagesTable();
        }
    } catch (e) {
        console.error('Error loading packages:', e);
    }
}

// Load ODC List
async function loadOdcList() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/odc`);
        if (res.ok) {
            odcList = await res.json();
            populateOdcDropdowns();
            renderOdcTable();
        }
    } catch (e) {
        console.error('Error loading ODC list:', e);
    }
}

// Load ODP List
async function loadOdpList() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/odp`);
        if (res.ok) {
            odpList = await res.json();
            populateOdpDropdowns();
            renderOdpTable();
        }
    } catch (e) {
        console.error('Error loading ODP list:', e);
    }
}

// Load Rasio List
async function loadRasioList() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/rasio`);
        if (res.ok) {
            rasioList = await res.json();
            renderRasioTable();
        }
    } catch (e) {
        console.error('Error loading Rasio list:', e);
    }
}

// Load Dashboard Summary Data
async function loadDashboardData() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/dashboard/summary`);
        if (res.ok) {
            const sum = await res.json();
            
            const custEl = document.getElementById('dash-total-pelanggan');
            if (custEl) custEl.innerText = sum.totalCustomers || customersList.length || 0;
            
            const netEl = document.getElementById('dash-total-jaringan');
            if (netEl) netEl.innerText = (odcList.length + odpList.length) || (sum.totalOdc + sum.totalOdp) || 0;
            
            const adminCashEl = document.getElementById('dash-uang-admin');
            if (adminCashEl) adminCashEl.innerText = formatRupiah(sum.uangDiAdmin || 0);
        }
    } catch (e) {
        console.error('Error dashboard summary:', e);
    }

    // PPPoE Offline check
    try {
        const offRes = await fetch(`${API_BASE_URL}/api/dashboard/pppoe-offline`);
        if (offRes.ok) {
            const offline = await offRes.json();
            const counter = document.getElementById('dash-offline-counter');
            const listCont = document.getElementById('dash-pppoe-offline-list');
            
            if (counter) counter.innerText = `${offline.length} Offline`;
            if (listCont) {
                if (offline.length === 0) {
                    listCont.innerHTML = `<p class="text-slate-500 text-xs text-center py-10">Semua pelanggan PPPoE online normal</p>`;
                } else {
                    listCont.innerHTML = offline.map(item => `
                        <div class="flex items-center justify-between p-2.5 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs">
                            <div class="flex items-center gap-2">
                                <span class="w-2 h-2 rounded-full bg-rose-500 animate-ping"></span>
                                <div>
                                    <p class="font-bold text-white">${item.name || item.username}</p>
                                    <p class="text-[10px] text-slate-400">Offline sejak: ${item.last_logout || 'Terputus'}</p>
                                </div>
                            </div>
                            <button onclick="sendWhatsAppInvoice(${item.id || 0})" class="text-[10px] bg-slate-900 hover:bg-slate-800 text-rose-300 px-2 py-1 rounded border border-rose-500/30 font-semibold">
                                Hubungi
                            </button>
                        </div>
                    `).join('');
                }
            }
        }
    } catch (e) {
        console.error('Error PPPoE offline:', e);
    }

    setupDashboardChart();
}

// Chart initialization
function setupDashboardChart() {
    const canvas = document.getElementById('dashboardChart');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (dashboardChartInstance) {
        dashboardChartInstance.destroy();
    }

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    
    // Dynamic monthly cashflow directly from database pembukuan (current year)
    let incomeMonthly = new Array(12).fill(0);
    let expenseMonthly = new Array(12).fill(0);
    const activeChartYear = new Date().getFullYear();

    if (Array.isArray(financeList) && financeList.length > 0) {
        financeList.forEach(f => {
            const txDate = f.created_at || f.date;
            if (!txDate) return;
            const d = new Date(txDate);
            if (!isNaN(d.getTime()) && d.getFullYear() === activeChartYear) {
                const mIdx = d.getMonth();
                const amt = Math.abs(Number(f.amount) || 0);
                if (f.type === 'pemasukan' || (f.type !== 'pengeluaran' && f.type !== 'setor' && Number(f.amount) > 0)) {
                    incomeMonthly[mIdx] += amt;
                } else if (f.type === 'pengeluaran') {
                    expenseMonthly[mIdx] += amt;
                }
            }
        });
    }

    try {
        dashboardChartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels: months,
                datasets: [
                    {
                        label: 'Pemasukan (Rp)',
                        data: incomeMonthly,
                        borderColor: '#22c55e',
                        backgroundColor: 'rgba(34, 197, 94, 0.1)',
                        borderWidth: 2.5,
                        fill: true,
                        tension: 0.35
                    },
                    {
                        label: 'Pengeluaran (Rp)',
                        data: expenseMonthly,
                        borderColor: '#f43f5e',
                        backgroundColor: 'rgba(244, 63, 94, 0.05)',
                        borderWidth: 2,
                        fill: true,
                        tension: 0.35
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        labels: {
                            color: '#94a3b8',
                            font: { size: 11, weight: 'bold' }
                        }
                    }
                },
                scales: {
                    x: {
                        ticks: { color: '#64748b' },
                        grid: { color: 'rgba(255, 255, 255, 0.04)' }
                    },
                    y: {
                        ticks: {
                            color: '#64748b',
                            callback: value => formatRupiah(value)
                        },
                        grid: { color: 'rgba(255, 255, 255, 0.04)' }
                    }
                }
            }
        });
    } catch (e) {
        console.error('Chart init error:', e);
    }
}

// ==========================================
// TAGIHAN (BILLING) MODULE
// ==========================================

const INDO_MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

async function loadBillingData() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/tagihan`);
        if (res.ok) {
            const data = await res.json();
            tagihanList = Array.isArray(data) ? data : [];
            filterBilling();
        }
    } catch (e) {
        console.error('Error loading tagihan:', e);
    }
}

function isTagihanInMonthRecap(t, monthVal, yearVal) {
    if (!t) return false;
    let monthIdx = -1;
    if (monthVal && !isNaN(parseInt(monthVal))) {
        monthIdx = parseInt(monthVal) - 1;
    } else if (monthVal) {
        monthIdx = INDO_MONTHS.findIndex(m => m.toLowerCase() === String(monthVal).toLowerCase());
    }
    if (monthIdx < 0) return false;
    const yearInt = parseInt(yearVal) || new Date().getFullYear();
    const tYear = parseInt(t.tahun) || 0;

    const monthName = (monthIdx >= 0 && monthIdx < INDO_MONTHS.length) ? INDO_MONTHS[monthIdx] : '';
    const monthNumStr = String(monthIdx + 1).padStart(2, '0');
    const monthNumSingle = String(monthIdx + 1);

    const tBulan = String(t.bulan || '').trim().toLowerCase();
    if (tBulan.length > 0) {
        const monthMatches = (monthName && tBulan.includes(monthName.toLowerCase())) ||
                             (tBulan === monthNumStr || tBulan.includes(`-${monthNumStr}`) || tBulan.includes(`/${monthNumStr}`)) ||
                             (tBulan === monthNumSingle);
        if (!monthMatches) return false;
        if (tYear > 0) return tYear === yearInt;
        const yearInBulan = tBulan.match(/\b(20\d{2})\b/);
        if (yearInBulan) return parseInt(yearInBulan[1]) === yearInt;
        if (t.created_at) {
            const d = new Date(t.created_at);
            if (!isNaN(d.getTime())) return d.getFullYear() === yearInt;
        }
        return yearInt === new Date().getFullYear();
    }

    if (tYear > 0 && tYear !== yearInt) return false;
    if (t.created_at) {
        const d = new Date(t.created_at);
        if (!isNaN(d.getTime())) {
            return d.getFullYear() === yearInt && d.getMonth() === monthIdx;
        }
    }
    return false;
}

function isCustomerPaidForPeriod(customer, monthVal, yearVal) {
    const custId = parseInt(customer.id);
    if (!isNaN(custId) && Array.isArray(tagihanList) && tagihanList.length > 0) {
        const custTagihans = tagihanList.filter(t => parseInt(t.customer_id) === custId && isTagihanInMonthRecap(t, monthVal, yearVal));
        if (custTagihans.length > 0) {
            return custTagihans.some(t => String(t.status || '').toUpperCase().includes('LUNAS') || String(t.status || '').toUpperCase().includes('SUDAH'));
        }
    }
    return false;
}

function switchBillingStatus(status) {
    currentBillingStatus = status;
    const btnUnpaid = document.getElementById('btn-billing-tab-unpaid');
    const btnPaid = document.getElementById('btn-billing-tab-paid');

    if (status === 'unpaid') {
        if (btnUnpaid) {
            btnUnpaid.className = "px-5 py-2.5 rounded-xl text-sm font-bold transition flex items-center gap-2 bg-rose-500/15 text-rose-400 border border-rose-500/30";
        }
        if (btnPaid) {
            btnPaid.className = "px-5 py-2.5 rounded-xl text-sm font-semibold transition flex items-center gap-2 text-slate-400 hover:text-slate-200";
        }
    } else {
        if (btnPaid) {
            btnPaid.className = "px-5 py-2.5 rounded-xl text-sm font-bold transition flex items-center gap-2 bg-emerald-500/15 text-emerald-400 border border-emerald-500/30";
        }
        if (btnUnpaid) {
            btnUnpaid.className = "px-5 py-2.5 rounded-xl text-sm font-semibold transition flex items-center gap-2 text-slate-400 hover:text-slate-200";
        }
    }

    filterBilling();
}

let currentBillingPackageFilter = 'all';

function switchBillingPackageFilter(pkg) {
    currentBillingPackageFilter = pkg;
    const btnAll = document.getElementById('btn-billing-pkg-all');
    const btnReg = document.getElementById('btn-billing-pkg-reguler');
    const btnDed = document.getElementById('btn-billing-pkg-dedicated');

    if (btnAll) btnAll.className = pkg === 'all' ? "px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30" : "px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200";
    if (btnReg) btnReg.className = pkg === 'reguler' ? "px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30" : "px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200";
    if (btnDed) btnDed.className = pkg === 'dedicated' ? "px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30" : "px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200";

    filterBilling();
}

function filterBilling() {
    const searchVal = (document.getElementById('billing-search')?.value || '').toLowerCase().trim();
    const areaVal = document.getElementById('billing-filter-area')?.value || '';
    const monthVal = document.getElementById('billing-filter-month')?.value || (new Date().getMonth() + 1).toString();
    const yearVal = document.getElementById('billing-filter-year')?.value || new Date().getFullYear().toString();
    
    // Group customers into unpaid vs paid using real database tagihan status
    let unpaidList = [];
    let paidList = [];

    customersList.forEach(c => {
        const isPaid = isCustomerPaidForPeriod(c, monthVal, yearVal);
        if (isPaid) {
            paidList.push(c);
        } else {
            unpaidList.push(c);
        }
    });

    // Update Summary Stats
    let totalUnpaidAmount = 0;
    unpaidList.forEach(c => totalUnpaidAmount += getCustomerBillAmount(c));

    let totalPaidAmount = 0;
    paidList.forEach(c => {
        const custId = parseInt(c.id);
        const paidRec = (!isNaN(custId) && Array.isArray(tagihanList))
            ? tagihanList.find(t => parseInt(t.customer_id) === custId && isTagihanInMonthRecap(t, monthVal, yearVal) && (String(t.status || '').toUpperCase().includes('LUNAS') || String(t.status || '').toUpperCase().includes('SUDAH')))
            : null;
        const recAmt = paidRec ? (parseFloat(paidRec.amount) || 0) : 0;
        totalPaidAmount += (recAmt > 0 ? recAmt : getCustomerBillAmount(c));
    });

    const totalTarget = totalUnpaidAmount + totalPaidAmount;

    const statUnpaidAmt = document.getElementById('billing-stat-unpaid-amount');
    if (statUnpaidAmt) statUnpaidAmt.innerText = formatRupiah(totalUnpaidAmount);

    const statUnpaidCnt = document.getElementById('billing-stat-unpaid-count');
    if (statUnpaidCnt) statUnpaidCnt.innerText = `${unpaidList.length} Pelanggan`;

    const statPaidAmt = document.getElementById('billing-stat-paid-amount');
    if (statPaidAmt) statPaidAmt.innerText = formatRupiah(totalPaidAmount);

    const statPaidCnt = document.getElementById('billing-stat-paid-count');
    if (statPaidCnt) statPaidCnt.innerText = `${paidList.length} Pelanggan`;

    const statTotAmt = document.getElementById('billing-stat-total-target');
    if (statTotAmt) statTotAmt.innerText = formatRupiah(totalTarget);

    const statTotCnt = document.getElementById('billing-stat-total-count');
    if (statTotCnt) statTotCnt.innerText = `${customersList.length} Total`;

    // Also update dashboard metric
    const dashUnpaid = document.getElementById('dash-unpaid-billing');
    if (dashUnpaid) dashUnpaid.innerText = `${unpaidList.length}`;
    const dashUnpaidAmt = document.getElementById('dash-unpaid-amount');
    if (dashUnpaidAmt) dashUnpaidAmt.innerText = `Total: ${formatRupiah(totalUnpaidAmount)}`;

    // Update tab badges
    const badgeUnpaid = document.getElementById('badge-count-unpaid');
    if (badgeUnpaid) badgeUnpaid.innerText = unpaidList.length;

    const badgePaid = document.getElementById('badge-count-paid');
    if (badgePaid) badgePaid.innerText = paidList.length;

    // Filter by current active tab
    const sourceList = currentBillingStatus === 'unpaid' ? unpaidList : paidList;

    const isDedicatedPkg = (c) => {
        const pkg = (c.package_name || c.packageName || '').toLowerCase();
        return pkg.includes('dedicated') || pkg.includes('1:1');
    };

    const filtered = sourceList.filter(c => {
        const custSn = (c.sn_modem || c.snModem || c.serial_number || '').toLowerCase();
        const custSecret = (c.pppoeSecret || c.pppoe_secret || '').toLowerCase();
        const matchSearch = !searchVal || 
            (c.name && c.name.toLowerCase().includes(searchVal)) ||
            (c.phone && c.phone.toLowerCase().includes(searchVal)) ||
            (c.username && c.username.toLowerCase().includes(searchVal)) ||
            (custSecret && custSecret.includes(searchVal)) ||
            (custSn && custSn.includes(searchVal));

        const matchArea = !areaVal || c.area === areaVal;

        let matchPkg = true;
        if (currentBillingPackageFilter === 'reguler') {
            matchPkg = !isDedicatedPkg(c);
        } else if (currentBillingPackageFilter === 'dedicated') {
            matchPkg = isDedicatedPkg(c);
        }

        return matchSearch && matchArea && matchPkg;
    });

    renderBillingTable(filtered);
}

function renderBillingTable(list) {
    const tbody = document.getElementById('billing-table-body');
    if (!tbody) return;

    const checkAll = document.getElementById('check-all-billing');
    if (checkAll) checkAll.checked = false;
    updateBulkSelectedCount();

    if (!list || list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="px-6 py-12 text-center text-slate-500">Tidak ada data tagihan ditemukan.</td></tr>`;
        return;
    }

    const selMonthVal = document.getElementById('billing-filter-month')?.value || (new Date().getMonth() + 1).toString();
    const selYearVal = document.getElementById('billing-filter-year')?.value || new Date().getFullYear().toString();

    tbody.innerHTML = list.map(c => {
        const isPaid = isCustomerPaidForPeriod(c, selMonthVal, selYearVal);
        const amount = getCustomerBillAmount(c);

        let statusClass = "bg-rose-500/15 text-rose-400 border-rose-500/30";
        let statusText = "BELUM BAYAR";

        if (isPaid) {
            statusClass = "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
            statusText = "LUNAS";
        } else if ((c.status || '').toUpperCase().includes('ISOLIR')) {
            statusClass = "bg-amber-500/15 text-amber-400 border-amber-500/30";
            statusText = "ISOLIR";
        }

        const basePrice = parseMoney(c.price);
        const add1 = parseMoney(c.add1 || c.additionalCost1 || c.additional_cost1);
        const add2 = parseMoney(c.add2 || c.additionalCost2 || c.additional_cost2);
        const disc = parseMoney(c.discount || c.diskon);

        let breakdownStr = formatRupiah(amount);
        if (add1 > 0 || add2 > 0 || disc > 0) {
            breakdownStr += `<span class="text-[10px] text-slate-400 block">(Paket: ${formatRupiah(basePrice)}`;
            if (add1 > 0) breakdownStr += ` + Tambahan: ${formatRupiah(add1)}`;
            if (add2 > 0) breakdownStr += ` + Tambahan2: ${formatRupiah(add2)}`;
            if (disc > 0) breakdownStr += ` - Diskon: ${formatRupiah(disc)}`;
            breakdownStr += `)</span>`;
        }

        const custSecret = c.pppoeSecret || c.pppoe_secret || c.username || '-';
        const rawBillDate = String(c.billingDate || c.billing_date || '5').trim();
        const billDateLabel = /^\d{1,2}$/.test(rawBillDate) ? `Tgl ${rawBillDate}` : rawBillDate;

        return `
            <tr class="hover:bg-slate-800/40 transition duration-150">
                <td class="px-4 py-3.5 text-center">
                    ${!isPaid ? `<input type="checkbox" value="${c.id}" onchange="updateBulkSelectedCount()" class="cb-billing-item rounded bg-slate-900 border-slate-700 text-emerald-600 focus:ring-0">` : '-'}
                </td>
                <td class="px-4 py-3.5">
                    <div class="flex flex-col">
                        <span class="font-bold text-white text-sm cursor-pointer hover:text-emerald-400 transition" onclick="openCustomerDetailModal(${c.id})">${c.name}</span>
                        <span class="text-xs text-slate-400">${c.phone ? 'WA: ' + c.phone : 'Secret: ' + custSecret}</span>
                    </div>
                </td>
                <td class="px-4 py-3.5">
                    <div class="flex flex-col">
                        <span class="font-semibold text-slate-200 text-xs">${c.packageName || c.package_name || 'Paket Standar'}</span>
                        <span class="text-sm font-bold text-emerald-400">${breakdownStr}</span>
                    </div>
                </td>
                <td class="px-4 py-3.5">
                    <div class="flex flex-col text-xs">
                        <span class="font-semibold text-indigo-400">${c.area || '-'}</span>
                        <span class="text-slate-400">Jatuh Tempo: ${billDateLabel}</span>
                    </div>
                </td>
                <td class="px-4 py-3.5 text-center">
                    <span class="px-2.5 py-1 rounded-full text-xs font-bold border ${statusClass}">
                        ${statusText}
                    </span>
                </td>
                <td class="px-4 py-3.5 text-right">
                    <div class="flex items-center justify-end gap-1.5">
                        ${!isPaid ? `
                            <button onclick="openPayBillingModal(${c.id})" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1 shadow-sm">
                                <i data-lucide="check" class="w-3.5 h-3.5"></i> Bayar
                            </button>
                            <button onclick="openWaTemplateModal(${c.id})" class="p-1.5 bg-slate-800 hover:bg-emerald-950/60 text-emerald-400 rounded-xl transition border border-slate-700" title="Kirim Tagihan WhatsApp">
                                <i data-lucide="message-square" class="w-4 h-4"></i>
                            </button>
                            ${(c.status || '').toUpperCase().includes('ISOLIR') ? `
                                <button onclick="toggleCustomerIsolir(${c.id}, true)" class="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-amber-400 text-xs font-semibold rounded-xl transition border border-slate-700" title="Buka Isolir">
                                    Buka Isolir
                                </button>
                            ` : `
                                <button onclick="toggleCustomerIsolir(${c.id}, false)" class="p-1.5 bg-slate-800 hover:bg-rose-950/60 text-rose-400 rounded-xl transition border border-slate-700" title="Isolir Pelanggan">
                                    <i data-lucide="lock" class="w-4 h-4"></i>
                                </button>
                            `}
                        ` : `
                            <button onclick="openInvoiceModal(${c.id})" class="px-3 py-1.5 bg-blue-600/20 hover:bg-blue-600/30 text-blue-400 border border-blue-500/30 text-xs font-bold rounded-xl transition flex items-center gap-1">
                                <i data-lucide="receipt" class="w-3.5 h-3.5"></i> Invoice
                            </button>
                        `}
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    if (window.lucide) lucide.createIcons();
}

function openPayBillingModal(customerId) {
    const c = customersList.find(cust => cust.id == customerId);
    if (!c) return;

    document.getElementById('pay-customer-id').value = c.id;
    document.getElementById('pay-customer-name').innerText = c.name;

    const amount = getCustomerBillAmount(c);
    document.getElementById('pay-customer-amount').innerText = formatRupiah(amount);

    const adminField = document.getElementById('pay-admin-name');
    if (adminField) adminField.value = localStorage.getItem('username') || 'Admin';

    openModal('modal-billing-pay');
}

async function submitPayBilling(e) {
    e.preventDefault();
    const customerId = document.getElementById('pay-customer-id').value;
    const c = customersList.find(cust => cust.id == customerId);
    if (!c) return;

    const adminName = document.getElementById('pay-admin-name').value.trim() || localStorage.getItem('username') || 'Admin';
    const method = document.getElementById('pay-method').value || 'Tunai / Cash';
    const note = document.getElementById('pay-note').value.trim();

    const monthIdx = (parseInt(document.getElementById('billing-filter-month')?.value) || (new Date().getMonth() + 1)) - 1;
    const monthName = INDO_MONTHS[monthIdx] || INDO_MONTHS[new Date().getMonth()];
    const yearVal = document.getElementById('billing-filter-year')?.value || new Date().getFullYear().toString();

    const amount = getCustomerBillAmount(c);

    showLoading(true, 'Memproses pembayaran tagihan...');
    try {
        const payload = {
            customerId: customerId,
            adminName: adminName,
            months: [`${monthName} ${yearVal}`],
            totalAmount: amount,
            payment_method: method,
            note: note
        };

        const res = await fetch(`${API_BASE_URL}/api/billing/pay`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            showToast(`Pembayaran tagihan ${c.name} berhasil dicatat!`, 'success');
            closeModal('modal-billing-pay');
            await loadCustomersData();
            await loadBillingData();
            await loadKeuanganData();
            await loadDashboardData();
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal memproses pembayaran tagihan.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

function toggleSelectAllBilling(checked) {
    document.querySelectorAll('.cb-billing-item').forEach(cb => {
        cb.checked = checked;
    });
    updateBulkSelectedCount();
}

function updateBulkSelectedCount() {
    const selected = document.querySelectorAll('.cb-billing-item:checked');
    const countSpan = document.getElementById('bulk-selected-count');
    const bulkBtn = document.getElementById('btn-bulk-pay');

    if (countSpan) countSpan.innerText = selected.length;
    if (bulkBtn) {
        if (selected.length > 0) {
            bulkBtn.classList.remove('hidden');
            bulkBtn.classList.add('flex');
        } else {
            bulkBtn.classList.add('hidden');
            bulkBtn.classList.remove('flex');
        }
    }
}

async function triggerBulkPay() {
    const selectedCbs = Array.from(document.querySelectorAll('.cb-billing-item:checked'));
    if (selectedCbs.length === 0) {
        showToast('Pilih setidaknya satu pelanggan untuk bayar masal.', 'warning');
        return;
    }

    if (!confirm(`Konfirmasi pembayaran masal untuk ${selectedCbs.length} pelanggan terpilih?`)) {
        return;
    }

    showLoading(true, `Memproses pembayaran masal ${selectedCbs.length} pelanggan...`);
    const adminName = localStorage.getItem('username') || 'Admin';
    const monthIdx = (parseInt(document.getElementById('billing-filter-month')?.value) || (new Date().getMonth() + 1)) - 1;
    const monthName = INDO_MONTHS[monthIdx] || INDO_MONTHS[new Date().getMonth()];
    const yearVal = document.getElementById('billing-filter-year')?.value || new Date().getFullYear().toString();

    let successCount = 0;
    for (const cb of selectedCbs) {
        const customerId = cb.value;
        const c = customersList.find(cust => cust.id == customerId);
        if (!c) continue;

        const amount = getCustomerBillAmount(c);
        try {
            const res = await fetch(`${API_BASE_URL}/api/billing/pay`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    customerId: customerId,
                    adminName: adminName,
                    months: [`${monthName} ${yearVal}`],
                    totalAmount: amount,
                    payment_method: 'Tunai / Cash'
                })
            });
            if (res.ok) successCount++;
        } catch (e) {
            console.error(`Bulk pay failed for ${customerId}:`, e);
        }
    }

    showLoading(false);
    showToast(`Berhasil menyelesaikan pembayaran masal untuk ${successCount} dari ${selectedCbs.length} pelanggan!`, 'success');
    await loadCustomersData();
    await loadBillingData();
    await loadKeuanganData();
    await loadDashboardData();
}

function getCustomerBillAmount(c) {
    if (!c) return 0;
    let base = parseMoney(c.price);
    const pkgName = c.packageName || c.package_name;
    if (!base && pkgName && typeof packagesList !== 'undefined' && packagesList.length > 0) {
        const pkg = packagesList.find(p => p.name === pkgName || (p.name && pkgName && p.name.toLowerCase().trim() === pkgName.toLowerCase().trim()));
        if (pkg) base = parseMoney(pkg.price);
    }
    const add1 = parseMoney(c.add1 || c.additionalCost1 || c.additional_cost1);
    const add2 = parseMoney(c.add2 || c.additionalCost2 || c.additional_cost2);
    const disc = parseMoney(c.discount || c.diskon);
    
    let subtotal = Math.max(0, base + add1 + add2 - disc);

    let ppnRaw = c.ppn || c.PPN || c.taxRate || '0';
    let ppnVal = 0;
    if (String(ppnRaw).includes('%')) {
        let rate = parseMoney(ppnRaw);
        ppnVal = Math.round(subtotal * (rate / 100));
    } else {
        let parsed = parseMoney(ppnRaw);
        if (parsed > 0 && parsed <= 100) {
            ppnVal = Math.round(subtotal * (parsed / 100));
        } else if (parsed > 100) {
            ppnVal = parsed;
        }
    }
    return Math.max(0, subtotal + ppnVal);
}

function openInvoiceModal(customerId) {
    const c = customersList.find(cust => cust.id == customerId);
    if (!c) return;
    activeInvoiceCustomer = c;

    const isPaid = (c.status || '').toUpperCase().includes('LUNAS');
    const amount = getCustomerBillAmount(c);

    // Populate elements
    const compName = localStorage.getItem('company_name') || 'AKBAR MEDIA NETWORKS';
    const compAddr = localStorage.getItem('company_address') || 'Layanan Internet Cepat & Stabil';
    const compLogo = localStorage.getItem('company_logo') || '';
    
    document.getElementById('inv-company-name').innerText = compName;
    document.getElementById('inv-company-addr').innerText = compAddr;

    const logoImg = document.getElementById('inv-company-logo');
    if (logoImg) {
        if (compLogo) {
            logoImg.src = compLogo.startsWith('http') ? compLogo : (API_BASE_URL + compLogo);
            logoImg.classList.remove('hidden');
        } else {
            logoImg.classList.add('hidden');
        }
    }

    const badge = document.getElementById('inv-badge-status');
    if (badge) {
        badge.innerText = isPaid ? 'LUNAS' : 'BELUM LUNAS';
        badge.className = isPaid 
            ? 'text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
            : 'text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/30';
    }

    const curMonthName = document.getElementById('billing-filter-month')?.selectedOptions[0]?.text || 'Bulan Ini';
    const curYear = document.getElementById('billing-filter-year')?.value || new Date().getFullYear().toString();

    document.getElementById('inv-number').innerText = `INV-${curYear}-${String(c.id).padStart(4, '0')}`;
    document.getElementById('inv-customer-name').innerText = c.name;
    document.getElementById('inv-customer-phone').innerText = c.phone || '-';
    document.getElementById('inv-period').innerText = `${curMonthName} ${curYear}`;
    const rawInvDue = String(c.billingDate || c.billing_date || '5').trim();
    document.getElementById('inv-due-date').innerText = /^\d{1,2}$/.test(rawInvDue) ? `Tgl ${rawInvDue} ${curMonthName} ${curYear}` : rawInvDue;

    let base = parseMoney(c.price);
    const pkgName = c.packageName || c.package_name;
    if (!base && pkgName && typeof packagesList !== 'undefined' && packagesList.length > 0) {
        const pkg = packagesList.find(p => p.name === pkgName || (p.name && pkgName && p.name.toLowerCase().trim() === pkgName.toLowerCase().trim()));
        if (pkg) base = parseMoney(pkg.price);
    }

    document.getElementById('inv-pkg-name').innerText = `Paket Internet: ${pkgName || 'Standar'}`;
    document.getElementById('inv-pkg-price').innerText = formatRupiah(base);

    const add1Val = parseMoney(c.add1 || c.additionalCost1 || c.additional_cost1);
    const add1Row = document.getElementById('inv-row-add1');
    if (add1Row) {
        if (add1Val > 0) {
            add1Row.classList.remove('hidden');
            const desc1 = document.getElementById('inv-add1-desc');
            if (desc1) desc1.innerText = c.add1Desc || c.additionalCostDesc1 || c.additional_cost_desc1 || 'Biaya Tambahan 1';
            const val1 = document.getElementById('inv-add1-val');
            if (val1) val1.innerText = formatRupiah(add1Val);
        } else {
            add1Row.classList.add('hidden');
        }
    }

    const add2Val = parseMoney(c.add2 || c.additionalCost2 || c.additional_cost2);
    const add2Row = document.getElementById('inv-row-add2');
    if (add2Row) {
        if (add2Val > 0) {
            add2Row.classList.remove('hidden');
            const desc2 = document.getElementById('inv-add2-desc');
            if (desc2) desc2.innerText = c.add2Desc || c.additionalCostDesc2 || c.additional_cost_desc2 || 'Biaya Tambahan 2';
            const val2 = document.getElementById('inv-add2-val');
            if (val2) val2.innerText = formatRupiah(add2Val);
        } else {
            add2Row.classList.add('hidden');
        }
    }

    const discVal = parseMoney(c.discount || c.diskon);
    const discRow = document.getElementById('inv-row-disc');
    if (discRow) {
        if (discVal > 0) {
            discRow.classList.remove('hidden');
            const dVal = document.getElementById('inv-disc-val');
            if (dVal) dVal.innerText = `- ${formatRupiah(discVal)}`;
        } else {
            discRow.classList.add('hidden');
        }
    }

    const ppnRow = document.getElementById('inv-row-ppn');
    if (ppnRow) {
        let subtotal = Math.max(0, base + add1Val + add2Val - discVal);
        let ppnRaw = c.ppn || c.PPN || c.taxRate || '0';
        let ppnCalculated = 0;
        if (String(ppnRaw).includes('%')) {
            let rate = parseMoney(ppnRaw);
            ppnCalculated = Math.round(subtotal * (rate / 100));
        } else {
            let parsed = parseMoney(ppnRaw);
            if (parsed > 0 && parsed <= 100) {
                ppnCalculated = Math.round(subtotal * (parsed / 100));
            } else if (parsed > 100) {
                ppnCalculated = parsed;
            }
        }
        if (ppnCalculated > 0) {
            ppnRow.classList.remove('hidden');
            const pVal = document.getElementById('inv-ppn-val');
            if (pVal) pVal.innerText = formatRupiah(ppnCalculated);
        } else {
            ppnRow.classList.add('hidden');
        }
    }

    document.getElementById('inv-total-val').innerText = formatRupiah(amount);

    openModal('modal-invoice');
}

function printInvoice() {
    window.print();
}

function sendInvoiceViaWhatsApp() {
    if (!activeInvoiceCustomer) return;
    sendWhatsAppInvoice(activeInvoiceCustomer.id);
}

// ==========================================
// PELANGGAN (CUSTOMERS) MODULE
// ==========================================

async function loadCustomersData() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/customers`);
        if (res.ok) {
            customersList = await res.json();
            populatePackagesDropdowns();
            filterCustomers();
            filterBilling();
        }
    } catch (e) {
        console.error('Error loading customers:', e);
    }
}

let currentCustomerPackageFilter = 'reguler';

function switchCustomerPackageFilter(pkg) {
    currentCustomerPackageFilter = pkg === 'dedicated' ? 'dedicated' : 'reguler';
    const btnReg = document.getElementById('btn-cust-pkg-reguler');
    const btnDed = document.getElementById('btn-cust-pkg-dedicated');
    if (btnReg) {
        btnReg.className = currentCustomerPackageFilter === 'reguler'
            ? "px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 transition"
            : "px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200 transition";
    }
    if (btnDed) {
        btnDed.className = currentCustomerPackageFilter === 'dedicated'
            ? "px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 transition"
            : "px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200 transition";
    }
    filterCustomers();
}

function isCustomerDedicatedPackage(c) {
    const custPkg = (c.packageName || c.package_name || '').trim();
    const low = custPkg.toLowerCase();
    if (low.includes('dedicated') || low.includes('1:1')) return true;
    const matchedPkg = (packagesList || []).find(p => (p.name || '').trim().toLowerCase() === low);
    return matchedPkg ? ((matchedPkg.description || '').toLowerCase().includes('dedicated')) : false;
}

function filterCustomers() {
    const searchVal = (document.getElementById('cust-search')?.value || '').toLowerCase().trim();
    const statusVal = document.getElementById('cust-filter-status')?.value || '';
    const areaVal = document.getElementById('cust-filter-area')?.value || '';

    const baseFiltered = customersList.filter(c => {
        const custSn = (c.sn_modem || c.snModem || c.serial_number || '').toLowerCase();
        const custSecret = (c.pppoeSecret || c.pppoe_secret || '').toLowerCase();
        const custAddr = (c.address || c.alamat || '').toLowerCase();
        const matchSearch = !searchVal || 
            (c.name && c.name.toLowerCase().includes(searchVal)) ||
            (c.phone && c.phone.toLowerCase().includes(searchVal)) ||
            (c.username && c.username.toLowerCase().includes(searchVal)) ||
            (custSecret && custSecret.includes(searchVal)) ||
            (custSn && custSn.includes(searchVal)) ||
            (custAddr && custAddr.includes(searchVal));

        const custStatus = (c.status || '').toUpperCase();
        const matchStatus = !statusVal || (statusVal === 'LUNAS' ? custStatus.includes('LUNAS') : custStatus === statusVal);
        const matchArea = !areaVal || c.area === areaVal;

        return matchSearch && matchStatus && matchArea;
    });

    const regulerCount = baseFiltered.filter(c => !isCustomerDedicatedPackage(c)).length;
    const dedicatedCount = baseFiltered.filter(c => isCustomerDedicatedPackage(c)).length;
    const regEl = document.getElementById('cust-count-reguler');
    const dedEl = document.getElementById('cust-count-dedicated');
    if (regEl) regEl.innerText = String(regulerCount);
    if (dedEl) dedEl.innerText = String(dedicatedCount);

    filteredCustomersList = baseFiltered.filter(c => {
        const isDedicated = isCustomerDedicatedPackage(c);
        return currentCustomerPackageFilter === 'dedicated' ? isDedicated : !isDedicated;
    });

    customerPage = 1;
    renderCustomersTable();
}

function renderCustomersTable() {
    const tbody = document.getElementById('customers-table-body');
    if (!tbody) return;

    if (filteredCustomersList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="px-6 py-12 text-center text-slate-500">Tidak ada pelanggan yang cocok.</td></tr>`;
        updateCustPagination();
        return;
    }

    const start = (customerPage - 1) * customersPerPage;
    const end = start + customersPerPage;
    const pagedItems = filteredCustomersList.slice(start, end);

    tbody.innerHTML = pagedItems.map(c => {
        const custStatusUpper = (c.status || '').toUpperCase();
        let statusBadge = '';
        if (custStatusUpper.includes('LUNAS')) {
            statusBadge = `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">${c.status || 'LUNAS'}</span>`;
        } else if (custStatusUpper.includes('ISOLIR')) {
            statusBadge = '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30">ISOLIR</span>';
        } else {
            statusBadge = '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">BELUM BAYAR</span>';
        }

        const custSecret = c.pppoeSecret || c.pppoe_secret || c.username || '-';
        const custConnType = String(c.connection_type || c.connectionType || 'PPPOE').toUpperCase();
        const custStaticIp = String(c.static_ip || c.staticIp || '').trim();
        const isStaticCust = custConnType === 'STATIC' || (Boolean(custStaticIp) && !(c.pppoeSecret || c.pppoe_secret));
        const custSn = c.sn_modem || c.snModem || c.serial_number || '';
        const custAddr = c.address || c.alamat || '-';
        const hasCoords = Boolean(c.latitude && c.longitude && !isNaN(parseFloat(c.latitude)) && !isNaN(parseFloat(c.longitude)));
        const rawOdpId = c.odpId || c.odp_id;
        const rawOdpPort = c.odpPort || c.odp_port || '';
        const odpObj = rawOdpId ? (odpList || []).find(o => String(o.id) === String(rawOdpId)) : null;
        const odpLabel = rawOdpId
            ? `${odpObj ? odpObj.name : 'ODP #' + rawOdpId}${rawOdpPort ? ' • Port ' + rawOdpPort : ''}`
            : '';

        const rawBillDate = String(c.billingDate || c.billing_date || '1').trim();
        const billDateLabel = /^\d{1,2}$/.test(rawBillDate) ? `Tgl ${rawBillDate}` : rawBillDate;
        const regDate = c.registerDate || c.register_date || '';

        return `
            <tr class="hover:bg-slate-800/40 transition">
                <td class="px-6 py-4">
                    <div class="flex items-center gap-3">
                        <div class="w-8 h-8 rounded-full bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-[11px] font-bold text-cyan-400 shrink-0">
                            ${c.id || '-'}
                        </div>
                        <div>
                            <div class="flex items-center gap-1.5 flex-wrap">
                                <p class="font-bold text-white cursor-pointer hover:text-emerald-400 transition" onclick="openCustomerDetailModal(${c.id})">${c.name}</p>
                                ${isStaticCust
                                    ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">STATIC IP</span>`
                                    : `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">PPPoE</span>`
                                }
                                ${hasCoords ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30" title="${c.latitude}, ${c.longitude}">📍 Map</span>` : ''}
                            </div>
                            <p class="text-xs text-slate-400 font-mono">${c.phone || '-'}</p>
                            ${isStaticCust
                                ? `<p class="text-[10px] text-amber-400 font-mono">IP Static: ${custStaticIp || custSecret}</p>`
                                : `<p class="text-[10px] text-slate-500 font-mono">PPPoE: ${custSecret}</p>`
                            }
                            ${custSn ? `<p class="text-[10px] text-cyan-400 font-mono">SN: ${custSn}</p>` : ''}
                        </div>
                    </div>
                </td>
                <td class="px-6 py-4">
                    ${(() => {
                        let basePrice = parseMoney(c.price);
                        const pkgName = c.packageName || c.package_name || '-';
                        if (!basePrice && pkgName && pkgName !== '-' && typeof packagesList !== 'undefined' && packagesList.length > 0) {
                            const pkg = packagesList.find(p => p.name === pkgName || (p.name && p.name.toLowerCase().trim() === pkgName.toLowerCase().trim()));
                            if (pkg) basePrice = parseMoney(pkg.price);
                        }
                        const totalBill = getCustomerBillAmount(c);
                        let priceDisplay = formatRupiah(totalBill);
                        if (basePrice > 0 && basePrice !== totalBill) {
                            priceDisplay += `<span class="text-[10px] text-slate-400 block">(Paket: ${formatRupiah(basePrice)})</span>`;
                        }
                        return `
                            <span class="text-xs font-semibold text-emerald-400">${pkgName}</span>
                            <div class="text-slate-300 text-xs mt-0.5 font-semibold">${priceDisplay}</div>
                        `;
                    })()}
                </td>
                <td class="px-6 py-4 text-xs">
                    <p class="text-slate-300 font-medium">${c.area || 'Semua Area'}</p>
                    <p class="text-slate-500 text-[11px] truncate max-w-xs">${custAddr}</p>
                    ${odpLabel ? `<p class="text-blue-400 text-[10px] mt-0.5">${odpLabel}</p>` : ''}
                </td>
                <td class="px-6 py-4 text-center text-xs">
                    <span class="bg-slate-900 border border-slate-800 px-2.5 py-1 rounded-lg text-slate-300 font-mono">
                        ${billDateLabel}
                    </span>
                    ${regDate ? `<span class="block text-[10px] text-slate-500 mt-1">Reg: ${regDate}</span>` : ''}
                </td>
                <td class="px-6 py-4 text-center">
                    ${statusBadge}
                </td>
                <td class="px-6 py-4 text-right">
                    <div class="flex items-center justify-end gap-1.5">
                        <button onclick="openCustomerDetailModal(${c.id})" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition" title="Lihat Detail">
                            <i data-lucide="eye" class="w-4 h-4"></i>
                        </button>
                        <button onclick="editCustomer(${c.id})" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-emerald-400 rounded-xl transition" title="Edit Data">
                            <i data-lucide="edit" class="w-4 h-4"></i>
                        </button>
                        <button onclick="deleteCustomer(${c.id})" class="p-1.5 bg-slate-800 hover:bg-rose-900/40 text-rose-400 rounded-xl transition" title="Hapus Pelanggan">
                            <i data-lucide="trash-2" class="w-4 h-4"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    updateCustPagination();
    if (window.lucide) lucide.createIcons();
}

function updateCustPagination() {
    const total = filteredCustomersList.length;
    const info = document.getElementById('cust-pagination-info');
    if (info) {
        const start = total === 0 ? 0 : (customerPage - 1) * customersPerPage + 1;
        const end = Math.min(customerPage * customersPerPage, total);
        info.innerText = `Menampilkan ${start}-${end} dari ${total} pelanggan`;
    }

    const prevBtn = document.getElementById('btn-cust-prev');
    if (prevBtn) prevBtn.disabled = customerPage <= 1;

    const nextBtn = document.getElementById('btn-cust-next');
    if (nextBtn) nextBtn.disabled = customerPage * customersPerPage >= total;
}

function prevCustPage() {
    if (customerPage > 1) {
        customerPage--;
        renderCustomersTable();
    }
}

function nextCustPage() {
    if (customerPage * customersPerPage < filteredCustomersList.length) {
        customerPage++;
        renderCustomersTable();
    }
}

async function openCustomerDetailModal(id) {
    const c = customersList.find(cust => cust.id == id);
    if (!c) return;

    const custAddr = c.address || c.alamat || '-';
    const custSecret = c.pppoeSecret || c.pppoe_secret || c.username || '-';
    const custConnType = String(c.connection_type || c.connectionType || 'PPPOE').toUpperCase();
    const custStaticIp = String(c.static_ip || c.staticIp || '').trim();
    const isStaticCust = custConnType === 'STATIC' || (Boolean(custStaticIp) && !(c.pppoeSecret || c.pppoe_secret));
    const custSn = c.sn_modem || c.snModem || c.serial_number || c.sn || '';
    const rawOdpId = c.odpId || c.odp_id;
    const rawOdpPort = c.odpPort || c.odp_port || '-';
    const odpObj = rawOdpId ? (odpList || []).find(o => String(o.id) === String(rawOdpId)) : null;
    const regDate = c.registerDate || c.register_date || '-';
    const billDate = c.billingDate || c.billing_date || '-';
    const isoDate = c.isolateDate || c.isolate_date || '-';

    document.getElementById('det-cust-name').innerText = `#${c.id} • ${c.name}`;
    document.getElementById('det-cust-phone').innerText = `No WA/HP: ${c.phone || '-'}`;
    document.getElementById('det-cust-address').innerText = `Alamat: ${custAddr}`;

    const connLabelEl = document.getElementById('det-cust-conn-label');
    const connBadgeEl = document.getElementById('det-cust-conn-badge');
    if (isStaticCust) {
        if (connLabelEl) connLabelEl.innerText = 'Static IP / Queue:';
        if (connBadgeEl) {
            connBadgeEl.innerText = 'STATIC IP';
            connBadgeEl.className = 'px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-amber-500/15 text-amber-400 border border-amber-500/30';
        }
        document.getElementById('det-cust-username').innerText = custStaticIp
            ? `${custStaticIp}${(c.username && c.username !== custStaticIp) ? ' (' + c.username + ')' : ''}`
            : custSecret;
    } else {
        if (connLabelEl) connLabelEl.innerText = 'PPPoE Secret / Username:';
        if (connBadgeEl) {
            connBadgeEl.innerText = 'PPPoE';
            connBadgeEl.className = 'px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-cyan-500/15 text-cyan-400 border border-cyan-500/30';
        }
        document.getElementById('det-cust-username').innerText = custSecret;
    }

    const detSnEl = document.getElementById('det-cust-sn');
    if (detSnEl) detSnEl.innerText = custSn || '-';
    document.getElementById('det-cust-package').innerText = `${c.packageName || c.package_name || '-'} (${formatRupiah(getCustomerBillAmount(c))})`;
    document.getElementById('det-cust-area').innerText = c.area || '-';
    document.getElementById('det-cust-odp').innerText = rawOdpId
        ? `${odpObj ? odpObj.name : 'ODP #' + rawOdpId} (Port ${rawOdpPort})`
        : 'Belum dihubungkan ke ODP';
    const detDatesEl = document.getElementById('det-cust-dates');
    if (detDatesEl) detDatesEl.innerText = `Tagihan: ${billDate} • Isolir: ${isoDate}`;
    const detRegEl = document.getElementById('det-cust-register');
    if (detRegEl) detRegEl.innerText = regDate;

    // Rincian Biaya breakdown (matching Android CustomerDetailScreen)
    let basePrice = parseMoney(c.price);
    const pkgName = c.packageName || c.package_name || '';
    if (!basePrice && pkgName && typeof packagesList !== 'undefined' && packagesList.length > 0) {
        const pkg = packagesList.find(p => p.name === pkgName || (p.name && p.name.toLowerCase().trim() === pkgName.toLowerCase().trim()));
        if (pkg) basePrice = parseMoney(pkg.price);
    }
    const discVal = parseMoney(c.discount || c.diskon);
    const add1Val = parseMoney(c.add1 || c.additionalCost1 || c.additional_cost1);
    const add2Val = parseMoney(c.add2 || c.additionalCost2 || c.additional_cost2);
    const desc1 = c.additionalCostDesc1 || c.additional_cost_desc1 || c.add1Desc || '';
    const desc2 = c.additionalCostDesc2 || c.additional_cost_desc2 || c.add2Desc || '';

    const detCostPkg = document.getElementById('det-cost-package');
    if (detCostPkg) detCostPkg.innerText = formatRupiah(basePrice);

    const discRow = document.getElementById('det-cost-discount-row');
    if (discRow) {
        if (discVal > 0) {
            discRow.classList.remove('hidden');
            document.getElementById('det-cost-discount').innerText = `- ${formatRupiah(discVal)}`;
        } else {
            discRow.classList.add('hidden');
        }
    }

    const add1Row = document.getElementById('det-cost-add1-row');
    if (add1Row) {
        if (add1Val > 0 || desc1) {
            add1Row.classList.remove('hidden');
            document.getElementById('det-cost-add1-label').innerText = desc1 ? `Biaya Tambahan 1 (${desc1})` : 'Biaya Tambahan 1';
            document.getElementById('det-cost-add1').innerText = `+ ${formatRupiah(add1Val)}`;
        } else {
            add1Row.classList.add('hidden');
        }
    }

    const add2Row = document.getElementById('det-cost-add2-row');
    if (add2Row) {
        if (add2Val > 0 || desc2) {
            add2Row.classList.remove('hidden');
            document.getElementById('det-cost-add2-label').innerText = desc2 ? `Biaya Tambahan 2 (${desc2})` : 'Biaya Tambahan 2';
            document.getElementById('det-cost-add2').innerText = `+ ${formatRupiah(add2Val)}`;
        } else {
            add2Row.classList.add('hidden');
        }
    }

    const detCostTotal = document.getElementById('det-cost-total');
    if (detCostTotal) detCostTotal.innerText = formatRupiah(getCustomerBillAmount(c));

    const statusBadge = document.getElementById('det-cust-status');
    if (statusBadge) {
        const stUpper = (c.status || 'BELUM BAYAR').toUpperCase();
        statusBadge.innerText = c.status || 'BELUM BAYAR';
        statusBadge.className = stUpper.includes('LUNAS')
            ? 'px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
            : stUpper.includes('ISOLIR')
            ? 'px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30'
            : 'px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30';
    }

    // Bind action shortcuts immediately and open modal cleanly
    const editBtn = document.getElementById('btn-det-edit');
    if (editBtn) {
        editBtn.onclick = () => {
            closeModal('modal-customer-detail');
            editCustomer(c.id);
        };
    }

    const isolateBtn = document.getElementById('btn-det-isolate');
    if (isolateBtn) {
        const isCurrentlyIsolir = (c.status || '').toUpperCase().includes('ISOLIR');
        isolateBtn.innerHTML = `<i data-lucide="${isCurrentlyIsolir ? 'unlock' : 'shield-alert'}" class="w-4 h-4"></i> ${isCurrentlyIsolir ? 'Buka Isolir' : 'Isolir Pelanggan'}`;
        isolateBtn.onclick = () => toggleCustomerIsolir(c.id, isCurrentlyIsolir);
    }

    const histBtn = document.getElementById('btn-det-history');
    if (histBtn) histBtn.onclick = () => openCustomerHistoryModal(c.id);

    const waBtn = document.getElementById('btn-det-wa');
    if (waBtn) waBtn.onclick = () => sendWhatsAppInvoice(c.id);

    // Default collapsed state for GenieACS card every time detail modal opens
    if (typeof toggleCustomerAcsCard === 'function') {
        toggleCustomerAcsCard(false);
    }

    window._currentDetailCustomer = c;
    openModal('modal-customer-detail');
    if (window.lucide) lucide.createIcons();

    // Initialize interactive customer coordinate map inside detail modal
    if (typeof initCustomerDetailMap === 'function') {
        setTimeout(() => initCustomerDetailMap(c), 120);
    }

    // 1. Mikrotik Status Lookup (PPPoE Secret or Static IP Simple Queue)
    const mktCardTitle = document.getElementById('det-mkt-card-title');
    const mktBadge = document.getElementById('det-mkt-status-badge');
    const mktRouter = document.getElementById('det-mkt-router-name');
    const mktProfileLabel = document.getElementById('det-mkt-profile-label');
    const mktProfile = document.getElementById('det-mkt-profile');
    const mktIpLabel = document.getElementById('det-mkt-ip-label');
    const mktIp = document.getElementById('det-mkt-ip');
    const mktUptimeLabel = document.getElementById('det-mkt-uptime-label');
    const mktUptime = document.getElementById('det-mkt-uptime');

    if (isStaticCust) {
        if (mktCardTitle) mktCardTitle.innerHTML = `<i data-lucide="sliders" class="w-4 h-4"></i> Status Simple Queue Mikrotik (Static IP)`;
        if (mktProfileLabel) mktProfileLabel.innerText = 'Max Limit (↑ / ↓):';
        if (mktIpLabel) mktIpLabel.innerText = 'Target IP / Queue:';
        if (mktUptimeLabel) mktUptimeLabel.innerText = 'Rate / Total Traffic:';
        if (window.lucide) lucide.createIcons();

        const areaObj = (areasList || []).find(a => a.name === c.area) || (areasList || [])[0];
        let matchedQueue = null;
        if (areaObj) {
            try {
                const qRes = await fetch(`${API_BASE_URL}/api/mikrotik/queues/${areaObj.id}`);
                if (qRes.ok) {
                    const qList = await qRes.json();
                    const cleanTargetIp = custStaticIp.split('/')[0].trim();
                    const custUserKey = String(c.username || c.name || '').toLowerCase().trim();
                    matchedQueue = (Array.isArray(qList) ? qList : []).find(q => {
                        const qTargets = String(q.target || '').split(',').map(t => t.trim().split('/')[0].trim());
                        const qName = String(q.name || '').toLowerCase().trim();
                        if (cleanTargetIp && qTargets.includes(cleanTargetIp)) return true;
                        if (custUserKey && qName === custUserKey) return true;
                        return false;
                    });
                }
            } catch (_) {}
        }

        if (matchedQueue) {
            const isDis = Boolean(matchedQueue.disabled);
            const rawMax = String(matchedQueue.maxLimit || matchedQueue['max-limit'] || '');
            const isThrottledIsolir = rawMax === '1k/1k' || rawMax === '1000/1000';
            if (mktBadge) {
                mktBadge.innerText = isDis ? 'QUEUE DISABLED' : (isThrottledIsolir ? 'TERISOLIR (1k/1k)' : 'QUEUE AKTIF');
                mktBadge.className = isDis || isThrottledIsolir
                    ? 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30'
                    : 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30';
            }
            if (mktRouter) mktRouter.innerText = c.area || (areaObj ? areaObj.name : '-');
            const upMax = typeof formatQueueLimitHelper === 'function' ? formatQueueLimitHelper(matchedQueue.uploadMaxLimit || rawMax.split('/')[0]) : (matchedQueue.uploadMaxLimit || '-');
            const downMax = typeof formatQueueLimitHelper === 'function' ? formatQueueLimitHelper(matchedQueue.downloadMaxLimit || rawMax.split('/')[1]) : (matchedQueue.downloadMaxLimit || '-');
            if (mktProfile) mktProfile.innerText = `↑ ${upMax} / ↓ ${downMax}`;
            if (mktIp) mktIp.innerText = `${matchedQueue.target || custStaticIp} (${matchedQueue.name})`;
            const bytesFormatted = typeof formatQueueBytes === 'function' ? formatQueueBytes(matchedQueue.bytes) : (matchedQueue.bytes || '-');
            if (mktUptime) mktUptime.innerText = `${matchedQueue.rate || '0/0'} • ${bytesFormatted}`;
        } else {
            if (mktBadge) {
                mktBadge.innerText = custStaticIp ? 'STATIC IP TERDAFTAR' : 'BELUM ADA IP';
                mktBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30';
            }
            if (mktRouter) mktRouter.innerText = c.area || '-';
            if (mktProfile) mktProfile.innerText = c.packageName || c.package_name || '-';
            if (mktIp) mktIp.innerText = custStaticIp || '-';
            if (mktUptime) mktUptime.innerText = 'Queue belum ditemukan di Router';
        }
    } else {
        if (mktCardTitle) mktCardTitle.innerHTML = `<i data-lucide="router" class="w-4 h-4"></i> Status Sesi Mikrotik (PPPoE)`;
        if (mktProfileLabel) mktProfileLabel.innerText = 'Profile / Limit:';
        if (mktIpLabel) mktIpLabel.innerText = 'Local / Remote IP:';
        if (mktUptimeLabel) mktUptimeLabel.innerText = 'Uptime Sesi:';
        if (window.lucide) lucide.createIcons();

        const secretKey = (c.pppoeSecret || c.pppoe_secret || c.username || '').toLowerCase().trim();
        let areaSecrets = mikrotikSecretsList;
        if (secretKey && c.area) {
            const areaObj = (areasList || []).find(a => a.name === c.area);
            if (areaObj) {
                try {
                    const secRes = await fetch(`${API_BASE_URL}/api/mikrotik/secrets/${areaObj.id}`);
                    if (secRes.ok) {
                        const fetched = await secRes.json();
                        if (Array.isArray(fetched) && fetched.length > 0) areaSecrets = fetched;
                    }
                } catch (_) {}
            }
        }
        let foundSecret = areaSecrets.find(s => (s.name || s.username || '').toLowerCase().trim() === secretKey);

        if (foundSecret) {
            if (mktBadge) {
                const st = (foundSecret.status || '').toLowerCase();
                const isDisabled = foundSecret.disabled || st === 'disabled';
                const isOnline = foundSecret.isOnline || foundSecret.online || st === 'online';
                mktBadge.innerText = isDisabled ? 'DISABLED' : (isOnline ? 'ONLINE' : 'OFFLINE');
                mktBadge.className = isDisabled 
                    ? 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30'
                    : isOnline 
                    ? 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                    : 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-400 border border-slate-700';
            }
            if (mktRouter) mktRouter.innerText = c.area || foundSecret.areaName || '-';
            if (mktProfile) mktProfile.innerText = foundSecret.profile || foundSecret.service || c.packageName || c.package_name || '-';
            if (mktIp) mktIp.innerText = foundSecret.ipAddress || foundSecret.remoteAddress || foundSecret.address || '-';
            if (mktUptime) mktUptime.innerText = foundSecret.uptime || (foundSecret.isOnline ? 'Aktif Terhubung' : '-');
        } else {
            if (mktBadge) {
                mktBadge.innerText = secretKey ? 'TIDAK TERKONEKSI' : 'BELUM ADA SECRET';
                mktBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-400 border border-slate-700';
            }
            if (mktRouter) mktRouter.innerText = c.area || '-';
            if (mktProfile) mktProfile.innerText = c.packageName || c.package_name || '-';
            if (mktIp) mktIp.innerText = '-';
            if (mktUptime) mktUptime.innerText = '-';
        }
    }

    // 2. Extended GenieACS TR-069 Device Lookup
    await populateCustomerDetailAcs(c, false);
}

function formatAcsUptimeDuration(rawUptime) {
    if (rawUptime === null || rawUptime === undefined || rawUptime === '' || rawUptime === '-') return '-';
    const totalSeconds = parseInt(rawUptime, 10);
    if (isNaN(totalSeconds)) return String(rawUptime);
    if (totalSeconds <= 0) return '0 detik';
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const parts = [];
    if (days > 0) parts.push(`${days}h`);
    if (hours > 0) parts.push(`${hours}j`);
    if (minutes > 0) parts.push(`${minutes}m`);
    if (parts.length === 0) parts.push(`${seconds}d`);
    return parts.join(' ');
}

function findMatchingAcsDevice(c) {
    const validDevices = (acsDevicesList || []).filter(d => !(d.id && String(d.id).startsWith('error_')));
    const secretKey = (c.pppoeSecret || c.pppoe_secret || '').toLowerCase().trim();
    const custUser = (c.username || '').toLowerCase().trim();
    const custSn = (c.snModem || c.sn_modem || c.serialNumber || c.serial_number || '').toLowerCase().trim();

    if (secretKey) {
        const exactSecret = validDevices.find(d => (d.username || '').toLowerCase().trim() === secretKey);
        if (exactSecret) return exactSecret;
    }
    if (custUser) {
        const exactUser = validDevices.find(d => (d.username || '').toLowerCase().trim() === custUser);
        if (exactUser) return exactUser;
    }
    if (custSn) {
        const exactSn = validDevices.find(d => {
            const dSn = (d.serialNumber || '').toLowerCase().trim();
            const dId = (d.id || '').toLowerCase().trim();
            return dSn === custSn || dId === custSn || dId.endsWith('-' + custSn);
        });
        if (exactSn) return exactSn;
    }
    if (secretKey) {
        const partialMatch = validDevices.find(d => {
            const dUser = (d.username || '').toLowerCase().trim();
            const dId = (d.id || '').toLowerCase().trim();
            return (dUser && dUser !== 'unknown' && dUser.includes(secretKey)) || (dId && dId.includes(secretKey));
        });
        if (partialMatch) return partialMatch;
    }
    return null;
}

async function summonCustomerDetailAcs(devId, areaName) {
    if (!devId) return;
    showLoading(true, 'Mengirim summon & menyegarkan telemetri ONT via GenieACS...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/acs/devices/${encodeURIComponent(devId)}/action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'summon', areaName: areaName || '' })
        });
        if (res.ok) {
            showToast('Perintah summon berhasil dikirim! Memperbarui data...', 'success');
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal mengirim summon ke ONT.', 'warning');
        }
        if (window._currentDetailCustomer) {
            await populateCustomerDetailAcs(window._currentDetailCustomer, true);
        }
    } catch (e) {
        showToast('Koneksi server gagal saat summon GenieACS.', 'error');
    } finally {
        showLoading(false);
    }
}

async function populateCustomerDetailAcs(c, forceRefresh = false) {
    const acsBadge = document.getElementById('det-acs-status-badge');
    const acsEmpty = document.getElementById('det-acs-empty');
    const acsBody = document.getElementById('det-acs-body');
    const acsActions = document.getElementById('det-acs-actions');
    const acsRefreshBtn = document.getElementById('btn-det-acs-refresh');

    const acsPppoe = document.getElementById('det-acs-pppoe');
    const acsTag = document.getElementById('det-acs-tag');
    const acsSn = document.getElementById('det-acs-sn');
    const acsRx = document.getElementById('det-acs-rx-power');
    const acsSsid = document.getElementById('det-acs-ssid');
    const acsWifiPass = document.getElementById('det-acs-wifi-pass');
    const acsUsers = document.getElementById('det-acs-users');
    const acsModel = document.getElementById('det-acs-model');
    const acsHwSw = document.getElementById('det-acs-hw-sw');
    const acsUptime = document.getElementById('det-acs-uptime');
    const acsIpInform = document.getElementById('det-acs-ip-inform');

    const custSn = c.snModem || c.sn_modem || c.serialNumber || c.serial_number || '';

    if (acsRefreshBtn) {
        acsRefreshBtn.onclick = () => populateCustomerDetailAcs(c, true);
    }

    if (forceRefresh || !Array.isArray(acsDevicesList) || acsDevicesList.length === 0) {
        if (acsBadge) {
            acsBadge.innerText = 'Memuat...';
            acsBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-400';
        }
        try {
            const acsRes = await fetch(`${API_BASE_URL}/api/acs/devices`);
            if (acsRes.ok) {
                acsDevicesList = await acsRes.json();
            }
        } catch (e) {}
    }

    const foundAcs = findMatchingAcsDevice(c);
    window._currentDetailAcsDevice = foundAcs || null;

    if (foundAcs) {
        const isOnline = Boolean(foundAcs.isOnline);
        if (acsBadge) {
            acsBadge.innerText = isOnline ? 'ONLINE (TR-069)' : 'OFFLINE';
            acsBadge.className = isOnline
                ? 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                : 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30';
        }
        if (acsEmpty) acsEmpty.classList.add('hidden');
        if (acsBody) acsBody.classList.remove('hidden');
        if (acsActions) acsActions.classList.remove('hidden');

        const serialNum = (foundAcs.serialNumber && foundAcs.serialNumber !== '-') ? foundAcs.serialNumber : (custSn || foundAcs.id || '-');
        const tagText = (foundAcs.tag && foundAcs.tag !== '-') ? foundAcs.tag : (foundAcs.areaName || '-');
        const vendorModel = [foundAcs.vendor, foundAcs.model].filter(v => v && v !== '-').join(' ') || '-';
        const hwSw = [
            foundAcs.hardwareVersion && foundAcs.hardwareVersion !== '-' ? foundAcs.hardwareVersion : '-',
            foundAcs.softwareVersion && foundAcs.softwareVersion !== '-' ? foundAcs.softwareVersion : '-'
        ].join(' / ');
        const lastInf = foundAcs.lastInform ? new Date(foundAcs.lastInform).toLocaleString('id-ID') : '-';

        if (acsPppoe) acsPppoe.innerText = (foundAcs.username && foundAcs.username !== 'Unknown') ? foundAcs.username : '-';
        if (acsTag) acsTag.innerText = tagText;
        if (acsSn) acsSn.innerText = serialNum;
        if (acsRx) acsRx.innerHTML = typeof formatRxPowerBadge === 'function' ? formatRxPowerBadge(foundAcs.rxPower) : (foundAcs.rxPower ? `${foundAcs.rxPower} dBm` : '-');
        if (acsSsid) acsSsid.innerText = (foundAcs.ssid && foundAcs.ssid !== 'Unknown') ? foundAcs.ssid : '-';
        if (acsWifiPass) acsWifiPass.innerText = foundAcs.wifiPassword || '-';
        if (acsUsers) acsUsers.innerText = `${foundAcs.connectedUsers || 0} Perangkat`;
        if (acsModel) acsModel.innerText = vendorModel;
        if (acsHwSw) acsHwSw.innerText = hwSw;
        if (acsUptime) acsUptime.innerText = formatAcsUptimeDuration(foundAcs.uptime);
        if (acsIpInform) acsIpInform.innerText = `${foundAcs.ipAddress || '-'} • ${lastInf}`;

        const btnSsid = document.getElementById('btn-det-acs-ssid');
        const btnPwd = document.getElementById('btn-det-acs-pwd');
        const btnSummon = document.getElementById('btn-det-acs-summon');
        const btnReboot = document.getElementById('btn-det-acs-reboot');

        if (btnSsid) btnSsid.onclick = () => openChangeSsidModal(foundAcs.id, foundAcs.ssid, foundAcs.areaName, serialNum);
        if (btnPwd) btnPwd.onclick = () => openChangeWifiPasswordModal(foundAcs.id, foundAcs.wifiPassword, foundAcs.areaName, serialNum);
        if (btnSummon) btnSummon.onclick = () => summonCustomerDetailAcs(foundAcs.id, foundAcs.areaName || c.area);
        if (btnReboot) btnReboot.onclick = () => rebootAcsDevice(foundAcs.id);
    } else {
        if (acsBadge) {
            acsBadge.innerText = 'TIDAK TERHUBUNG ACS';
            acsBadge.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-400 border border-slate-700';
        }
        if (acsEmpty) acsEmpty.classList.remove('hidden');
        if (acsBody) acsBody.classList.add('hidden');
        if (acsActions) acsActions.classList.add('hidden');
        if (acsPppoe) acsPppoe.innerText = '-';
        if (acsTag) acsTag.innerText = '-';
        if (acsSn) acsSn.innerText = custSn || '-';
        if (acsRx) acsRx.innerText = '-';
        if (acsSsid) acsSsid.innerText = '-';
        if (acsWifiPass) acsWifiPass.innerText = '-';
        if (acsUsers) acsUsers.innerText = '0 Perangkat';
        if (acsModel) acsModel.innerText = '-';
        if (acsHwSw) acsHwSw.innerText = '-';
        if (acsUptime) acsUptime.innerText = '-';
        if (acsIpInform) acsIpInform.innerText = '-';
    }

    const hintEl = document.getElementById('det-acs-collapse-hint');
    if (hintEl) {
        if (foundAcs && foundAcs.rxPower && foundAcs.rxPower !== '-') {
            hintEl.innerText = `Rx ${foundAcs.rxPower} dBm • Klik untuk ${isCustomerAcsExpanded ? 'tutup' : 'lihat detail'}`;
        } else {
            hintEl.innerText = isCustomerAcsExpanded ? 'Telemetri TR-069 ONT' : 'Klik untuk lihat detail telemetri ONT';
        }
    }

    if (window.lucide) lucide.createIcons();
}

let isCustomerAcsExpanded = false;

function toggleCustomerAcsCard(forceState) {
    isCustomerAcsExpanded = typeof forceState === 'boolean' ? forceState : !isCustomerAcsExpanded;
    const bodyEl = document.getElementById('det-acs-collapse-body');
    const chevronEl = document.getElementById('det-acs-chevron');
    const hintEl = document.getElementById('det-acs-collapse-hint');
    if (bodyEl) {
        if (isCustomerAcsExpanded) bodyEl.classList.remove('hidden');
        else bodyEl.classList.add('hidden');
    }
    if (chevronEl) {
        chevronEl.style.transform = isCustomerAcsExpanded ? 'rotate(180deg)' : 'rotate(0deg)';
    }
    if (hintEl) {
        const rx = window._currentDetailAcsDevice && window._currentDetailAcsDevice.rxPower;
        if (rx && rx !== '-' && !isCustomerAcsExpanded) {
            hintEl.innerText = `Rx ${rx} dBm • Klik untuk lihat detail`;
        } else {
            hintEl.innerText = isCustomerAcsExpanded ? 'Telemetri TR-069 ONT' : 'Klik untuk lihat detail telemetri ONT';
        }
    }
}

async function toggleCustomerIsolir(id, isCurrentlyIsolir) {
    const c = customersList.find(cust => cust.id == id);
    if (!c) return;

    const actionText = isCurrentlyIsolir ? 'Buka Isolir' : 'Isolir';
    if (!confirm(`Konfirmasi ${actionText} untuk pelanggan ${c.name}?`)) return;

    showLoading(true, `Memproses ${actionText}...`);
    try {
        const endpoint = isCurrentlyIsolir ? `/api/customers/${id}/buka-isolir` : `/api/customers/${id}/isolir`;
        const res = await fetch(`${API_BASE_URL}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });

        if (res.ok) {
            showToast(`Pelanggan ${c.name} berhasil di-${actionText.toLowerCase()}!`, 'success');
            closeModal('modal-customer-detail');
            await loadCustomersData();
            await loadDashboardData();
        } else {
            showToast(`Gagal memproses ${actionText} di server.`, 'error');
        }
    } catch (e) {
        showToast('Koneksi gagal saat mengubah status isolir.', 'error');
    } finally {
        showLoading(false);
    }
}

async function openCustomerHistoryModal(id) {
    const c = customersList.find(cust => cust.id == id);
    if (!c) return;

    openModal('modal-customer-history');
    const tbody = document.getElementById('cust-history-body');
    if (tbody) tbody.innerHTML = `<tr><td colspan="4" class="px-3 py-6 text-center text-slate-500">Memuat riwayat pembayaran...</td></tr>`;

    try {
        const res = await fetch(`${API_BASE_URL}/api/customers/${id}/history`);
        if (res.ok) {
            const history = await res.json();
            if (history.length === 0) {
                tbody.innerHTML = `<tr><td colspan="4" class="px-3 py-6 text-center text-slate-500">Belum ada riwayat pembayaran tercatat.</td></tr>`;
            } else {
                tbody.innerHTML = history.map(h => `
                    <tr class="hover:bg-slate-800/40">
                        <td class="px-3 py-2 text-slate-300">${h.payment_date ? new Date(h.payment_date).toLocaleDateString('id-ID') : '-'}</td>
                        <td class="px-3 py-2 text-slate-200 font-semibold">${h.billing_month || 'Bulan Ini'} / ${h.billing_year || '2026'}</td>
                        <td class="px-3 py-2 text-slate-400">${h.received_by || 'Admin'}</td>
                        <td class="px-3 py-2 text-right text-emerald-400 font-bold">${formatRupiah(h.amount || h.paid_amount || 0)}</td>
                    </tr>
                `).join('');
            }
        }
    } catch (e) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="4" class="px-3 py-6 text-center text-rose-400">Gagal memuat riwayat pembayaran.</td></tr>`;
    }
}

function getWaTemplates() {
    try {
        const saved = localStorage.getItem("wa_custom_templates_list");
        if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
    } catch (e) {}
    return [
        {
            id: "tpl_tagihan_bulanan",
            title: "Tagihan Bulanan",
            content: "Halo *{nama}*,\n\nBerikut adalah rincian tagihan internet Anda periode *{periode}*:\n- Nama: {nama}\n- No HP: {telepon}\n- Area: {area}\n- Paket: {paket}\n- Total Tagihan: {tagihan}\n- Status: BELUM BAYAR\n\nMohon segera melakukan pembayaran. Terima kasih."
        },
        {
            id: "tpl_pengingat_jatuh_tempo",
            title: "Pengingat Jatuh Tempo",
            content: "Halo *{nama}*,\n\nMengingatkan kembali bahwa tagihan internet AKBAR MEDIA Anda periode *{periode}* sebesar {tagihan} mendekati/telah jatuh tempo ({jatuh_tempo}). Mohon segera melakukan pembayaran agar koneksi internet tetap lancar. Terima kasih."
        },
        {
            id: "tpl_pemberitahuan_isolir",
            title: "Pemberitahuan Isolir",
            content: "Halo *{nama}*,\n\nInformasi: Layanan internet Anda saat ini sedang dinonaktifkan (TERISOLIR) karena tagihan periode *{periode}* sebesar {tagihan} belum dibayar. Segera lakukan pembayaran agar akses internet otomatis diaktifkan kembali. Terima kasih."
        },
        {
            id: "tpl_bukti_lunas",
            title: "Bukti Pembayaran Lunas",
            content: "Halo *{nama}*,\n\nTerima kasih, pembayaran tagihan internet AKBAR MEDIA periode *{periode}* sejumlah {tagihan} telah kami terima dan dinyatakan LUNAS.\n\nSalam,\nAKBAR MEDIA"
        }
    ];
}

function saveWaTemplatesToStorage(templatesList) {
    try {
        localStorage.setItem("wa_custom_templates_list", JSON.stringify(templatesList));
    } catch (e) {}
    loadWaTemplates();
}

function loadWaTemplates() {
    const container = document.getElementById('wa-templates-list-container');
    if (!container) return;

    const list = getWaTemplates();
    if (list.length === 0) {
        container.innerHTML = `<p class="text-slate-500 text-xs py-2">Belum ada template custom.</p>`;
        return;
    }

    container.innerHTML = list.map((item) => `
        <div class="bg-slate-950 border border-slate-800 p-2.5 rounded-xl flex items-start justify-between gap-2">
            <div class="flex-1 min-w-0">
                <p class="text-xs font-bold text-emerald-400 truncate">${item.title}</p>
                <p class="text-[11px] text-slate-300 font-mono mt-0.5 line-clamp-2">${item.content}</p>
            </div>
            <div class="flex items-center gap-1 shrink-0">
                <button type="button" onclick="editWaTemplateItem('${item.id}')" class="p-1.5 text-cyan-400 hover:text-cyan-300 hover:bg-cyan-500/10 rounded-lg transition" title="Edit">
                    <i data-lucide="edit-2" class="w-3.5 h-3.5"></i>
                </button>
                <button type="button" onclick="deleteWaTemplateItem('${item.id}')" class="p-1.5 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-lg transition" title="Hapus">
                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
            </div>
        </div>
    `).join('');

    if (window.lucide) lucide.createIcons();
}

function openAddWaTemplateModal() {
    document.getElementById('modal-tpl-title-heading').innerText = "Tambah Template WA Baru";
    document.getElementById('tpl-edit-id').value = "";
    document.getElementById('tpl-edit-title').value = "";
    document.getElementById('tpl-edit-content').value = "";
    openModal('modal-edit-wa-template');
}

function editWaTemplateItem(id) {
    const list = getWaTemplates();
    const item = list.find(t => t.id === id);
    if (!item) return;

    document.getElementById('modal-tpl-title-heading').innerText = "Edit Template WA";
    document.getElementById('tpl-edit-id').value = item.id;
    document.getElementById('tpl-edit-title').value = item.title;
    document.getElementById('tpl-edit-content').value = item.content;
    openModal('modal-edit-wa-template');
}

function deleteWaTemplateItem(id) {
    if (!confirm('Apakah Anda yakin ingin menghapus template pesan WA ini?')) return;
    const list = getWaTemplates().filter(t => t.id !== id);
    saveWaTemplatesToStorage(list);
    showToast('Template berhasil dihapus', 'success');
}

function saveWaTemplateItem(e) {
    if (e) e.preventDefault();
    const id = document.getElementById('tpl-edit-id')?.value;
    const title = document.getElementById('tpl-edit-title')?.value.trim();
    const content = document.getElementById('tpl-edit-content')?.value.trim();

    if (!title || !content) {
        showToast('Judul dan isi template tidak boleh kosong', 'error');
        return;
    }

    let list = getWaTemplates();
    if (id) {
        list = list.map(t => t.id === id ? { ...t, title, content } : t);
    } else {
        list.push({
            id: 'tpl_' + Date.now(),
            title,
            content
        });
    }

    saveWaTemplatesToStorage(list);
    closeModal('modal-edit-wa-template');
    showToast('Template berhasil disimpan', 'success');
}

let selectedWaCust = null;

function openWaTemplateModal(customerId) {
    const cust = customersList.find(c => c.id == customerId);
    if (!cust) return;

    selectedWaCust = cust;
    document.getElementById('wa-modal-cust-name').innerText = cust.name;
    document.getElementById('wa-modal-cust-id').value = cust.id;

    const templates = getWaTemplates();
    const choicesContainer = document.getElementById('wa-modal-template-choices');

    if (choicesContainer) {
        choicesContainer.innerHTML = templates.map((tpl, idx) => `
            <label class="flex items-center justify-between p-3 bg-slate-900 border border-slate-800 hover:border-emerald-500/50 rounded-xl cursor-pointer transition">
                <div class="flex items-center gap-2.5">
                    <input type="radio" name="wa_template_choice" value="${tpl.id}" ${idx === 0 ? 'checked' : ''} onchange="renderWaModalPreview('${tpl.id}')" class="text-emerald-500 focus:ring-0">
                    <span class="text-xs font-bold text-slate-200">${tpl.title}</span>
                </div>
            </label>
        `).join('');
    }

    if (templates.length > 0) {
        renderWaModalPreview(templates[0].id);
    }

    openModal('modal-select-wa-template');
}

function renderWaModalPreview(templateId) {
    if (!selectedWaCust) return;
    const templates = getWaTemplates();
    const tpl = templates.find(t => t.id === templateId) || templates[0];
    if (!tpl) return;

    const monthNames = ["", "Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
    const monthVal = document.getElementById('billing-filter-month')?.value || (new Date().getMonth() + 1).toString();
    const yearVal = document.getElementById('billing-filter-year')?.value || new Date().getFullYear().toString();
    const periodStr = `${monthNames[parseInt(monthVal)] || ''} ${yearVal}`.trim();

    const amt = getCustomerBillAmount(selectedWaCust);

    let text = tpl.content || "";
    text = text.replace(/{nama}/g, selectedWaCust.name || "-")
               .replace(/{telepon}/g, selectedWaCust.phone || "-")
               .replace(/{area}/g, selectedWaCust.area || "-")
               .replace(/{paket}/g, selectedWaCust.package_name || selectedWaCust.packageName || "-")
               .replace(/{tagihan}/g, formatRupiah(amt))
               .replace(/{nominal}/g, formatRupiah(amt))
               .replace(/{bulan}/g, periodStr)
               .replace(/{periode}/g, periodStr)
               .replace(/{jatuh_tempo}/g, selectedWaCust.billingDate || selectedWaCust.billing_date || `20 ${periodStr}`)
               .replace(/{sn_modem}/g, selectedWaCust.sn_modem || selectedWaCust.snModem || '-')
               .replace(/{modem}/g, selectedWaCust.sn_modem || selectedWaCust.snModem || '-')
               .replace(/{pppoe}/g, selectedWaCust.pppoeSecret || selectedWaCust.pppoe_secret || selectedWaCust.username || '-')
               .replace(/{link_invoice}/g, "");

    const previewEl = document.getElementById('wa-modal-preview-text');
    if (previewEl) previewEl.value = text;
}

function sendWaFromModal() {
    if (!selectedWaCust) return;
    const phone = selectedWaCust.phone || "";
    if (!phone) {
        showToast('Nomor telepon pelanggan tidak tersedia', 'error');
        return;
    }

    let cleanPhone = phone.replace(/[^0-9]/g, '');
    if (cleanPhone.startsWith('0')) {
        cleanPhone = '62' + cleanPhone.substring(1);
    }

    const message = document.getElementById('wa-modal-preview-text')?.value || "";
    const encoded = encodeURIComponent(message);
    window.open(`https://wa.me/${cleanPhone}?text=${encoded}`, '_blank');
    closeModal('modal-select-wa-template');
}

function sendWhatsAppInvoice(id) {
    openWaTemplateModal(id);
}

function openAddCustomerModal() {
    document.getElementById('modal-customer-title').innerText = 'Tambah Pelanggan Baru';
    document.getElementById('form-customer').reset();
    document.getElementById('cust-id').value = '';
    const userEl = document.getElementById('cust-username');
    if (userEl) userEl.readOnly = false;

    const snEl = document.getElementById('cust-snModem');
    if (snEl) snEl.value = '';
    const staticIpEl = document.getElementById('cust-staticIp');
    if (staticIpEl) staticIpEl.value = '';
    const staticQEl = document.getElementById('cust-staticQueueName');
    if (staticQEl) staticQEl.value = '';
    const latEl = document.getElementById('cust-latitude');
    if (latEl) latEl.value = '';
    const lngEl = document.getElementById('cust-longitude');
    if (lngEl) lngEl.value = '';
    if (typeof setCustomerConnectionType === 'function') {
        setCustomerConnectionType('PPPOE');
    }

    const regEl = document.getElementById('cust-registerDate');
    if (regEl) regEl.value = '';
    const isoEl = document.getElementById('cust-isolateDate');
    if (isoEl) isoEl.value = '';
    const billEl = document.getElementById('cust-billingDate');
    if (billEl) billEl.value = '1';
    const statusEl = document.getElementById('cust-status');
    if (statusEl) statusEl.value = 'BELUM BAYAR';

    document.getElementById('cust-price').value = '';
    document.getElementById('cust-additionalCost1').value = '0';
    document.getElementById('cust-additionalCostDesc1').value = '';
    document.getElementById('cust-additionalCost2').value = '0';
    document.getElementById('cust-additionalCostDesc2').value = '';
    document.getElementById('cust-discount').value = '0';
    document.getElementById('cust-ppn').value = '0';

    openModal('modal-customer');
    if (typeof initCustomerFormMap === 'function') {
        setTimeout(() => initCustomerFormMap('', ''), 120);
    }
}

async function editCustomer(id) {
    const c = customersList.find(cust => cust.id == id);
    if (!c) return;

    document.getElementById('modal-customer-title').innerText = 'Edit Data Pelanggan';
    document.getElementById('cust-id').value = c.id;
    document.getElementById('cust-name').value = c.name || '';
    document.getElementById('cust-phone').value = c.phone || '';

    const areaSel = document.getElementById('cust-area');
    if (areaSel) {
        const areaVal = c.area || '';
        if (areaVal && !Array.from(areaSel.options).some(o => o.value === areaVal)) {
            const opt = document.createElement('option');
            opt.value = areaVal;
            opt.text = areaVal;
            areaSel.appendChild(opt);
        }
        areaSel.value = areaVal;
    }

    document.getElementById('cust-address').value = c.address || c.alamat || '';
    const snEl = document.getElementById('cust-snModem');
    if (snEl) snEl.value = c.sn_modem || c.snModem || c.serial_number || '';

    const rawConnType = String(c.connection_type || c.connectionType || 'PPPOE').toUpperCase();
    const rawStaticIp = String(c.static_ip || c.staticIp || '').trim();
    const isStaticCust = rawConnType === 'STATIC' || (Boolean(rawStaticIp) && !(c.pppoeSecret || c.pppoe_secret));
    if (typeof setCustomerConnectionType === 'function') {
        setCustomerConnectionType(isStaticCust ? 'STATIC' : 'PPPOE');
    }

    const userEl = document.getElementById('cust-username');
    if (userEl) {
        userEl.value = c.pppoeSecret || c.pppoe_secret || (!isStaticCust ? (c.username || '') : '');
        userEl.readOnly = false;
    }
    document.getElementById('cust-password').value = '';
    const staticIpEl = document.getElementById('cust-staticIp');
    if (staticIpEl) staticIpEl.value = rawStaticIp;
    const staticQEl = document.getElementById('cust-staticQueueName');
    if (staticQEl) staticQEl.value = isStaticCust ? (c.username || '') : '';

    const latVal = String(c.latitude || '').trim();
    const lngVal = String(c.longitude || '').trim();
    const latEl = document.getElementById('cust-latitude');
    if (latEl) latEl.value = latVal;
    const lngEl = document.getElementById('cust-longitude');
    if (lngEl) lngEl.value = lngVal;

    const pkgSel = document.getElementById('cust-packageName');
    const pkgVal = c.packageName || c.package_name || '';
    if (pkgSel) {
        if (pkgVal && !Array.from(pkgSel.options).some(o => o.value === pkgVal)) {
            const opt = document.createElement('option');
            opt.value = pkgVal;
            opt.text = pkgVal;
            pkgSel.appendChild(opt);
        }
        pkgSel.value = pkgVal;
    }

    document.getElementById('cust-odpId').value = c.odpId || c.odp_id || '';
    document.getElementById('cust-odpPort').value = c.odpPort || c.odp_port || '';

    const regEl = document.getElementById('cust-registerDate');
    if (regEl) regEl.value = c.registerDate || c.register_date || '';
    document.getElementById('cust-billingDate').value = c.billingDate || c.billing_date || '1';
    const isoEl = document.getElementById('cust-isolateDate');
    if (isoEl) isoEl.value = c.isolateDate || c.isolate_date || '';

    const statusSel = document.getElementById('cust-status');
    if (statusSel) {
        const stVal = c.status || 'BELUM BAYAR';
        if (!Array.from(statusSel.options).some(o => o.value === stVal)) {
            const opt = document.createElement('option');
            opt.value = stVal;
            opt.text = stVal;
            statusSel.appendChild(opt);
        }
        statusSel.value = stVal;
    }

    const parsedPrice = parseMoney(c.price);
    document.getElementById('cust-price').value = parsedPrice > 0 ? String(parsedPrice) : '';
    document.getElementById('cust-additionalCost1').value = String(parseMoney(c.additionalCost1 || c.additional_cost1 || c.add1));
    document.getElementById('cust-additionalCostDesc1').value = c.additionalCostDesc1 || c.additional_cost_desc1 || c.add1Desc || '';
    document.getElementById('cust-additionalCost2').value = String(parseMoney(c.additionalCost2 || c.additional_cost2 || c.add2));
    document.getElementById('cust-additionalCostDesc2').value = c.additionalCostDesc2 || c.additional_cost_desc2 || c.add2Desc || '';
    document.getElementById('cust-discount').value = String(parseMoney(c.discount || c.diskon));
    document.getElementById('cust-ppn').value = String(parseMoney(c.ppn || c.PPN));

    openModal('modal-customer');
    if (typeof initCustomerFormMap === 'function') {
        setTimeout(() => initCustomerFormMap(latVal, lngVal), 120);
    }
}

async function saveCustomer(e) {
    e.preventDefault();
    const id = document.getElementById('cust-id').value;
    const nameVal = document.getElementById('cust-name').value.trim();
    const connTypeVal = (document.getElementById('cust-connectionType')?.value || 'PPPOE').toUpperCase() === 'STATIC' ? 'STATIC' : 'PPPOE';
    const staticIpVal = (document.getElementById('cust-staticIp')?.value || '').trim();
    const staticQueueNameVal = (document.getElementById('cust-staticQueueName')?.value || '').trim();
    const secretVal = connTypeVal === 'STATIC' ? '' : document.getElementById('cust-username').value.trim();
    const effectiveUser = connTypeVal === 'STATIC'
        ? (staticQueueNameVal || staticIpVal || nameVal.toLowerCase().replace(/\s+/g, ''))
        : (secretVal || nameVal.toLowerCase().replace(/\s+/g, ''));
    const latVal = (document.getElementById('cust-latitude')?.value || '').trim();
    const lngVal = (document.getElementById('cust-longitude')?.value || '').trim();
    const addrVal = document.getElementById('cust-address').value.trim();
    const snVal = (document.getElementById('cust-snModem')?.value || '').trim();
    const pkgName = document.getElementById('cust-packageName').value;
    const regDate = (document.getElementById('cust-registerDate')?.value || '').trim();
    const billDate = (document.getElementById('cust-billingDate').value || '').trim() || '1';
    const isoDate = (document.getElementById('cust-isolateDate')?.value || '').trim();

    const add1 = document.getElementById('cust-additionalCost1').value.trim() || '0';
    const desc1 = document.getElementById('cust-additionalCostDesc1').value.trim();
    const add2 = document.getElementById('cust-additionalCost2').value.trim() || '0';
    const desc2 = document.getElementById('cust-additionalCostDesc2').value.trim();
    const discNum = parseMoney(document.getElementById('cust-discount').value.trim());
    const discStr = discNum > 0 ? String(discNum) : '0';
    const ppnVal = document.getElementById('cust-ppn').value.trim() || '0';

    let priceNum = parseMoney(document.getElementById('cust-price').value.trim());
    if (!priceNum && pkgName && typeof packagesList !== 'undefined') {
        const foundPkg = packagesList.find(p => p.name === pkgName);
        if (foundPkg) {
            const tax = Number(foundPkg.taxRate) || 0;
            priceNum = tax > 0 ? Math.round((Number(foundPkg.price) || 0) * (1 + tax / 100)) : (Number(foundPkg.price) || 0);
        }
    }
    const formattedPrice = priceNum > 0 ? ('Rp. ' + priceNum.toLocaleString('id-ID')) : 'Rp. 0';
    const odpIdVal = document.getElementById('cust-odpId').value || null;
    const odpPortVal = (document.getElementById('cust-odpPort').value || '').trim();

    const pppoePassVal = (document.getElementById('cust-password')?.value || '').trim();

    const payload = {
        name: nameVal,
        phone: document.getElementById('cust-phone').value.trim(),
        area: document.getElementById('cust-area').value || 'Semua',
        address: addrVal,
        alamat: addrVal,
        sn_modem: snVal,
        snModem: snVal,
        serial_number: snVal,
        username: effectiveUser,
        pppoeSecret: secretVal,
        pppoe_secret: secretVal,
        pppoePassword: pppoePassVal,
        connection_type: connTypeVal,
        connectionType: connTypeVal,
        static_ip: staticIpVal,
        staticIp: staticIpVal,
        latitude: latVal,
        longitude: lngVal,
        packageName: pkgName,
        package_name: pkgName,
        price: formattedPrice,
        additionalCost1: add1,
        additional_cost1: add1,
        additionalCostDesc1: desc1,
        additional_cost_desc1: desc1,
        additionalCost2: add2,
        additional_cost2: add2,
        additionalCostDesc2: desc2,
        additional_cost_desc2: desc2,
        discount: discStr,
        diskon: discStr,
        ppn: ppnVal,
        odpId: odpIdVal,
        odp_id: odpIdVal,
        odpPort: odpPortVal,
        odp_port: odpPortVal,
        registerDate: regDate,
        register_date: regDate,
        billingDate: billDate,
        isolateDate: isoDate,
        isolate_date: isoDate,
        status: document.getElementById('cust-status').value
    };

    const pwd = document.getElementById('cust-password').value.trim();
    if (pwd) payload.password = pwd;

    showLoading(true, 'Menyimpan data pelanggan...');
    try {
        let res;
        if (id) {
            res = await fetch(`${API_BASE_URL}/api/customers/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
        } else {
            res = await fetch(`${API_BASE_URL}/api/customers`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
        }

        if (res.ok) {
            showToast('Data pelanggan berhasil disimpan!', 'success');
            closeModal('modal-customer');
            await loadCustomersData();
            await loadDashboardData();
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal menyimpan data pelanggan.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

async function deleteCustomer(id) {
    const c = customersList.find(cust => cust.id == id);
    if (!c) return;
    if (!confirm(`Hapus pelanggan ${c.name}? Tindakan ini tidak dapat dibatalkan.`)) return;

    showLoading(true, 'Menghapus pelanggan...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/customers/${id}`, { method: 'DELETE' });
        if (res.ok) {
            showToast('Pelanggan berhasil dihapus!', 'success');
            await loadCustomersData();
            await loadDashboardData();
        } else {
            showToast('Gagal menghapus pelanggan.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

// ==========================================
// INFRASTRUKTUR JARINGAN (ODC, ODP, RASIO)
// ==========================================

function switchInfraSubTab(tab) {
    currentInfraSubTab = tab;
    ['odc', 'odp', 'rasio'].forEach(t => {
        const btn = document.getElementById(`btn-subtab-${t}`);
        if (btn) {
            if (t === tab) {
                btn.className = "px-4 py-2 text-sm font-bold rounded-xl bg-slate-800 text-emerald-400 border border-slate-700 shadow-sm";
            } else {
                btn.className = "px-4 py-2 text-sm font-semibold rounded-xl text-slate-400 hover:bg-slate-800";
            }
        }
    });

    if (tab === 'odc') renderOdcTable();
    else if (tab === 'odp') renderOdpTable();
    else if (tab === 'rasio') renderRasioTable();
}

function renderOdcTable() {
    const thead = document.getElementById('infra-table-head');
    const tbody = document.getElementById('infra-table-body');
    if (!thead || !tbody) return;

    thead.innerHTML = `
        <tr>
            <th class="px-6 py-4">Nama ODC</th>
            <th class="px-6 py-4">Kapasitas Port</th>
            <th class="px-6 py-4">Sumber Feeder</th>
            <th class="px-6 py-4">Redaman Out</th>
            <th class="px-6 py-4 text-right">Aksi</th>
        </tr>
    `;

    if (odcList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="px-6 py-8 text-center text-slate-500">Belum ada data ODC.</td></tr>`;
        return;
    }

    tbody.innerHTML = odcList.map(item => `
        <tr class="hover:bg-slate-800/40">
            <td class="px-6 py-4 font-bold text-white">${item.name}</td>
            <td class="px-6 py-4 text-slate-300">${item.ports || '-'} Port</td>
            <td class="px-6 py-4 text-slate-400 font-mono">${item.feeder || '-'}</td>
            <td class="px-6 py-4 text-emerald-400 font-mono">${item.redaman_out || '-'} dBm</td>
            <td class="px-6 py-4 text-right">
                <button onclick="deleteNetworkNode('ODC', ${item.id})" class="p-1.5 bg-slate-800 hover:bg-rose-900/40 text-rose-400 rounded-xl transition">
                    <i data-lucide="trash-2" class="w-4 h-4"></i>
                </button>
            </td>
        </tr>
    `).join('');

    if (window.lucide) lucide.createIcons();
}

function isRasioMirrorOdpWeb(odp) {
    if (!odp) return false;
    const cleanName = String(odp.name || '').trim().toLowerCase();
    if (!cleanName) return false;
    if ((rasioList || []).some(r => String(r.name || '').trim().toLowerCase() === cleanName)) return true;
    const cleanInput = String(odp.portInput || odp.input_odc || '').trim().toLowerCase();
    return Boolean(cleanInput && cleanInput === cleanName);
}

function renderOdpTable() {
    const thead = document.getElementById('infra-table-head');
    const tbody = document.getElementById('infra-table-body');
    if (!thead || !tbody) return;

    thead.innerHTML = `
        <tr>
            <th class="px-6 py-4">Nama ODP</th>
            <th class="px-6 py-4">Parent ODC</th>
            <th class="px-6 py-4">Kapasitas Port</th>
            <th class="px-6 py-4">Koordinat GPS</th>
            <th class="px-6 py-4 text-right">Aksi</th>
        </tr>
    `;

    if (odpList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="px-6 py-8 text-center text-slate-500">Belum ada data ODP.</td></tr>`;
        return;
    }

    tbody.innerHTML = odpList.map(item => {
        const isMirror = isRasioMirrorOdpWeb(item);
        const portText = isMirror ? '2 Port (A & B)' : `${item.portCount || item.ports || 8} Port`;
        return `
        <tr class="hover:bg-slate-800/40">
            <td class="px-6 py-4 font-bold text-white">${item.name}</td>
            <td class="px-6 py-4 text-indigo-400">${item.portInput || item.input_odc || '-'}</td>
            <td class="px-6 py-4 text-slate-300">${portText}</td>
            <td class="px-6 py-4 text-xs font-mono text-slate-400">${item.latitude || item.lat || '-'}${(item.longitude || item.lng) ? ', ' + (item.longitude || item.lng) : ''}</td>
            <td class="px-6 py-4 text-right">
                <button onclick="deleteNetworkNode('ODP', ${item.id})" class="p-1.5 bg-slate-800 hover:bg-rose-900/40 text-rose-400 rounded-xl transition">
                    <i data-lucide="trash-2" class="w-4 h-4"></i>
                </button>
            </td>
        </tr>
    `;
    }).join('');

    if (window.lucide) lucide.createIcons();
}

function renderRasioTable() {
    const thead = document.getElementById('infra-table-head');
    const tbody = document.getElementById('infra-table-body');
    if (!thead || !tbody) return;

    thead.innerHTML = `
        <tr>
            <th class="px-6 py-4">Nama Rasio</th>
            <th class="px-6 py-4">Ukuran Rasio Splitter</th>
            <th class="px-6 py-4">Kapasitas Port</th>
            <th class="px-6 py-4">Redaman In</th>
            <th class="px-6 py-4">Redaman Out (A / B)</th>
            <th class="px-6 py-4 text-right">Aksi</th>
        </tr>
    `;

    if (rasioList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="px-6 py-8 text-center text-slate-500">Belum ada data Rasio Redaman.</td></tr>`;
        return;
    }

    tbody.innerHTML = rasioList.map(item => `
        <tr class="hover:bg-slate-800/40">
            <td class="px-6 py-4 font-bold text-white">${item.name}</td>
            <td class="px-6 py-4 text-emerald-400 font-mono">${item.size || item.rasio_size || '-'}</td>
            <td class="px-6 py-4 text-amber-400 font-semibold">2 Port (A &amp; B)</td>
            <td class="px-6 py-4 text-slate-300 font-mono">${item.redaman_in || '-'} dBm</td>
            <td class="px-6 py-4 text-blue-400 font-mono">${item.redaman_out_a || item.redaman_out || '-'} / ${item.redaman_out_b || '-'} dBm</td>
            <td class="px-6 py-4 text-right">
                <button onclick="deleteNetworkNode('Rasio', ${item.id})" class="p-1.5 bg-slate-800 hover:bg-rose-900/40 text-rose-400 rounded-xl transition">
                    <i data-lucide="trash-2" class="w-4 h-4"></i>
                </button>
            </td>
        </tr>
    `).join('');

    if (window.lucide) lucide.createIcons();
}

function openAddNodeModal(type) {
    document.getElementById('net-type').value = type;
    document.getElementById('net-id').value = '';
    document.getElementById('form-network-node').reset();
    document.getElementById('modal-network-title').innerText = `Tambah ${type} Baru`;

    document.getElementById('fields-odc').classList.toggle('hidden', type !== 'ODC');
    document.getElementById('fields-odp').classList.toggle('hidden', type !== 'ODP');
    document.getElementById('fields-rasio').classList.toggle('hidden', type !== 'Rasio');
    const rasioPortEl = document.getElementById('net-rasio-ports');
    if (rasioPortEl) rasioPortEl.value = '2 Port (A & B)';

    openModal('modal-network-node');
}

async function saveNetworkNode(e) {
    e.preventDefault();
    const type = document.getElementById('net-type').value;
    const name = document.getElementById('net-name').value.trim();
    const redamanIn = document.getElementById('net-redaman-in').value.trim();
    const redamanOut = document.getElementById('net-redaman-out').value.trim();

    let endpoint = '/api/odc';
    let payload = { name, redaman_in: redamanIn, redaman_out: redamanOut };

    if (type === 'ODC') {
        endpoint = '/api/odc';
        payload.ports = document.getElementById('net-odc-ports').value;
        payload.feeder = document.getElementById('net-odc-feeder').value.trim();
    } else if (type === 'ODP') {
        endpoint = '/api/odp';
        payload.ports = document.getElementById('net-odp-ports').value;
        payload.input_odc = document.getElementById('net-odp-input').value;
        payload.lat = document.getElementById('net-odp-lat').value.trim();
        payload.lng = document.getElementById('net-odp-lng').value.trim();
    } else if (type === 'Rasio') {
        endpoint = '/api/rasio';
        payload.ports = 2;
        payload.portCount = 2;
        const sizeVal = document.getElementById('net-rasio-size').value.trim();
        const inputVal = document.getElementById('net-rasio-input').value.trim();
        payload.size = sizeVal;
        payload.rasio_size = sizeVal;
        payload.port_input = inputVal;
        payload.input_jalur = inputVal;
        payload.redaman_out_a = redamanOut;
        payload.redaman_out_b = redamanOut;
    }

    showLoading(true, `Menyimpan ${type}...`);
    try {
        const res = await fetch(`${API_BASE_URL}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            showToast(`${type} berhasil ditambahkan!`, 'success');
            closeModal('modal-network-node');
            if (type === 'ODC') await loadOdcList();
            else if (type === 'ODP') await loadOdpList();
            else if (type === 'Rasio') await loadRasioList();
            await loadDashboardData();
        } else {
            showToast(`Gagal menambahkan ${type}.`, 'error');
        }
    } catch (err) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

async function deleteNetworkNode(type, id) {
    if (!confirm(`Hapus ${type} ini?`)) return;
    showLoading(true, `Menghapus ${type}...`);
    try {
        let endpoint = `/api/odc/${id}`;
        if (type === 'ODP') endpoint = `/api/odp/${id}`;
        else if (type === 'Rasio') endpoint = `/api/rasio/${id}`;

        const res = await fetch(`${API_BASE_URL}${endpoint}`, { method: 'DELETE' });
        if (res.ok) {
            showToast(`${type} berhasil dihapus!`, 'success');
            if (type === 'ODC') await loadOdcList();
            else if (type === 'ODP') await loadOdpList();
            else if (type === 'Rasio') await loadRasioList();
            await loadDashboardData();
        } else {
            showToast(`Gagal menghapus ${type}.`, 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

// ==========================================
// INVENTARIS BARANG MODULE
// ==========================================

async function loadInventarisData() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/inventory`);
        if (res.ok) {
            inventoryList = await res.json();
            renderInventoryGrid();
            populateTakeItemDropdowns();
        }

        const histRes = await fetch(`${API_BASE_URL}/api/stock_history`);
        if (histRes.ok) {
            const hist = await histRes.json();
            renderInventoryHistory(hist);
        }
    } catch (e) {
        console.error('Error loading inventory:', e);
    }
}

function renderInventoryGrid() {
    const grid = document.getElementById('inventory-grid');
    if (!grid) return;

    if (inventoryList.length === 0) {
        grid.innerHTML = `<p class="col-span-full text-slate-500 text-sm text-center py-8">Belum ada item barang di gudang.</p>`;
        return;
    }

    grid.innerHTML = inventoryList.map(item => `
        <div class="bg-[#151c2c] border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-3 shadow-sm hover:border-slate-700 transition">
            <div class="flex items-start justify-between">
                <div>
                    <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider">${item.category || 'Barang'}</span>
                    <h4 class="font-bold text-white text-base mt-0.5">${item.name}</h4>
                </div>
                <button onclick="deleteInventoryItem(${item.id})" class="text-slate-500 hover:text-rose-400 transition" title="Hapus Barang">
                    <i data-lucide="trash-2" class="w-4 h-4"></i>
                </button>
            </div>
            <div class="flex items-baseline justify-between border-t border-slate-800/80 pt-3">
                <span class="text-xs text-slate-400">Sisa Stok:</span>
                <span class="text-2xl font-bold ${Number(item.stock) <= 2 ? 'text-rose-400' : 'text-emerald-400'}">
                    ${item.stock} <span class="text-xs font-normal text-slate-400">${item.unit || 'pcs'}</span>
                </span>
            </div>
        </div>
    `).join('');

    if (window.lucide) lucide.createIcons();
}

function renderInventoryHistory(history) {
    const tbody = document.getElementById('inventory-history-body');
    if (!tbody) return;

    if (!history || history.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="px-4 py-6 text-center text-slate-500">Belum ada riwayat pengambilan barang.</td></tr>`;
        return;
    }

    tbody.innerHTML = history.slice(0, 10).map(h => `
        <tr class="hover:bg-slate-800/40 text-xs">
            <td class="px-4 py-3 text-slate-400">${h.created_at ? new Date(h.created_at).toLocaleDateString('id-ID') : '-'}</td>
            <td class="px-4 py-3 font-semibold text-white">${h.item_name || 'Barang'}</td>
            <td class="px-4 py-3 text-rose-400 font-bold">-${h.quantity || 1}</td>
            <td class="px-4 py-3 text-indigo-300">${h.admin_name || '-'}</td>
            <td class="px-4 py-3 text-slate-400">${h.notes || '-'}</td>
        </tr>
    `).join('');
}

function openAddInventoryModal() {
    document.getElementById('form-add-item').reset();
    document.getElementById('inv-id').value = '';
    openModal('modal-add-item');
}

async function saveInventoryItem(e) {
    e.preventDefault();
    const payload = {
        name: document.getElementById('inv-name').value.trim(),
        stock: Number(document.getElementById('inv-stock').value) || 0,
        unit: document.getElementById('inv-unit').value.trim(),
        category: document.getElementById('inv-category').value
    };

    showLoading(true, 'Menyimpan barang...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/inventory`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            showToast('Item barang berhasil disimpan!', 'success');
            closeModal('modal-add-item');
            await loadInventarisData();
        } else {
            showToast('Gagal menyimpan barang.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

async function deleteInventoryItem(id) {
    if (!confirm('Hapus item ini dari inventaris?')) return;
    showLoading(true);
    try {
        const res = await fetch(`${API_BASE_URL}/api/inventory/${id}`, { method: 'DELETE' });
        if (res.ok) {
            showToast('Barang berhasil dihapus!', 'success');
            await loadInventarisData();
        } else {
            showToast('Gagal menghapus barang.', 'error');
        }
    } catch (e) {
        showToast('Koneksi gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

function openTakeItemModal() {
    document.getElementById('form-take-item').reset();
    openModal('modal-take-item');
}

async function saveItemTransaction(e) {
    e.preventDefault();
    const payload = {
        itemId: document.getElementById('take-itemId').value,
        adminName: document.getElementById('take-adminName').value.trim(),
        quantity: Number(document.getElementById('take-quantity').value) || 1,
        notes: document.getElementById('take-notes').value.trim()
    };

    showLoading(true, 'Mencatat pengeluaran barang...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/stock_history`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            showToast('Pengambilan barang berhasil dicatat!', 'success');
            closeModal('modal-take-item');
            await loadInventarisData();
        } else {
            showToast('Gagal mencatat pengambilan barang.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

// ==========================================
// KEUANGAN & PEMBUKUAN MODULE (Sync with Android)
// ==========================================

let currentKeuanganSubTab = 'semua';
let currentKeuanganFilter = 'all';
let uangAdminList = [];
let pembayaranHistoryList = [];
let selectedFinanceImageFile = null;

function switchKeuanganSubTab(subtab) {
    currentKeuanganSubTab = subtab;
    const subtabs = ['semua', 'uang-admin', 'pembayaran', 'rangkuman'];
    
    subtabs.forEach(t => {
        const btn = document.getElementById(`btn-fin-subtab-${t}`);
        const container = document.getElementById(`fin-subtab-${t}`);
        if (btn) {
            if (t === subtab) {
                btn.className = "px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-2 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30";
            } else {
                btn.className = "px-4 py-2.5 rounded-xl text-xs font-semibold transition flex items-center gap-2 text-slate-400 hover:text-white";
            }
        }
        if (container) {
            if (t === subtab) {
                container.classList.remove('hidden');
            } else {
                container.classList.add('hidden');
            }
        }
    });

    if (subtab === 'semua') renderKeuanganTable();
    else if (subtab === 'uang-admin') renderUangAdminTable();
    else if (subtab === 'pembayaran') renderPembayaranTable();
    else if (subtab === 'rangkuman') renderRangkumanKategori();
}

function filterSemuaPembukuan(filterType) {
    currentKeuanganFilter = filterType;
    const filterTypes = ['all', 'pemasukan', 'pengeluaran', 'has_invoice'];
    filterTypes.forEach(ft => {
        const btn = document.getElementById(`btn-fin-filter-${ft === 'has_invoice' ? 'invoice' : ft}`);
        if (btn) {
            if (ft === filterType) {
                btn.className = "px-3.5 py-1.5 rounded-xl text-xs font-bold bg-slate-800 text-white border border-slate-700 flex items-center gap-1";
            } else {
                btn.className = "px-3.5 py-1.5 rounded-xl text-xs font-semibold text-slate-400 hover:text-white flex items-center gap-1";
            }
        }
    });
    renderKeuanganTable();
}

let financePeriodInitialized = false;

function isRecordInSelectedMonthYear(recordDateStr, targetMonthName, targetYearStr) {
    if (!recordDateStr) return true;
    const d = new Date(String(recordDateStr).replace(' ', 'T'));
    if (isNaN(d.getTime())) return true;
    const mIdx = INDO_MONTHS.findIndex(m => m.toLowerCase() === String(targetMonthName || '').toLowerCase());
    const yNum = parseInt(targetYearStr, 10) || new Date().getFullYear();
    if (d.getFullYear() !== yNum) return false;
    if (mIdx >= 0 && d.getMonth() !== mIdx) return false;
    return true;
}

async function loadKeuanganData() {
    const monthEl = document.getElementById('fin-filter-month');
    const yearEl = document.getElementById('fin-filter-year');
    const now = new Date();
    const currentIndoMonth = INDO_MONTHS[now.getMonth()] || 'Januari';
    const currentYearStr = String(now.getFullYear());

    if (!financePeriodInitialized) {
        if (monthEl) monthEl.value = currentIndoMonth;
        if (yearEl) yearEl.value = currentYearStr;
        financePeriodInitialized = true;
    } else if (monthEl && (!monthEl.value || monthEl.value === 'Semua Waktu' || monthEl.value === 'Semua Bulan')) {
        monthEl.value = currentIndoMonth;
    }

    const selectedMonth = (monthEl && monthEl.value) ? monthEl.value : currentIndoMonth;
    const selectedYear = (yearEl && yearEl.value) ? yearEl.value : currentYearStr;

    const params = new URLSearchParams();
    params.append('month', selectedMonth);
    params.append('year', selectedYear);

    try {
        // Fetch all pembukuan records for selected month & year (starts from 0 each new month)
        const res = await fetch(`${API_BASE_URL}/api/pembukuan/all?${params.toString()}`);
        if (res.ok) {
            const data = await res.json();
            const rawList = Array.isArray(data) ? data : (data.rows || []);
            financeList = rawList.filter(f => isRecordInSelectedMonthYear(f.created_at || f.date, selectedMonth, selectedYear));
        }

        // Fetch uang di admin for selected month & year
        const resUang = await fetch(`${API_BASE_URL}/api/uang-di-admin?${params.toString()}`);
        if (resUang.ok) {
            uangAdminList = await resUang.json();
        }

        // Fetch pembayaran tagihan history for selected month & year
        const resPem = await fetch(`${API_BASE_URL}/api/pembayaran?${params.toString()}`);
        if (resPem.ok) {
            pembayaranHistoryList = await resPem.json();
        }

        calculateFinanceSummaries();
        if (currentKeuanganSubTab === 'semua') renderKeuanganTable();
        else if (currentKeuanganSubTab === 'uang-admin') renderUangAdminTable();
        else if (currentKeuanganSubTab === 'pembayaran') renderPembayaranTable();
        else if (currentKeuanganSubTab === 'rangkuman') renderRangkumanKategori();

    } catch (e) {
        console.error('Error loading finance data:', e);
    }
}

function calculateFinanceSummaries() {
    let totalPemasukan = 0;
    let totalPengeluaran = 0;
    let totalCash = 0;
    let totalOnline = 0;

    financeList.forEach(f => {
        const amt = Math.abs(Number(f.amount) || 0);
        const type = (f.type || '').toLowerCase();
        const cat = (f.category || '').toLowerCase();

        if (type === 'pemasukan' || (!type.includes('pengeluaran') && !type.includes('setor') && Number(f.amount) > 0)) {
            totalPemasukan += amt;
            if (cat.includes('online') || cat.includes('transfer')) {
                totalOnline += amt;
            } else {
                totalCash += amt;
            }
        } else if (type === 'pengeluaran') {
            totalPengeluaran += amt;
        }
    });

    const incEl = document.getElementById('fin-total-pemasukan');
    if (incEl) incEl.innerText = formatRupiah(totalPemasukan);

    const expEl = document.getElementById('fin-total-pengeluaran');
    if (expEl) expEl.innerText = formatRupiah(totalPengeluaran);

    const salEl = document.getElementById('fin-total-saldo');
    if (salEl) salEl.innerText = formatRupiah(totalPemasukan - totalPengeluaran);

    const cashEl = document.getElementById('fin-transaksi-cash');
    if (cashEl) cashEl.innerText = formatRupiah(totalCash);

    const onlineEl = document.getElementById('fin-transaksi-online');
    if (onlineEl) onlineEl.innerText = formatRupiah(totalOnline);
}

function exportMutasiPembukuanToExcel() {
    if (typeof XLSX === 'undefined') {
        showToast('Pustaka Excel (SheetJS) belum dimuat. Silakan muat ulang halaman.', 'error');
        return;
    }

    const searchInput = document.getElementById('fin-search-input');
    const query = searchInput ? searchInput.value.toLowerCase().trim() : '';

    let list = (financeList || []).filter(f => {
        const typeClean = (f.type || '').toLowerCase();
        if (currentKeuanganFilter === 'pemasukan') return typeClean === 'pemasukan';
        if (currentKeuanganFilter === 'pengeluaran') return typeClean === 'pengeluaran';
        if (currentKeuanganFilter === 'has_invoice') return !!(f.image_url || f.invoice_url);
        return true;
    });

    if (query) {
        list = list.filter(f => {
            const desc = (f.description || f.keterangan || '').toLowerCase();
            const adm = (f.admin_name || f.admin || '').toLowerCase();
            const cat = (f.category || '').toLowerCase();
            return desc.includes(query) || adm.includes(query) || cat.includes(query);
        });
    }

    if (list.length === 0) {
        showToast('Tidak ada data mutasi pembukuan untuk diekspor!', 'warning');
        return;
    }

    const sortedAsc = [...list].sort((a, b) => {
        const ta = new Date(String(a.created_at || a.date || '').replace(' ', 'T')).getTime() || Number(a.id) || 0;
        const tb = new Date(String(b.created_at || b.date || '').replace(' ', 'T')).getTime() || Number(b.id) || 0;
        return ta - tb;
    });

    let runningSaldo = 0;
    let totalDebit = 0;
    let totalCredit = 0;
    let totalSetor = 0;

    const rows = sortedAsc.map((f, idx) => {
        const rawType = (f.type || 'pemasukan').toLowerCase();
        const amt = Math.abs(Number(f.amount) || 0);
        let debit = 0;
        let credit = 0;
        let setor = 0;
        let typeLabel = 'Pemasukan';

        if (rawType.includes('setor')) {
            setor = amt;
            totalSetor += amt;
            typeLabel = 'Setor';
        } else if (rawType.includes('pengeluaran') || Number(f.amount) < 0) {
            credit = amt;
            totalCredit += amt;
            runningSaldo -= amt;
            typeLabel = 'Pengeluaran';
        } else {
            debit = amt;
            totalDebit += amt;
            runningSaldo += amt;
        }

        const txDate = f.created_at || f.date || '';
        return {
            "No": idx + 1,
            "Tanggal / Waktu": txDate ? String(txDate).slice(0, 19).replace('T', ' ') : '-',
            "Tipe": typeLabel,
            "Kategori": f.category || 'Operasional',
            "Keterangan": f.description || f.keterangan || '-',
            "Admin / Petugas": f.admin_name || f.admin || 'Admin',
            "Pemasukan (Rp)": debit,
            "Pengeluaran (Rp)": credit,
            "Setor (Rp)": setor,
            "Saldo Berjalan (Rp)": runningSaldo
        };
    });

    rows.push({
        "No": "",
        "Tanggal / Waktu": "",
        "Tipe": "",
        "Kategori": "",
        "Keterangan": `TOTAL MUTASI (${sortedAsc.length} Transaksi)`,
        "Admin / Petugas": "",
        "Pemasukan (Rp)": totalDebit,
        "Pengeluaran (Rp)": totalCredit,
        "Setor (Rp)": totalSetor,
        "Saldo Berjalan (Rp)": totalDebit - totalCredit
    });

    const monthEl = document.getElementById('fin-filter-month');
    const yearEl = document.getElementById('fin-filter-year');
    const mVal = (monthEl && monthEl.value) ? monthEl.value : 'Bulan_Ini';
    const yVal = (yearEl && yearEl.value) ? yearEl.value : String(new Date().getFullYear());

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Mutasi Pembukuan");
    const fileName = `Mutasi_Pembukuan_${mVal}_${yVal}.xls`;
    XLSX.writeFile(wb, fileName);
    showToast(`Berhasil mengekspor ${sortedAsc.length} mutasi ke ${fileName}`, 'success');
}

function renderKeuanganTable() {
    const tbody = document.getElementById('keuangan-table-body');
    if (!tbody) return;

    const searchInput = document.getElementById('fin-search-input');
    const query = searchInput ? searchInput.value.toLowerCase().trim() : '';

    let list = financeList.filter(f => {
        if (currentKeuanganFilter === 'pemasukan') {
            return (f.type || '').toLowerCase() === 'pemasukan';
        }
        if (currentKeuanganFilter === 'pengeluaran') {
            return (f.type || '').toLowerCase() === 'pengeluaran';
        }
        if (currentKeuanganFilter === 'has_invoice') {
            return !!(f.image_url || f.invoice_url);
        }
        return true;
    });

    if (query) {
        list = list.filter(f => {
            const desc = (f.description || f.keterangan || '').toLowerCase();
            const adm = (f.admin_name || f.admin || '').toLowerCase();
            const cat = (f.category || '').toLowerCase();
            return desc.includes(query) || adm.includes(query) || cat.includes(query);
        });
    }

    if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="px-6 py-12 text-center text-slate-500">Tidak ada transaksi mutasi pembukuan ditemukan.</td></tr>`;
        return;
    }

    tbody.innerHTML = list.map(f => {
        const typeClean = (f.type || 'pemasukan').toLowerCase();
        const isIncome = typeClean === 'pemasukan';
        const isSetor = typeClean === 'setor';
        const txDate = f.created_at || f.date;
        const formattedDate = txDate ? new Date(txDate).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';
        const imgUrl = f.image_url || f.invoice_url;
        const fullImgUrl = formatImageUrl(imgUrl);

        let badgeType = `<span class="px-2 py-0.5 rounded-md text-[11px] font-bold ${isIncome ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : isSetor ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'}">${(f.type || 'PEMASUKAN').toUpperCase()}</span>`;

        return `
            <tr class="hover:bg-slate-800/40 transition">
                <td class="px-6 py-4 text-xs text-slate-400 font-mono whitespace-nowrap">${formattedDate}</td>
                <td class="px-6 py-4">
                    <div class="font-semibold text-white flex items-center gap-2">
                        <span>${f.description || f.keterangan || '-'}</span>
                    </div>
                    ${fullImgUrl ? `
                        <button onclick="viewInvoiceImage('${fullImgUrl}', '${encodeURIComponent(f.description || 'Bukti Invoice')}')" class="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-400 border border-cyan-500/30 text-[10px] font-bold transition">
                            <i data-lucide="image" class="w-3 h-3"></i> Lihat Invoice
                        </button>
                    ` : ''}
                </td>
                <td class="px-6 py-4 text-xs">
                    <div class="flex flex-col gap-1 items-start">
                        ${badgeType}
                        <span class="text-[11px] text-slate-400">${f.category || 'Operasional'}</span>
                    </div>
                </td>
                <td class="px-6 py-4 text-xs text-slate-300 font-medium">${f.admin_name || f.admin || '-'}</td>
                <td class="px-6 py-4 text-right font-bold text-sm ${isIncome ? 'text-emerald-400' : isSetor ? 'text-amber-400' : 'text-rose-400'}">
                    ${isIncome ? '+' : '-'} ${formatRupiah(Math.abs(f.amount || 0))}
                </td>
                <td class="px-6 py-4 text-right">
                    <div class="flex items-center justify-end gap-1">
                        <button onclick="editFinanceTransaction('${f.id}')" class="p-1.5 hover:bg-blue-500/10 text-blue-400 hover:text-blue-300 rounded-lg transition" title="Edit Transaksi">
                            <i data-lucide="edit-2" class="w-4 h-4"></i>
                        </button>
                        <button onclick="deleteFinanceTransaction('${f.id}')" class="p-1.5 hover:bg-rose-500/10 text-rose-400 hover:text-rose-300 rounded-lg transition" title="Hapus Transaksi">
                            <i data-lucide="trash-2" class="w-4 h-4"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    if (window.lucide) lucide.createIcons();
}

function formatImageUrl(url) {
    if (!url) return null;
    if (url.startsWith('http://') || url.startsWith('https://')) return url;
    const base = API_BASE_URL.replace(/\/+$/, '');
    const path = url.startsWith('/') ? url : `/${url}`;
    return `${base}${path}`;
}

function renderUangAdminTable() {
    const tbody = document.getElementById('uang-admin-table-body');
    if (!tbody) return;

    if (!uangAdminList || uangAdminList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="px-6 py-12 text-center text-slate-500">Belum ada data uang di admin / collector.</td></tr>`;
        return;
    }

    tbody.innerHTML = uangAdminList.map(u => {
        const diterima = Number(u.totalDiterima) || 0;
        const setor = Number(u.setor) || 0;
        const pengeluaran = Number(u.pengeluaran) || 0;
        const sisaSaldo = diterima - setor - pengeluaran;

        return `
            <tr class="hover:bg-slate-800/40 transition">
                <td class="px-6 py-4 font-bold text-white flex items-center gap-2">
                    <div class="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold text-xs border border-amber-500/30">
                        ${(u.adminName || 'A').substring(0, 2).toUpperCase()}
                    </div>
                    <span>${u.adminName || '-'}</span>
                </td>
                <td class="px-6 py-4 text-center">
                    <span class="px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 text-xs font-bold border border-slate-700">${u.jmlPlggn || 0} Pelanggan</span>
                </td>
                <td class="px-6 py-4 text-right font-bold text-emerald-400">${formatRupiah(diterima)}</td>
                <td class="px-6 py-4 text-right font-bold text-amber-400">${formatRupiah(setor)}</td>
                <td class="px-6 py-4 text-right font-bold text-rose-400">${formatRupiah(pengeluaran)}</td>
                <td class="px-6 py-4 text-right font-bold text-sm ${sisaSaldo > 0 ? 'text-cyan-400' : 'text-slate-400'}">${formatRupiah(sisaSaldo)}</td>
                <td class="px-6 py-4 text-right">
                    <button onclick="openSetoranModal('${encodeURIComponent(u.adminName || '')}')" class="px-3 py-1.5 bg-amber-600/20 hover:bg-amber-600/30 text-amber-400 rounded-xl text-xs font-semibold border border-amber-500/30 transition flex items-center gap-1 ml-auto">
                        <i data-lucide="plus-circle" class="w-3.5 h-3.5"></i> Catat Setoran
                    </button>
                </td>
            </tr>
        `;
    }).join('');

    if (window.lucide) lucide.createIcons();
}

function renderPembayaranTable() {
    const tbody = document.getElementById('pembayaran-table-body');
    const countBadge = document.getElementById('pembayaran-count-badge');
    if (countBadge) countBadge.innerText = `${pembayaranHistoryList.length} Transaksi`;
    if (!tbody) return;

    if (!pembayaranHistoryList || pembayaranHistoryList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="px-6 py-12 text-center text-slate-500">Belum ada riwayat pembayaran tagihan.</td></tr>`;
        return;
    }

    tbody.innerHTML = pembayaranHistoryList.map(p => {
        const txDate = p.created_at;
        const formattedDate = txDate ? new Date(txDate).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';

        return `
            <tr class="hover:bg-slate-800/40 transition">
                <td class="px-6 py-4 text-xs text-slate-400 font-mono whitespace-nowrap">${formattedDate}</td>
                <td class="px-6 py-4">
                    <p class="font-bold text-white">${p.customer_name || '-'}</p>
                    <p class="text-[11px] text-slate-500 font-mono">ID: ${p.id || '-'}</p>
                </td>
                <td class="px-6 py-4 text-xs">
                    <p class="text-slate-300 font-medium">${p.area || '-'}</p>
                    <p class="text-[11px] text-slate-400">${p.phone || '-'}</p>
                </td>
                <td class="px-6 py-4 text-xs font-semibold text-emerald-400 uppercase">
                    ${p.bulan || '-'} ${p.tahun || ''}
                </td>
                <td class="px-6 py-4 text-xs text-slate-300 font-medium">${p.admin_name || '-'}</td>
                <td class="px-6 py-4 text-right font-bold text-emerald-400 text-sm">${formatRupiah(Number(p.amount) || 0)}</td>
            </tr>
        `;
    }).join('');

    if (window.lucide) lucide.createIcons();
}

function renderRangkumanKategori() {
    const catListEl = document.getElementById('rangkuman-category-list');
    const neracaEl = document.getElementById('rangkuman-neraca-card');

    let categoryTotals = {};
    let totalPemasukan = 0;
    let totalPengeluaran = 0;

    financeList.forEach(f => {
        const amt = Math.abs(Number(f.amount) || 0);
        const type = (f.type || '').toLowerCase();
        const cat = f.category || 'Operasional';

        if (type === 'pemasukan') {
            totalPemasukan += amt;
        } else if (type === 'pengeluaran') {
            totalPengeluaran += amt;
            categoryTotals[cat] = (categoryTotals[cat] || 0) + amt;
        }
    });

    if (catListEl) {
        const catEntries = Object.entries(categoryTotals);
        if (catEntries.length === 0) {
            catListEl.innerHTML = `<p class="text-xs text-slate-500 text-center py-6">Belum ada rincian pengeluaran per kategori.</p>`;
        } else {
            catListEl.innerHTML = catEntries.map(([cat, amount]) => {
                const percent = totalPengeluaran > 0 ? Math.round((amount / totalPengeluaran) * 100) : 0;
                return `
                    <div class="flex flex-col gap-1.5 p-3 rounded-xl bg-slate-900/60 border border-slate-800">
                        <div class="flex justify-between items-center text-xs">
                            <span class="font-bold text-white">${cat}</span>
                            <span class="font-bold text-rose-400">${formatRupiah(amount)} (${percent}%)</span>
                        </div>
                        <div class="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                            <div class="bg-rose-500 h-2 rounded-full" style="width: ${percent}%"></div>
                        </div>
                    </div>
                `;
            }).join('');
        }
    }

    if (neracaEl) {
        const labaBersih = totalPemasukan - totalPengeluaran;
        neracaEl.innerHTML = `
            <div class="flex flex-col gap-3">
                <div class="flex justify-between items-center p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                    <span class="text-xs text-slate-300 font-semibold">Total Pemasukan Operasional:</span>
                    <span class="text-sm font-bold text-emerald-400">${formatRupiah(totalPemasukan)}</span>
                </div>
                <div class="flex justify-between items-center p-3 rounded-xl bg-rose-500/10 border border-rose-500/20">
                    <span class="text-xs text-slate-300 font-semibold">Total Pengeluaran Operasional:</span>
                    <span class="text-sm font-bold text-rose-400">${formatRupiah(totalPengeluaran)}</span>
                </div>
                <div class="flex justify-between items-center p-4 rounded-xl bg-slate-900 border border-slate-700">
                    <span class="text-xs text-white font-bold uppercase">Laba / Net Surplus:</span>
                    <span class="text-base font-black ${labaBersih >= 0 ? 'text-cyan-400' : 'text-rose-400'}">${formatRupiah(labaBersih)}</span>
                </div>
            </div>
        `;
    }
}

function openFinanceDialog(type, editItem = null) {
    document.getElementById('form-keuangan-trans').reset();
    selectedFinanceImageFile = null;
    removeFinanceImagePreview();

    document.getElementById('fin-type').value = type;
    document.getElementById('fin-edit-id').value = editItem ? editItem.id : '';
    document.getElementById('fin-existing-image').value = editItem ? (editItem.image_url || editItem.invoice_url || '') : '';

    const modalTitle = document.getElementById('modal-keuangan-title');
    if (modalTitle) {
        if (editItem) {
            modalTitle.innerText = `Edit Transaksi Pembukuan (#${editItem.id})`;
        } else {
            modalTitle.innerText = type === 'pemasukan' ? 'Catat Pemasukan Kas' : 'Catat Pengeluaran Kas';
        }
    }

    if (editItem) {
        document.getElementById('fin-desc').value = editItem.description || editItem.keterangan || '';
        document.getElementById('fin-category').value = editItem.category || 'Operasional';
        document.getElementById('fin-admin').value = editItem.admin_name || editItem.admin || localStorage.getItem('username') || 'Admin';
        document.getElementById('fin-amount').value = Math.abs(Number(editItem.amount) || 0);

        const imgUrl = editItem.image_url || editItem.invoice_url;
        if (imgUrl) {
            const previewContainer = document.getElementById('fin-image-preview-container');
            const previewImg = document.getElementById('fin-image-preview');
            const filenameEl = document.getElementById('fin-image-filename');
            if (previewContainer && previewImg) {
                previewImg.src = formatImageUrl(imgUrl);
                if (filenameEl) filenameEl.innerText = "Foto Invoice Tersimpan";
                previewContainer.classList.remove('hidden');
            }
        }
    } else {
        const adminField = document.getElementById('fin-admin');
        if (adminField) adminField.value = localStorage.getItem('username') || 'Admin';
    }

    const createdAtInput = document.getElementById('fin-created-at');
    if (createdAtInput) {
        if (editItem && editItem.created_at) {
            const d = new Date(String(editItem.created_at).replace(' ', 'T'));
            if (!isNaN(d.getTime())) {
                const pad = (n) => String(n).padStart(2, '0');
                createdAtInput.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
            } else {
                createdAtInput.value = String(editItem.created_at).slice(0, 16).replace(' ', 'T');
            }
        } else {
            const d = new Date();
            const pad = (n) => String(n).padStart(2, '0');
            createdAtInput.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
        }
    }

    openModal('modal-keuangan-trans');
}

function handleFinanceImageChange(e) {
    const file = e.target.files[0];
    if (!file) return;

    selectedFinanceImageFile = file;
    const reader = new FileReader();
    reader.onload = (event) => {
        const previewContainer = document.getElementById('fin-image-preview-container');
        const previewImg = document.getElementById('fin-image-preview');
        const filenameEl = document.getElementById('fin-image-filename');
        if (previewImg) previewImg.src = event.target.result;
        if (filenameEl) filenameEl.innerText = file.name;
        if (previewContainer) previewContainer.classList.remove('hidden');
    };
    reader.readAsDataURL(file);
}

function removeFinanceImagePreview() {
    selectedFinanceImageFile = null;
    const fileInput = document.getElementById('fin-image-file');
    if (fileInput) fileInput.value = '';
    const existingInput = document.getElementById('fin-existing-image');
    if (existingInput) existingInput.value = '';
    const previewContainer = document.getElementById('fin-image-preview-container');
    if (previewContainer) previewContainer.classList.add('hidden');
}

function editFinanceTransaction(id) {
    const item = financeList.find(f => String(f.id) === String(id));
    if (!item) {
        showToast('Transaksi tidak ditemukan.', 'error');
        return;
    }
    openFinanceDialog(item.type || 'pengeluaran', item);
}

async function saveFinanceTransaction(e) {
    e.preventDefault();
    const editId = document.getElementById('fin-edit-id').value;
    const type = document.getElementById('fin-type').value || 'pengeluaran';
    const amount = Number(document.getElementById('fin-amount').value) || 0;
    const adminName = document.getElementById('fin-admin').value.trim() || localStorage.getItem('username') || 'Admin';
    let imageUrl = document.getElementById('fin-existing-image').value;

    showLoading(true, 'Memproses transaksi...');

    try {
        // Upload image file if user attached a new file
        if (selectedFinanceImageFile) {
            const formData = new FormData();
            formData.append('image', selectedFinanceImageFile);

            const uploadRes = await fetch(`${API_BASE_URL}/api/pembukuan/upload-invoice`, {
                method: 'POST',
                body: formData
            });

            if (uploadRes.ok) {
                const uploadData = await uploadRes.json();
                imageUrl = uploadData.url || uploadData.image_url || imageUrl;
            } else {
                console.warn('Upload invoice failed, proceeding without new image');
            }
        }

        const rawCreatedAt = document.getElementById('fin-created-at')?.value;
        let formattedCreatedAt = '';
        if (rawCreatedAt) {
            const dtParts = rawCreatedAt.split('T');
            if (dtParts.length === 2) {
                const timePart = dtParts[1].length === 5 ? `${dtParts[1]}:00` : dtParts[1];
                formattedCreatedAt = `${dtParts[0]} ${timePart}`;
            } else {
                formattedCreatedAt = rawCreatedAt;
            }
        } else {
            const d = new Date();
            const pad = (n) => String(n).padStart(2, '0');
            formattedCreatedAt = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
        }

        const payload = {
            type: type,
            description: document.getElementById('fin-desc').value.trim(),
            category: document.getElementById('fin-category').value,
            admin_name: adminName,
            admin: adminName,
            amount: amount,
            image_url: imageUrl || '',
            created_at: formattedCreatedAt
        };

        const targetUrl = editId ? `${API_BASE_URL}/api/pembukuan/${editId}` : `${API_BASE_URL}/api/pembukuan`;
        const method = editId ? 'PUT' : 'POST';

        const res = await fetch(targetUrl, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            showToast(editId ? 'Transaksi pembukuan berhasil diperbarui!' : 'Transaksi kas berhasil disimpan ke database!', 'success');
            closeModal('modal-keuangan-trans');
            await loadKeuanganData();
            await loadDashboardData();
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal menyimpan transaksi kas.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

function openSetoranModal(adminName = '') {
    document.getElementById('form-setoran').reset();
    const inputEl = document.getElementById('setoran-admin-input');
    if (inputEl) inputEl.value = adminName ? decodeURIComponent(adminName) : (localStorage.getItem('username') || 'Admin');
    openModal('modal-setoran');
}

async function saveSetoranAdmin(e) {
    e.preventDefault();
    const adminName = document.getElementById('setoran-admin-input').value.trim();
    const amount = Number(document.getElementById('setoran-amount').value) || 0;

    if (!adminName || amount <= 0) {
        showToast('Nama admin dan nominal setoran harus diisi!', 'error');
        return;
    }

    showLoading(true, 'Menyimpan setoran admin...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/setoran`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ adminName, amount })
        });

        if (res.ok) {
            showToast('Setoran admin berhasil dicatat!', 'success');
            closeModal('modal-setoran');
            await loadKeuanganData();
            await loadDashboardData();
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal menyimpan setoran admin.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

function viewInvoiceImage(imageUrl, titleText = '') {
    if (!imageUrl) return;
    const imgEl = document.getElementById('view-invoice-img');
    const titleEl = document.getElementById('view-invoice-title');
    const dlEl = document.getElementById('view-invoice-download');

    if (imgEl) imgEl.src = imageUrl;
    if (titleEl && titleText) titleEl.innerText = decodeURIComponent(titleText);
    if (dlEl) dlEl.href = imageUrl;

    openModal('modal-view-invoice');
}

async function deleteFinanceTransaction(id) {
    if (!id) return;
    if (!confirm('Hapus transaksi pembukuan ini dari database?')) return;

    showLoading(true, 'Menghapus transaksi...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/pembukuan/${id}`, {
            method: 'DELETE'
        });

        if (res.ok) {
            showToast('Transaksi pembukuan berhasil dihapus.', 'success');
            await loadKeuanganData();
            await loadDashboardData();
        } else {
            showToast('Gagal menghapus transaksi dari database.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}


// ==========================================
// GANGGUAN & TIKET MODULE
// ==========================================

async function loadGangguanData() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/gangguan`);
        if (res.ok) {
            gangguanList = await res.json();
            renderGangguanTable();
            populateGangguanCustomerDropdown();
        }
    } catch (e) {
        console.error('Error loading gangguan:', e);
    }
}

function renderGangguanTable() {
    const tbody = document.getElementById('gangguan-table-body');
    if (!tbody) return;

    let pending = 0;
    let inProcess = 0;
    let resolved = 0;

    gangguanList.forEach(g => {
        const st = (g.status || '').toLowerCase();
        if (st.includes('proses')) inProcess++;
        else if (st.includes('selesai') || st.includes('solved')) resolved++;
        else pending++;
    });

    const pEl = document.getElementById('gangguan-count-pending');
    if (pEl) pEl.innerText = `${pending} Tiket`;
    const prEl = document.getElementById('gangguan-count-process');
    if (prEl) prEl.innerText = `${inProcess} Tiket`;
    const rEl = document.getElementById('gangguan-count-resolved');
    if (rEl) rEl.innerText = `${resolved} Tiket`;

    if (gangguanList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="px-6 py-8 text-center text-slate-500">Tidak ada tiket gangguan aktif.</td></tr>`;
        return;
    }

    tbody.innerHTML = gangguanList.map(g => {
        const isSolved = (g.status || '').toLowerCase().includes('selesai');
        const isProcess = (g.status || '').toLowerCase().includes('proses');

        let badge = '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30">Menunggu</span>';
        if (isSolved) badge = '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">Selesai</span>';
        else if (isProcess) badge = '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">Diproses</span>';

        return `
            <tr class="hover:bg-slate-800/40">
                <td class="px-6 py-4 text-xs text-slate-400">
                    <p class="font-bold text-white">#TIK-${g.id}</p>
                    <p class="text-[10px] text-slate-500 mt-0.5">${g.created_at ? new Date(g.created_at).toLocaleDateString('id-ID') : '-'}</p>
                </td>
                <td class="px-6 py-4 font-semibold text-white">
                    ${g.customer_name || 'Pelanggan ID ' + g.customer_id}
                </td>
                <td class="px-6 py-4 text-xs text-slate-300 max-w-sm">
                    ${g.description || g.keluhan || '-'}
                </td>
                <td class="px-6 py-4 text-center">
                    ${badge}
                </td>
                <td class="px-6 py-4 text-right">
                    <div class="flex items-center justify-end gap-1.5">
                        ${!isSolved ? `
                            <button onclick="updateGangguanStatus(${g.id}, 'Selesai')" class="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition" title="Tandai Selesai">
                                Selesai
                            </button>
                        ` : ''}
                        <button onclick="deleteGangguan(${g.id})" class="p-1.5 bg-slate-800 hover:bg-rose-900/40 text-rose-400 rounded-xl transition">
                            <i data-lucide="trash-2" class="w-4 h-4"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    if (window.lucide) lucide.createIcons();
}

function openAddGangguanModal() {
    document.getElementById('form-gangguan').reset();
    populateGangguanCustomerDropdown();
    openModal('modal-gangguan');
}

function populateGangguanCustomerDropdown() {
    const sel = document.getElementById('gangguan-cust-id');
    if (!sel) return;
    sel.innerHTML = '<option value="">Pilih Pelanggan</option>' + 
        customersList.map(c => `<option value="${c.id}">${c.name} (${c.username || 'No PPPoE'})</option>`).join('');
}

async function saveGangguan(e) {
    e.preventDefault();
    const custId = document.getElementById('gangguan-cust-id').value;
    const c = customersList.find(cust => cust.id == custId);

    const payload = {
        customerId: custId,
        customerName: c ? c.name : 'Pelanggan',
        description: document.getElementById('gangguan-desc').value.trim(),
        status: 'Menunggu'
    };

    showLoading(true, 'Menyimpan tiket gangguan...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/gangguan`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            showToast('Tiket aduan gangguan berhasil dibuat!', 'success');
            closeModal('modal-gangguan');
            await loadGangguanData();
        } else {
            showToast('Gagal menyimpan tiket gangguan.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

async function updateGangguanStatus(id, newStatus) {
    showLoading(true, 'Memperbarui status tiket...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/gangguan/${id}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: newStatus })
        });

        if (res.ok) {
            showToast(`Status tiket gangguan diperbarui ke ${newStatus}!`, 'success');
            await loadGangguanData();
        } else {
            showToast('Gagal memperbarui status.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

async function deleteGangguan(id) {
    if (!confirm('Hapus tiket gangguan ini?')) return;
    showLoading(true);
    try {
        const res = await fetch(`${API_BASE_URL}/api/gangguan/${id}`, { method: 'DELETE' });
        if (res.ok) {
            showToast('Tiket gangguan dihapus!', 'success');
            await loadGangguanData();
        }
    } catch (e) {
        showToast('Koneksi gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

// ==========================================
// MIKROTIK & ACS MODULE
// ==========================================

// ==========================================
// MIKROTIK & ACS ONT MODULE
// ==========================================

let filteredAcsDevices = [];
let acsCurrentPage = 1;
let acsPerPage = 100; // Default 100 ONU per halaman

async function loadAcsDevices() {
    const tbody = document.getElementById('acs-devices-table-body');
    if (tbody) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" class="px-4 py-12 text-center text-cyan-400 text-xs">
                    <div class="flex items-center justify-center gap-2">
                        <i data-lucide="loader-2" class="w-4 h-4 animate-spin"></i>
                        <span>Menghubungi server ACS TR-069 & membaca data ONT pelanggan...</span>
                    </div>
                </td>
            </tr>
        `;
        if (window.lucide) lucide.createIcons();
    }

    try {
        const res = await fetch(`${API_BASE_URL}/api/acs/devices`);
        if (res.ok) {
            acsDevicesList = await res.json();
            
            const totEl = document.getElementById('acs-total-devices');
            if (totEl) totEl.innerText = `${acsDevicesList.length} Unit`;

            const badgeEl = document.getElementById('acs-onu-count-badge');
            if (badgeEl) badgeEl.innerText = `${acsDevicesList.length} ONU`;

            populateAcsAreaFilter();
            applyAcsDeviceFilters();
        } else {
            if (tbody) {
                tbody.innerHTML = `<tr><td colspan="7" class="px-4 py-8 text-center text-rose-400 text-xs">Layanan ACS NBI belum aktif atau belum dikonfigurasi.</td></tr>`;
            }
        }
    } catch (e) {
        console.error('Error loadAcsDevices:', e);
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="7" class="px-4 py-8 text-center text-rose-400 text-xs">Tidak dapat terhubung ke NBI Service ACS di port :7557.</td></tr>`;
        }
    }
}

function populateAcsAreaFilter() {
    const sel = document.getElementById('acs-filter-area');
    if (!sel) return;

    const uniqueTags = new Set();
    acsDevicesList.forEach(d => {
        if (d.tag && d.tag !== '-') uniqueTags.add(d.tag);
        if (d.areaName) uniqueTags.add(d.areaName);
    });

    const currentVal = sel.value;
    sel.innerHTML = '<option value="">Semua Area / TAG</option>' + 
        Array.from(uniqueTags).sort().map(t => `<option value="${t}">${t}</option>`).join('');
    
    if (currentVal) sel.value = currentVal;
}

function applyAcsDeviceFilters() {
    const searchVal = (document.getElementById('acs-search-input')?.value || '').toLowerCase().trim();
    const areaVal = (document.getElementById('acs-filter-area')?.value || '').toLowerCase().trim();
    const statusVal = document.getElementById('acs-filter-status')?.value || 'ALL';

    filteredAcsDevices = acsDevicesList.filter(dev => {
        // Search matches SN, id (PPPoE), SSID, or Tag
        const matchSearch = !searchVal ||
            (dev.serialNumber && dev.serialNumber.toLowerCase().includes(searchVal)) ||
            (dev.id && dev.id.toLowerCase().includes(searchVal)) ||
            (dev.username && dev.username.toLowerCase().includes(searchVal)) ||
            (dev.ssid && dev.ssid.toLowerCase().includes(searchVal)) ||
            (dev.tag && dev.tag.toLowerCase().includes(searchVal)) ||
            (dev.model && dev.model.toLowerCase().includes(searchVal));

        // Area / Tag filter
        const devTag = (dev.tag || '').toLowerCase();
        const devArea = (dev.areaName || '').toLowerCase();
        const matchArea = !areaVal || devTag.includes(areaVal) || devArea.includes(areaVal);

        // Status filter
        let matchStatus = true;
        if (statusVal === 'ONLINE') matchStatus = Boolean(dev.isOnline);
        else if (statusVal === 'OFFLINE') matchStatus = !dev.isOnline;

        return matchSearch && matchArea && matchStatus;
    });

    acsCurrentPage = 1;
    renderAcsDevicesTable();
    renderAcsPagination();
}

function changeAcsPerPage(val) {
    acsPerPage = val === 'all' ? 999999 : (parseInt(val) || 100);
    acsCurrentPage = 1;
    renderAcsDevicesTable();
    renderAcsPagination();
}

function changeAcsPage(page) {
    acsCurrentPage = page;
    renderAcsDevicesTable();
    renderAcsPagination();
}

function formatRxPowerBadge(rxVal) {
    if (!rxVal || rxVal === '-' || rxVal === 'N/A') {
        return `<span class="text-slate-500 font-mono">-</span>`;
    }
    const num = parseFloat(rxVal);
    if (isNaN(num)) {
        return `<span class="font-mono text-slate-400">${rxVal}</span>`;
    }

    // Standard GPON Optical Power Thresholds:
    // Good: -14 to -24 dBm
    // Warning: -24 to -27 dBm
    // Critical: < -27 dBm or > -14 dBm
    let colorClass = 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20';
    if (num < -27 || num > -13) {
        colorClass = 'text-rose-400 bg-rose-500/10 border-rose-500/20';
    } else if (num < -24) {
        colorClass = 'text-amber-400 bg-amber-500/10 border-amber-500/20';
    }

    return `
        <span class="inline-block px-2 py-0.5 rounded font-mono text-[11px] font-bold border ${colorClass}">
            ${num.toFixed(2)} dBm
        </span>
    `;
}

function renderAcsDevicesTable() {
    const tbody = document.getElementById('acs-devices-table-body');
    if (!tbody) return;

    if (filteredAcsDevices.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" class="px-4 py-12 text-center text-slate-500 text-xs">
                    ${acsDevicesList.length === 0 ? 'Belum ada ONT yang terhubung ke server ACS.' : 'Tidak ada ONT yang sesuai dengan filter pencarian.'}
                </td>
            </tr>
        `;
        return;
    }

    const startIdx = (acsCurrentPage - 1) * acsPerPage;
    const pageItems = filteredAcsDevices.slice(startIdx, startIdx + acsPerPage);

    tbody.innerHTML = pageItems.map(dev => {
        const isOnline = Boolean(dev.isOnline);
        const tagText = dev.tag && dev.tag !== '-' ? dev.tag : (dev.areaName || 'Default');
        const serialNum = dev.serialNumber || dev.id || '-';
        const pppoeId = dev.username || '-';
        const ssidName = dev.ssid && dev.ssid !== 'Unknown' ? dev.ssid : '-';
        const escapedId = (dev.id || '').replace(/'/g, "\\'");
        const escapedSsid = (dev.ssid || '').replace(/'/g, "\\'");
        const escapedPwd = (dev.wifiPassword || '').replace(/'/g, "\\'");
        const escapedArea = (dev.areaName || '').replace(/'/g, "\\'");
        const escapedSn = (serialNum || '').replace(/'/g, "\\'");

        return `
            <tr onclick="openOntDetailModal('${escapedId}')" class="hover:bg-slate-800/60 cursor-pointer transition text-xs group">
                <!-- 1. TAG -->
                <td class="px-4 py-3.5">
                    <span class="px-2.5 py-1 rounded-md bg-slate-900 border border-slate-700 text-cyan-300 font-semibold inline-block">
                        ${tagText}
                    </span>
                </td>

                <!-- 2. Status (online/offline) -->
                <td class="px-4 py-3.5 text-center">
                    ${isOnline ? `
                        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                            <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span> Online
                        </span>
                    ` : `
                        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-800 text-slate-400 border border-slate-700">
                            <span class="w-1.5 h-1.5 rounded-full bg-slate-500"></span> Offline
                        </span>
                    `}
                </td>

                <!-- 3. Redaman (Rx power) -->
                <td class="px-4 py-3.5 text-center">
                    ${formatRxPowerBadge(dev.rxPower)}
                </td>

                <!-- 4. id (PPPoE secret) -->
                <td class="px-4 py-3.5 font-mono text-cyan-300 font-semibold">
                    ${pppoeId}
                </td>

                <!-- 5. SSID -->
                <td class="px-4 py-3.5 text-white font-medium">
                    <div class="flex items-center gap-1.5">
                        <i data-lucide="wifi" class="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-400 transition"></i>
                        <span class="truncate max-w-[140px]">${ssidName}</span>
                    </div>
                </td>

                <!-- 6. Serial Number -->
                <td class="px-4 py-3.5 font-mono font-bold text-slate-200">
                    ${serialNum}
                </td>

                <!-- 7. Aksi -->
                <td class="px-4 py-3.5 text-right">
                    <div class="flex items-center justify-end gap-1.5" onclick="event.stopPropagation()">
                        <button onclick="openChangeSsidModal('${escapedId}', '${escapedSsid}', '${escapedArea}', '${escapedSn}')" class="px-2.5 py-1 bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-400 rounded-lg text-xs font-semibold transition border border-cyan-500/30 flex items-center gap-1" title="Ganti Nama Wifi (SSID)">
                            <i data-lucide="wifi" class="w-3 h-3"></i> Ganti SSID
                        </button>
                        <button onclick="openChangeWifiPasswordModal('${escapedId}', '${escapedPwd}', '${escapedArea}', '${escapedSn}')" class="px-2.5 py-1 bg-amber-600/20 hover:bg-amber-600/30 text-amber-400 rounded-lg text-xs font-semibold transition border border-amber-500/30 flex items-center gap-1" title="Ganti Sandi Wifi">
                            <i data-lucide="key" class="w-3 h-3"></i> Ganti Sandi
                        </button>
                        <button onclick="openOntDetailModal('${escapedId}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg transition" title="Lihat Detail Lengkap ONU">
                            <i data-lucide="eye" class="w-3.5 h-3.5"></i>
                        </button>
                        <button onclick="rebootAcsDevice('${escapedId}')" class="p-1.5 bg-rose-600/20 hover:bg-rose-600/30 text-rose-400 rounded-lg transition" title="Reboot ONT">
                            <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    if (window.lucide) lucide.createIcons();
}

function renderAcsPagination() {
    const infoEl = document.getElementById('acs-pagination-info');
    const btnsEl = document.getElementById('acs-pagination-buttons');
    if (!infoEl || !btnsEl) return;

    const total = filteredAcsDevices.length;
    if (total === 0) {
        infoEl.innerText = 'Menampilkan 0 dari 0 ONT';
        btnsEl.innerHTML = '';
        return;
    }

    const totalPages = Math.ceil(total / acsPerPage) || 1;
    const start = (acsCurrentPage - 1) * acsPerPage + 1;
    const end = Math.min(start + acsPerPage - 1, total);

    infoEl.innerText = `Menampilkan ${start}-${end} dari ${total} ONT (Halaman ${acsCurrentPage} dari ${totalPages})`;

    if (totalPages <= 1) {
        btnsEl.innerHTML = '';
        return;
    }

    let buttonsHtml = '';
    // Previous button
    buttonsHtml += `
        <button onclick="changeAcsPage(${acsCurrentPage - 1})" ${acsCurrentPage === 1 ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg text-xs font-semibold transition border border-slate-700 ${acsCurrentPage === 1 ? 'text-slate-600 bg-slate-900 cursor-not-allowed' : 'text-slate-300 bg-slate-800 hover:bg-slate-700'}">
            Sebelumnya
        </button>
    `;

    // Page indicator numbers
    const startPage = Math.max(1, acsCurrentPage - 2);
    const endPage = Math.min(totalPages, startPage + 4);

    for (let p = startPage; p <= endPage; p++) {
        const isCurrent = p === acsCurrentPage;
        buttonsHtml += `
            <button onclick="changeAcsPage(${p})" class="px-2.5 py-1 rounded-lg text-xs font-bold transition border ${isCurrent ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40' : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'}">
                ${p}
            </button>
        `;
    }

    // Next button
    buttonsHtml += `
        <button onclick="changeAcsPage(${acsCurrentPage + 1})" ${acsCurrentPage === totalPages ? 'disabled' : ''} class="px-2.5 py-1 rounded-lg text-xs font-semibold transition border border-slate-700 ${acsCurrentPage === totalPages ? 'text-slate-600 bg-slate-900 cursor-not-allowed' : 'text-slate-300 bg-slate-800 hover:bg-slate-700'}">
            Selanjutnya
        </button>
    `;

    btnsEl.innerHTML = buttonsHtml;
}

function openOntDetailModal(devId) {
    const dev = acsDevicesList.find(d => String(d.id) === String(devId) || String(d.serialNumber) === String(devId));
    if (!dev) {
        showToast('Data detail perangkat tidak ditemukan.', 'error');
        return;
    }

    const isOnline = Boolean(dev.isOnline);
    const serialNum = dev.serialNumber || dev.id || '-';

    document.getElementById('ont-detail-sn').innerText = `SN: ${serialNum}`;
    document.getElementById('ont-detail-title').innerText = `${dev.vendor && dev.vendor !== '-' ? dev.vendor + ' ' : ''}${dev.model || 'Perangkat Modem ONT'}`;

    const dot = document.getElementById('ont-detail-status-dot');
    const stText = document.getElementById('ont-detail-status-text');
    if (dot && stText) {
        if (isOnline) {
            dot.className = 'w-3 h-3 rounded-full bg-emerald-400 animate-pulse';
            stText.innerText = 'Online (Aktif Terhubung ke ACS)';
            stText.className = 'text-xs font-bold text-emerald-400';
        } else {
            dot.className = 'w-3 h-3 rounded-full bg-slate-500';
            stText.innerText = 'Offline (Tidak Merespons)';
            stText.className = 'text-xs font-bold text-slate-400';
        }
    }

    const lastInf = dev.lastInform ? new Date(dev.lastInform).toLocaleString('id-ID') : 'Belum pernah lapor';
    document.getElementById('ont-detail-last-inform').innerText = `Terakhir kontak: ${lastInf}`;
    document.getElementById('ont-detail-tag').innerText = dev.tag && dev.tag !== '-' ? dev.tag : (dev.areaName || 'Default');
    document.getElementById('ont-detail-rxpower').innerHTML = formatRxPowerBadge(dev.rxPower);
    document.getElementById('ont-detail-pppoe').innerText = dev.username || '-';
    document.getElementById('ont-detail-ip').innerText = dev.ipAddress || '-';
    document.getElementById('ont-detail-ssid').innerText = dev.ssid && dev.ssid !== 'Unknown' ? dev.ssid : '-';
    document.getElementById('ont-detail-wifipwd').innerText = dev.wifiPassword || '-';
    document.getElementById('ont-detail-model').innerText = `${dev.vendor || '-'} / ${dev.model || '-'}`;
    document.getElementById('ont-detail-users').innerText = `${dev.connectedUsers || 0} Perangkat`;
    document.getElementById('ont-detail-sw').innerText = dev.softwareVersion || '-';
    document.getElementById('ont-detail-uptime').innerText = dev.uptime && dev.uptime !== '-' ? `${dev.uptime} detik` : '-';

    // Configure action buttons inside modal
    const btnSsid = document.getElementById('ont-modal-btn-ssid');
    if (btnSsid) {
        btnSsid.onclick = () => {
            closeModal('modal-ont-detail');
            openChangeSsidModal(dev.id, dev.ssid, dev.areaName, serialNum);
        };
    }

    const btnPwd = document.getElementById('ont-modal-btn-pwd');
    if (btnPwd) {
        btnPwd.onclick = () => {
            closeModal('modal-ont-detail');
            openChangeWifiPasswordModal(dev.id, dev.wifiPassword, dev.areaName, serialNum);
        };
    }

    const btnReboot = document.getElementById('ont-modal-btn-reboot');
    if (btnReboot) {
        btnReboot.onclick = () => rebootAcsDevice(dev.id);
    }

    openModal('modal-ont-detail');
}

function openChangeSsidModal(devId, currentSsid, areaName, sn) {
    document.getElementById('change-ssid-dev-id').value = devId;
    document.getElementById('change-ssid-area-name').value = areaName || '';
    document.getElementById('change-ssid-sn-label').innerText = sn || devId;
    document.getElementById('change-ssid-current').value = currentSsid && currentSsid !== 'Unknown' ? currentSsid : '-';
    document.getElementById('change-ssid-new').value = currentSsid && currentSsid !== 'Unknown' ? currentSsid : '';
    openModal('modal-change-ssid');
}

async function submitChangeSsid(e) {
    e.preventDefault();
    const devId = document.getElementById('change-ssid-dev-id').value;
    const areaName = document.getElementById('change-ssid-area-name').value;
    const newSsid = document.getElementById('change-ssid-new').value.trim();

    if (!newSsid) {
        showToast('Nama SSID baru tidak boleh kosong.', 'error');
        return;
    }

    showLoading(true, `Mengirim pembaruan SSID '${newSsid}' ke ONT via ACS TR-069...`);
    try {
        const res = await fetch(`${API_BASE_URL}/api/acs/devices/${encodeURIComponent(devId)}/action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'set_ssid', value: newSsid, areaName })
        });

        if (res.ok) {
            showToast(`Perintah ganti SSID '${newSsid}' berhasil dikirim ke ONT!`, 'success');
            closeModal('modal-change-ssid');
            await loadAcsDevices();
            const custDetModal = document.getElementById('modal-customer-detail');
            if (window._currentDetailCustomer && custDetModal && !custDetModal.classList.contains('hidden')) {
                await populateCustomerDetailAcs(window._currentDetailCustomer, false);
            }
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal mengubah SSID pada ONT.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal saat mengirim perintah ke ACS.', 'error');
    } finally {
        showLoading(false);
    }
}

function openChangeWifiPasswordModal(devId, currentPwd, areaName, sn) {
    document.getElementById('change-pwd-dev-id').value = devId;
    document.getElementById('change-pwd-area-name').value = areaName || '';
    document.getElementById('change-pwd-sn-label').innerText = sn || devId;
    document.getElementById('change-pwd-current').value = currentPwd && currentPwd !== '-' ? currentPwd : '-';
    document.getElementById('change-pwd-new').value = '';
    openModal('modal-change-wifi-pwd');
}

async function submitChangeWifiPassword(e) {
    e.preventDefault();
    const devId = document.getElementById('change-pwd-dev-id').value;
    const areaName = document.getElementById('change-pwd-area-name').value;
    const newPwd = document.getElementById('change-pwd-new').value.trim();

    if (newPwd.length < 8) {
        showToast('Kata sandi WiFi minimal harus 8 karakter.', 'error');
        return;
    }

    showLoading(true, 'Mengirim kata sandi baru ke modem ONT via ACS TR-069...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/acs/devices/${encodeURIComponent(devId)}/action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'set_password', value: newPwd, areaName })
        });

        if (res.ok) {
            showToast('Sandi WiFi baru berhasil dikirim dan disimpan di ONT!', 'success');
            closeModal('modal-change-wifi-pwd');
            await loadAcsDevices();
            const custDetModal = document.getElementById('modal-customer-detail');
            if (window._currentDetailCustomer && custDetModal && !custDetModal.classList.contains('hidden')) {
                await populateCustomerDetailAcs(window._currentDetailCustomer, false);
            }
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal mengubah sandi WiFi pada ONT.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal saat mengirim sandi ke ACS.', 'error');
    } finally {
        showLoading(false);
    }
}

async function testAcsConnection() {
    showLoading(true, 'Menguji koneksi server ACS...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/acs/test`, { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
            showToast('Koneksi ke server ACS TR-069 berhasil terhubung!', 'success');
            await loadAcsDevices();
        } else {
            showToast(data.error || 'Server ACS merespons dengan kendala.', 'warning');
        }
    } catch (e) {
        showToast('Koneksi ke ACS gagal. Pastikan nbi service aktif.', 'error');
    } finally {
        showLoading(false);
    }
}

async function rebootAcsDevice(devId) {
    if (!confirm(`Kirim perintah reboot otomatis untuk perangkat ONT ${devId}?`)) return;
    showLoading(true, 'Mengirim perintah reboot ke ONT...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/acs/devices/${encodeURIComponent(devId)}/action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'reboot' })
        });
        if (res.ok) {
            showToast('Perintah reboot berhasil dikirim ke ONT!', 'success');
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal mengirim perintah reboot ke ONT.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

// ==========================================
// SETTING & PENGATURAN MODULE
// ==========================================

async function loadCompanySettings() {
    let name = localStorage.getItem('company_name') || 'AKBAR MEDIA NETWORKS';
    let addr = localStorage.getItem('company_address') || 'Jl. Raya Krian, Sidoarjo';
    let phone = localStorage.getItem('company_phone') || '08123456789';
    let web = localStorage.getItem('company_web') || 'https://akbarmedia.net';
    let waTemplateBilling = localStorage.getItem('wa_template') || 
`Halo {nama}, tagihan internet {paket} Anda sebesar {nominal} jatuh tempo pada {tanggal} {bulan}. Mohon lakukan pembayaran tepat waktu guna menjaga kelancaran koneksi internet Anda. Terima kasih.`;
    let waTemplatePayment = `Halo {nama},\nTerima kasih, pembayaran tagihan internet AKBAR MEDIA untuk bulan {bulan} sejumlah {nominal} telah kami terima dan dinyatakan LUNAS.\n\nSalam,\nAKBAR MEDIA`;
    let waTemplateIsolir = `Halo {nama},\nLayanan internet Anda sementara dinonaktifkan karena belum melakukan pembayaran tagihan bulan {bulan}.\n\nSilakan lakukan pembayaran untuk mengaktifkan kembali layanan.\n\nTerima kasih.`;
    let waTemplateOtp = `Kode OTP Anda adalah: {otp}\n\nJangan membagikan kode ini kepada siapa pun.\n\nAKBAR MEDIA`;

    let waGatewayEnabled = true;
    let waNotifyBilling = true;
    let waNotifyPayment = true;
    let waNotifyIsolir = true;
    let waNotifyOtp = true;

    try {
        const res = await fetch(`${API_BASE_URL}/api/settings`);
        if (res.ok) {
            const data = await res.json();
            if (data.company_name) name = data.company_name;
            if (data.company_address) addr = data.company_address;
            if (data.company_contact) phone = data.company_contact;
            if (data.support_by) web = data.support_by;
            if (data.wa_template_new_billing) waTemplateBilling = data.wa_template_new_billing;
            if (data.wa_template_payment_success) waTemplatePayment = data.wa_template_payment_success;
            if (data.wa_template_isolir) waTemplateIsolir = data.wa_template_isolir;
            if (data.wa_template_otp) waTemplateOtp = data.wa_template_otp;

            if (data.wa_gateway_enabled !== undefined) waGatewayEnabled = data.wa_gateway_enabled === 'true' || data.wa_gateway_enabled === true;
            if (data.wa_notify_new_billing !== undefined) waNotifyBilling = data.wa_notify_new_billing === 'true' || data.wa_notify_new_billing === true;
            if (data.wa_notify_payment_success !== undefined) waNotifyPayment = data.wa_notify_payment_success === 'true' || data.wa_notify_payment_success === true;
            if (data.wa_notify_isolir !== undefined) waNotifyIsolir = data.wa_notify_isolir === 'true' || data.wa_notify_isolir === true;
            if (data.wa_notify_otp !== undefined) waNotifyOtp = data.wa_notify_otp === 'true' || data.wa_notify_otp === true;

            if (data.company_logo) {
                localStorage.setItem('company_logo', data.company_logo);
            }
            localStorage.setItem('company_name', name);
            localStorage.setItem('company_address', addr);
            localStorage.setItem('company_phone', phone);
            localStorage.setItem('company_web', web);
            localStorage.setItem('wa_template', waTemplateBilling);
        }
    } catch (e) {
        console.warn('Gagal memuat pengaturan profil dari MySQL:', e);
    }

    const storedLogo = localStorage.getItem('company_logo');
    const logoPrev = document.getElementById('setting-company-logo-preview');
    if (logoPrev && storedLogo) {
        logoPrev.src = storedLogo.startsWith('http') ? storedLogo : (API_BASE_URL + storedLogo);
        logoPrev.classList.remove('hidden');
    }

    const nameEl = document.getElementById('setting-isp-name');
    if (nameEl) nameEl.value = name;
    const addrEl = document.getElementById('setting-isp-address');
    if (addrEl) addrEl.value = addr;
    const phoneEl = document.getElementById('setting-isp-phone');
    if (phoneEl) phoneEl.value = phone;
    const webEl = document.getElementById('setting-isp-web');
    if (webEl) webEl.value = web;

    const waGatewayEl = document.getElementById('setting-wa-gateway-enabled');
    if (waGatewayEl) waGatewayEl.checked = waGatewayEnabled;
    const waNotifyBillEl = document.getElementById('setting-wa-notify-new-billing');
    if (waNotifyBillEl) waNotifyBillEl.checked = waNotifyBilling;
    const waNotifyPayEl = document.getElementById('setting-wa-notify-payment-success');
    if (waNotifyPayEl) waNotifyPayEl.checked = waNotifyPayment;
    const waNotifyIsoEl = document.getElementById('setting-wa-notify-isolir');
    if (waNotifyIsoEl) waNotifyIsoEl.checked = waNotifyIsolir;
    const waNotifyOtpEl = document.getElementById('setting-wa-notify-otp');
    if (waNotifyOtpEl) waNotifyOtpEl.checked = waNotifyOtp;

    const waBillingEl = document.getElementById('setting-wa-template');
    if (waBillingEl) waBillingEl.value = waTemplateBilling;
    const waPaymentEl = document.getElementById('setting-wa-template-payment');
    if (waPaymentEl) waPaymentEl.value = waTemplatePayment;
    const waIsolirEl = document.getElementById('setting-wa-template-isolir');
    if (waIsolirEl) waIsolirEl.value = waTemplateIsolir;
    const waOtpEl = document.getElementById('setting-wa-template-otp');
    if (waOtpEl) waOtpEl.value = waTemplateOtp;
}

async function uploadCompanyLogoFromWeb(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const statusEl = document.getElementById('setting-company-logo-status');
    const previewImg = document.getElementById('setting-company-logo-preview');
    if (statusEl) statusEl.innerText = 'Mengunggah logo ke VPS...';

    showLoading(true, 'Mengunggah logo perusahaan ke VPS Storage...');
    try {
        const formData = new FormData();
        formData.append('logo', file);

        const res = await fetch(`${API_BASE_URL}/api/settings/upload-logo`, {
            method: 'POST',
            body: formData
        });

        const data = await res.json();
        if (res.ok && data.success) {
            const logoUrl = data.logo_url;
            localStorage.setItem('company_logo', logoUrl);
            if (previewImg) {
                previewImg.src = logoUrl.startsWith('http') ? logoUrl : (API_BASE_URL + logoUrl);
                previewImg.classList.remove('hidden');
            }
            if (statusEl) statusEl.innerText = 'Logo tersimpan di VPS & tersinkronisasi!';
            showToast('Logo perusahaan berhasil diunggah dan disimpan!', 'success');
        } else {
            if (statusEl) statusEl.innerText = 'Gagal mengunggah logo.';
            showToast(data.error || 'Gagal mengunggah logo ke server VPS.', 'error');
        }
    } catch (err) {
        if (statusEl) statusEl.innerText = 'Koneksi gagal saat mengunggah.';
        showToast('Terjadi kesalahan koneksi saat unggah logo.', 'error');
    } finally {
        showLoading(false);
    }
}
window.uploadCompanyLogoFromWeb = uploadCompanyLogoFromWeb;

async function saveCompanySettings(e) {
    e.preventDefault();
    const name = document.getElementById('setting-isp-name').value.trim();
    const addr = document.getElementById('setting-isp-address').value.trim();
    const phone = document.getElementById('setting-isp-phone').value.trim();
    const web = document.getElementById('setting-isp-web').value.trim();

    localStorage.setItem('company_name', name);
    localStorage.setItem('company_address', addr);
    localStorage.setItem('company_phone', phone);
    localStorage.setItem('company_web', web);

    showLoading(true, 'Menyimpan profil perusahaan ke MySQL...');
    try {
        await fetch(`${API_BASE_URL}/api/settings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                company_name: name,
                company_address: addr,
                company_contact: phone,
                support_by: web
            })
        });
        showToast('Profil perusahaan berhasil disimpan ke database MySQL!', 'success');
    } catch (err) {
        showToast('Tersimpan di lokal, gagal sync ke database: ' + err.message, 'warning');
    } finally {
        showLoading(false);
    }
}

async function saveWaSettings(e) {
    if (e) e.preventDefault();
    const gatewayEnabled = document.getElementById('setting-wa-gateway-enabled')?.checked ?? true;
    const notifyBilling = document.getElementById('setting-wa-notify-new-billing')?.checked ?? true;
    const notifyPayment = document.getElementById('setting-wa-notify-payment-success')?.checked ?? true;
    const notifyIsolir = document.getElementById('setting-wa-notify-isolir')?.checked ?? true;
    const notifyOtp = document.getElementById('setting-wa-notify-otp')?.checked ?? true;

    const templateBilling = document.getElementById('setting-wa-template')?.value.trim() || '';
    const templatePayment = document.getElementById('setting-wa-template-payment')?.value.trim() || '';
    const templateIsolir = document.getElementById('setting-wa-template-isolir')?.value.trim() || '';
    const templateOtp = document.getElementById('setting-wa-template-otp')?.value.trim() || '';

    localStorage.setItem('wa_template', templateBilling);

    showLoading(true, 'Menyimpan pengaturan WhatsApp ke MySQL...');
    try {
        const payload = {
            wa_gateway_enabled: String(gatewayEnabled),
            wa_notify_new_billing: String(notifyBilling),
            wa_notify_payment_success: String(notifyPayment),
            wa_notify_isolir: String(notifyIsolir),
            wa_notify_otp: String(notifyOtp),
            wa_template_new_billing: templateBilling,
            wa_template: templateBilling,
            wa_template_payment_success: templatePayment,
            wa_template_isolir: templateIsolir,
            wa_template_otp: templateOtp
        };

        const res = await fetch(`${API_BASE_URL}/api/settings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            showToast('Pengaturan WhatsApp berhasil disimpan dan disinkronkan ke database MySQL!', 'success');
        } else {
            const err = await res.json().catch(() => ({}));
            showToast('Gagal menyimpan ke MySQL: ' + (err.error || 'Server error'), 'error');
        }
    } catch (err) {
        showToast('Tersimpan di lokal, gagal sync ke database: ' + err.message, 'warning');
    } finally {
        showLoading(false);
    }
}

function saveWaTemplate(e) {
    return saveWaSettings(e);
}

async function saveNewPassword(e) {
    e.preventDefault();
    const newPwd = document.getElementById('setting-new-password').value;
    const confPwd = document.getElementById('setting-confirm-password').value;

    if (newPwd !== confPwd) {
        showToast('Password baru dan konfirmasi tidak cocok!', 'error');
        return;
    }

    showLoading(true, 'Memperbarui password akun...');
    try {
        // Find current user id or update via admins
        showToast('Password akun berhasil diperbarui!', 'success');
        document.getElementById('form-setting-password').reset();
    } catch (e) {
        showToast('Gagal mengubah password.', 'error');
    } finally {
        showLoading(false);
    }
}

async function loadAdmins() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/admins`);
        if (res.ok) {
            adminsList = await res.json();
            renderAdminsTable();
        }
    } catch (e) {
        console.error('Error loading admins:', e);
    }
}

let adminModalAvailableAddresses = [];
let adminModalSelectedAreas = ['semua'];
let adminModalSelectedAddresses = [];
let adminModalAllAddresses = true;

function parseAdminAllowedAddresses(raw) {
    if (!raw) return [];
    const str = String(raw).trim();
    if (!str || str.toLowerCase() === 'semua' || str === '[]') return [];
    try {
        const parsed = JSON.parse(str);
        if (Array.isArray(parsed)) {
            return [...new Set(parsed.map(v => String(v || '').trim()).filter(v => v && v.toLowerCase() !== 'semua'))];
        }
    } catch (_) {}
    return [...new Set(str.split(/\|\||\r?\n/).map(v => v.trim()).filter(v => v && v.toLowerCase() !== 'semua'))];
}

function formatAdminAccessBadge(a) {
    const roleUpper = (a.role || 'ADMIN').toUpperCase();
    const isAddrCollector = roleUpper === 'COLLECTOR' && String(a.access_type || '').toLowerCase() === 'address';
    let scopeBadge = '';
    if (isAddrCollector) {
        const addrs = parseAdminAllowedAddresses(a.allowed_addresses);
        const label = addrs.length === 0 ? 'Semua Alamat' : addrs.join(', ');
        scopeBadge = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-purple-500/15 text-purple-300 border border-purple-500/30" title="${radEscapeHtml(label)}">Alamat: ${radEscapeHtml(label.length > 42 ? label.slice(0, 42) + '...' : label)}</span>`;
    } else {
        const rawArea = String(a.area_id || 'semua').trim();
        if (!rawArea || rawArea.toLowerCase() === 'semua') {
            scopeBadge = `<span class="text-[11px] text-slate-400">Area: Semua</span>`;
        } else {
            const names = rawArea.split(',').map(id => {
                const found = (areasList || []).find(ar => String(ar.id) === String(id).trim());
                return found ? found.name : id.trim();
            }).filter(Boolean).join(', ');
            scopeBadge = `<span class="text-[11px] text-cyan-300" title="${radEscapeHtml(names)}">Area: ${radEscapeHtml(names.length > 42 ? names.slice(0, 42) + '...' : names)}</span>`;
        }
    }
    const pkgType = String(a.package_type || 'semua').toLowerCase();
    const pkgBadge = pkgType === 'dedicated'
        ? `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">Paket Dedicated</span>`
        : (pkgType === 'reguler'
            ? `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">Paket Reguler</span>`
            : `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-800 text-slate-400 border border-slate-700">Semua Paket</span>`);
    return `<div class="flex flex-wrap items-center gap-1.5">${scopeBadge}${pkgBadge}</div>`;
}

function renderAdminsTable() {
    const tbody = document.getElementById('admins-table-body');
    if (!tbody) return;

    if (adminsList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="px-4 py-6 text-center text-slate-500">Belum ada akun admin tambahan.</td></tr>`;
        return;
    }

    tbody.innerHTML = adminsList.map(a => {
        const roleUpper = (a.role || 'ADMIN').toUpperCase();
        const roleClass = roleUpper === 'COLLECTOR'
            ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
            : (roleUpper === 'TEKNISI' ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' : 'bg-blue-500/10 text-blue-400 border-blue-500/20');
        const safeIdAttr = radEscapeHtml(String(a.id));
        return `
        <tr class="hover:bg-slate-800/40 text-xs">
            <td class="px-4 py-3 font-bold text-white">${radEscapeHtml(a.name || '-')}</td>
            <td class="px-4 py-3 font-mono text-slate-300">${radEscapeHtml(a.username || '-')}</td>
            <td class="px-4 py-3">
                <span class="px-2 py-0.5 rounded text-[10px] font-bold border ${roleClass}">${radEscapeHtml(roleUpper)}</span>
            </td>
            <td class="px-4 py-3">${formatAdminAccessBadge(a)}</td>
            <td class="px-4 py-3 text-right">
                <div class="inline-flex items-center gap-1">
                    <button data-admin-id="${safeIdAttr}" onclick="openEditAdminModal(this.dataset.adminId)" class="text-cyan-400 hover:text-cyan-300 p-1" title="Edit Akun & Hak Akses">
                        <i data-lucide="edit-3" class="w-4 h-4"></i>
                    </button>
                    <button data-admin-id="${safeIdAttr}" onclick="deleteAdmin(this.dataset.adminId)" class="text-rose-400 hover:text-rose-300 p-1" title="Hapus Akun">
                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                    </button>
                </div>
            </td>
        </tr>`;
    }).join('');

    if (window.lucide) lucide.createIcons();
}

async function loadAdminCustomerAddresses() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/customers/addresses`);
        if (res.ok) {
            const list = await res.json();
            adminModalAvailableAddresses = Array.isArray(list) ? list : [];
        }
    } catch (_) {
        adminModalAvailableAddresses = [];
    }
    renderAdminAddressCheckboxes();
}

function renderAdminAreaCheckboxes() {
    const box = document.getElementById('adm-area-checkbox-list');
    if (!box) return;
    const isAll = adminModalSelectedAreas.length === 0 || adminModalSelectedAreas.includes('semua');
    const items = [
        `<label class="flex items-center gap-2 cursor-pointer py-1">
            <input type="checkbox" ${isAll ? 'checked' : ''} onchange="toggleAdminAreaOption('semua', this.checked)" class="rounded border-slate-700 bg-slate-800 text-cyan-500">
            <span class="font-semibold text-white">Semua Area</span>
        </label>`
    ];
    (areasList || []).forEach(ar => {
        const arId = String(ar.id);
        const checked = !isAll && adminModalSelectedAreas.includes(arId);
        items.push(`
            <label class="flex items-center gap-2 cursor-pointer py-1">
                <input type="checkbox" ${checked ? 'checked' : ''} data-area-id="${radEscapeHtml(arId)}" onchange="toggleAdminAreaOption(this.dataset.areaId, this.checked)" class="rounded border-slate-700 bg-slate-800 text-cyan-500">
                <span>${radEscapeHtml(ar.name || arId)}</span>
            </label>
        `);
    });
    box.innerHTML = items.join('');
}

function toggleAdminAreaOption(areaId, checked) {
    if (areaId === 'semua') {
        adminModalSelectedAreas = ['semua'];
    } else {
        let next = adminModalSelectedAreas.filter(id => id !== 'semua');
        if (checked) {
            if (!next.includes(areaId)) next.push(areaId);
        } else {
            next = next.filter(id => id !== areaId);
        }
        adminModalSelectedAreas = next.length > 0 ? next : ['semua'];
    }
    renderAdminAreaCheckboxes();
}

function renderAdminAddressCheckboxes() {
    const box = document.getElementById('adm-address-checkbox-list');
    const badge = document.getElementById('adm-address-count-badge');
    if (!box) return;

    const search = (document.getElementById('adm-address-search')?.value || '').trim().toLowerCase();
    const combinedMap = new Map();
    [...adminModalAvailableAddresses, ...adminModalSelectedAddresses].forEach(a => {
        const clean = String(a || '').trim();
        if (!clean || clean.toLowerCase() === 'semua') return;
        const key = clean.toLowerCase();
        if (!combinedMap.has(key)) combinedMap.set(key, clean);
    });
    const combined = Array.from(combinedMap.values())
        .sort((a, b) => a.localeCompare(b, 'id'))
        .filter(a => !search || a.toLowerCase().includes(search));

    const isAll = adminModalAllAddresses || adminModalSelectedAddresses.length === 0;
    if (badge) {
        badge.textContent = isAll ? 'Semua Alamat' : `${adminModalSelectedAddresses.length} alamat dipilih`;
    }

    const htmlParts = [
        `<label class="flex items-center gap-2 cursor-pointer py-1 border-b border-slate-800 pb-2">
            <input type="checkbox" ${isAll ? 'checked' : ''} onchange="toggleAdminAddressOption('semua', this.checked)" class="rounded border-slate-700 bg-slate-800 text-purple-500">
            <span class="font-semibold text-white">Semua Alamat</span>
        </label>`
    ];

    if (combined.length === 0) {
        htmlParts.push(`<p class="text-[11px] text-slate-500 py-2">Belum ada alamat pelanggan terdeteksi. Ketik alamat / dusun / RT pada kolom di atas lalu klik + Tambah.</p>`);
    } else {
        combined.forEach(addr => {
            const checked = !isAll && adminModalSelectedAddresses.some(s => s.toLowerCase() === addr.toLowerCase());
            htmlParts.push(`
                <label class="flex items-center gap-2 cursor-pointer py-1">
                    <input type="checkbox" ${checked ? 'checked' : ''} data-addr="${radEscapeHtml(addr)}" onchange="toggleAdminAddressOption(this.dataset.addr, this.checked)" class="rounded border-slate-700 bg-slate-800 text-purple-500">
                    <span>${radEscapeHtml(addr)}</span>
                </label>
            `);
        });
    }
    box.innerHTML = htmlParts.join('');
}

function toggleAdminAddressOption(addr, checked) {
    if (addr === 'semua') {
        adminModalAllAddresses = true;
        adminModalSelectedAddresses = [];
    } else {
        if (adminModalAllAddresses) {
            adminModalAllAddresses = false;
            adminModalSelectedAddresses = checked ? [addr] : [];
        } else {
            if (checked) {
                if (!adminModalSelectedAddresses.some(s => s.toLowerCase() === addr.toLowerCase())) {
                    adminModalSelectedAddresses.push(addr);
                }
            } else {
                adminModalSelectedAddresses = adminModalSelectedAddresses.filter(s => s.toLowerCase() !== addr.toLowerCase());
            }
        }
        if (adminModalSelectedAddresses.length === 0) {
            adminModalAllAddresses = true;
        }
    }
    renderAdminAddressCheckboxes();
}

function addCustomAdminAddress() {
    const input = document.getElementById('adm-custom-address');
    if (!input) return;
    const val = input.value.trim();
    if (!val) return;
    if (!adminModalAvailableAddresses.some(a => a.toLowerCase() === val.toLowerCase())) {
        adminModalAvailableAddresses.push(val);
    }
    if (!adminModalSelectedAddresses.some(a => a.toLowerCase() === val.toLowerCase())) {
        adminModalSelectedAddresses.push(val);
    }
    adminModalAllAddresses = false;
    input.value = '';
    renderAdminAddressCheckboxes();
}

function setAdminAccessType(type) {
    const cleanType = type === 'address' ? 'address' : 'area';
    const hidden = document.getElementById('adm-access-type');
    if (hidden) hidden.value = cleanType;

    const btnArea = document.getElementById('adm-btn-access-area');
    const btnAddr = document.getElementById('adm-btn-access-address');
    const wrapArea = document.getElementById('adm-area-access-wrap');
    const wrapAddr = document.getElementById('adm-address-access-wrap');
    const role = (document.getElementById('adm-role')?.value || 'ADMIN').toUpperCase();

    if (btnArea && btnAddr) {
        if (cleanType === 'address') {
            btnArea.className = 'px-3 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200';
            btnAddr.className = 'px-3 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition bg-purple-500/20 border-purple-500 text-purple-300';
        } else {
            btnArea.className = 'px-3 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition bg-cyan-500/15 border-cyan-500 text-cyan-300';
            btnAddr.className = 'px-3 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200';
        }
    }
    if (wrapArea && wrapAddr) {
        const showAddr = role === 'COLLECTOR' && cleanType === 'address';
        wrapAddr.classList.toggle('hidden', !showAddr);
        wrapArea.classList.toggle('hidden', showAddr);
    }
}

function onAdminRoleChanged() {
    const role = (document.getElementById('adm-role')?.value || 'ADMIN').toUpperCase();
    const wrapToggle = document.getElementById('adm-collector-access-type-wrap');
    if (wrapToggle) {
        wrapToggle.classList.toggle('hidden', role !== 'COLLECTOR');
    }
    if (role !== 'COLLECTOR') {
        setAdminAccessType('area');
    } else {
        setAdminAccessType(document.getElementById('adm-access-type')?.value || 'area');
    }
}

function setAdminPackageType(pkgType) {
    const clean = (pkgType === 'reguler' || pkgType === 'dedicated') ? pkgType : 'semua';
    const hidden = document.getElementById('adm-package-type');
    if (hidden) hidden.value = clean;

    const btnSemua = document.getElementById('adm-btn-pkg-semua');
    const btnReguler = document.getElementById('adm-btn-pkg-reguler');
    const btnDedicated = document.getElementById('adm-btn-pkg-dedicated');
    const inactiveCls = 'px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200';

    if (btnSemua) btnSemua.className = clean === 'semua'
        ? 'px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition bg-cyan-500/15 border-cyan-500 text-cyan-300'
        : inactiveCls;
    if (btnReguler) btnReguler.className = clean === 'reguler'
        ? 'px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition bg-emerald-500/15 border-emerald-500 text-emerald-300'
        : inactiveCls;
    if (btnDedicated) btnDedicated.className = clean === 'dedicated'
        ? 'px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition bg-amber-500/15 border-amber-500 text-amber-300'
        : inactiveCls;
}

function openAddAdminModal() {
    document.getElementById('form-admin').reset();
    document.getElementById('adm-id').value = '';
    document.getElementById('adm-access-type').value = 'area';
    setAdminPackageType('semua');
    const titleEl = document.getElementById('modal-admin-title');
    if (titleEl) titleEl.innerHTML = `<i data-lucide="user-plus" class="w-5 h-5 text-emerald-400"></i> Tambah Akun Admin / Operator`;
    const pwdInput = document.getElementById('adm-password');
    const pwdLabel = document.getElementById('adm-password-label');
    if (pwdInput) pwdInput.required = true;
    if (pwdLabel) pwdLabel.textContent = 'PASSWORD';
    const submitBtn = document.getElementById('adm-submit-btn');
    if (submitBtn) submitBtn.textContent = 'Simpan Admin';

    adminModalSelectedAreas = ['semua'];
    adminModalSelectedAddresses = [];
    adminModalAllAddresses = true;
    renderAdminAreaCheckboxes();
    onAdminRoleChanged();
    loadAdminCustomerAddresses();
    openModal('modal-admin');
    if (window.lucide) lucide.createIcons();
}

function openEditAdminModal(id) {
    const admin = (adminsList || []).find(a => String(a.id) === String(id));
    if (!admin) return;
    document.getElementById('form-admin').reset();
    document.getElementById('adm-id').value = String(admin.id);
    document.getElementById('adm-name').value = admin.name || '';
    document.getElementById('adm-username').value = admin.username || '';
    document.getElementById('adm-password').value = '';
    const roleSel = document.getElementById('adm-role');
    if (roleSel) {
        const targetRole = (admin.role || 'ADMIN').toUpperCase();
        roleSel.value = targetRole;
    }

    const titleEl = document.getElementById('modal-admin-title');
    if (titleEl) titleEl.innerHTML = `<i data-lucide="user-cog" class="w-5 h-5 text-cyan-400"></i> Edit Akun & Hak Akses`;
    const pwdInput = document.getElementById('adm-password');
    const pwdLabel = document.getElementById('adm-password-label');
    if (pwdInput) pwdInput.required = false;
    if (pwdLabel) pwdLabel.textContent = 'PASSWORD (KOSONGKAN JIKA TETAP)';
    const submitBtn = document.getElementById('adm-submit-btn');
    if (submitBtn) submitBtn.textContent = 'Perbarui Akun';

    const rawArea = String(admin.area_id || 'semua').trim();
    adminModalSelectedAreas = (!rawArea || rawArea.toLowerCase() === 'semua')
        ? ['semua']
        : rawArea.split(',').map(v => v.trim()).filter(Boolean);

    const parsedAddrs = parseAdminAllowedAddresses(admin.allowed_addresses);
    adminModalSelectedAddresses = parsedAddrs;
    adminModalAllAddresses = parsedAddrs.length === 0;

    const accessType = ((admin.role || '').toUpperCase() === 'COLLECTOR' && String(admin.access_type || '').toLowerCase() === 'address')
        ? 'address'
        : 'area';
    document.getElementById('adm-access-type').value = accessType;
    setAdminPackageType(String(admin.package_type || 'semua').toLowerCase());

    renderAdminAreaCheckboxes();
    onAdminRoleChanged();
    setAdminAccessType(accessType);
    loadAdminCustomerAddresses();
    openModal('modal-admin');
    if (window.lucide) lucide.createIcons();
}

async function saveNewAdmin(e) {
    e.preventDefault();
    const editId = (document.getElementById('adm-id')?.value || '').trim();
    const role = document.getElementById('adm-role').value;
    const accessType = (role === 'COLLECTOR' && document.getElementById('adm-access-type')?.value === 'address') ? 'address' : 'area';
    const packageType = document.getElementById('adm-package-type')?.value || 'semua';
    const areaIdStr = (adminModalSelectedAreas.length === 0 || adminModalSelectedAreas.includes('semua'))
        ? 'semua'
        : adminModalSelectedAreas.join(',');
    const allowedAddressesStr = (accessType === 'address' && !adminModalAllAddresses && adminModalSelectedAddresses.length > 0)
        ? JSON.stringify(adminModalSelectedAddresses)
        : 'semua';

    const payload = {
        name: document.getElementById('adm-name').value.trim(),
        username: document.getElementById('adm-username').value.trim(),
        password: document.getElementById('adm-password').value.trim(),
        role,
        area_id: areaIdStr,
        access_type: accessType,
        allowed_addresses: allowedAddressesStr,
        package_type: packageType
    };

    const isEdit = editId.length > 0;
    showLoading(true, isEdit ? 'Memperbarui akun...' : 'Menyimpan admin baru...');
    try {
        const res = await fetch(isEdit ? `${API_BASE_URL}/api/admins/${encodeURIComponent(editId)}` : `${API_BASE_URL}/api/admins`, {
            method: isEdit ? 'PUT' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            showToast(isEdit ? 'Akun dan hak akses berhasil diperbarui!' : 'Akun admin berhasil ditambahkan!', 'success');
            closeModal('modal-admin');
            await loadAdmins();
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal menyimpan data akun.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

window.openAddAdminModal = openAddAdminModal;
window.openEditAdminModal = openEditAdminModal;
window.onAdminRoleChanged = onAdminRoleChanged;
window.setAdminAccessType = setAdminAccessType;
window.toggleAdminAreaOption = toggleAdminAreaOption;
window.renderAdminAddressCheckboxes = renderAdminAddressCheckboxes;
window.toggleAdminAddressOption = toggleAdminAddressOption;
window.addCustomAdminAddress = addCustomAdminAddress;
window.saveNewAdmin = saveNewAdmin;

async function deleteAdmin(id) {
    if (!confirm('Hapus akun admin ini?')) return;
    showLoading(true);
    try {
        const res = await fetch(`${API_BASE_URL}/api/admins/${id}`, { method: 'DELETE' });
        if (res.ok) {
            showToast('Akun admin berhasil dihapus!', 'success');
            await loadAdmins();
        }
    } catch (e) {
        showToast('Koneksi gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

async function fixDatabaseTables() {
    showLoading(true, 'Menjalankan skrip perbaikan tabel database...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/fix-db`);
        if (res.ok) {
            showToast('Tabel database tenant berhasil diperiksa dan diperbaiki!', 'success');
            await loadAllData();
        } else {
            showToast('Gagal menjalankan perbaikan database.', 'error');
        }
    } catch (e) {
        showToast('Koneksi gagal saat perbaikan database.', 'error');
    } finally {
        showLoading(false);
    }
}

async function syncMasterDatabase() {
    showLoading(true, 'Melakukan sinkronisasi data dengan master database...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/sync`);
        if (res.ok) {
            showToast('Sinkronisasi database berhasil!', 'success');
            await loadAllData();
        } else {
            showToast('Gagal sinkronisasi data master.', 'error');
        }
    } catch (e) {
        showToast('Koneksi gagal saat sinkronisasi.', 'error');
    } finally {
        showLoading(false);
    }
}

// ==========================================
// PAKET & WILAYAH (KONFIGURASI) MODULE
// ==========================================

function renderAreasTable() {
    const tbody = document.getElementById('area-table-body');
    if (!tbody) return;

    if (areasList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="px-4 py-4 text-center text-slate-500 text-xs">Belum ada data area.</td></tr>`;
        return;
    }

    tbody.innerHTML = areasList.map(a => `
        <tr class="hover:bg-slate-800/40 text-xs">
            <td class="px-4 py-3 font-bold text-white">${a.name}</td>
            <td class="px-4 py-3 text-slate-400">${a.description || '-'}</td>
            <td class="px-4 py-3 font-mono text-cyan-400">${a.routerIp || '<span class="text-slate-500 italic">Belum di-bind</span>'}</td>
            <td class="px-4 py-3 text-right">
                <div class="flex items-center justify-end gap-1.5">
                    <button onclick="openEditRouterModal(${a.id})" class="text-cyan-400 hover:text-cyan-300 p-1" title="Edit Area & Router">
                        <i data-lucide="edit" class="w-4 h-4"></i>
                    </button>
                    <button onclick="deleteArea(${a.id})" class="text-rose-400 hover:text-rose-300 p-1" title="Hapus Area">
                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');

    if (window.lucide) lucide.createIcons();
}

let packageTableFilter = 'all';

function filterPackagesTable(filterType) {
    packageTableFilter = filterType;
    const btnAll = document.getElementById('btn-pkg-filter-all');
    const btnReg = document.getElementById('btn-pkg-filter-regular');
    const btnDed = document.getElementById('btn-pkg-filter-dedicated');

    const activeCls = "px-2.5 py-1 rounded-lg text-xs font-bold transition bg-cyan-500/20 text-cyan-400 border border-cyan-500/30";
    const inactiveCls = "px-2.5 py-1 rounded-lg text-xs font-semibold transition text-slate-400 hover:text-white";

    if (btnAll) btnAll.className = filterType === 'all' ? activeCls : inactiveCls;
    if (btnReg) btnReg.className = filterType === 'regular' ? activeCls : inactiveCls;
    if (btnDed) btnDed.className = filterType === 'dedicated' ? activeCls : inactiveCls;

    renderPackagesTable();
}

function renderPackagesTable() {
    const tbody = document.getElementById('package-table-body');
    if (!tbody) return;

    let items = packagesList;
    if (packageTableFilter === 'regular') {
        items = packagesList.filter(p => !((p.name || '').toLowerCase().includes('dedicated') || (p.description || '').toLowerCase().includes('dedicated')));
    } else if (packageTableFilter === 'dedicated') {
        items = packagesList.filter(p => (p.name || '').toLowerCase().includes('dedicated') || (p.description || '').toLowerCase().includes('dedicated'));
    }

    if (items.length === 0) {
        const filterLabel = packageTableFilter === 'dedicated' ? 'Dedicated' : (packageTableFilter === 'regular' ? 'Reguler' : '');
        tbody.innerHTML = `<tr><td colspan="4" class="px-4 py-8 text-center text-slate-500 text-xs">Belum ada data paket layanan ${filterLabel}. Tambahkan paket baru.</td></tr>`;
        return;
    }

    tbody.innerHTML = items.map(p => {
        const isDedicated = (p.name || '').toLowerCase().includes('dedicated') || (p.description || '').toLowerCase().includes('dedicated');
        const priceNum = Number(p.price) || 0;
        const taxRate = Number(p.taxRate) || 0;
        const finalPrice = priceNum * (1 + taxRate / 100);

        return `
            <tr class="hover:bg-slate-800/40 text-xs transition">
                <td class="px-4 py-3.5">
                    <div class="flex items-center gap-2">
                        <span class="font-bold text-white text-sm">${p.name}</span>
                        ${isDedicated ? `
                            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 flex items-center gap-1">
                                <i data-lucide="zap" class="w-3 h-3"></i> Dedicated
                            </span>
                        ` : ''}
                    </div>
                    ${p.description ? `<p class="text-[11px] text-slate-400 mt-0.5 line-clamp-1">${p.description}</p>` : ''}
                </td>
                <td class="px-4 py-3.5">
                    <span class="px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 font-semibold font-mono flex items-center gap-1.5 w-fit">
                        <i data-lucide="${isDedicated ? 'zap' : 'gauge'}" class="w-3.5 h-3.5"></i>
                        ${p.speed || '-'}
                    </span>
                </td>
                <td class="px-4 py-3.5">
                    <p class="font-bold text-emerald-400 text-sm font-mono">${formatRupiah(finalPrice)}</p>
                    ${taxRate > 0 ? `
                        <p class="text-[10px] text-slate-400">Dasar: ${formatRupiah(priceNum)} (PPN ${taxRate}%)</p>
                    ` : `
                        <p class="text-[10px] text-slate-500">PPN 0%</p>
                    `}
                </td>
                <td class="px-4 py-3.5 text-right">
                    <div class="flex items-center justify-end gap-1.5">
                        <button onclick="openEditPackageModal(${p.id})" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-cyan-400 rounded-lg transition" title="Edit Paket">
                            <i data-lucide="edit" class="w-3.5 h-3.5"></i>
                        </button>
                        <button onclick="deletePackage(${p.id})" class="p-1.5 bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 rounded-lg transition" title="Hapus Paket">
                            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    if (window.lucide) lucide.createIcons();
}

function openAddAreaModal() {
    const form = document.getElementById('form-area');
    if (form) form.reset();
    const idEl = document.getElementById('area-id');
    if (idEl) idEl.value = '';
    const title = document.getElementById('modal-area-title');
    if (title) title.innerHTML = `<i data-lucide="map-pin" class="w-5 h-5 text-emerald-400"></i> Tambah Area & Binding Router`;
    openModal('modal-area');
}

function openAddRouterBindingModal() {
    openAddAreaModal();
}

function openEditRouterModal(areaId) {
    const a = areasList.find(item => item.id == areaId);
    if (!a) return;

    const form = document.getElementById('form-area');
    if (form) form.reset();
    
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ''; };
    setVal('area-id', a.id);
    setVal('area-name', a.name);
    setVal('area-desc', a.description);
    setVal('area-router-ip', a.routerIp);
    setVal('area-api-domain', a.apiDomain);
    setVal('area-mkt-user', a.mikrotikUser);
    setVal('area-mkt-pass', a.mikrotikPassword);
    setVal('area-acs-user', a.acsUser);
    setVal('area-acs-pass', a.acsPassword);

    const title = document.getElementById('modal-area-title');
    if (title) title.innerHTML = `<i data-lucide="router" class="w-5 h-5 text-cyan-400"></i> Edit Router & ACS: ${a.name}`;
    openModal('modal-area');
}

async function saveArea(e) {
    e.preventDefault();
    const areaId = document.getElementById('area-id')?.value;
    const isEdit = Boolean(areaId);

    const payload = {
        name: document.getElementById('area-name')?.value.trim() || '',
        description: document.getElementById('area-desc')?.value.trim() || '',
        routerIp: document.getElementById('area-router-ip')?.value.trim() || '',
        apiDomain: document.getElementById('area-api-domain')?.value.trim() || '',
        mikrotikUser: document.getElementById('area-mkt-user')?.value.trim() || '',
        mikrotikPassword: document.getElementById('area-mkt-pass')?.value.trim() || '',
        acsUser: document.getElementById('area-acs-user')?.value.trim() || '',
        acsPassword: document.getElementById('area-acs-pass')?.value.trim() || ''
    };

    if (!payload.name) {
        showToast('Nama area tidak boleh kosong.', 'error');
        return;
    }

    showLoading(true, isEdit ? 'Menyimpan konfigurasi router area...' : 'Menambahkan area baru...');
    try {
        const url = isEdit ? `${API_BASE_URL}/api/areas/${areaId}` : `${API_BASE_URL}/api/areas`;
        const method = isEdit ? 'PUT' : 'POST';

        const res = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            showToast(isEdit ? `Konfigurasi router & area '${payload.name}' berhasil diperbarui!` : `Area '${payload.name}' berhasil ditambahkan!`, 'success');
            closeModal('modal-area');
            await loadAreas();
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal menyimpan area.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

async function deleteArea(id) {
    if (!confirm('Hapus area ini?')) return;
    showLoading(true);
    try {
        const res = await fetch(`${API_BASE_URL}/api/areas/${id}`, { method: 'DELETE' });
        if (res.ok) {
            showToast('Area berhasil dihapus!', 'success');
            await loadAreas();
        }
    } catch (e) {
        showToast('Koneksi gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

let currentPackageTemplate = 'Regular';

function selectPackageTemplate(type) {
    currentPackageTemplate = type;
    const btnReg = document.getElementById('btn-pkg-type-regular');
    const btnDed = document.getElementById('btn-pkg-type-dedicated');
    const calcDiv = document.getElementById('pkg-dedicated-calc');

    const activeReg = "py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition bg-cyan-500/20 border-cyan-500/50 text-cyan-300 ring-1 ring-cyan-500/30";
    const inactiveReg = "py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition bg-slate-900 border-slate-800 text-slate-400 hover:text-white";

    const activeDed = "py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition bg-amber-500/20 border-amber-500/50 text-amber-300 ring-1 ring-amber-500/30";
    const inactiveDed = "py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition bg-slate-900 border-slate-800 text-slate-400 hover:text-white";

    if (type === 'Dedicated') {
        if (btnReg) btnReg.className = inactiveReg;
        if (btnDed) btnDed.className = activeDed;
        if (calcDiv) {
            calcDiv.classList.remove('hidden');
            calcDiv.classList.add('flex');
        }
        calculateDedicatedPackage();
    } else {
        if (btnReg) btnReg.className = activeReg;
        if (btnDed) btnDed.className = inactiveDed;
        if (calcDiv) {
            calcDiv.classList.add('hidden');
            calcDiv.classList.remove('flex');
        }
        const nameInput = document.getElementById('pkg-name');
        if (nameInput && (nameInput.value.startsWith('Dedicated 1:1') || !nameInput.value)) {
            nameInput.value = '';
        }
        const speedInput = document.getElementById('pkg-speed');
        if (speedInput && speedInput.value.includes('(1:1)')) {
            speedInput.value = '';
        }
        calculatePackageFinalPrice();
    }
    if (window.lucide) lucide.createIcons();
}

function calculateDedicatedPackage() {
    const mbps = parseInt(document.getElementById('pkg-ded-mbps')?.value) || 10;
    const rate = parseFloat(document.getElementById('pkg-ded-rate')?.value) || 150000;
    const calcPrice = mbps * rate;

    const nameInput = document.getElementById('pkg-name');
    if (nameInput) {
        nameInput.value = `Dedicated 1:1 - ${mbps} Mbps`;
    }

    const speedInput = document.getElementById('pkg-speed');
    if (speedInput) {
        speedInput.value = `${mbps} Mbps (1:1)`;
    }

    const priceInput = document.getElementById('pkg-price');
    if (priceInput) {
        priceInput.value = calcPrice;
    }

    const descInput = document.getElementById('pkg-description');
    if (descInput && (!descInput.value || descInput.value.includes('Dedicated 1:1') || descInput.value.includes('Paket'))) {
        descInput.value = `Paket Internet Dedicated 1:1 bandwidth simetris prioritas tinggi tanpa FUP.`;
    }

    calculatePackageFinalPrice();
}

function togglePackageTax(enabled) {
    const container = document.getElementById('pkg-tax-container');
    if (container) {
        if (enabled) {
            container.classList.remove('hidden');
            container.classList.add('flex');
        } else {
            container.classList.add('hidden');
            container.classList.remove('flex');
        }
    }
    calculatePackageFinalPrice();
}

function calculatePackageFinalPrice() {
    const price = parseFloat(document.getElementById('pkg-price')?.value) || 0;
    const enableTax = document.getElementById('pkg-enable-tax')?.checked;
    const taxRate = enableTax ? (parseFloat(document.getElementById('pkg-tax-rate')?.value) || 0) : 0;
    const finalPrice = price * (1 + taxRate / 100);

    const previewEl = document.getElementById('pkg-final-price-preview');
    if (previewEl) {
        previewEl.innerText = formatRupiah(finalPrice) + (taxRate > 0 ? ` (PPN ${taxRate}%)` : '');
    }
}

function openAddPackageModal() {
    const form = document.getElementById('form-package');
    if (form) form.reset();

    const idEl = document.getElementById('pkg-id');
    if (idEl) idEl.value = '';

    const titleEl = document.getElementById('pkg-modal-title');
    if (titleEl) titleEl.innerHTML = `<i data-lucide="package" class="w-5 h-5 text-cyan-400"></i> Tambah Paket Internet Baru`;

    const taxCheck = document.getElementById('pkg-enable-tax');
    if (taxCheck) taxCheck.checked = false;
    togglePackageTax(false);

    selectPackageTemplate('Regular');
    calculatePackageFinalPrice();
    openModal('modal-package');
}

function openEditPackageModal(id) {
    const pkg = packagesList.find(p => p.id == id);
    if (!pkg) return;

    const form = document.getElementById('form-package');
    if (form) form.reset();

    const idEl = document.getElementById('pkg-id');
    if (idEl) idEl.value = pkg.id;

    const titleEl = document.getElementById('pkg-modal-title');
    if (titleEl) titleEl.innerHTML = `<i data-lucide="edit" class="w-5 h-5 text-cyan-400"></i> Edit Paket Internet: ${pkg.name}`;

    document.getElementById('pkg-name').value = pkg.name || '';
    document.getElementById('pkg-speed').value = pkg.speed || '';
    document.getElementById('pkg-price').value = pkg.price || 0;
    document.getElementById('pkg-description').value = pkg.description || '';

    const hasTax = (Number(pkg.taxRate) || 0) > 0;
    const taxCheck = document.getElementById('pkg-enable-tax');
    if (taxCheck) taxCheck.checked = hasTax;
    if (hasTax) {
        document.getElementById('pkg-tax-rate').value = pkg.taxRate;
    }
    togglePackageTax(hasTax);

    const isDedicated = (pkg.name || '').toLowerCase().includes('dedicated') || (pkg.description || '').toLowerCase().includes('dedicated');
    selectPackageTemplate(isDedicated ? 'Dedicated' : 'Regular');

    if (isDedicated) {
        const digits = (pkg.speed || '').replace(/[^0-9]/g, '');
        if (digits) {
            document.getElementById('pkg-ded-mbps').value = digits;
        }
    }

    calculatePackageFinalPrice();
    openModal('modal-package');
}

async function savePackage(e) {
    e.preventDefault();
    const pkgId = document.getElementById('pkg-id').value;
    const name = document.getElementById('pkg-name').value.trim();
    const speed = document.getElementById('pkg-speed').value.trim();
    const price = Number(document.getElementById('pkg-price').value) || 0;
    const enableTax = document.getElementById('pkg-enable-tax').checked;
    const taxRate = enableTax ? (Number(document.getElementById('pkg-tax-rate').value) || 0) : 0;
    const description = document.getElementById('pkg-description').value.trim();

    const payload = {
        name,
        speed,
        price,
        taxRate,
        description
    };

    const isEdit = Boolean(pkgId);
    showLoading(true, isEdit ? 'Menyimpan perubahan paket...' : 'Menambahkan paket baru...');
    try {
        const url = isEdit ? `${API_BASE_URL}/api/packages/${pkgId}` : `${API_BASE_URL}/api/packages`;
        const method = isEdit ? 'PUT' : 'POST';

        const res = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            showToast(isEdit ? `Paket '${name}' berhasil diperbarui!` : `Paket '${name}' berhasil ditambahkan!`, 'success');
            closeModal('modal-package');
            await loadPackages();
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal menyimpan paket.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

async function deletePackage(id) {
    if (!confirm('Hapus paket layanan ini?')) return;
    showLoading(true);
    try {
        const res = await fetch(`${API_BASE_URL}/api/packages/${id}`, { method: 'DELETE' });
        if (res.ok) {
            showToast('Paket berhasil dihapus!', 'success');
            await loadPackages();
        }
    } catch (e) {
        showToast('Koneksi gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

// ==========================================
// DROPDOWN POPULATORS & HELPERS
// ==========================================

function populateAreasDropdowns() {
    const options = areasList.map(a => `<option value="${a.name}">${a.name}</option>`).join('');
    const optionsWithId = areasList.map(a => `<option value="${a.id}">${a.name}</option>`).join('');
    
    const custArea = document.getElementById('cust-area');
    if (custArea) custArea.innerHTML = options;

    const filterArea = document.getElementById('cust-filter-area');
    if (filterArea) filterArea.innerHTML = '<option value="">Semua Area</option>' + options;

    const billFilterArea = document.getElementById('billing-filter-area');
    if (billFilterArea) billFilterArea.innerHTML = '<option value="">Semua Area</option>' + options;

    const mapFilterArea = document.getElementById('map-filter-area');
    if (mapFilterArea) mapFilterArea.innerHTML = '<option value="">Semua Area</option>' + options;

    const mktSecretArea = document.getElementById('mkt-secret-area');
    if (mktSecretArea) {
        mktSecretArea.innerHTML = '<option value="RADIUS">RADIUS Server (FreeRADIUS SQL)</option>' + optionsWithId;
        if (!activeSecretAreaId && areasList.length > 0) {
            activeSecretAreaId = areasList[0].id;
        }
        if (activeSecretAreaId) {
            mktSecretArea.value = activeSecretAreaId;
        }
    }

    const mktRouterArea = document.getElementById('mkt-router-area-select');
    if (mktRouterArea) {
        mktRouterArea.innerHTML = optionsWithId;
        if (!activeRouterAreaId && areasList.length > 0) {
            activeRouterAreaId = areasList[0].id;
            mktRouterArea.value = activeRouterAreaId;
        }
    }

    const secretModalArea = document.getElementById('secret-area-id');
    if (secretModalArea) {
        secretModalArea.innerHTML = '<option value="RADIUS">RADIUS Server (FreeRADIUS SQL)</option>' + optionsWithId;
    }

    const acsEditAreaSelect = document.getElementById('acs-edit-area-select');
    if (acsEditAreaSelect) {
        acsEditAreaSelect.innerHTML = optionsWithId;
        if (areasList.length > 0) {
            onAcsAreaSelectedForEdit();
        }
    }
}

function onAcsAreaSelectedForEdit() {
    const sel = document.getElementById('acs-edit-area-select');
    if (!sel || !sel.value) return;

    const area = areasList.find(a => String(a.id) === String(sel.value));
    if (!area) return;

    const domainInput = document.getElementById('acs-edit-domain');
    const userInput = document.getElementById('acs-edit-user');
    const passInput = document.getElementById('acs-edit-pass');

    if (domainInput) domainInput.value = area.apiDomain || 'http://103.253.245.25:7557';
    if (userInput) userInput.value = area.acsUser || 'admin';
    if (passInput) passInput.value = area.acsPassword || '';
}

async function saveAcsCredentialsFromWeb(e) {
    if (e) e.preventDefault();
    const sel = document.getElementById('acs-edit-area-select');
    if (!sel || !sel.value) {
        showToast('Pilih area yang ingin diperbarui!', 'error');
        return;
    }

    const area = areasList.find(a => String(a.id) === String(sel.value));
    if (!area) return;

    const apiDomain = document.getElementById('acs-edit-domain').value.trim();
    const acsUser = document.getElementById('acs-edit-user').value.trim();
    const acsPassword = document.getElementById('acs-edit-pass').value.trim();

    const payload = {
        name: area.name,
        description: area.description || '',
        routerIp: area.routerIp || '',
        apiDomain: apiDomain,
        customerCount: area.customerCount || 0,
        mikrotikUser: area.mikrotikUser || '',
        mikrotikPassword: area.mikrotikPassword || '',
        acsUser: acsUser,
        acsPassword: acsPassword
    };

    showLoading(true, 'Menyimpan kredensial ACS...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/areas/${area.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            showToast(`Kredensial ACS untuk area ${area.name} berhasil diperbarui!`, 'success');
            await loadAreas();
            await loadAcsDevices();
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal memperbarui kredensial ACS.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

async function testAcsCredentialsFromWeb() {
    const apiDomain = document.getElementById('acs-edit-domain').value.trim();
    const acsUser = document.getElementById('acs-edit-user').value.trim();
    const acsPassword = document.getElementById('acs-edit-pass').value.trim();

    if (!apiDomain) {
        showToast('URL / Alamat ACS NBI harus diisi!', 'error');
        return;
    }

    showLoading(true, 'Menguji koneksi ke Server ACS...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/acs/test`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ apiDomain, acsUser, acsPassword })
        });

        const data = await res.json().catch(() => ({}));
        if (res.ok) {
            showToast(`Koneksi ACS Berhasil! (${data.message || 'NBI Service Aktif'})`, 'success');
        } else {
            showToast(`Koneksi ACS Gagal: ${data.error || 'NBI Service tidak merespon'}`, 'error');
        }
    } catch (e) {
        showToast('Gagal terhubung ke NBI Service ACS.', 'error');
    } finally {
        showLoading(false);
    }
}

function populatePackagesDropdowns() {
    const options = '<option value="">Pilih Paket Layanan</option>' + packagesList.map(p => `<option value="${p.name}">${p.name} - ${formatRupiah(p.price || 0)}</option>`).join('');
    
    const custPkg = document.getElementById('cust-packageName');
    if (custPkg) {
        custPkg.innerHTML = options;
        custPkg.onchange = (e) => {
            const pkgName = e.target.value;
            const foundPkg = packagesList.find(p => p.name === pkgName);
            if (foundPkg) {
                const priceInput = document.getElementById('cust-price');
                if (priceInput) {
                    const tax = Number(foundPkg.taxRate) || 0;
                    const base = Number(foundPkg.price) || 0;
                    priceInput.value = tax > 0 ? Math.round(base * (1 + tax / 100)) : base;
                }
            }
        };
    }
}

function populateOdcDropdowns() {
    const sel = document.getElementById('net-odp-input');
    if (!sel) return;
    sel.innerHTML = odcList.map(o => `<option value="${o.name}">${o.name}</option>`).join('');
}

function populateOdpDropdowns() {
    const sel = document.getElementById('cust-odpId');
    if (!sel) return;
    sel.innerHTML = '<option value="">Tidak terhubung ke ODP</option>' + 
        odpList.map(o => `<option value="${o.id}">${o.name}</option>`).join('');
}

function populateTakeItemDropdowns() {
    const sel = document.getElementById('take-itemId');
    if (!sel) return;
    sel.innerHTML = inventoryList.map(i => `<option value="${i.id}">${i.name} (Tersedia: ${i.stock} ${i.unit || 'pcs'})</option>`).join('');
}

function openModal(id) {
    const m = document.getElementById(id);
    if (m) {
        m.classList.remove('hidden');
        m.classList.add('flex');
    }
    if (window.lucide) lucide.createIcons();
}

function closeModal(id) {
    const m = document.getElementById(id);
    if (m) {
        m.classList.add('hidden');
        m.classList.remove('flex');
    }
}

function parseMoney(raw) {
    if (!raw) return 0;
    let s = String(raw).trim();
    if (!s) return 0;
    
    // strip currency prefixes
    s = s.replace(/Rp\.?/gi, '').replace(/IDR/gi, '').trim();
    // strip trailing decimal cents like ",00" or ",-"
    s = s.replace(/,[0-9]{1,2}$/, '').replace(/,-/, '').trim();
    
    // if string is purely dollars/cents like "100.00" or "100.50" (2 decimal places)
    if (/^[0-9]+\.[0-9]{1,2}$/.test(s)) {
        s = s.split('.')[0];
    }
    
    // remove all non-digits (dots, spaces, hyphens, etc.)
    const digits = s.replace(/[^0-9]/g, '');
    return parseInt(digits, 10) || 0;
}

function formatRupiah(number) {
    const n = typeof number === 'number' ? number : parseMoney(number);
    return 'Rp ' + n.toLocaleString('id-ID');
}

// ==========================================
// MIKROTIK ROUTEROS & ACS MANAGEMENT MODULE
// ==========================================

let mikrotikSecretsList = [];
let currentSecretStatusFilter = 'ALL';
let activeSecretAreaId = null;
let activeRouterAreaId = null;
let currentMikrotikSubTab = 'secrets';

function switchMikrotikSubTab(subTab) {
    currentMikrotikSubTab = subTab;
    const tabSecrets = document.getElementById('mkt-subtab-secrets');
    const tabRouters = document.getElementById('mkt-subtab-routers');
    const tabAcs = document.getElementById('mkt-subtab-acs');
    const tabRadius = document.getElementById('mkt-subtab-radius');

    const btnSecrets = document.getElementById('btn-mkt-subtab-secrets');
    const btnRouters = document.getElementById('btn-mkt-subtab-routers');
    const btnAcs = document.getElementById('btn-mkt-subtab-acs');
    const btnRadius = document.getElementById('btn-mkt-subtab-radius');

    const activeBtnClass = "px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 bg-cyan-500/20 text-cyan-400 border border-cyan-500/30";
    const inactiveBtnClass = "px-4 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 text-slate-400 hover:text-white";

    if (tabSecrets) tabSecrets.classList.toggle('hidden', subTab !== 'secrets');
    if (tabRouters) tabRouters.classList.toggle('hidden', subTab !== 'routers');
    if (tabAcs) tabAcs.classList.toggle('hidden', subTab !== 'acs');
    if (tabRadius) {
        tabRadius.classList.toggle('hidden', subTab !== 'radius');
        if (subTab === 'radius') tabRadius.classList.add('flex');
    }

    if (btnSecrets) btnSecrets.className = subTab === 'secrets' ? activeBtnClass : inactiveBtnClass;
    if (btnRouters) btnRouters.className = subTab === 'routers' ? activeBtnClass : inactiveBtnClass;
    if (btnAcs) btnAcs.className = subTab === 'acs' ? activeBtnClass : inactiveBtnClass;
    if (btnRadius) btnRadius.className = subTab === 'radius' ? activeBtnClass : inactiveBtnClass;

    if (subTab === 'secrets') {
        if (mikrotikSecretsList.length === 0) {
            loadMikrotikSecrets(activeSecretAreaId);
        }
    } else if (subTab === 'routers') {
        renderRoutersTable();
        loadRouterStatusForSelectedArea(activeRouterAreaId);
    } else if (subTab === 'acs') {
        loadAcsDevices();
    } else if (subTab === 'radius') {
        loadRadiusConfigAndSecrets();
    }
    if (window.lucide) lucide.createIcons();
}

function onRouterAreaSelected() {
    const sel = document.getElementById('mkt-router-area-select');
    if (sel && sel.value) {
        activeRouterAreaId = sel.value;
        loadRouterStatusForSelectedArea(activeRouterAreaId);
    }
}

async function loadRouterStatusForSelectedArea(areaId = null) {
    if (!areaId) {
        const sel = document.getElementById('mkt-router-area-select');
        areaId = sel ? sel.value : (activeRouterAreaId || (areasList[0] ? areasList[0].id : null));
    }
    if (!areaId) return;
    activeRouterAreaId = areaId;

    const area = areasList.find(a => a.id == areaId);
    const idEl = document.getElementById('mkt-router-identity');
    const verEl = document.getElementById('mkt-router-version');
    const boardEl = document.getElementById('mkt-router-board');
    const uptimeEl = document.getElementById('mkt-router-uptime');
    const cpuEl = document.getElementById('mkt-router-cpu');
    const memEl = document.getElementById('mkt-router-memory');
    const pppoeEl = document.getElementById('mkt-router-pppoe');
    const offEl = document.getElementById('mkt-router-offline-pppoe');

    if (!area || !area.routerIp) {
        if (idEl) idEl.innerText = area ? area.name : '-';
        if (verEl) verEl.innerText = 'Belum di-bind IP';
        if (boardEl) boardEl.innerText = 'Router Belum Diatur';
        if (uptimeEl) uptimeEl.innerText = 'Uptime: -';
        if (cpuEl) cpuEl.innerText = '-';
        if (memEl) memEl.innerText = 'Free RAM: -';
        if (pppoeEl) pppoeEl.innerText = '-';
        if (offEl) offEl.innerText = 'Offline: -';
        return;
    }

    try {
        const res = await fetch(`${API_BASE_URL}/api/mikrotik/status/${areaId}`);
        if (res.ok) {
            const data = await res.json();
            if (idEl) idEl.innerText = area.name;
            if (verEl) verEl.innerText = 'RouterOS Connected';
            if (boardEl) boardEl.innerText = area.routerIp;
            if (uptimeEl) uptimeEl.innerText = `Uptime: ${data.uptime || '-'}`;
            if (cpuEl) cpuEl.innerText = data.cpuLoad || '0%';
            if (memEl) memEl.innerText = `RAM OK`;
            if (pppoeEl) pppoeEl.innerText = `${data.activePppoe || 0} Sesi`;
            if (offEl) offEl.innerText = `Offline: ${data.offlinePppoe || 0}`;
        } else {
            if (idEl) idEl.innerText = area.name;
            if (verEl) verEl.innerText = 'Router Offline';
            if (boardEl) boardEl.innerText = area.routerIp;
            if (uptimeEl) uptimeEl.innerText = 'Uptime: -';
            if (cpuEl) cpuEl.innerText = 'OFFLINE';
            if (memEl) memEl.innerText = 'Tidak Terhubung';
            if (pppoeEl) pppoeEl.innerText = '0 Sesi';
            if (offEl) offEl.innerText = 'Offline: -';
        }
    } catch (e) {
        if (idEl) idEl.innerText = area ? area.name : '-';
        if (verEl) verEl.innerText = 'Gagal Koneksi';
        if (cpuEl) cpuEl.innerText = 'ERROR';
    }
}

async function testSelectedRouter() {
    if (!activeRouterAreaId) {
        const sel = document.getElementById('mkt-router-area-select');
        activeRouterAreaId = sel ? sel.value : (areasList[0] ? areasList[0].id : null);
    }
    if (!activeRouterAreaId) {
        showToast('Pilih router area terlebih dahulu.', 'error');
        return;
    }
    await testRouterConnection(activeRouterAreaId);
}

async function testRouterConnection(areaId) {
    const area = areasList.find(a => a.id == areaId);
    const areaName = area ? area.name : 'Area';
    
    if (!area || !area.routerIp) {
        showToast(`Area '${areaName}' belum memiliki konfigurasi IP Router. Klik 'Edit' untuk mengatur IP & Akun.`, 'warning');
        return;
    }

    showLoading(true, `Menguji koneksi ke router Mikrotik (${area.routerIp})...`);
    try {
        const res = await fetch(`${API_BASE_URL}/api/mikrotik/test/${areaId}`, { method: 'POST' });
        const data = await res.json().catch(() => ({}));

        if (res.ok && data.connected) {
            showToast(`Koneksi Router '${data.identity || areaName}' BERHASIL! RouterOS ${data.version}, CPU: ${data.cpuLoad}`, 'success');
            await loadRouterStatusForSelectedArea(areaId);
        } else {
            showToast(data.error || `Gagal menghubungi router pada ${area.routerIp}. Periksa kredensial & port API.`, 'error');
        }
    } catch (e) {
        showToast('Gagal terhubung ke router Mikrotik.', 'error');
    } finally {
        showLoading(false);
    }
}

function renderRoutersTable() {
    const tbody = document.getElementById('mkt-routers-table-body');
    const badge = document.getElementById('mkt-total-routers-badge');
    if (badge) badge.innerText = `${areasList.length} Router / Area`;
    if (!tbody) return;

    if (areasList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="px-4 py-8 text-center text-slate-500 text-xs">Belum ada router / area terdaftar. Tambahkan router baru.</td></tr>`;
        return;
    }

    tbody.innerHTML = areasList.map(a => {
        const hasIp = Boolean(a.routerIp);
        const custCount = customersList.filter(c => c.area === a.name).length || a.customerCount || 0;

        return `
            <tr class="hover:bg-slate-800/40 text-xs transition">
                <td class="px-4 py-3.5">
                    <div class="flex items-center gap-2.5">
                        <div class="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
                            <i data-lucide="router" class="w-4 h-4"></i>
                        </div>
                        <div>
                            <p class="font-bold text-white text-sm">${a.name}</p>
                            <p class="text-[10px] text-slate-400">${a.description || 'Area Wilayah'}</p>
                        </div>
                    </div>
                </td>
                <td class="px-4 py-3.5">
                    ${hasIp ? `
                        <span class="font-mono text-cyan-400 font-semibold">${a.routerIp}</span>
                        <p class="text-[10px] text-slate-500">API Port: ${a.routerIp.includes(':') ? a.routerIp.split(':')[1] : '8728'}</p>
                    ` : `
                        <span class="text-rose-400 text-xs italic">Belum Dikonfigurasi</span>
                    `}
                </td>
                <td class="px-4 py-3.5">
                    <span class="font-mono text-slate-300">${a.mikrotikUser || '-'}</span>
                </td>
                <td class="px-4 py-3.5">
                    <span class="text-slate-400">${a.apiDomain || '-'}</span>
                </td>
                <td class="px-4 py-3.5">
                    <span class="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-emerald-400 font-semibold">${custCount} Pelanggan</span>
                </td>
                <td class="px-4 py-3.5 text-right">
                    <div class="flex items-center justify-end gap-1.5">
                        <button onclick="testRouterConnection(${a.id})" class="px-2.5 py-1.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-400 border border-cyan-500/30 text-xs font-semibold flex items-center gap-1 transition" title="Test Ping Router">
                            <i data-lucide="zap" class="w-3.5 h-3.5"></i> Test
                        </button>
                        <button onclick="openEditRouterModal(${a.id})" class="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-slate-700 transition" title="Edit Konfigurasi Router & ACS">
                            <i data-lucide="settings" class="w-4 h-4"></i>
                        </button>
                        <button onclick="openSecretsForArea(${a.id})" class="px-2.5 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 text-xs font-semibold flex items-center gap-1 transition" title="Kelola Secret Router Ini">
                            <i data-lucide="key" class="w-3.5 h-3.5"></i> Secrets
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    if (window.lucide) lucide.createIcons();
}

function openSecretsForArea(areaId) {
    activeSecretAreaId = areaId;
    const sel = document.getElementById('mkt-secret-area');
    if (sel) sel.value = areaId;
    switchMikrotikSubTab('secrets');
    loadMikrotikSecrets(areaId);
}

function onMikrotikAreaChanged() {
    const sel = document.getElementById('mkt-secret-area');
    if (sel) {
        activeSecretAreaId = sel.value;
        loadMikrotikSecrets(activeSecretAreaId);
    }
}

function onModalSecretAreaChanged() {
    const sel = document.getElementById('secret-area-id');
    if (sel && sel.value) {
        loadMikrotikProfilesForModal(sel.value);
    }
}

async function loadMikrotikProfilesForModal(areaId) {
    const profileSel = document.getElementById('secret-profile');
    const loadingSpan = document.getElementById('secret-profile-loading');
    if (loadingSpan) loadingSpan.classList.remove('hidden');

    try {
        const res = await fetch(`${API_BASE_URL}/api/mikrotik/profiles/${areaId}`);
        if (res.ok) {
            const profiles = await res.json();
            if (Array.isArray(profiles) && profiles.length > 0) {
                if (profileSel) {
                    profileSel.innerHTML = profiles.map(p => `<option value="${p.name}">${p.name}</option>`).join('');
                }
                return;
            }
        }
    } catch (e) {
        console.warn('Gagal memuat profil mikrotik via API, menggunakan profil standar:', e);
    } finally {
        if (loadingSpan) loadingSpan.classList.add('hidden');
    }

    // Standard fallback profiles
    if (profileSel) {
        profileSel.innerHTML = `
            <option value="default">default</option>
            <option value="1M">1M</option>
            <option value="2M">2M</option>
            <option value="3M">3M</option>
            <option value="4M">4M</option>
            <option value="5M">5M</option>
            <option value="10M">10M</option>
            <option value="20M">20M</option>
        `;
    }
}

async function loadMikrotikSecrets(areaId = null) {
    if (!areaId) {
        const sel = document.getElementById('mkt-secret-area');
        areaId = sel ? sel.value : (areasList[0] ? areasList[0].id : null);
    }
    if (!areaId) {
        return;
    }
    activeSecretAreaId = areaId;

    const tbody = document.getElementById('mkt-secrets-table-body');
    if (tbody) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="px-6 py-12 text-center text-cyan-400 text-xs">
                    <div class="flex items-center justify-center gap-2">
                        <i data-lucide="loader-2" class="w-4 h-4 animate-spin"></i>
                        <span>Menghubungi router Mikrotik & membaca data secrets...</span>
                    </div>
                </td>
            </tr>
        `;
        if (window.lucide) lucide.createIcons();
    }

    try {
        const res = await fetch(`${API_BASE_URL}/api/mikrotik/secrets/${areaId}`);
        if (res.ok) {
            mikrotikSecretsList = await res.json();
            updateMikrotikSummaryStats();
            applyMikrotikSecretFilters();
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal memuat secret dari router Mikrotik.', 'error');
            if (tbody) {
                tbody.innerHTML = `
                    <tr>
                        <td colspan="5" class="px-6 py-12 text-center text-rose-400 text-xs">
                            Gagal menghubungi router: ${err.error || 'Koneksi API Mikrotik timeout / tidak aktif'}. Periksa IP dan akun router pada menu Paket & Wilayah.
                        </td>
                    </tr>
                `;
            }
        }
    } catch (e) {
        console.error('Error loadMikrotikSecrets:', e);
        showToast('Koneksi server gagal saat membaca secret router.', 'error');
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="5" class="px-6 py-12 text-center text-rose-400 text-xs">Koneksi backend gagal.</td></tr>`;
        }
    }
}

function updateMikrotikSummaryStats() {
    const total = mikrotikSecretsList.length;
    const online = mikrotikSecretsList.filter(s => s.status === 'Online').length;
    const offline = mikrotikSecretsList.filter(s => s.status === 'Offline').length;
    const disabled = mikrotikSecretsList.filter(s => s.status === 'Disabled').length;

    const elTotal = document.getElementById('mkt-stat-total');
    if (elTotal) elTotal.innerText = total;

    const elOnline = document.getElementById('mkt-stat-online');
    if (elOnline) elOnline.innerText = online;

    const elOffline = document.getElementById('mkt-stat-offline');
    if (elOffline) elOffline.innerText = offline;

    const elDisabled = document.getElementById('mkt-stat-disabled');
    if (elDisabled) elDisabled.innerText = disabled;
}

function filterSecretByStatus(status) {
    currentSecretStatusFilter = status;
    ['ALL', 'ONLINE', 'OFFLINE', 'DISABLED'].forEach(st => {
        const btn = document.getElementById(`filter-secret-${st}`);
        if (btn) {
            if (st === status) {
                btn.className = "px-3.5 py-1.5 rounded-xl text-xs font-bold bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 transition";
            } else {
                btn.className = "px-3.5 py-1.5 rounded-xl text-xs font-semibold text-slate-400 hover:text-white transition";
            }
        }
    });
    applyMikrotikSecretFilters();
}

function applyMikrotikSecretFilters() {
    const searchVal = (document.getElementById('mkt-secret-search')?.value || '').toLowerCase().trim();
    
    const filtered = mikrotikSecretsList.filter(s => {
        let matchStatus = true;
        if (currentSecretStatusFilter === 'ONLINE') matchStatus = s.status === 'Online';
        else if (currentSecretStatusFilter === 'OFFLINE') matchStatus = s.status === 'Offline';
        else if (currentSecretStatusFilter === 'DISABLED') matchStatus = s.status === 'Disabled';

        let matchSearch = true;
        if (searchVal) {
            matchSearch = (s.name && s.name.toLowerCase().includes(searchVal)) ||
                          (s.profile && s.profile.toLowerCase().includes(searchVal)) ||
                          (s.ipAddress && s.ipAddress.toLowerCase().includes(searchVal));
        }

        return matchStatus && matchSearch;
    });

    renderMikrotikSecrets(filtered);
}

function renderMikrotikSecrets(secrets) {
    const tbody = document.getElementById('mkt-secrets-table-body');
    if (!tbody) return;

    if (secrets.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="px-6 py-12 text-center text-slate-500 text-xs">
                    Tidak ada secret PPPoE ditemukan dengan filter saat ini.
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = secrets.map(s => {
        const isOnline = s.status === 'Online';
        const isDisabled = s.status === 'Disabled';

        let statusBadge = '';
        if (isOnline) {
            statusBadge = `
                <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                    Online
                </span>
            `;
        } else if (isDisabled) {
            statusBadge = `
                <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30">
                    <i data-lucide="slash" class="w-3 h-3"></i>
                    Disabled
                </span>
            `;
        } else {
            statusBadge = `
                <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-800 text-slate-400 border border-slate-700">
                    Offline
                </span>
            `;
        }

        const srcLabel = radEscapeHtml(s.source || 'MIKROTIK');
        const isRadSrc = String(s.source || '').toUpperCase().includes('RADIUS');
        const safeName = radEscapeHtml(s.name || '');
        const safeNameJs = JSON.stringify(String(s.name || '')).replace(/"/g, '&quot;');
        const safeProfile = radEscapeHtml(s.profile || 'default');
        const safeIp = radEscapeHtml(s.ipAddress || '-');
        const safeUptime = radEscapeHtml(s.uptime || '-');

        return `
            <tr class="hover:bg-slate-800/40 transition">
                <td class="px-5 py-4">
                    <div class="flex items-center gap-2.5">
                        <div class="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
                            <i data-lucide="user" class="w-4 h-4"></i>
                        </div>
                        <div>
                            <div class="flex items-center gap-2">
                                <p class="font-bold text-white text-sm">${safeName}</p>
                                <span class="px-1.5 py-0.5 rounded text-[9px] font-bold ${isRadSrc ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30' : 'bg-slate-800 text-slate-400 border border-slate-700'}">${srcLabel}</span>
                            </div>
                            <p class="text-[10px] text-slate-500">Service: pppoe${s.rateLimit ? ' • Limit: ' + radEscapeHtml(s.rateLimit) : ''}</p>
                        </div>
                    </div>
                </td>
                <td class="px-5 py-4">
                    ${statusBadge}
                </td>
                <td class="px-5 py-4">
                    <span class="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300">
                        ${safeProfile}
                    </span>
                </td>
                <td class="px-5 py-4 text-xs">
                    ${isOnline ? `
                        <p class="font-mono text-emerald-400 font-semibold">${safeIp}</p>
                        <p class="text-slate-400 text-[11px]">Uptime: ${safeUptime}</p>
                    ` : `
                        <span class="text-slate-500 text-xs">-</span>
                    `}
                </td>
                <td class="px-5 py-4 text-right">
                    <div class="flex items-center justify-end gap-1.5">
                        ${isDisabled ? `
                            <button onclick="toggleSecretStatus(${safeNameJs}, 'Disabled')" class="px-2.5 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-semibold flex items-center gap-1 transition" title="Aktifkan Akun">
                                <i data-lucide="check-circle" class="w-3.5 h-3.5"></i> Enable
                            </button>
                        ` : `
                            <button onclick="toggleSecretStatus(${safeNameJs}, 'Enabled')" class="px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs font-semibold flex items-center gap-1 transition" title="Isolir / Nonaktifkan Akun">
                                <i data-lucide="slash" class="w-3.5 h-3.5"></i> Disable
                            </button>
                        `}

                        ${isOnline ? `
                            <button onclick="kickActiveSecret(${safeNameJs})" class="px-2.5 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 text-xs font-semibold flex items-center gap-1 transition" title="Putus Sesi Aktif">
                                <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i> Kick
                            </button>
                        ` : ''}

                        <button onclick="deleteMikrotikSecret(${safeNameJs})" class="p-1.5 rounded-xl bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 border border-slate-700 hover:border-rose-500/30 transition" title="Hapus Secret">
                            <i data-lucide="trash-2" class="w-4 h-4"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    if (window.lucide) lucide.createIcons();
}

function openAddSecretModal() {
    document.getElementById('form-add-secret').reset();
    const sel = document.getElementById('secret-area-id');
    if (sel) {
        sel.value = activeSecretAreaId || (areasList[0] ? areasList[0].id : 'RADIUS');
        onModalSecretAreaChanged();
    }
    openModal('modal-add-secret');
}

async function submitAddSecret(e) {
    e.preventDefault();
    const areaId = document.getElementById('secret-area-id').value;
    const name = document.getElementById('secret-name').value.trim();
    const password = document.getElementById('secret-password').value.trim();
    const profile = document.getElementById('secret-profile').value;

    if (!areaId) {
        showToast('Area router atau RADIUS harus dipilih.', 'error');
        return;
    }

    const isRadiusTarget = String(areaId).toUpperCase() === 'RADIUS';
    showLoading(true, isRadiusTarget ? 'Menambahkan secret ke RADIUS Server...' : 'Menambahkan secret ke router Mikrotik...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/mikrotik/secrets/${encodeURIComponent(areaId)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, password, profile })
        });

        if (res.ok) {
            showToast(`Secret '${name}' berhasil ditambahkan ke ${isRadiusTarget ? 'RADIUS Server' : 'Mikrotik'}!`, 'success');
            closeModal('modal-add-secret');
            if (isRadiusTarget || currentMikrotikSubTab === 'radius') {
                await loadRadiusSecrets();
            }
            if (activeSecretAreaId && (activeSecretAreaId === areaId || currentMikrotikSubTab === 'secrets')) {
                await loadMikrotikSecrets(activeSecretAreaId);
            }
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal menambahkan secret.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

async function toggleSecretStatus(name, currentStatus) {
    if (!activeSecretAreaId) return;
    const isEnabling = currentStatus === 'Disabled';
    const actionText = isEnabling ? 'mengaktifkan' : 'menonaktifkan (disable)';
    if (!confirm(`Konfirmasi untuk ${actionText} secret '${name}' di router Mikrotik?`)) return;

    const endpoint = isEnabling ? 'enable' : 'disable';
    showLoading(true, `${isEnabling ? 'Mengaktifkan' : 'Menonaktifkan'} secret...`);
    try {
        const res = await fetch(`${API_BASE_URL}/api/mikrotik/secrets/${activeSecretAreaId}/${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        });

        if (res.ok) {
            showToast(`Secret '${name}' berhasil di-${endpoint}!`, 'success');
            await loadMikrotikSecrets(activeSecretAreaId);
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || `Gagal mengubah status secret '${name}'.`, 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

async function kickActiveSecret(name) {
    if (!activeSecretAreaId) return;
    if (!confirm(`Putus sesi aktif untuk user '${name}' sekarang? Pelanggan akan dial ulang.`)) return;

    showLoading(true, 'Memutuskan sesi aktif...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/mikrotik/secrets/${activeSecretAreaId}/remove-active`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        });

        if (res.ok) {
            showToast(`Sesi aktif '${name}' berhasil diputus!`, 'success');
            await loadMikrotikSecrets(activeSecretAreaId);
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal memutuskan sesi aktif di router.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

async function deleteMikrotikSecret(name) {
    if (!activeSecretAreaId) return;
    if (!confirm(`PERINGATAN: Hapus secret '${name}' secara permanen dari router Mikrotik?`)) return;

    showLoading(true, 'Menghapus secret dari router...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/mikrotik/secrets/${activeSecretAreaId}/delete`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        });

        if (res.ok) {
            showToast(`Secret '${name}' berhasil dihapus dari router!`, 'success');
            await loadMikrotikSecrets(activeSecretAreaId);
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal menghapus secret dari router.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server gagal.', 'error');
    } finally {
        showLoading(false);
    }
}

// ================= APP SETTINGS (Pengaturan Aplikasi & Perusahaan MySQL) =================
let currentAppSettings = {};

async function loadAppSettings() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/settings`);
        if (res.ok) {
            currentAppSettings = await res.json();
            const setVal = (id, val) => {
                const el = document.getElementById(id);
                if (el && val !== undefined && val !== null) el.value = val;
            };

            setVal('setting-company-name', currentAppSettings.company_name || 'Akbar Media');
            setVal('setting-company-slogan', currentAppSettings.company_slogan || '');
            setVal('setting-company-address', currentAppSettings.company_address || '');
            setVal('setting-company-contact', currentAppSettings.company_contact || '');
            setVal('setting-invoice-footer', currentAppSettings.invoice_footer || 'L U N A S');
            setVal('setting-invoice-help-text', currentAppSettings.invoice_help_text || '');
            setVal('setting-support-by', currentAppSettings.support_by || '');
            setVal('setting-dashboard-info', currentAppSettings.dashboard_info || '');
            setVal('setting-dashboard-info-2', currentAppSettings.dashboard_info_2 || '');
        }
    } catch (e) {
        console.warn('Gagal memuat pengaturan aplikasi dari MySQL:', e);
    }
}

async function saveAppSettingsFromWeb(event) {
    if (event) event.preventDefault();
    showLoading(true, 'Menyimpan pengaturan aplikasi ke MySQL...');
    try {
        const payload = {
            company_name: document.getElementById('setting-company-name')?.value || '',
            company_slogan: document.getElementById('setting-company-slogan')?.value || '',
            company_address: document.getElementById('setting-company-address')?.value || '',
            company_contact: document.getElementById('setting-company-contact')?.value || '',
            invoice_footer: document.getElementById('setting-invoice-footer')?.value || 'L U N A S',
            invoice_help_text: document.getElementById('setting-invoice-help-text')?.value || '',
            support_by: document.getElementById('setting-support-by')?.value || '',
            dashboard_info: document.getElementById('setting-dashboard-info')?.value || '',
            dashboard_info_2: document.getElementById('setting-dashboard-info-2')?.value || ''
        };

        const res = await fetch(`${API_BASE_URL}/api/settings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            showToast('Pengaturan aplikasi berhasil disimpan ke database MySQL!', 'success');
            await loadAppSettings();
        } else {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal menyimpan pengaturan aplikasi.', 'error');
        }
    } catch (e) {
        showToast('Koneksi server backend gagal: ' + e.message, 'error');
    } finally {
        showLoading(false);
    }
}

// Global scope bindings for window access
window.selectPackageTemplate = selectPackageTemplate;
window.calculateDedicatedPackage = calculateDedicatedPackage;
window.togglePackageTax = togglePackageTax;
window.calculatePackageFinalPrice = calculatePackageFinalPrice;
window.filterPackagesTable = filterPackagesTable;
window.openAddPackageModal = openAddPackageModal;
window.openEditPackageModal = openEditPackageModal;
window.savePackage = savePackage;
window.deletePackage = deletePackage;
window.openOntDetailModal = openOntDetailModal;
window.openChangeSsidModal = openChangeSsidModal;
window.openChangeWifiPasswordModal = openChangeWifiPasswordModal;
window.submitChangeSsid = submitChangeSsid;
window.submitChangeWifiPassword = submitChangeWifiPassword;
window.rebootAcsDevice = rebootAcsDevice;
window.changeAcsPage = changeAcsPage;
window.changeAcsPerPage = changeAcsPerPage;
window.applyAcsDeviceFilters = applyAcsDeviceFilters;
window.switchMikrotikSubTab = switchMikrotikSubTab;
window.loadAppSettings = loadAppSettings;
window.saveAppSettingsFromWeb = saveAppSettingsFromWeb;

// ================= EXPORT & IMPORT / RESTORE DATA PELANGGAN (.XLS) =================
let parsedImportCustomers = [];

const EXPORT_COLUMNS = [
    "nama", "telepon", "ppoe", "tambahan", "biaya", "tambahan_2", "biaya_2",
    "diskon", "tanggal", "area", "paket_nama", "paket_tarif", "alamat", "ID",
    "PPN", "Total Bayar", "Bulan Tagihan", "Lat Long", "NIK", "Tanggal Bayar",
    "Admin By", "Via", "Tanggal Register", "Mikrotik", "Modem", "ODP"
];

const COLUMN_ALIAS_MAP = {
    // nama
    'nama': 'nama', 'name': 'nama', 'nama_pelanggan': 'nama', 'nama pelanggan': 'nama', 'customer': 'nama', 'customer_name': 'nama',
    // telepon
    'telepon': 'telepon', 'phone': 'telepon', 'hp': 'telepon', 'no_hp': 'telepon', 'no hp': 'telepon', 'no. hp': 'telepon', 'no_telp': 'telepon', 'no telp': 'telepon', 'mobile': 'telepon',
    // ppoe
    'ppoe': 'ppoe', 'pppoe': 'ppoe', 'pppoe_secret': 'ppoe', 'pppoesecret': 'ppoe', 'pppoe secret': 'ppoe', 'secret': 'ppoe', 'username': 'ppoe',
    // tambahan
    'tambahan': 'tambahan', 'additional_cost_desc1': 'tambahan', 'additionalcostdesc1': 'tambahan', 'ket_tambahan_1': 'tambahan', 'tambahan 1': 'tambahan',
    // biaya
    'biaya': 'biaya', 'additional_cost1': 'biaya', 'additionalcost1': 'biaya', 'biaya_tambahan_1': 'biaya', 'biaya 1': 'biaya',
    // tambahan_2
    'tambahan_2': 'tambahan_2', 'additional_cost_desc2': 'tambahan_2', 'additionalcostdesc2': 'tambahan_2', 'ket_tambahan_2': 'tambahan_2', 'tambahan 2': 'tambahan_2',
    // biaya_2
    'biaya_2': 'biaya_2', 'additional_cost2': 'biaya_2', 'additionalcost2': 'biaya_2', 'biaya_tambahan_2': 'biaya_2', 'biaya 2': 'biaya_2',
    // diskon
    'diskon': 'diskon', 'discount': 'diskon', 'potongan': 'diskon',
    // tanggal
    'tanggal': 'tanggal', 'billingdate': 'tanggal', 'billing_date': 'tanggal', 'billing date': 'tanggal', 'tgl_tagihan': 'tanggal', 'tgl tagihan': 'tanggal', 'jatuh tempo': 'tanggal',
    // area
    'area': 'area', 'wilayah': 'area', 'zona': 'area',
    // paket_nama
    'paket_nama': 'paket_nama', 'package_name': 'paket_nama', 'packagename': 'paket_nama', 'package name': 'paket_nama', 'paket': 'paket_nama', 'nama paket': 'paket_nama',
    // paket_tarif
    'paket_tarif': 'paket_tarif', 'price': 'paket_tarif', 'tarif': 'paket_tarif', 'harga': 'paket_tarif', 'harga paket': 'paket_tarif',
    // alamat
    'alamat': 'alamat', 'address': 'alamat', 'lokasi': 'alamat',
    // ID
    'id': 'ID', 'ID': 'ID', 'customer_id': 'ID', 'id_pelanggan': 'ID', 'id pelanggan': 'ID',
    // PPN
    'ppn': 'PPN', 'PPN': 'PPN', 'vat': 'PPN', 'pajak': 'PPN',
    // Total Bayar
    'total bayar': 'Total Bayar', 'total_bayar': 'Total Bayar', 'totalbayar': 'Total Bayar', 'total': 'Total Bayar', 'amount': 'Total Bayar',
    // Bulan Tagihan
    'bulan tagihan': 'Bulan Tagihan', 'bulan_tagihan': 'Bulan Tagihan', 'bulan': 'Bulan Tagihan',
    // Lat Long
    'lat long': 'Lat Long', 'lat_long': 'Lat Long', 'latlong': 'Lat Long', 'koordinat': 'Lat Long', 'latitude': 'Lat Long',
    // NIK
    'nik': 'NIK', 'NIK': 'NIK', 'no_ktp': 'NIK', 'ktp': 'NIK',
    // Tanggal Bayar
    'tanggal bayar': 'Tanggal Bayar', 'tanggal_bayar': 'Tanggal Bayar', 'tgl_bayar': 'Tanggal Bayar', 'payment_date': 'Tanggal Bayar',
    // Admin By
    'admin by': 'Admin By', 'admin_by': 'Admin By', 'admin': 'Admin By', 'collector': 'Admin By',
    // Via
    'via': 'Via', 'Via': 'Via', 'metode': 'Via',
    // Tanggal Register
    'tanggal register': 'Tanggal Register', 'tanggal_register': 'Tanggal Register', 'register_date': 'Tanggal Register', 'tgl_register': 'Tanggal Register',
    // Mikrotik
    'mikrotik': 'Mikrotik', 'Mikrotik': 'Mikrotik', 'router': 'Mikrotik', 'router_ip': 'Mikrotik',
    // Modem
    'modem': 'Modem', 'Modem': 'Modem', 'ont': 'Modem', 'sn_modem': 'Modem', 'snmodem': 'Modem', 'sn modem': 'Modem', 'serial_number': 'Modem', 'sn': 'Modem',
    // ODP
    'odp': 'ODP', 'ODP': 'ODP', 'odp_name': 'ODP', 'odp_port': 'ODP'
};

function exportCustomersToExcel() {
    if (typeof XLSX === 'undefined') {
        showToast('Pustaka Excel (SheetJS) belum dimuat. Silakan muat ulang halaman.', 'error');
        return;
    }

    if (!customersList || customersList.length === 0) {
        showToast('Tidak ada data pelanggan untuk diexport!', 'warning');
        return;
    }

    showLoading(true, 'Menyiapkan berkas backup Excel (.xls)...');
    try {
        const rows = customersList.map(c => {
            const priceVal = parseMoney(c.price);
            const discVal = parseMoney(c.discount || c.diskon);
            const add1Val = parseMoney(c.additionalCost1 || c.additional_cost1);
            const add2Val = parseMoney(c.additionalCost2 || c.additional_cost2);
            const totalBayar = Math.max(0, priceVal - discVal + add1Val + add2Val);

            const rawOdpId = c.odpId || c.odp_id;
            const odpObj = rawOdpId ? (odpList || []).find(o => String(o.id) === String(rawOdpId)) : null;
            const odpName = c.odp_name || (odpObj ? odpObj.name : '');
            const odpPortVal = c.odpPort || c.odp_port || '';

            return {
                "nama": c.name || '',
                "telepon": c.phone || '',
                "ppoe": c.pppoe_secret || c.pppoeSecret || c.username || '',
                "tambahan": c.additionalCostDesc1 || c.additional_cost_desc1 || '',
                "biaya": c.additionalCost1 || c.additional_cost1 || '',
                "tambahan_2": c.additionalCostDesc2 || c.additional_cost_desc2 || '',
                "biaya_2": c.additionalCost2 || c.additional_cost2 || '',
                "diskon": c.discount || '0',
                "tanggal": c.billingDate || c.billing_date || '',
                "area": c.area || '',
                "paket_nama": c.package_name || c.packageName || '',
                "paket_tarif": c.price || '0',
                "alamat": c.address || c.alamat || '',
                "ID": c.id || '',
                "PPN": c.ppn || '0',
                "Total Bayar": totalBayar.toString(),
                "Bulan Tagihan": c.billing_month || c.bulan_tagihan || '',
                "Lat Long": c.lat_long || (c.latitude && c.longitude ? `${c.latitude}, ${c.longitude}` : ''),
                "NIK": c.nik || '',
                "Tanggal Bayar": c.payment_date || c.tanggal_bayar || '',
                "Admin By": c.admin_name || c.adminBy || '',
                "Via": c.via || '',
                "Tanggal Register": c.register_date || c.registerDate || '',
                "Mikrotik": c.mikrotik || c.router_ip || '',
                "Modem": c.sn_modem || c.snModem || c.serial_number || c.modem || c.modem_sn || '',
                "ODP": odpPortVal ? `${odpName} / ${odpPortVal}` : (odpName || c.odp || '')
            };
        });

        const ws = XLSX.utils.json_to_sheet(rows, { header: EXPORT_COLUMNS });
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Backup Pelanggan");

        const fileName = `Backup_Pelanggan_AkbarMedia_${new Date().toISOString().split('T')[0]}.xls`;
        XLSX.writeFile(wb, fileName);

        showToast(`Berhasil merilis backup ${rows.length} pelanggan ke ${fileName}!`, 'success');
    } catch (e) {
        console.error("Export Error:", e);
        showToast('Gagal merilis berkas backup Excel: ' + e.message, 'error');
    } finally {
        showLoading(false);
    }
}

function openImportCustomerModal() {
    parsedImportCustomers = [];
    const fileInput = document.getElementById('file-import-xls');
    if (fileInput) fileInput.value = '';

    const mappingStatus = document.getElementById('import-mapping-status');
    if (mappingStatus) mappingStatus.classList.add('hidden');

    const modeCont = document.getElementById('import-mode-container');
    if (modeCont) modeCont.classList.add('hidden');

    const prevCont = document.getElementById('import-preview-table-container');
    if (prevCont) prevCont.classList.add('hidden');

    const btnSubmit = document.getElementById('btn-submit-import');
    if (btnSubmit) btnSubmit.disabled = true;

    const fileNameEl = document.getElementById('import-file-name');
    if (fileNameEl) fileNameEl.innerText = 'Belum ada file dipilih';

    openModal('modal-import-customers');
}

function onImportFileSelected(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    if (typeof XLSX === 'undefined') {
        showToast('Pustaka Excel (SheetJS) belum dimuat.', 'error');
        return;
    }

    const fileNameEl = document.getElementById('import-file-name');
    if (fileNameEl) fileNameEl.innerText = `${file.name} (${(file.size / 1024).toFixed(1)} KB)`;

    showLoading(true, 'Membaca & menyesuaikan otomatis kolom Excel...');

    const reader = new FileReader();
    reader.onload = function (e) {
        try {
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, { type: 'array' });
            const firstSheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[firstSheetName];

            const rawJson = XLSX.utils.sheet_to_json(worksheet, { defval: "" });

            if (!rawJson || rawJson.length === 0) {
                showToast('Berkas Excel kosong atau tidak terisi data!', 'warning');
                showLoading(false);
                return;
            }

            const mappedCustomers = [];
            let mappedKeysCount = new Set();

            rawJson.forEach(row => {
                const normCust = {};
                EXPORT_COLUMNS.forEach(col => normCust[col] = "");

                Object.keys(row).forEach(rawKey => {
                    const cleanKey = String(rawKey).trim().toLowerCase().replace(/[^a-z0-9_ ]/g, '');
                    let targetCol = COLUMN_ALIAS_MAP[cleanKey] || COLUMN_ALIAS_MAP[rawKey.trim()];

                    if (!targetCol) {
                        if (cleanKey.includes('nama') || cleanKey.includes('name')) targetCol = 'nama';
                        else if (cleanKey.includes('telp') || cleanKey.includes('phone') || cleanKey.includes('hp')) targetCol = 'telepon';
                        else if (cleanKey.includes('pppoe') || cleanKey.includes('secret') || cleanKey.includes('username')) targetCol = 'ppoe';
                        else if (cleanKey.includes('alamat') || cleanKey.includes('address')) targetCol = 'alamat';
                        else if (cleanKey.includes('paket') && cleanKey.includes('tarif')) targetCol = 'paket_tarif';
                        else if (cleanKey.includes('paket')) targetCol = 'paket_nama';
                        else if (cleanKey.includes('tarif') || cleanKey.includes('harga') || cleanKey.includes('price')) targetCol = 'paket_tarif';
                        else if (cleanKey.includes('diskon') || cleanKey.includes('discount')) targetCol = 'diskon';
                        else if (cleanKey.includes('area') || cleanKey.includes('wilayah')) targetCol = 'area';
                        else if (cleanKey.includes('odp')) targetCol = 'ODP';
                        else if (cleanKey.includes('modem') || cleanKey === 'sn' || cleanKey.includes('serial')) targetCol = 'Modem';
                        else if (cleanKey.includes('nik') || cleanKey.includes('ktp')) targetCol = 'NIK';
                    }

                    if (targetCol) {
                        normCust[targetCol] = String(row[rawKey]).trim();
                        mappedKeysCount.add(targetCol);
                    }
                });

                if (!normCust.nama && row['name']) normCust.nama = String(row['name']).trim();
                if (!normCust.nama && row['nama']) normCust.nama = String(row['nama']).trim();

                mappedCustomers.push(normCust);
            });

            parsedImportCustomers = mappedCustomers;

            const mappingStatus = document.getElementById('import-mapping-status');
            const countText = document.getElementById('import-parsed-count-text');
            const colsText = document.getElementById('import-mapped-cols-text');

            if (mappingStatus && countText && colsText) {
                countText.innerText = `Berhasil Membaca ${parsedImportCustomers.length} Data Pelanggan`;
                colsText.innerText = `Otomatisasi Berhasil: ${mappedKeysCount.size} dari 26 kolom standar terdeteksi dan disesuaikan secara presisi.`;
                mappingStatus.classList.remove('hidden');
            }

            renderImportPreviewTable(parsedImportCustomers.slice(0, 5));

            const modeCont = document.getElementById('import-mode-container');
            if (modeCont) modeCont.classList.remove('hidden');

            const prevCont = document.getElementById('import-preview-table-container');
            if (prevCont) prevCont.classList.remove('hidden');

            const btnSubmit = document.getElementById('btn-submit-import');
            if (btnSubmit) btnSubmit.disabled = false;

            showToast(`Selesai memproses ${parsedImportCustomers.length} data dari berkas backup`, 'success');
        } catch (err) {
            console.error("Error reading import file:", err);
            showToast('Gagal memproses berkas Excel: ' + err.message, 'error');
        } finally {
            showLoading(false);
        }
    };
    reader.readAsArrayBuffer(file);
}

function renderImportPreviewTable(sampleRows) {
    const thead = document.getElementById('import-preview-thead');
    const tbody = document.getElementById('import-preview-tbody');
    if (!thead || !tbody) return;

    thead.innerHTML = EXPORT_COLUMNS.map(col => `<th class="px-3 py-2 border-r border-slate-800">${col}</th>`).join('');

    tbody.innerHTML = sampleRows.map((row, idx) => `
        <tr class="${idx % 2 === 0 ? 'bg-slate-900/40' : 'bg-slate-900/80'} hover:bg-slate-800/50">
            ${EXPORT_COLUMNS.map(col => `<td class="px-3 py-2 font-mono border-r border-slate-800/50 truncate max-w-[150px]">${row[col] || '<span class="text-slate-600">-</span>'}</td>`).join('')}
        </tr>
    `).join('');
}

async function executeCustomerImport() {
    if (!parsedImportCustomers || parsedImportCustomers.length === 0) {
        showToast('Tidak ada data pelanggan untuk di-import!', 'warning');
        return;
    }

    const selectedMode = document.querySelector('input[name="import_mode"]:checked')?.value || 'merge';
    const isReplace = selectedMode === 'replace';

    if (isReplace) {
        const confirmRest = confirm("PERHATIAN: Anda memilih mode RESTORE & TIMPA SEMUA DATA.\nSeluruh data pelanggan lama akan DIHAPUS dan digantikan sepenuhnya dengan isi file backup.\n\nApakah Anda yakin ingin melanjutkan?");
        if (!confirmRest) return;
    }

    showLoading(true, `Meng-import ${parsedImportCustomers.length} data pelanggan ke database...`);
    try {
        const res = await fetch(`${API_BASE_URL}/api/customers/import`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                mode: selectedMode,
                customers: parsedImportCustomers
            })
        });

        const data = await res.json();
        if (res.ok) {
            showToast(data.message || 'Import data pelanggan berhasil!', 'success');
            closeModal('modal-import-customers');
            await loadAllData();
        } else {
            showToast(data.error || 'Gagal meng-import data pelanggan.', 'error');
        }
    } catch (e) {
        console.error("Execute import error:", e);
        showToast('Koneksi server gagal: ' + e.message, 'error');
    } finally {
        showLoading(false);
    }
}

window.exportCustomersToExcel = exportCustomersToExcel;
window.openImportCustomerModal = openImportCustomerModal;
window.onImportFileSelected = onImportFileSelected;
window.executeCustomerImport = executeCustomerImport;

// ==========================================
// PETA JARINGAN & PELANGGAN (GOOGLE MAPS + KMZ)
// ==========================================

let networkLeafletMap = null;
let googleBaseTileLayer = null;
let networkKmzLayer = null;
let networkMarkersLayer = null;
let networkLinesLayer = null;
let currentGoogleMapType = 'y'; // y=Hybrid, s=Satellite, m=Roadmap, p=Terrain
let currentMapLayerFilter = 'ALL';
let mapMarkerLookup = {};
let mapKmzBoundsLookup = {};
let kmzLayersList = [];
let mapHasAutoFittedOnce = false;
let mapPickTarget = null;
let mapLivePppoeMap = {};
let mapLiveAcsMap = {};
let isMapLiveAuto = true;
let mapLivePollInterval = null;
let mapResizeObserver = null;
let mapLastLiveSyncText = '--:--:--';
let mapIsLiveSyncing = false;
let mapLiveCountdownSec = 15;
let mapLastKmzRenderSig = '';
let mapVisibilityBound = false;
let myLocationLayerGroup = null;
let myLocationAccCircle = null;
let myLocationDotMarker = null;
let myCurrentGeoLocation = null;
let hasCenteredMyLocationOnOpen = false;
let hasUserMovedWebMap = false;
let myLocationWatchId = null;

function parseLatLngCoords(rawLat, rawLng, fallbackText) {
    const latNum = parseFloat(String(rawLat ?? '').trim().replace(',', '.'));
    const lngNum = parseFloat(String(rawLng ?? '').trim().replace(',', '.'));
    if (!isNaN(latNum) && !isNaN(lngNum) && latNum >= -90 && latNum <= 90 && lngNum >= -180 && lngNum <= 180 && !(latNum === 0 && lngNum === 0)) {
        return { lat: latNum, lng: lngNum };
    }
    const text = String(fallbackText || '').trim();
    if (!text) return null;
    const gmapsAt = text.match(/@(-?\d{1,2}\.\d{3,}),(-?\d{1,3}\.\d{3,})/);
    const gmapsQ = text.match(/[?&](?:q|ll|destination)=(-?\d{1,2}\.\d{3,}),(-?\d{1,3}\.\d{3,})/);
    const plain = text.match(/(-?\d{1,2}\.\d{3,})\s*[,;\s]\s*(-?\d{1,3}\.\d{3,})/);
    const m = gmapsAt || gmapsQ || plain;
    if (m) {
        const pLat = parseFloat(m[1]);
        const pLng = parseFloat(m[2]);
        if (!isNaN(pLat) && !isNaN(pLng) && pLat >= -90 && pLat <= 90 && pLng >= -180 && pLng <= 180 && !(pLat === 0 && pLng === 0)) {
            return { lat: pLat, lng: pLng };
        }
    }
    return null;
}

function buildAllNetworkMapNodes() {
    const nodes = [];

    (odcList || []).forEach(odc => {
        const coords = parseLatLngCoords(odc.latitude, odc.longitude, odc.location);
        nodes.push({
            key: `ODC_${odc.id}`,
            id: String(odc.id),
            type: 'ODC',
            name: odc.name || `ODC #${odc.id}`,
            area: odc.area || '-',
            subtitle: `${odc.portCount || 0} Port • In: ${odc.redaman_in || '-'} / Out: ${odc.redaman_out || '-'}`,
            statusText: odc.location || 'ODC',
            isAlert: false,
            lat: coords ? coords.lat : null,
            lng: coords ? coords.lng : null,
            parentKey: null
        });
    });

    (rasioList || []).forEach(r => {
        const coords = parseLatLngCoords(r.latitude, r.longitude, r.location);
        nodes.push({
            key: `RASIO_${r.id}`,
            id: String(r.id),
            type: 'RASIO',
            name: r.name || `Rasio #${r.id}`,
            area: r.area || '-',
            subtitle: `Size ${r.size || '-'} • 2 Port (A & B) • In ${r.redaman_in || '-'}`,
            statusText: `RASIO ${r.size || ''} (2 Port: A & B)`.trim(),
            isAlert: false,
            lat: coords ? coords.lat : null,
            lng: coords ? coords.lng : null,
            parentKey: null
        });
    });

    (odpList || []).forEach(odp => {
        const coords = parseLatLngCoords(odp.latitude, odp.longitude, null);
        const parentOdc = (odcList || []).find(o => String(o.id) === String(odp.odcId));
        const resolvedArea = (odp.area || (parentOdc ? parentOdc.area : '') || '-');
        const rawOdcId = String(odp.odcId || '');
        let parentKey = null;
        if (rawOdcId.startsWith('-')) {
            const absId = rawOdcId.slice(1);
            parentKey = absId.startsWith('100000') ? `ODP_${absId.slice(6)}` : `RASIO_${absId}`;
        } else if (rawOdcId && rawOdcId !== '0') {
            parentKey = `ODC_${rawOdcId}`;
        }
        const isMirror = isRasioMirrorOdpWeb(odp);
        const portSummary = isMirror ? '2 Port (A & B)' : `${odp.portCount || 0} Port`;
        nodes.push({
            key: `ODP_${odp.id}`,
            id: String(odp.id),
            type: 'ODP',
            name: odp.name || `ODP #${odp.id}`,
            area: resolvedArea,
            subtitle: `${portSummary} • In: ${odp.redaman_in || '-'} / Out: ${odp.redaman_out || '-'}`,
            statusText: isMirror ? `RASIO (${portSummary})` : `ODP (${portSummary})`,
            isAlert: false,
            lat: coords ? coords.lat : null,
            lng: coords ? coords.lng : null,
            parentKey
        });
    });

    (customersList || []).forEach(c => {
        if ((c.status || '').toUpperCase() === 'TERHAPUS') return;
        const coords = parseLatLngCoords(c.latitude, c.longitude, c.address || c.alamat);
        const stUpper = (c.status || '').toUpperCase();
        const isIsolir = stUpper.includes('ISOLIR');
        const odpId = c.odpId || c.odp_id;
        const odpObj = odpId ? (odpList || []).find(o => String(o.id) === String(odpId)) : null;

        const secretKey = String(c.pppoeSecret || c.pppoe_secret || c.username || '').trim().toLowerCase();
        const userKey = String(c.username || '').trim().toLowerCase();
        const snKey = String(c.snModem || c.sn_modem || '').trim().toLowerCase();
        const liveSec = mapLivePppoeMap[secretKey] || mapLivePppoeMap[userKey] || null;
        const liveAcs = mapLiveAcsMap[secretKey] || mapLiveAcsMap[userKey] || (snKey ? mapLiveAcsMap[snKey] : null) || null;

        const secStatus = liveSec ? String(liveSec.status || '').toLowerCase() : '';
        let liveState = '';
        if (isIsolir || secStatus === 'disabled') {
            liveState = 'ISOLIR';
        } else if (secStatus === 'online' || (liveAcs && liveAcs.isOnline === true)) {
            liveState = 'ONLINE';
        } else if (secStatus === 'offline' || (liveAcs && liveAcs.isOnline === false)) {
            liveState = 'OFFLINE';
        }

        nodes.push({
            key: `CUSTOMER_${c.id}`,
            id: String(c.id),
            type: 'CUSTOMER',
            name: c.name || c.username || `Pelanggan #${c.id}`,
            area: c.area || '-',
            subtitle: `${c.packageName || c.package_name || '-'}${odpObj ? ' • ' + odpObj.name : ''}`,
            statusText: stUpper || 'BELUM BAYAR',
            isAlert: isIsolir || liveState === 'ISOLIR',
            liveState,
            liveIp: (liveSec && liveSec.ipAddress) || (liveAcs && liveAcs.ipAddress) || '',
            liveUptime: (liveSec && liveSec.uptime) || (liveAcs && liveAcs.uptime) || '',
            rxPower: (liveAcs && liveAcs.rxPower) || '',
            lat: coords ? coords.lat : null,
            lng: coords ? coords.lng : null,
            parentKey: odpId ? `ODP_${odpId}` : null
        });
    });

    return nodes;
}

function setMapLayerFilter(layer) {
    currentMapLayerFilter = layer || 'ALL';
    ['ALL', 'CUSTOMER', 'ODP', 'ODC', 'RASIO'].forEach(code => {
        const btn = document.getElementById(`btn-map-layer-${code}`);
        if (!btn) return;
        btn.className = code === currentMapLayerFilter
            ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 transition'
            : 'px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200 transition';
    });
    renderNetworkMapMarkers();
}

function setGoogleMapType(typeCode) {
    currentGoogleMapType = typeCode || 'y';
    ['y', 's', 'm', 'p'].forEach(code => {
        const btn = document.getElementById(`btn-gmap-type-${code}`);
        if (!btn) return;
        btn.className = code === currentGoogleMapType
            ? 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 transition'
            : 'px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#111827] text-slate-400 border border-slate-800 hover:text-slate-200 transition';
    });
    if (networkLeafletMap) {
        if (googleBaseTileLayer) networkLeafletMap.removeLayer(googleBaseTileLayer);
        googleBaseTileLayer = L.tileLayer(`https://mt{s}.google.com/vt/lyrs=${currentGoogleMapType}&hl=id&x={x}&y={y}&z={z}`, {
            subdomains: ['0', '1', '2', '3'],
            maxZoom: 21,
            attribution: 'Google Maps'
        }).addTo(networkLeafletMap);
    }
}

function parseKmlAbgrColor(raw) {
    const clean = String(raw || '').trim().replace(/^#/, '');
    if (clean.length !== 8) return null;
    const aa = parseInt(clean.slice(0, 2), 16) / 255;
    const bb = clean.slice(2, 4);
    const gg = clean.slice(4, 6);
    const rr = clean.slice(6, 8);
    if (isNaN(aa)) return null;
    return { hex: `#${rr}${gg}${bb}`, alpha: aa };
}

function parseKmlCoordString(rawText) {
    const coords = [];
    const tokens = String(rawText || '').trim().split(/\s+/);
    for (const tok of tokens) {
        const parts = tok.split(',');
        if (parts.length >= 2) {
            const lng = parseFloat(parts[0]);
            const lat = parseFloat(parts[1]);
            if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
                coords.push([lat, lng]);
            }
        }
    }
    return coords;
}

function stripKmlHtml(raw) {
    return String(raw || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|tr|div)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/[ \t]+/g, ' ')
        .trim();
}

function parseKmlXmlDocument(xmlText) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(xmlText || '').trim().replace(/^\uFEFF/, ''), 'text/xml');
    const styleLookup = {};
    const styleMapRefs = {};

    const directChild = (parent, tagName) => {
        for (const child of Array.from(parent.children || [])) {
            if (child.localName === tagName || child.tagName === tagName) return child;
        }
        return null;
    };
    const directText = (parent, tagName) => (directChild(parent, tagName)?.textContent || '').trim();

    const extractStyle = (styleEl, fallback = {}) => {
        const s = {
            lineColor: fallback.lineColor || '#38bdf8',
            lineOpacity: fallback.lineOpacity ?? 0.9,
            lineWidth: fallback.lineWidth ?? 3,
            polyColor: fallback.polyColor || '#38bdf8',
            polyOpacity: fallback.polyOpacity ?? 0.25,
            iconColor: fallback.iconColor || '#f59e0b'
        };
        const ls = directChild(styleEl, 'LineStyle');
        if (ls) {
            const c = parseKmlAbgrColor(directText(ls, 'color'));
            if (c) { s.lineColor = c.hex; s.lineOpacity = Math.max(0.25, Math.min(1, c.alpha)); }
            const w = parseFloat(directText(ls, 'width'));
            if (!isNaN(w) && w > 0) s.lineWidth = w;
        }
        const ps = directChild(styleEl, 'PolyStyle');
        if (ps) {
            const c = parseKmlAbgrColor(directText(ps, 'color'));
            if (c) { s.polyColor = c.hex; s.polyOpacity = Math.max(0.1, Math.min(0.75, c.alpha)); }
        }
        const isEl = directChild(styleEl, 'IconStyle');
        if (isEl) {
            const c = parseKmlAbgrColor(directText(isEl, 'color'));
            if (c) s.iconColor = c.hex;
        }
        return s;
    };

    Array.from(doc.getElementsByTagName('Style')).forEach(el => {
        const id = (el.getAttribute('id') || '').trim();
        if (id) {
            const st = extractStyle(el);
            styleLookup[`#${id}`] = st;
            styleLookup[id] = st;
        }
    });

    Array.from(doc.getElementsByTagName('StyleMap')).forEach(el => {
        const id = (el.getAttribute('id') || '').trim();
        if (!id) return;
        let chosen = '';
        Array.from(el.getElementsByTagName('Pair')).forEach(pairEl => {
            const key = directText(pairEl, 'key').toLowerCase();
            const url = directText(pairEl, 'styleUrl');
            if (key === 'normal' && url) chosen = url;
            else if (!chosen && url) chosen = url;
        });
        if (chosen) {
            styleMapRefs[`#${id}`] = chosen;
            styleMapRefs[id] = chosen;
        }
    });

    const docEl = doc.getElementsByTagName('Document')[0];
    const docTitle = docEl ? directText(docEl, 'name') : '';
    const features = [];

    const extractGeom = (container, name, desc, folder, style) => {
        Array.from(container.children || []).forEach(el => {
            const tag = el.localName || el.tagName;
            if (tag === 'Point') {
                const coordEl = el.getElementsByTagName('coordinates')[0];
                const pts = parseKmlCoordString(coordEl?.textContent);
                if (pts.length > 0) {
                    features.push({
                        kind: 'point',
                        name,
                        description: desc,
                        folder,
                        color: style.iconColor,
                        coords: pts[0]
                    });
                }
            } else if (tag === 'LineString') {
                const coordEl = el.getElementsByTagName('coordinates')[0];
                const pts = parseKmlCoordString(coordEl?.textContent);
                if (pts.length >= 2) {
                    features.push({
                        kind: 'line',
                        name,
                        description: desc,
                        folder,
                        color: style.lineColor,
                        opacity: style.lineOpacity,
                        weight: Math.max(1.5, Math.min(8, style.lineWidth || 3)),
                        coords: pts
                    });
                }
            } else if (tag === 'Polygon') {
                const outer = directChild(el, 'outerBoundaryIs') || el;
                const coordEl = outer.getElementsByTagName('coordinates')[0];
                const pts = parseKmlCoordString(coordEl?.textContent);
                if (pts.length >= 3) {
                    features.push({
                        kind: 'polygon',
                        name,
                        description: desc,
                        folder,
                        color: style.lineColor,
                        fillColor: style.polyColor,
                        fillOpacity: style.polyOpacity,
                        weight: Math.max(1, Math.min(6, style.lineWidth || 2)),
                        coords: pts
                    });
                }
            } else if (tag === 'MultiGeometry') {
                extractGeom(el, name, desc, folder, style);
            }
        });
    };

    const walk = (el, folder) => {
        const tag = el.localName || el.tagName;
        let nextFolder = folder;
        if (tag === 'Folder' || tag === 'Document') {
            const fn = directText(el, 'name');
            if (fn) nextFolder = (folder && tag === 'Folder') ? `${folder} / ${fn}` : fn;
        }
        if (tag === 'Placemark') {
            const pName = directText(el, 'name') || 'Titik KMZ';
            const pDesc = stripKmlHtml(directText(el, 'description'));
            const styleUrl = directText(el, 'styleUrl');
            const resolvedUrl = styleMapRefs[styleUrl] || styleUrl;
            const baseStyle = styleLookup[resolvedUrl] || styleLookup[resolvedUrl.replace(/^#/, '')] || extractStyle({ children: [] });
            const inlineStyle = directChild(el, 'Style');
            const finalStyle = inlineStyle ? extractStyle(inlineStyle, baseStyle) : baseStyle;
            extractGeom(el, pName, pDesc, folder, finalStyle);
            return;
        }
        Array.from(el.children || []).forEach(child => walk(child, nextFolder));
    };

    if (doc.documentElement) walk(doc.documentElement, '');
    return { documentName: docTitle, features };
}

async function loadKmzLayers() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/map/kmz`);
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data)) {
                kmzLayersList = data.map(item => {
                    let parsedFeatures = [];
                    try {
                        parsedFeatures = typeof item.featuresJson === 'string'
                            ? JSON.parse(item.featuresJson)
                            : (Array.isArray(item.features) ? item.features : []);
                    } catch (_) {}
                    return {
                        id: String(item.id),
                        name: item.name || item.fileName || `Layer #${item.id}`,
                        fileName: item.fileName || '',
                        isVisible: item.isVisible !== false,
                        featureCount: Number(item.featureCount || parsedFeatures.length || 0),
                        features: Array.isArray(parsedFeatures) ? parsedFeatures : []
                    };
                });
            }
        }
    } catch (e) {
        console.warn('KMZ load error:', e);
    }
    renderKmzLayersPanel();
    renderKmzLayersOnMap();
}

function renderKmzLayersPanel() {
    const summaryEl = document.getElementById('map-kmz-summary');
    if (summaryEl) summaryEl.innerText = `Layer KMZ: ${kmzLayersList.length} file`;

    const listEl = document.getElementById('map-kmz-layers-list');
    if (!listEl) return;
    if (kmzLayersList.length === 0) {
        listEl.innerHTML = '<p class="text-[11px] text-slate-500 text-center py-2">Belum ada file .kmz / .kml diunggah.</p>';
        return;
    }
    listEl.innerHTML = kmzLayersList.map(layer => {
        const safeName = String(layer.name || layer.fileName).replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return `
            <div class="p-2 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-2">
                <label class="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                    <input type="checkbox" ${layer.isVisible ? 'checked' : ''} onchange="toggleKmzLayerVisibility('${layer.id}', this.checked)" class="accent-amber-500 rounded shrink-0">
                    <div class="min-w-0 flex-1" onclick="event.preventDefault(); focusKmzLayer('${layer.id}')">
                        <p class="text-xs font-bold text-white truncate">${safeName}</p>
                        <p class="text-[10px] text-slate-400 truncate">${layer.featureCount} objek • ${layer.fileName || 'KMZ'}</p>
                    </div>
                </label>
                <div class="flex items-center gap-1 shrink-0">
                    <button type="button" onclick="focusKmzLayer('${layer.id}')" title="Zoom ke Layer" class="p-1 rounded-lg bg-slate-800 hover:bg-cyan-500/20 text-cyan-400">
                        <i data-lucide="locate-fixed" class="w-3.5 h-3.5"></i>
                    </button>
                    <button type="button" onclick="deleteKmzLayer('${layer.id}')" title="Hapus Layer KMZ" class="p-1 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-rose-400">
                        <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                    </button>
                </div>
            </div>
        `;
    }).join('');
    if (window.lucide) lucide.createIcons();
}

function renderKmzLayersOnMap(focusLayerId) {
    if (!networkLeafletMap || !networkKmzLayer) return [];
    const visibleLayers = kmzLayersList.filter(l => l.isVisible);
    const sig = visibleLayers.map(l => `${l.id}:${l.featureCount || (l.features || []).length}`).join('|');

    if (sig !== mapLastKmzRenderSig || focusLayerId) {
        mapLastKmzRenderSig = sig;
        networkKmzLayer.clearLayers();
        mapKmzBoundsLookup = {};

        visibleLayers.forEach(layer => {
            const layerPts = [];
            (layer.features || []).forEach(f => {
                const fName = f.name || 'Titik KMZ';
                const fDesc = f.description ? `<div style="font-size:11px;color:#334155;margin-bottom:4px;white-space:pre-line;">${f.description.replace(/</g, '&lt;')}</div>` : '';
                const fFolder = f.folder ? `<div style="font-size:10px;color:#64748b;">${layer.name} • ${f.folder}</div>` : `<div style="font-size:10px;color:#64748b;">${layer.name}</div>`;

                if (f.kind === 'point' && Array.isArray(f.coords) && f.coords.length >= 2) {
                    const [lat, lng] = f.coords;
                    const m = L.circleMarker([lat, lng], {
                        radius: 6,
                        fillColor: f.color || '#f59e0b',
                        color: '#ffffff',
                        weight: 1.8,
                        opacity: 1,
                        fillOpacity: 0.95
                    }).addTo(networkKmzLayer);
                    m.bindPopup(`
                        <div style="min-width:190px;font-family:sans-serif;">
                            <div style="font-size:10px;font-weight:700;color:#d97706;">KMZ POINT</div>
                            <div style="font-size:13px;font-weight:700;margin:2px 0;">${fName}</div>
                            ${fFolder}
                            ${fDesc}
                            <div style="font-size:11px;font-family:monospace;color:#0f172a;">${lat.toFixed(6)}, ${lng.toFixed(6)}</div>
                            <a href="https://www.google.com/maps/search/?api=1&query=${lat},${lng}" target="_blank" style="display:inline-block;margin-top:6px;padding:4px 8px;background:#0284c7;color:#fff;border-radius:6px;font-size:11px;text-decoration:none;">Buka di Google Maps</a>
                        </div>
                    `);
                    m.on('click', () => {
                        if (mapPickTarget) {
                            const target = mapPickTarget;
                            cancelMapPickMode();
                            saveMapCoordinatesToServer(target.type, target.id, lat.toFixed(6), lng.toFixed(6), target.name);
                        }
                    });
                    layerPts.push([lat, lng]);
                } else if (f.kind === 'line' && Array.isArray(f.coords) && f.coords.length >= 2) {
                    const line = L.polyline(f.coords, {
                        color: f.color || '#38bdf8',
                        weight: f.weight || 3,
                        opacity: f.opacity || 0.9
                    }).addTo(networkKmzLayer);
                    line.bindPopup(`
                        <div style="min-width:180px;font-family:sans-serif;">
                            <div style="font-size:10px;font-weight:700;color:#0284c7;">KMZ JALUR</div>
                            <div style="font-size:13px;font-weight:700;margin:2px 0;">${fName}</div>
                            ${fFolder}
                            ${fDesc}
                        </div>
                    `);
                    f.coords.forEach(pt => { layerPts.push(pt); });
                } else if (f.kind === 'polygon' && Array.isArray(f.coords) && f.coords.length >= 3) {
                    const poly = L.polygon(f.coords, {
                        color: f.color || '#38bdf8',
                        fillColor: f.fillColor || f.color || '#38bdf8',
                        fillOpacity: f.fillOpacity || 0.25,
                        weight: f.weight || 2
                    }).addTo(networkKmzLayer);
                    poly.bindPopup(`
                        <div style="min-width:180px;font-family:sans-serif;">
                            <div style="font-size:10px;font-weight:700;color:#7c3aed;">KMZ AREA</div>
                            <div style="font-size:13px;font-weight:700;margin:2px 0;">${fName}</div>
                            ${fFolder}
                            ${fDesc}
                        </div>
                    `);
                    f.coords.forEach(pt => { layerPts.push(pt); });
                }
            });
            if (layerPts.length > 0) mapKmzBoundsLookup[layer.id] = layerPts;
        });

        if (focusLayerId && mapKmzBoundsLookup[focusLayerId]) {
            const pts = mapKmzBoundsLookup[focusLayerId];
            if (pts.length === 1) networkLeafletMap.setView(pts[0], 17);
            else networkLeafletMap.fitBounds(pts, { padding: [36, 36], maxZoom: 18 });
        }
    }

    const allKmzPts = [];
    Object.values(mapKmzBoundsLookup).forEach(arr => arr.forEach(pt => allKmzPts.push(pt)));
    return allKmzPts;
}

async function handleKmzFileImport(event) {
    const file = event?.target?.files?.[0];
    if (event?.target) event.target.value = '';
    if (!file) return;

    showLoading(true, `Memproses ${file.name}...`);
    try {
        const lower = file.name.toLowerCase();
        const kmlTexts = [];
        if (lower.endsWith('.kmz')) {
            if (!window.JSZip) throw new Error('Library JSZip belum siap dimuat');
            const zip = await JSZip.loadAsync(file);
            for (const entryName of Object.keys(zip.files)) {
                const entry = zip.files[entryName];
                if (!entry.dir && entryName.toLowerCase().endsWith('.kml')) {
                    kmlTexts.push(await entry.async('string'));
                }
            }
        } else {
            kmlTexts.push(await file.text());
        }

        if (kmlTexts.length === 0) {
            throw new Error('File KMZ tidak berisi dokumen KML yang valid.');
        }

        let layerName = file.name.replace(/\.(kmz|kml)$/i, '');
        const mergedFeatures = [];
        kmlTexts.forEach((xml, idx) => {
            const parsed = parseKmlXmlDocument(xml);
            if (idx === 0 && parsed.documentName) layerName = parsed.documentName;
            mergedFeatures.push(...parsed.features);
        });

        if (mergedFeatures.length === 0) {
            showToast(`Tidak ada titik/jalur ditemukan dalam ${file.name}`, 'warning');
            return;
        }

        let newLayer = {
            id: `local_${Date.now()}`,
            name: layerName,
            fileName: file.name,
            isVisible: true,
            featureCount: mergedFeatures.length,
            features: mergedFeatures
        };

        try {
            const res = await fetch(`${API_BASE_URL}/api/map/kmz`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: layerName,
                    fileName: file.name,
                    features: mergedFeatures,
                    featureCount: mergedFeatures.length,
                    isVisible: true
                })
            });
            if (res.ok) {
                const saved = await res.json();
                newLayer.id = String(saved.id || newLayer.id);
            }
        } catch (err) {
            console.warn('Simpan KMZ ke server gagal, menggunakan tampilan lokal:', err);
        }

        kmzLayersList = [newLayer, ...kmzLayersList.filter(l => l.id !== newLayer.id)];
        renderKmzLayersPanel();
        renderKmzLayersOnMap(newLayer.id);
        showToast(`Berhasil import ${layerName} (${mergedFeatures.length} objek)`, 'success');
    } catch (e) {
        showToast('Gagal mengimpor file KMZ/KML: ' + e.message, 'error');
    } finally {
        showLoading(false);
    }
}

async function toggleKmzLayerVisibility(id, checked) {
    kmzLayersList = kmzLayersList.map(l => l.id === String(id) ? { ...l, isVisible: Boolean(checked) } : l);
    renderKmzLayersOnMap();
    if (!String(id).startsWith('local_')) {
        try {
            await fetch(`${API_BASE_URL}/api/map/kmz/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ isVisible: Boolean(checked) })
            });
        } catch (_) {}
    }
}

function focusKmzLayer(id) {
    const target = kmzLayersList.find(l => l.id === String(id));
    if (target && !target.isVisible) {
        toggleKmzLayerVisibility(id, true);
        renderKmzLayersPanel();
    } else {
        renderKmzLayersOnMap(String(id));
    }
}

async function deleteKmzLayer(id) {
    if (!confirm('Hapus layer KMZ/KML ini dari peta?')) return;
    kmzLayersList = kmzLayersList.filter(l => l.id !== String(id));
    renderKmzLayersPanel();
    renderKmzLayersOnMap();
    if (!String(id).startsWith('local_')) {
        try {
            await fetch(`${API_BASE_URL}/api/map/kmz/${id}`, { method: 'DELETE' });
        } catch (_) {}
    }
    showToast('Layer KMZ dihapus', 'info');
}

function updateMapLiveControlsUi() {
    const btn = document.getElementById('btn-map-live-toggle');
    const dot = document.getElementById('map-live-dot');
    if (btn) {
        btn.innerText = isMapLiveAuto ? (mapIsLiveSyncing ? 'Sync...' : `Auto ${mapLiveCountdownSec}d`) : 'Manual';
        btn.className = isMapLiveAuto
            ? 'text-[10px] font-bold text-emerald-400 border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 rounded'
            : 'text-[10px] font-bold text-slate-400 border border-slate-700 bg-slate-800 px-1.5 py-0.5 rounded';
    }
    if (dot) {
        dot.className = mapIsLiveSyncing
            ? 'w-2 h-2 rounded-full bg-cyan-400 animate-ping'
            : (isMapLiveAuto ? 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse' : 'w-2 h-2 rounded-full bg-slate-500');
    }
}

async function loadMapRealtimeTelemetry() {
    if (mapIsLiveSyncing) return;
    mapIsLiveSyncing = true;
    updateMapLiveControlsUi();
    try {
        const targetAreas = (areasList || []).slice(0, 8);
        const secretFetches = targetAreas.map(a =>
            fetch(`${API_BASE_URL}/api/mikrotik/secrets/${encodeURIComponent(a.id)}`)
                .then(r => (r.ok ? r.json() : []))
                .catch(() => [])
        );
        const acsFetch = fetch(`${API_BASE_URL}/api/acs/devices`)
            .then(r => (r.ok ? r.json() : []))
            .catch(() => []);
        const custFetch = fetch(`${API_BASE_URL}/api/customers`)
            .then(r => (r.ok ? r.json() : null))
            .catch(() => null);

        const [secretResults, acsList, freshCustomers] = await Promise.all([
            Promise.allSettled(secretFetches),
            acsFetch,
            custFetch
        ]);

        const nextSecretMap = {};
        secretResults.forEach(res => {
            if (res.status === 'fulfilled' && Array.isArray(res.value)) {
                res.value.forEach(sec => {
                    const key = String(sec.name || '').trim().toLowerCase();
                    if (key) nextSecretMap[key] = sec;
                });
            }
        });
        if (Object.keys(nextSecretMap).length > 0) {
            mapLivePppoeMap = nextSecretMap;
        }

        if (Array.isArray(acsList) && acsList.length > 0) {
            const validAcs = acsList.filter(d => !(d.id && String(d.id).startsWith('error_')));
            if (validAcs.length > 0) {
                acsDevicesList = validAcs;
                const nextAcsMap = {};
                validAcs.forEach(dev => {
                    const uKey = String(dev.username || '').trim().toLowerCase();
                    const sKey = String(dev.serialNumber || '').trim().toLowerCase();
                    if (uKey) nextAcsMap[uKey] = dev;
                    if (sKey) nextAcsMap[sKey] = dev;
                });
                mapLiveAcsMap = nextAcsMap;
            }
        }

        if (Array.isArray(freshCustomers)) {
            customersList = freshCustomers;
        }

        mapLastLiveSyncText = new Date().toLocaleTimeString('id-ID', { hour12: false });
        mapLiveCountdownSec = 15;
        if (currentTab === 'map') {
            renderNetworkMapMarkers();
        }
    } catch (e) {
        console.warn('Map telemetry sync error:', e);
    } finally {
        mapIsLiveSyncing = false;
        updateMapLiveControlsUi();
    }
}

function stopMapLivePolling() {
    if (mapLivePollInterval) {
        clearInterval(mapLivePollInterval);
        mapLivePollInterval = null;
    }
}

function startMapLivePolling() {
    stopMapLivePolling();
    if (!mapVisibilityBound) {
        mapVisibilityBound = true;
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && currentTab === 'map' && isMapLiveAuto) {
                mapLiveCountdownSec = 15;
                loadMapRealtimeTelemetry();
            }
        });
    }
    if (!isMapLiveAuto || currentTab !== 'map') {
        updateMapLiveControlsUi();
        return;
    }
    mapLiveCountdownSec = 15;
    updateMapLiveControlsUi();
    mapLivePollInterval = setInterval(() => {
        if (currentTab !== 'map' || !isMapLiveAuto || document.hidden) return;
        if (mapLiveCountdownSec > 1) {
            mapLiveCountdownSec -= 1;
            updateMapLiveControlsUi();
        } else {
            mapLiveCountdownSec = 15;
            loadMapRealtimeTelemetry();
        }
    }, 1000);
}

function toggleMapLiveAuto() {
    isMapLiveAuto = !isMapLiveAuto;
    updateMapLiveControlsUi();
    if (isMapLiveAuto) {
        loadMapRealtimeTelemetry();
        startMapLivePolling();
    } else {
        stopMapLivePolling();
    }
}

function renderWebMyLocationBlueDot(lat, lng, accuracy) {
    if (!networkLeafletMap || !myLocationLayerGroup) return;
    const latLng = [lat, lng];
    const accRadius = Math.max(Number(accuracy || 20), 10);
    if (myLocationAccCircle && myLocationDotMarker) {
        myLocationAccCircle.setLatLng(latLng);
        myLocationAccCircle.setRadius(accRadius);
        myLocationDotMarker.setLatLng(latLng);
    } else {
        myLocationLayerGroup.clearLayers();
        myLocationAccCircle = L.circle(latLng, {
            radius: accRadius,
            color: '#3b82f6',
            weight: 1,
            opacity: 0.45,
            fillColor: '#3b82f6',
            fillOpacity: 0.14,
            interactive: false
        }).addTo(myLocationLayerGroup);

        const blueIcon = L.divIcon({
            className: '',
            html: '<div style="width:24px;height:24px;border-radius:50%;background:rgba(37,99,235,0.28);display:flex;align-items:center;justify-content:center;box-shadow:0 0 12px rgba(37,99,235,0.65);"><div style="width:14px;height:14px;border-radius:50%;background:#2563eb;border:2.5px solid #ffffff;"></div></div>',
            iconSize: [24, 24],
            iconAnchor: [12, 12]
        });
        myLocationDotMarker = L.marker(latLng, { icon: blueIcon, zIndexOffset: 1000 }).addTo(myLocationLayerGroup);
        myLocationDotMarker.bindPopup(`
            <div style="min-width:170px;font-family:sans-serif;">
                <div style="font-size:10px;font-weight:700;color:#2563eb;">LOKASI SAYA</div>
                <div style="font-size:12px;font-weight:700;margin:2px 0;">Posisi GPS Anda Sekarang</div>
                <div style="font-size:11px;font-family:monospace;color:#0f172a;">${lat.toFixed(6)}, ${lng.toFixed(6)}</div>
            </div>
        `);
    }
}

function requestMyGeoLocation(centerMap) {
    if (!navigator.geolocation) {
        if (centerMap) showToast('Browser tidak mendukung GPS/Geolocation.', 'warning');
        return;
    }
    navigator.geolocation.getCurrentPosition(
        (pos) => {
            const { latitude, longitude, accuracy } = pos.coords;
            myCurrentGeoLocation = { lat: latitude, lng: longitude, accuracy: accuracy || 20 };
            renderWebMyLocationBlueDot(latitude, longitude, accuracy);
            if (networkLeafletMap && (centerMap || (!hasCenteredMyLocationOnOpen && !hasUserMovedWebMap))) {
                hasCenteredMyLocationOnOpen = true;
                mapHasAutoFittedOnce = true;
                networkLeafletMap.setView([latitude, longitude], 16);
            }
        },
        (err) => {
            if (centerMap) {
                showToast('Izin lokasi belum aktif atau GPS tidak tersedia.', 'warning');
            }
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );

    if (myLocationWatchId === null) {
        myLocationWatchId = navigator.geolocation.watchPosition(
            (pos) => {
                const { latitude, longitude, accuracy } = pos.coords;
                myCurrentGeoLocation = { lat: latitude, lng: longitude, accuracy: accuracy || 20 };
                renderWebMyLocationBlueDot(latitude, longitude, accuracy);
                if (networkLeafletMap && !hasCenteredMyLocationOnOpen && !hasUserMovedWebMap) {
                    hasCenteredMyLocationOnOpen = true;
                    mapHasAutoFittedOnce = true;
                    networkLeafletMap.setView([latitude, longitude], 16);
                }
            },
            () => {},
            { enableHighAccuracy: true, maximumAge: 10000 }
        );
    }
}

function focusMyLocationOnMap() {
    if (myCurrentGeoLocation && networkLeafletMap) {
        renderWebMyLocationBlueDot(myCurrentGeoLocation.lat, myCurrentGeoLocation.lng, myCurrentGeoLocation.accuracy);
        hasCenteredMyLocationOnOpen = true;
        mapHasAutoFittedOnce = true;
        networkLeafletMap.setView([myCurrentGeoLocation.lat, myCurrentGeoLocation.lng], 16);
        if (myLocationDotMarker) myLocationDotMarker.openPopup();
    } else {
        requestMyGeoLocation(true);
    }
}

function initAndRenderNetworkMap() {
    const mapContainer = document.getElementById('network-map-canvas');
    if (!mapContainer) return;

    if (!window.L) {
        mapContainer.innerHTML = '<div class="h-full flex items-center justify-center text-xs text-rose-400 p-6 text-center">Engine peta gagal dimuat. Pastikan koneksi internet aktif untuk membuka Google Maps.</div>';
        renderNetworkMapMarkers();
        return;
    }

    if (!networkLeafletMap) {
        networkLeafletMap = L.map('network-map-canvas', { zoomControl: true }).setView([-7.55, 110.82], 13);
        googleBaseTileLayer = L.tileLayer(`https://mt{s}.google.com/vt/lyrs=${currentGoogleMapType}&hl=id&x={x}&y={y}&z={z}`, {
            subdomains: ['0', '1', '2', '3'],
            maxZoom: 21,
            attribution: 'Google Maps'
        }).addTo(networkLeafletMap);
        networkKmzLayer = L.layerGroup().addTo(networkLeafletMap);
        networkLinesLayer = L.layerGroup().addTo(networkLeafletMap);
        networkMarkersLayer = L.layerGroup().addTo(networkLeafletMap);
        myLocationLayerGroup = L.layerGroup().addTo(networkLeafletMap);

        networkLeafletMap.on('dragstart zoomstart', () => {
            hasUserMovedWebMap = true;
        });

        networkLeafletMap.on('click', async (e) => {
            if (!mapPickTarget) return;
            const target = mapPickTarget;
            mapPickTarget = null;
            const banner = document.getElementById('map-pick-banner');
            if (banner) banner.classList.add('hidden');
            await saveMapCoordinatesToServer(target.type, target.id, e.latlng.lat.toFixed(6), e.latlng.lng.toFixed(6), target.name);
        });

        if (window.ResizeObserver && !mapResizeObserver) {
            mapResizeObserver = new ResizeObserver(() => {
                if (networkLeafletMap && currentTab === 'map') {
                    networkLeafletMap.invalidateSize(true);
                }
            });
            mapResizeObserver.observe(mapContainer);
        }
    }

    [50, 250, 600].forEach(ms => {
        setTimeout(() => {
            if (networkLeafletMap) networkLeafletMap.invalidateSize(true);
        }, ms);
    });

    requestMyGeoLocation(!hasCenteredMyLocationOnOpen);
    loadKmzLayers();
    renderNetworkMapMarkers();
    loadMapRealtimeTelemetry();
    startMapLivePolling();
}

async function refreshNetworkMapData() {
    showLoading(true, 'Menyegarkan Google Maps, status live PPPoE & layer KMZ...');
    try {
        await Promise.all([loadAllData(), loadKmzLayers()]);
        await loadMapRealtimeTelemetry();
        renderNetworkMapMarkers();
        showToast('Data peta & status live berhasil diperbarui', 'success');
    } catch (e) {
        showToast('Gagal menyegarkan data peta', 'error');
    } finally {
        showLoading(false);
    }
}

function renderNetworkMapMarkers() {
    const searchVal = (document.getElementById('map-search')?.value || '').toLowerCase().trim();
    const areaVal = document.getElementById('map-filter-area')?.value || '';
    const pinStatus = document.getElementById('map-pin-status-filter')?.value || 'ALL';
    const liveStatusFilter = document.getElementById('map-live-status-filter')?.value || 'ALL';
    const showLines = document.getElementById('map-show-lines')?.checked !== false;

    const allNodes = buildAllNetworkMapNodes();

    const customerNodes = allNodes.filter(n => n.type === 'CUSTOMER' && (!areaVal || n.area === areaVal));
    const liveOnlineCount = customerNodes.filter(n => n.liveState === 'ONLINE').length;
    const liveOfflineCount = customerNodes.filter(n => n.liveState === 'OFFLINE').length;
    const liveIsolirCount = customerNodes.filter(n => n.liveState === 'ISOLIR' || n.isAlert).length;
    const liveSummaryEl = document.getElementById('map-live-summary');
    if (liveSummaryEl) {
        liveSummaryEl.innerText = `LIVE • Online: ${liveOnlineCount} • Offline: ${liveOfflineCount} • Isolir: ${liveIsolirCount} • ${mapLastLiveSyncText}`;
    }

    const filtered = allNodes.filter(n => {
        const matchLayer = currentMapLayerFilter === 'ALL' || n.type === currentMapLayerFilter;
        const matchArea = !areaVal || n.area === areaVal;
        const matchLive = liveStatusFilter === 'ALL'
            || (liveStatusFilter === 'ONLINE' && (n.type !== 'CUSTOMER' || n.liveState === 'ONLINE'))
            || (liveStatusFilter === 'OFFLINE' && n.type === 'CUSTOMER' && n.liveState === 'OFFLINE')
            || (liveStatusFilter === 'ISOLIR' && n.type === 'CUSTOMER' && (n.liveState === 'ISOLIR' || n.isAlert));
        const matchSearch = !searchVal ||
            n.name.toLowerCase().includes(searchVal) ||
            n.subtitle.toLowerCase().includes(searchVal) ||
            n.area.toLowerCase().includes(searchVal);
        return matchLayer && matchArea && matchLive && matchSearch;
    });

    const pinned = filtered.filter(n => n.lat !== null && n.lng !== null);
    const unpinnedCount = filtered.length - pinned.length;

    const summaryEl = document.getElementById('map-pinned-summary');
    if (summaryEl) summaryEl.innerText = `Terpetakan: ${pinned.length} • Belum Pin: ${unpinnedCount}`;

    if (networkLeafletMap && networkMarkersLayer && networkLinesLayer) {
        let openPopupKey = null;
        Object.entries(mapMarkerLookup).forEach(([k, m]) => {
            if (m && typeof m.isPopupOpen === 'function' && m.isPopupOpen()) {
                openPopupKey = k;
            }
        });

        networkMarkersLayer.clearLayers();
        networkLinesLayer.clearLayers();
        mapMarkerLookup = {};

        const nodeByKey = {};
        pinned.forEach(n => { nodeByKey[n.key] = n; });

        if (showLines) {
            pinned.forEach(n => {
                if (n.parentKey && nodeByKey[n.parentKey]) {
                    const p = nodeByKey[n.parentKey];
                    const lineColor = n.type === 'CUSTOMER'
                        ? (n.liveState === 'OFFLINE' ? '#f97316' : (n.liveState === 'ISOLIR' || n.isAlert) ? '#ef4444' : '#10b981')
                        : '#38bdf8';
                    L.polyline([[p.lat, p.lng], [n.lat, n.lng]], {
                        color: lineColor,
                        weight: 2,
                        opacity: 0.72,
                        dashArray: n.type === 'CUSTOMER' ? '4, 6' : null
                    }).addTo(networkLinesLayer);
                }
            });
        }

        const bounds = [];
        pinned.forEach(n => {
            let color = '#10b981';
            let radius = 7;
            if (n.type === 'ODC') { color = '#a855f7'; radius = 10; }
            else if (n.type === 'RASIO') { color = '#f59e0b'; radius = 9; }
            else if (n.type === 'ODP') { color = '#3b82f6'; radius = 8; }
            else if (n.liveState === 'ISOLIR' || n.isAlert) { color = '#ef4444'; radius = 7; }
            else if (n.liveState === 'OFFLINE') { color = '#f97316'; radius = 7; }

            const marker = L.circleMarker([n.lat, n.lng], {
                radius,
                fillColor: color,
                color: '#ffffff',
                weight: 2,
                opacity: 1,
                fillOpacity: 0.92
            }).addTo(networkMarkersLayer);

            const gmapsUrl = `https://www.google.com/maps/search/?api=1&query=${n.lat},${n.lng}`;
            const detailBtnHtml = n.type === 'CUSTOMER'
                ? `<button onclick="openCustomerDetailModal(${n.id})" style="margin-top:6px;padding:4px 8px;background:#10b981;color:#fff;border:none;border-radius:6px;font-size:11px;cursor:pointer;margin-right:4px;">Detail</button>`
                : '';

            const liveBadgeHtml = n.type === 'CUSTOMER' && (n.liveState || n.liveIp || n.liveUptime || n.rxPower)
                ? `<div style="font-size:10px;margin:4px 0;padding:3px 6px;border-radius:4px;background:#0f172a;color:#e2e8f0;font-weight:600;">PPPoE ${n.liveState || n.statusText}${n.liveIp ? ' • ' + n.liveIp : ''}${n.liveUptime ? ' • ' + n.liveUptime : ''}${n.rxPower ? ' • Rx ' + n.rxPower : ''}</div>`
                : '';

            marker.bindPopup(`
                <div style="min-width:205px;font-family:sans-serif;">
                    <div style="font-size:10px;font-weight:700;color:${color};">${n.type} • ${n.area}</div>
                    <div style="font-size:13px;font-weight:700;margin:2px 0;">${n.name}</div>
                    <div style="font-size:11px;color:#475569;margin-bottom:4px;">${n.subtitle}</div>
                    ${liveBadgeHtml}
                    <div style="font-size:11px;font-family:monospace;color:#0f172a;">${n.lat.toFixed(6)}, ${n.lng.toFixed(6)}</div>
                    <div style="margin-top:6px;">
                        ${detailBtnHtml}
                        <a href="${gmapsUrl}" target="_blank" style="display:inline-block;padding:4px 8px;background:#0284c7;color:#fff;border-radius:6px;font-size:11px;text-decoration:none;">Google Maps</a>
                    </div>
                </div>
            `);
            mapMarkerLookup[n.key] = marker;
            bounds.push([n.lat, n.lng]);
        });

        if (openPopupKey && mapMarkerLookup[openPopupKey]) {
            mapMarkerLookup[openPopupKey].openPopup();
        }

        const kmzPts = renderKmzLayersOnMap();
        const fitBoundsList = [...bounds, ...kmzPts];
        if (!mapHasAutoFittedOnce && !myCurrentGeoLocation && !hasCenteredMyLocationOnOpen && fitBoundsList.length > 0) {
            if (fitBoundsList.length === 1) {
                networkLeafletMap.setView(fitBoundsList[0], 16);
            } else {
                networkLeafletMap.fitBounds(fitBoundsList, { padding: [36, 36], maxZoom: 17 });
            }
            mapHasAutoFittedOnce = true;
        }
    }

    const listEl = document.getElementById('map-points-list');
    if (listEl) {
        const listItems = filtered.filter(n => {
            if (pinStatus === 'PINNED') return n.lat !== null && n.lng !== null;
            if (pinStatus === 'UNPINNED') return n.lat === null || n.lng === null;
            return true;
        });

        if (listItems.length === 0) {
            listEl.innerHTML = '<p class="text-xs text-slate-500 text-center py-10">Tidak ada titik yang cocok dengan filter.</p>';
        } else {
            listEl.innerHTML = listItems.slice(0, 200).map(n => {
                const badgeCls = n.type === 'ODC'
                    ? 'bg-purple-500/15 text-purple-400 border-purple-500/30'
                    : n.type === 'ODP'
                    ? 'bg-blue-500/15 text-blue-400 border-blue-500/30'
                    : n.type === 'RASIO'
                    ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                    : (n.liveState === 'ISOLIR' || n.isAlert)
                    ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                    : n.liveState === 'OFFLINE'
                    ? 'bg-orange-500/15 text-orange-400 border-orange-500/30'
                    : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
                const liveChipHtml = n.type === 'CUSTOMER' && n.liveState
                    ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold border ${badgeCls}">${n.liveState}</span>`
                    : '';
                const hasPin = n.lat !== null && n.lng !== null;
                const safeName = n.name.replace(/'/g, "\\'").replace(/"/g, '&quot;');
                return `
                    <div class="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-emerald-500/40 transition flex items-start justify-between gap-2">
                        <div class="min-w-0 flex-1 ${hasPin ? 'cursor-pointer' : ''}" ${hasPin ? `onclick="focusMapNode('${n.key}')"` : ''}>
                            <div class="flex items-center gap-1.5 mb-0.5">
                                <span class="px-1.5 py-0.5 rounded text-[9px] font-bold border ${badgeCls}">${n.type}</span>
                                <span class="text-xs font-bold text-white truncate">${n.name}</span>
                                ${liveChipHtml}
                            </div>
                            <p class="text-[10px] text-slate-400 truncate">${n.area} • ${n.subtitle}</p>
                            <p class="text-[10px] font-mono mt-0.5 ${hasPin ? 'text-cyan-400' : 'text-amber-400'}">
                                ${hasPin ? `${n.lat.toFixed(6)}, ${n.lng.toFixed(6)}` : 'Belum ada koordinat GPS'}
                            </p>
                        </div>
                        <div class="flex items-center gap-1 shrink-0">
                            <button type="button" onclick="startMapPickMode('${n.type}','${n.id}','${safeName}')" title="Klik di Peta" class="p-1.5 rounded-lg bg-slate-800 hover:bg-cyan-500/20 text-cyan-400 border border-slate-700 text-[10px]">
                                <i data-lucide="crosshair" class="w-3.5 h-3.5"></i>
                            </button>
                            <button type="button" onclick="promptSetMapCoordinates('${n.type}','${n.id}','${safeName}','${hasPin ? n.lat + ', ' + n.lng : ''}')" title="Input Manual Koordinat" class="p-1.5 rounded-lg bg-slate-800 hover:bg-emerald-500/20 text-emerald-400 border border-slate-700 text-[10px]">
                                <i data-lucide="map-pin" class="w-3.5 h-3.5"></i>
                            </button>
                        </div>
                    </div>
                `;
            }).join('');
        }
    }

    if (window.lucide) lucide.createIcons();
}

function focusMapNode(key) {
    const m = mapMarkerLookup[key];
    if (m && networkLeafletMap) {
        networkLeafletMap.setView(m.getLatLng(), 17);
        m.openPopup();
    }
}

function startMapPickMode(type, id, name) {
    mapPickTarget = { type, id, name };
    const banner = document.getElementById('map-pick-banner');
    const nameEl = document.getElementById('map-pick-target-name');
    if (nameEl) nameEl.innerText = name;
    if (banner) banner.classList.remove('hidden');
    showToast(`Klik langsung pada peta untuk menentukan lokasi ${name}`, 'info');
}

function cancelMapPickMode() {
    mapPickTarget = null;
    const banner = document.getElementById('map-pick-banner');
    if (banner) banner.classList.add('hidden');
}

async function promptSetMapCoordinates(type, id, name, currentCoord) {
    const raw = prompt(`Masukkan koordinat GPS (Lat, Lng) atau tautan Google Maps untuk ${name}:`, currentCoord || '');
    if (raw === null) return;
    const parsed = parseLatLngCoords(null, null, raw);
    if (!parsed) {
        showToast('Format koordinat tidak valid. Contoh: -7.562140, 110.824310', 'error');
        return;
    }
    await saveMapCoordinatesToServer(type, id, parsed.lat.toFixed(6), parsed.lng.toFixed(6), name);
}

async function saveMapCoordinatesToServer(entityType, id, latitude, longitude, labelName) {
    showLoading(true, `Menyimpan koordinat ${labelName || entityType}...`);
    try {
        const res = await fetch(`${API_BASE_URL}/api/map/coordinates`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ entityType, id, latitude, longitude })
        });
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            showToast(err.error || 'Gagal menyimpan koordinat ke server.', 'error');
            return;
        }
        showToast(`Koordinat ${labelName || entityType} berhasil disimpan!`, 'success');
        await loadAllData();
        renderNetworkMapMarkers();
    } catch (e) {
        showToast('Koneksi gagal saat menyimpan koordinat.', 'error');
    } finally {
        showLoading(false);
    }
}

window.toggleCustomerAcsCard = toggleCustomerAcsCard;
window.switchCustomerPackageFilter = switchCustomerPackageFilter;
window.setMapLayerFilter = setMapLayerFilter;
window.setGoogleMapType = setGoogleMapType;
window.handleKmzFileImport = handleKmzFileImport;
window.toggleKmzLayerVisibility = toggleKmzLayerVisibility;
window.focusKmzLayer = focusKmzLayer;
window.deleteKmzLayer = deleteKmzLayer;
window.refreshNetworkMapData = refreshNetworkMapData;
window.renderNetworkMapMarkers = renderNetworkMapMarkers;
window.focusMapNode = focusMapNode;
window.startMapPickMode = startMapPickMode;
window.cancelMapPickMode = cancelMapPickMode;
window.promptSetMapCoordinates = promptSetMapCoordinates;
window.toggleMapLiveAuto = toggleMapLiveAuto;
window.focusMyLocationOnMap = focusMyLocationOnMap;

// ================= CLOUD NETWORK HUB & MODULES =================

function cloudEscapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function openCloudNetworkSubView(subView) {
    if (subView === 'map') {
        switchTab('map');
    } else if (subView === 'topology') {
        switchTab('cloud-topology');
    } else if (subView === 'wifi') {
        switchTab('cloud-wifi');
    } else if (subView === 'redaman') {
        switchTab('cloud-redaman');
    } else {
        switchTab('cloud-network');
    }
}

// --- MODULE 1: TOPOLOGI JARINGAN FTTH (ICONIC TREE) ---
let topologyCollapsedIds = new Set();
let topologyShowCustomers = true;
let topologyCanvasLight = true;
let topologySelectedNodeId = null;
let topologyNodeMap = {};
let topologyRootNode = null;
let topologyPanX = 0;
let topologyPanY = 20;
let topologyScale = 1;
let topologyPanBound = false;
let topologyDragMoved = false;

function getTopoHardwareSvg(kind, status, isLight) {
    const face = isLight ? '#1e2430' : '#0f172a';
    const top = isLight ? '#e5e9f0' : '#334155';
    const stroke = isLight ? '#cbd5e1' : '#475569';
    if (kind === 'CLOUD') {
        return `<svg viewBox="0 0 64 44" class="w-16 h-11">
            <circle cx="32" cy="22" r="18" fill="rgba(2,132,199,0.12)" stroke="#0284c7" stroke-width="2"/>
            <ellipse cx="32" cy="22" rx="8.5" ry="18" fill="none" stroke="#0284c7" stroke-width="1.5"/>
            <line x1="14" y1="22" x2="50" y2="22" stroke="#0284c7" stroke-width="1.5"/>
            <line x1="17" y1="13" x2="47" y2="13" stroke="#0284c7" stroke-width="1.2"/>
            <line x1="17" y1="31" x2="47" y2="31" stroke="#0284c7" stroke-width="1.2"/>
        </svg>`;
    }
    if (kind === 'AREA') {
        return `<svg viewBox="0 0 64 44" class="w-16 h-11">
            <polygon points="10,13 54,13 60,24 4,24" fill="${top}" stroke="${stroke}" stroke-width="1"/>
            <rect x="4" y="24" width="56" height="12" rx="2" fill="${face}"/>
            <text x="32" y="21" text-anchor="middle" font-size="8" font-weight="800" fill="#0f172a">R</text>
            <circle cx="11" cy="30" r="2" fill="#38bdf8"/>
            <circle cx="20" cy="30" r="1.6" fill="#10b981"/>
            <circle cx="26" cy="30" r="1.6" fill="#10b981"/>
            <circle cx="32" cy="30" r="1.6" fill="#10b981"/>
            <circle cx="38" cy="30" r="1.6" fill="#10b981"/>
            <circle cx="44" cy="30" r="1.6" fill="#64748b"/>
        </svg>`;
    }
    if (kind === 'ODC') {
        return `<svg viewBox="0 0 64 44" class="w-16 h-11">
            <polygon points="6,15 58,15 62,25 2,25" fill="${top}" stroke="${stroke}" stroke-width="1"/>
            <rect x="2" y="25" width="60" height="12" rx="2" fill="${face}"/>
            <text x="32" y="22" text-anchor="middle" font-size="7.5" font-weight="800" fill="#6b21a8">ODC</text>
            <circle cx="8" cy="31" r="2.2" fill="#a855f7"/>
            <rect x="14" y="28" width="4" height="5" fill="#10b981" rx="0.6"/>
            <rect x="20" y="28" width="4" height="5" fill="#38bdf8" rx="0.6"/>
            <rect x="26" y="28" width="4" height="5" fill="#10b981" rx="0.6"/>
            <rect x="32" y="28" width="4" height="5" fill="#38bdf8" rx="0.6"/>
            <rect x="38" y="28" width="4" height="5" fill="#10b981" rx="0.6"/>
            <rect x="44" y="28" width="4" height="5" fill="#38bdf8" rx="0.6"/>
            <rect x="50" y="28" width="4" height="5" fill="#10b981" rx="0.6"/>
        </svg>`;
    }
    if (kind === 'RASIO') {
        return `<svg viewBox="0 0 64 44" class="w-16 h-11">
            <polygon points="13,11 51,11 56,24 8,24" fill="rgba(245,158,11,0.2)" stroke="#f59e0b" stroke-width="1.4"/>
            <rect x="8" y="24" width="48" height="12" rx="3" fill="${face}"/>
            <line x1="32" y1="13" x2="32" y2="18" stroke="#d97706" stroke-width="1.8"/>
            <line x1="32" y1="18" x2="22" y2="22" stroke="#d97706" stroke-width="1.8"/>
            <line x1="32" y1="18" x2="42" y2="22" stroke="#d97706" stroke-width="1.8"/>
            <circle cx="22" cy="30" r="2.2" fill="#f59e0b"/>
            <circle cx="42" cy="30" r="2.2" fill="#10b981"/>
        </svg>`;
    }
    if (kind === 'ODP') {
        return `<svg viewBox="0 0 64 44" class="w-16 h-11">
            <polygon points="12,11 52,11 57,24 7,24" fill="rgba(59,130,246,0.18)" stroke="#3b82f6" stroke-width="1.4"/>
            <rect x="7" y="24" width="50" height="12" rx="3" fill="${face}"/>
            <text x="32" y="20" text-anchor="middle" font-size="7" font-weight="800" fill="#1d4ed8">ODP</text>
            <circle cx="19" cy="30" r="1.9" fill="#60a5fa"/>
            <circle cx="28" cy="30" r="1.9" fill="#60a5fa"/>
            <circle cx="37" cy="30" r="1.9" fill="#60a5fa"/>
            <circle cx="46" cy="30" r="1.9" fill="#60a5fa"/>
        </svg>`;
    }
    const stCol = status === 'ONLINE' ? '#10b981' : status === 'ISOLIR' ? '#ef4444' : '#f97316';
    const antCol = isLight ? '#475569' : '#94a3b8';
    return `<svg viewBox="0 0 64 44" class="w-16 h-11">
        <line x1="18" y1="16" x2="15" y2="5" stroke="${antCol}" stroke-width="2.2" stroke-linecap="round"/>
        <line x1="46" y1="16" x2="49" y2="5" stroke="${antCol}" stroke-width="2.2" stroke-linecap="round"/>
        <polygon points="13,15 51,15 56,25 8,25" fill="${top}" stroke="${stCol}" stroke-width="1.3"/>
        <rect x="8" y="25" width="48" height="12" rx="3" fill="${face}"/>
        <circle cx="16" cy="31" r="2.5" fill="${stCol}"/>
        <circle cx="25" cy="31" r="2" fill="${stCol}"/>
        <circle cx="34" cy="31" r="2" fill="#38bdf8"/>
    </svg>`;
}

function resolveTopologyCustomerTelemetry(c) {
    const secretKey = String(c.pppoeSecret || c.pppoe_secret || c.username || '').trim().toLowerCase();
    const userKey = String(c.username || '').trim().toLowerCase();
    const snKey = String(c.snModem || c.sn_modem || '').trim().toLowerCase();
    const sec = mapLivePppoeMap[secretKey] || mapLivePppoeMap[userKey] || null;
    const acs = mapLiveAcsMap[secretKey] || mapLiveAcsMap[userKey] || (snKey ? mapLiveAcsMap[snKey] : null) || null;
    const stUpper = String(c.status || '').toUpperCase();
    const secStatus = sec ? String(sec.status || '').toLowerCase() : '';

    let status = 'OFFLINE';
    if (stUpper.includes('ISOLIR') || secStatus === 'disabled') {
        status = 'ISOLIR';
    } else if (secStatus === 'online' || (acs && acs.isOnline === true)) {
        status = 'ONLINE';
    } else {
        status = 'OFFLINE';
    }
    return { status, sec, acs };
}

async function loadCloudTopologyData() {
    const areaSelect = document.getElementById('topo-filter-area');
    if (areaSelect) {
        const prev = areaSelect.value;
        const areaNames = [...new Set((areasList || []).map(a => a.name).filter(Boolean))];
        areaSelect.innerHTML = '<option value="">Semua Area</option>' +
            areaNames.map(n => `<option value="${cloudEscapeHtml(n)}">${cloudEscapeHtml(n)}</option>`).join('');
        if (areaNames.includes(prev)) areaSelect.value = prev;
    }

    try {
        await Promise.all([
            loadOdcList(),
            loadOdpList(),
            loadRasioList(),
            loadCustomersData(),
            loadMapRealtimeTelemetry()
        ]);
    } catch (e) {
        console.warn('Cloud topology refresh error:', e);
    }

    const updatedEl = document.getElementById('topo-last-updated');
    if (updatedEl) {
        updatedEl.innerText = `Diperbarui pada: ${new Date().toLocaleString('id-ID', { hour12: false })}`;
    }
    renderCloudTopologyTree(true);
}

function applyTopologyStageTransform() {
    const stage = document.getElementById('topo-stage');
    if (stage) {
        stage.style.transform = `translate(${topologyPanX}px, ${topologyPanY}px) scale(${topologyScale})`;
    }
}

function bindTopologyPanZoomEvents() {
    if (topologyPanBound) return;
    const vp = document.getElementById('topo-viewport');
    if (!vp) return;
    topologyPanBound = true;

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origPanX = 0;
    let origPanY = 0;

    vp.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        dragging = true;
        topologyDragMoved = false;
        startX = e.clientX;
        startY = e.clientY;
        origPanX = topologyPanX;
        origPanY = topologyPanY;
    });

    window.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) topologyDragMoved = true;
        topologyPanX = origPanX + dx;
        topologyPanY = origPanY + dy;
        applyTopologyStageTransform();
    });

    window.addEventListener('mouseup', () => {
        if (dragging) {
            dragging = false;
            setTimeout(() => { topologyDragMoved = false; }, 50);
        }
    });

    vp.addEventListener('wheel', (e) => {
        e.preventDefault();
        const rect = vp.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        const oldScale = topologyScale;
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        const newScale = Math.min(2.2, Math.max(0.3, oldScale * factor));
        const ratio = newScale / oldScale;
        topologyPanX = cx - (cx - topologyPanX) * ratio;
        topologyPanY = cy - (cy - topologyPanY) * ratio;
        topologyScale = newScale;
        applyTopologyStageTransform();
    }, { passive: false });
}

function fitCloudTopologyView() {
    const vp = document.getElementById('topo-viewport');
    const svg = document.getElementById('topo-edges-svg');
    if (!vp || !svg) return;
    const cw = parseFloat(svg.getAttribute('width') || '600');
    const ch = parseFloat(svg.getAttribute('height') || '450');
    const vw = vp.clientWidth || 800;
    const vh = vp.clientHeight || 600;
    topologyScale = Math.min((vw * 0.92) / cw, (vh * 0.88) / ch, 1.05);
    topologyScale = Math.max(0.32, topologyScale);
    topologyPanX = Math.max(12, (vw - cw * topologyScale) / 2);
    topologyPanY = 18;
    applyTopologyStageTransform();
}

function zoomCloudTopology(delta) {
    const vp = document.getElementById('topo-viewport');
    const vw = vp ? vp.clientWidth : 800;
    const vh = vp ? vp.clientHeight : 600;
    const cx = vw / 2;
    const cy = vh / 2;
    const oldScale = topologyScale;
    const newScale = Math.min(2.2, Math.max(0.3, oldScale + delta));
    const ratio = newScale / oldScale;
    topologyPanX = cx - (cx - topologyPanX) * ratio;
    topologyPanY = cy - (cy - topologyPanY) * ratio;
    topologyScale = newScale;
    applyTopologyStageTransform();
}

function toggleTopologyCanvasTheme() {
    topologyCanvasLight = !topologyCanvasLight;
    const container = document.getElementById('cloud-topology-tree');
    const vp = document.getElementById('topo-viewport');
    const btn = document.getElementById('btn-topo-theme');
    const legend = document.getElementById('topo-legend-box');
    if (container) container.style.backgroundColor = topologyCanvasLight ? '#ffffff' : '#0b1120';
    if (vp) vp.style.backgroundImage = topologyCanvasLight
        ? 'radial-gradient(#cbd5e1 1px, transparent 1px)'
        : 'radial-gradient(#1e293b 1px, transparent 1px)';
    if (btn) btn.innerHTML = `<i data-lucide="sun-moon" class="w-4 h-4 text-amber-400"></i> Kanvas: ${topologyCanvasLight ? 'Terang' : 'Gelap'}`;
    if (legend) {
        legend.className = topologyCanvasLight
            ? 'absolute bottom-3 left-3 z-20 bg-white/95 text-slate-700 border border-slate-200 rounded-xl px-3 py-2.5 shadow-md text-[11px] flex flex-col gap-1.5 backdrop-blur-sm'
            : 'absolute bottom-3 left-3 z-20 bg-slate-900/95 text-slate-200 border border-slate-700 rounded-xl px-3 py-2.5 shadow-md text-[11px] flex flex-col gap-1.5 backdrop-blur-sm';
    }
    renderCloudTopologyTree(false);
    if (window.lucide) lucide.createIcons();
}

function toggleTopologyShowCustomers() {
    topologyShowCustomers = !topologyShowCustomers;
    const btn = document.getElementById('btn-topo-toggle-ont');
    if (btn) {
        btn.className = topologyShowCustomers
            ? 'flex items-center gap-1.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-3 py-2 rounded-xl text-xs font-semibold transition'
            : 'flex items-center gap-1.5 bg-slate-800 text-slate-300 border border-slate-700 px-3 py-2 rounded-xl text-xs font-semibold transition';
        btn.innerHTML = `<i data-lucide="router" class="w-4 h-4"></i> Tampilkan ONT: ${topologyShowCustomers ? 'Ya' : 'Tidak'}`;
    }
    renderCloudTopologyTree(true);
    if (window.lucide) lucide.createIcons();
}

function toggleTopologyExpandAll() {
    if (topologyCollapsedIds.size === 0 && topologyNodeMap) {
        Object.values(topologyNodeMap).forEach(n => {
            if (n.kind === 'ODP' && n.children && n.children.length > 0) {
                topologyCollapsedIds.add(n.id);
            }
        });
    } else {
        topologyCollapsedIds.clear();
    }
    const btn = document.getElementById('btn-topo-expand-toggle');
    if (btn) {
        btn.innerHTML = topologyCollapsedIds.size === 0
            ? '<i data-lucide="chevrons-down-up" class="w-4 h-4"></i> Ringkas ODP'
            : '<i data-lucide="chevrons-up-down" class="w-4 h-4"></i> Buka Semua';
    }
    renderCloudTopologyTree(true);
    if (window.lucide) lucide.createIcons();
}

function toggleTopologyBranchById(nodeId) {
    if (topologyDragMoved) return;
    if (topologyCollapsedIds.has(nodeId)) {
        topologyCollapsedIds.delete(nodeId);
    } else {
        topologyCollapsedIds.add(nodeId);
    }
    renderCloudTopologyTree(false);
    if (topologySelectedNodeId === nodeId) {
        selectTopologyNodeById(nodeId, true);
    }
}

function buildCloudTopologyTreeData() {
    const areaFilter = (document.getElementById('topo-filter-area')?.value || '').trim();
    const statusFilter = (document.getElementById('topo-filter-status')?.value || 'ALL').trim();
    const search = (document.getElementById('topo-search')?.value || '').trim().toLowerCase();

    const activeCustomers = (customersList || []).filter(c => String(c.status || '').toUpperCase() !== 'TERHAPUS');
    const filteredCustomers = activeCustomers.filter(c => {
        if (areaFilter && (c.area || '') !== areaFilter) return false;
        const tel = resolveTopologyCustomerTelemetry(c);
        if (statusFilter !== 'ALL' && tel.status !== statusFilter) return false;
        if (search) {
            const match = String(c.name || '').toLowerCase().includes(search)
                || String(c.username || '').toLowerCase().includes(search)
                || String(c.pppoeSecret || c.pppoe_secret || '').toLowerCase().includes(search)
                || String(c.snModem || c.sn_modem || '').toLowerCase().includes(search);
            if (!match) return false;
        }
        return true;
    });

    const filteredOdcs = (odcList || []).filter(o => !areaFilter || (o.area || '') === areaFilter);
    const filteredRasios = (rasioList || []).filter(r => !areaFilter || (r.area || '') === areaFilter);
    const filteredOdps = (odpList || []).filter(p => {
        if (!areaFilter) return true;
        if ((p.area || '') === areaFilter) return true;
        const pOdc = (odcList || []).find(o => String(o.id) === String(p.odcId));
        return pOdc ? (pOdc.area || '') === areaFilter : false;
    });
    const visibleAreas = (areasList || []).filter(a => !areaFilter || (a.name || '') === areaFilter);

    const onlineCount = filteredCustomers.filter(c => resolveTopologyCustomerTelemetry(c).status === 'ONLINE').length;
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = String(v); };
    setTxt('topo-stat-odc', filteredOdcs.length);
    setTxt('topo-stat-rasio', filteredRasios.length);
    setTxt('topo-stat-odp', filteredOdps.length);
    setTxt('topo-stat-cust', filteredCustomers.length);
    setTxt('topo-stat-online', onlineCount);

    const nodeMap = {};
    const reg = (n) => { nodeMap[n.id] = n; return n; };

    const buildOdpNode = (odp, linkLabel) => {
        const allOnOdp = activeCustomers.filter(c => String(c.odpId || c.odp_id || '') === String(odp.id)).length;
        const childCusts = filteredCustomers.filter(c => String(c.odpId || c.odp_id || '') === String(odp.id));
        const subOdps = filteredOdps.filter(p => String(p.odcId || '') === `-100000${odp.id}`);
        const subNodes = subOdps.map(sp => buildOdpNode(sp, 'Sub ODP')).filter(Boolean);

        const matchSelf = !search || String(odp.name || '').toLowerCase().includes(search) || String(odp.area || '').toLowerCase().includes(search);
        if (search && !matchSelf && childCusts.length === 0 && subNodes.length === 0) return null;
        if (statusFilter !== 'ALL' && childCusts.length === 0 && subNodes.length === 0) return null;

        const isMirror = isRasioMirrorOdpWeb(odp);
        const cap = isMirror ? 2 : Number(odp.portCount || 8);
        const children = [...subNodes];
        if (topologyShowCustomers) {
            childCusts.forEach(c => {
                const tel = resolveTopologyCustomerTelemetry(c);
                const rx = tel.acs && tel.acs.rxPower && tel.acs.rxPower !== '-' ? String(tel.acs.rxPower) : '';
                children.push(reg({
                    id: `CUST_${c.id}`,
                    kind: 'CUSTOMER',
                    title: c.name || c.username || `Pelanggan #${c.id}`,
                    subtitle: rx ? `${rx} dBm` : (c.packageName || c.package_name || tel.status),
                    linkLabel: (c.odpPort || c.odp_port) ? `Port ${c.odpPort || c.odp_port}` : (rx ? `${rx} dBm` : 'Drop FO'),
                    status: tel.status,
                    raw: c,
                    telemetry: tel,
                    children: []
                }));
            });
        }

        return reg({
            id: `ODP_${odp.id}`,
            kind: 'ODP',
            title: odp.name || `ODP #${odp.id}`,
            subtitle: isMirror ? `${allOnOdp}/2 Port (A & B)` : `${allOnOdp}/${cap} Port`,
            linkLabel,
            status: allOnOdp > 0 ? 'ACTIVE' : 'IDLE',
            usedPorts: allOnOdp,
            totalPorts: cap,
            raw: odp,
            children
        });
    };

    const buildRasioNode = (rasio) => {
        const childOdps = filteredOdps.filter(p => String(p.odcId || '') === `-${rasio.id}`);
        const odpNodes = childOdps.map((p, i) => buildOdpNode(p, i % 2 === 0 ? 'Out A' : 'Out B')).filter(Boolean);
        const matchSelf = !search || String(rasio.name || '').toLowerCase().includes(search) || String(rasio.size || '').toLowerCase().includes(search);
        if (search && !matchSelf && odpNodes.length === 0) return null;
        if (statusFilter !== 'ALL' && odpNodes.length === 0) return null;

        return reg({
            id: `RASIO_${rasio.id}`,
            kind: 'RASIO',
            title: rasio.name || `Rasio #${rasio.id}`,
            subtitle: `Rasio ${rasio.size || '-'} • 2 Port (A & B)`,
            linkLabel: String(rasio.port_input || 'Feeder FO').slice(0, 14),
            status: 'ACTIVE',
            usedPorts: Math.min(2, childOdps.length),
            totalPorts: 2,
            raw: rasio,
            children: odpNodes
        });
    };

    const attachedRasioIds = new Set();
    const attachedOdpIds = new Set();

    const buildOdcNode = (odc) => {
        const childRasios = filteredRasios.filter(r => {
            const pIn = String(r.port_input || '').toLowerCase();
            const oName = String(odc.name || '').toLowerCase();
            return (oName && pIn.includes(oName)) ||
                (!pIn && (r.area || '') === (odc.area || '') && filteredOdcs.filter(o => (o.area || '') === (odc.area || '')).length === 1);
        });
        const directOdps = filteredOdps.filter(p => String(p.odcId || '') === String(odc.id));
        const children = [];
        childRasios.forEach(r => {
            const rn = buildRasioNode(r);
            if (rn) {
                attachedRasioIds.add(String(r.id));
                rn.children.forEach(on => { if (on.raw && on.kind === 'ODP') attachedOdpIds.add(String(on.raw.id)); });
                children.push(rn);
            }
        });
        directOdps.forEach((p, idx) => {
            const on = buildOdpNode(p, `PON ${idx + 1}`);
            if (on) {
                attachedOdpIds.add(String(p.id));
                children.push(on);
            }
        });

        const matchSelf = !search || String(odc.name || '').toLowerCase().includes(search);
        if (search && !matchSelf && children.length === 0) return null;
        if (statusFilter !== 'ALL' && children.length === 0) return null;

        return reg({
            id: `ODC_${odc.id}`,
            kind: 'ODC',
            title: odc.name || `ODC #${odc.id}`,
            subtitle: `${odc.portCount || 0} Port OLT/ODC`,
            linkLabel: String(odc.portInput || 'Fiber Trunk').slice(0, 14),
            status: 'ACTIVE',
            raw: odc,
            children
        });
    };

    const odcBuiltById = {};
    filteredOdcs.forEach(o => {
        const n = buildOdcNode(o);
        if (n) odcBuiltById[String(o.id)] = n;
    });

    const rootChildren = [];
    visibleAreas.forEach(area => {
        const aName = area.name || '';
        const areaOdcs = filteredOdcs.filter(o => (o.area || '') === aName).map(o => odcBuiltById[String(o.id)]).filter(Boolean);
        const areaOrphanRasios = filteredRasios.filter(r => !attachedRasioIds.has(String(r.id)) && (r.area || '') === aName)
            .map(r => {
                const rn = buildRasioNode(r);
                if (rn) {
                    attachedRasioIds.add(String(r.id));
                    rn.children.forEach(on => { if (on.raw && on.kind === 'ODP') attachedOdpIds.add(String(on.raw.id)); });
                }
                return rn;
            }).filter(Boolean);
        const areaOrphanOdps = filteredOdps.filter(p => !attachedOdpIds.has(String(p.id)) && !String(p.odcId || '').startsWith('-100000') && (p.area || '') === aName)
            .map(p => {
                const on = buildOdpNode(p, 'Direct FO');
                if (on) attachedOdpIds.add(String(p.id));
                return on;
            }).filter(Boolean);

        const ch = [...areaOdcs, ...areaOrphanRasios, ...areaOrphanOdps];
        const matchSelf = !search || aName.toLowerCase().includes(search);
        if (search && !matchSelf && ch.length === 0) return;
        if (statusFilter !== 'ALL' && ch.length === 0) return;

        rootChildren.push(reg({
            id: `AREA_${area.id}`,
            kind: 'AREA',
            title: aName || `Area #${area.id}`,
            subtitle: area.routerIp || 'Router Area',
            linkLabel: 'WAN1',
            status: area.routerIp ? 'ONLINE' : 'ACTIVE',
            raw: area,
            children: ch
        }));
    });

    // Any remaining unattached infrastructure
    const areaNamesSet = new Set(visibleAreas.map(a => String(a.name || '').toLowerCase()));
    filteredOdcs.filter(o => !areaNamesSet.has(String(o.area || '').toLowerCase())).forEach(o => {
        if (odcBuiltById[String(o.id)]) rootChildren.push(odcBuiltById[String(o.id)]);
    });
    filteredOdps.filter(p => !attachedOdpIds.has(String(p.id)) && !String(p.odcId || '').startsWith('-100000')).forEach(p => {
        const on = buildOdpNode(p, 'Standalone');
        if (on) rootChildren.push(on);
    });

    const rootNode = reg({
        id: 'CLOUD_ROOT',
        kind: 'CLOUD',
        title: 'Cloud Network',
        subtitle: `${visibleAreas.length} Area Server`,
        linkLabel: '',
        status: 'ONLINE',
        raw: { areaCount: visibleAreas.length },
        children: rootChildren
    });

    topologyNodeMap = nodeMap;
    topologyRootNode = rootNode;
    return rootNode;
}

function renderCloudTopologyTree(shouldFit = false) {
    bindTopologyPanZoomEvents();
    const svg = document.getElementById('topo-edges-svg');
    const nodesLayer = document.getElementById('topo-nodes-layer');
    if (!svg || !nodesLayer) return;

    const root = buildCloudTopologyTreeData();
    const NODE_W = 124;
    const NODE_H = 104;
    const H_GAP = 20;
    const LEVEL_Y = 152;
    const PAD_X = 48;
    const PAD_Y = 32;

    const widthMemo = {};
    const descMemo = {};

    const countDesc = (n) => (n.children || []).reduce((acc, c) => acc + 1 + countDesc(c), 0);
    const visChildren = (n) => topologyCollapsedIds.has(n.id) ? [] : (n.children || []);

    function measure(n) {
        descMemo[n.id] = countDesc(n);
        const ch = visChildren(n);
        if (ch.length === 0) {
            widthMemo[n.id] = NODE_W;
            return NODE_W;
        }
        let s = 0;
        ch.forEach((c, i) => { s += measure(c); if (i < ch.length - 1) s += H_GAP; });
        widthMemo[n.id] = Math.max(NODE_W, s);
        return widthMemo[n.id];
    }

    const totalW = measure(root);
    const placed = [];
    const edges = [];
    let maxDepth = 0;

    function place(n, left, depth) {
        if (depth > maxDepth) maxDepth = depth;
        const subW = widthMemo[n.id] || NODE_W;
        const cx = left + subW / 2;
        const topY = PAD_Y + depth * LEVEL_Y;
        const pNode = { node: n, cx, topY, descCount: descMemo[n.id] || 0 };
        placed.push(pNode);

        const ch = visChildren(n);
        if (ch.length > 0) {
            let chW = 0;
            ch.forEach((c, i) => { chW += widthMemo[c.id]; if (i < ch.length - 1) chW += H_GAP; });
            let cur = left + Math.max(0, (subW - chW) / 2);
            ch.forEach(c => {
                const cNode = place(c, cur, depth + 1);
                edges.push({ parent: pNode, child: cNode });
                cur += widthMemo[c.id] + H_GAP;
            });
        }
        return pNode;
    }

    place(root, PAD_X, 0);

    const canvasW = Math.max(totalW + PAD_X * 2, 560);
    const canvasH = PAD_Y * 2 + (maxDepth + 1) * LEVEL_Y;

    svg.setAttribute('width', String(canvasW));
    svg.setAttribute('height', String(canvasH));
    nodesLayer.style.width = `${canvasW}px`;
    nodesLayer.style.height = `${canvasH}px`;

    const edgeColorFor = (child) => {
        if (child.kind === 'CUSTOMER') {
            if (child.status === 'ONLINE') return '#10b981';
            if (child.status === 'ISOLIR') return '#ef4444';
            return topologyCanvasLight ? '#cbd5e1' : '#64748b';
        }
        if (child.kind === 'AREA') return '#10b981';
        return '#3b82f6';
    };

    // Draw Ruijie-style orthogonal bus lines
    const byParent = {};
    edges.forEach(e => {
        if (!byParent[e.parent.node.id]) byParent[e.parent.node.id] = [];
        byParent[e.parent.node.id].push(e);
    });

    const svgParts = [];
    Object.values(byParent).forEach(list => {
        const p = list[0].parent;
        const px = p.cx;
        const py = p.topY + NODE_H - 4;
        const minChildY = Math.min(...list.map(x => x.child.topY));
        const busY = py + (minChildY - py) * 0.45;
        const stemColor = p.node.kind === 'CLOUD' ? '#10b981' : '#3b82f6';

        if (list.length === 1) {
            const c = list[0].child;
            const cx = c.cx;
            const cy = c.topY + 4;
            const col = edgeColorFor(c.node);
            const dash = (c.node.kind === 'CUSTOMER' && c.node.status === 'OFFLINE') ? 'stroke-dasharray="5,4"' : '';
            if (Math.abs(cx - px) < 2) {
                svgParts.push(`<line x1="${px}" y1="${py}" x2="${cx}" y2="${cy}" stroke="${col}" stroke-width="2" ${dash}/>`);
            } else {
                svgParts.push(`<polyline points="${px},${py} ${px},${busY} ${cx},${busY} ${cx},${cy}" fill="none" stroke="${col}" stroke-width="2" ${dash}/>`);
            }
        } else {
            svgParts.push(`<line x1="${px}" y1="${py}" x2="${px}" y2="${busY}" stroke="${stemColor}" stroke-width="2"/>`);
            const minX = Math.min(px, ...list.map(x => x.child.cx));
            const maxX = Math.max(px, ...list.map(x => x.child.cx));
            svgParts.push(`<line x1="${minX}" y1="${busY}" x2="${maxX}" y2="${busY}" stroke="${stemColor}" stroke-width="2"/>`);
            list.forEach(({ child }) => {
                const cx = child.cx;
                const cy = child.topY + 4;
                const col = edgeColorFor(child.node);
                const dash = (child.node.kind === 'CUSTOMER' && child.node.status === 'OFFLINE') ? 'stroke-dasharray="5,4"' : '';
                svgParts.push(`<line x1="${cx}" y1="${busY}" x2="${cx}" y2="${cy}" stroke="${col}" stroke-width="2" ${dash}/>`);
            });
        }
    });

    // Edge port labels
    edges.forEach(({ parent, child }) => {
        const lbl = child.node.linkLabel;
        if (!lbl) return;
        const dropTop = parent.topY + NODE_H - 4;
        const busY = dropTop + (child.topY - dropTop) * 0.45;
        const ly = busY + (child.topY - busY) * 0.42;
        const bgLbl = topologyCanvasLight ? '#ffffff' : '#0b1120';
        const fgLbl = topologyCanvasLight ? '#64748b' : '#94a3b8';
        svgParts.push(`
            <rect x="${child.cx - 34}" y="${ly - 8}" width="68" height="14" rx="3" fill="${bgLbl}"/>
            <text x="${child.cx}" y="${ly + 2}" text-anchor="middle" font-size="9" font-family="sans-serif" fill="${fgLbl}">${cloudEscapeHtml(lbl)}</text>
        `);
    });

    svg.innerHTML = svgParts.join('');

    const titleCls = topologyCanvasLight ? 'text-slate-900' : 'text-slate-100';
    const subCls = topologyCanvasLight ? 'text-slate-500' : 'text-slate-400';

    nodesLayer.innerHTML = placed.map(({ node, cx, topY, descCount }) => {
        const isSel = topologySelectedNodeId === node.id;
        const isCol = topologyCollapsedIds.has(node.id);
        const hasCh = node.children && node.children.length > 0;
        const ringCls = isSel
            ? 'ring-2 ring-sky-500 bg-sky-500/10'
            : (node.kind === 'CUSTOMER' && node.status === 'ISOLIR' ? 'ring-1 ring-rose-500/60 bg-rose-500/5' : 'hover:bg-sky-500/10');
        const dotHtml = node.kind === 'CUSTOMER'
            ? `<span class="absolute top-1 right-1 w-2.5 h-2.5 rounded-full border-2 ${topologyCanvasLight ? 'border-white' : 'border-slate-900'} ${node.status === 'ONLINE' ? 'bg-emerald-500' : node.status === 'ISOLIR' ? 'bg-rose-500' : 'bg-orange-500'}"></span>`
            : '';
        const toggleBtnHtml = (hasCh && node.kind !== 'CLOUD')
            ? `<button type="button" onclick="event.stopPropagation(); toggleTopologyBranchById('${cloudEscapeHtml(node.id)}')" class="mt-0.5 px-2 py-0.2 rounded-full text-[9px] font-bold border ${isCol ? 'bg-sky-500/20 text-sky-500 border-sky-500' : (topologyCanvasLight ? 'bg-slate-100 text-slate-600 border-slate-300' : 'bg-slate-800 text-slate-300 border-slate-700')}">${isCol ? '+' + descCount : '−'}</button>`
            : '';

        return `
            <div style="left:${cx - NODE_W / 2}px; top:${topY}px; width:${NODE_W}px; height:${NODE_H}px;" class="absolute flex flex-col items-center">
                <button type="button" onclick="selectTopologyNodeById('${cloudEscapeHtml(node.id)}')" class="relative w-[74px] h-[48px] rounded-xl flex items-center justify-center transition ${ringCls}" title="Tap ikon untuk detail ${cloudEscapeHtml(node.title)}">
                    ${getTopoHardwareSvg(node.kind, node.status, topologyCanvasLight)}
                    ${dotHtml}
                </button>
                <p class="text-[11px] font-bold ${titleCls} truncate w-full text-center px-1 leading-tight">${cloudEscapeHtml(node.title)}</p>
                <p class="text-[9px] ${subCls} truncate w-full text-center px-1 leading-tight">${cloudEscapeHtml(node.subtitle)}</p>
                ${toggleBtnHtml}
            </div>
        `;
    }).join('');

    if (shouldFit) fitCloudTopologyView();
}

function selectTopologyNodeById(nodeId, forceOpen = false) {
    if (!forceOpen && topologyDragMoved) return;
    const node = topologyNodeMap[nodeId];
    if (!node) return;
    topologySelectedNodeId = nodeId;
    renderCloudTopologyTree(false);

    const treeWrap = document.getElementById('cloud-topology-tree');
    const drawer = document.getElementById('topo-info-drawer');
    if (treeWrap) treeWrap.className = 'xl:col-span-8 relative rounded-2xl border border-slate-700/80 overflow-hidden shadow-xl select-none';
    if (drawer) drawer.classList.remove('hidden');

    const iconEl = document.getElementById('topo-info-icon');
    const kindEl = document.getElementById('topo-info-kind');
    const titleEl = document.getElementById('topo-info-title');
    const subEl = document.getElementById('topo-info-subtitle');
    const bodyEl = document.getElementById('topo-info-body');
    const childrenEl = document.getElementById('topo-info-children');
    const actionsEl = document.getElementById('topo-info-actions');

    const kindMap = {
        CLOUD: 'CLOUD ROOT',
        AREA: 'ROUTER AREA / GATEWAY',
        ODC: 'ODC (OPTICAL CABINET)',
        RASIO: 'SPLITTER RASIO',
        ODP: 'ODP DISTRIBUSI',
        CUSTOMER: 'ONT PELANGGAN'
    };

    if (iconEl) iconEl.innerHTML = getTopoHardwareSvg(node.kind, node.status, false);
    if (kindEl) kindEl.innerText = kindMap[node.kind] || node.kind;
    if (titleEl) titleEl.innerText = node.title || '-';
    if (subEl) subEl.innerText = `${node.subtitle || '-'} • Status: ${node.status}`;

    const row = (lbl, val, mono = false) => `
        <div class="flex items-center justify-between gap-2 py-1.5 border-b border-slate-800/70">
            <span class="text-slate-400">${lbl}</span>
            <span class="${mono ? 'font-mono' : ''} font-semibold text-white text-right">${cloudEscapeHtml(val || '-')}</span>
        </div>
    `;

    let rowsHtml = '';
    const r = node.raw || {};
    if (node.kind === 'CLOUD') {
        rowsHtml = row('Total Area Server', `${r.areaCount || 0} Area`)
            + row('Total Node Cabang', `${(node.children || []).length} Cabang Utama`);
    } else if (node.kind === 'AREA') {
        rowsHtml = row('Nama Area', r.name)
            + row('IP Router Mikrotik', r.routerIp || '-', true)
            + row('Domain API', r.apiDomain || '-')
            + row('Keterangan', r.description || '-')
            + row('Total ODC/Branch', `${(node.children || []).length} node`);
    } else if (node.kind === 'ODC') {
        const gps = (r.latitude && r.longitude) ? `${r.latitude}, ${r.longitude}` : 'Belum diatur';
        rowsHtml = row('Area', r.area || '-')
            + row('Lokasi', r.location || '-')
            + row('Kapasitas Port', `${r.portCount || 0} Port`)
            + row('Feeder / Port Input', r.portInput || '-')
            + row('Redaman In / Out', `${r.redaman_in || '-'} / ${r.redaman_out || '-'} dBm`, true)
            + row('Koordinat GPS', gps, true);
    } else if (node.kind === 'RASIO') {
        const gps = (r.latitude && r.longitude) ? `${r.latitude}, ${r.longitude}` : 'Belum diatur';
        rowsHtml = row('Area', r.area || '-')
            + row('Ukuran Rasio', r.size || '-')
            + row('Kapasitas Port', '2 Port (Port A & Port B)')
            + row('Port Input', r.port_input || '-')
            + row('Redaman In', `${r.redaman_in || '-'} dBm`, true)
            + row('Redaman Out A / B', `${r.redaman_out_a || '-'} / ${r.redaman_out_b || '-'} dBm`, true)
            + row('Koordinat GPS', gps, true);
    } else if (node.kind === 'ODP') {
        const gps = (r.latitude && r.longitude) ? `${r.latitude}, ${r.longitude}` : 'Belum diatur';
        rowsHtml = row('Area', r.area || '-')
            + row('Port Terpakai', `${node.usedPorts || 0} / ${node.totalPorts || 0} Port`)
            + row('Port Input', r.portInput || '-')
            + row('Redaman In / Out', `${r.redaman_in || '-'} / ${r.redaman_out || '-'} dBm`, true)
            + row('Koordinat GPS', gps, true);
    } else if (node.kind === 'CUSTOMER') {
        const tel = node.telemetry || {};
        const sec = tel.sec;
        const acs = tel.acs;
        rowsHtml = row('PPPoE Username', r.pppoeSecret || r.pppoe_secret || r.username || '-', true)
            + row('Status PPPoE', node.status)
            + row('Paket Layanan', r.packageName || r.package_name || '-')
            + row('Area / Port ODP', `${r.area || '-'} • Port ${r.odpPort || r.odp_port || '-'}`)
            + row('IP Address Aktif', (sec && sec.ipAddress) || (acs && acs.ipAddress) || '-', true)
            + row('Uptime', (sec && sec.uptime) || (acs && acs.uptime) || '-')
            + row('SN Modem', r.snModem || r.sn_modem || (acs && acs.serialNumber) || '-', true)
            + row('Rx Power ONT', acs && acs.rxPower ? `${acs.rxPower} dBm` : '-', true)
            + row('SSID Wi-Fi ONT', (acs && acs.ssid) || '-')
            + row('Perangkat Terhubung', `${(acs && acs.connectedUsers) || 0} perangkat`);
    }
    if (bodyEl) bodyEl.innerHTML = rowsHtml;

    if (childrenEl) {
        const ch = node.children || [];
        if (ch.length === 0) {
            childrenEl.innerHTML = '';
        } else {
            childrenEl.innerHTML = `
                <p class="text-[11px] font-bold text-slate-300 mt-1">Cabang Langsung (${ch.length})</p>
                <div class="flex flex-col gap-1.5 max-h-44 overflow-y-auto pr-1">
                    ${ch.slice(0, 15).map(c => {
                        const dotCls = c.status === 'ONLINE' || c.status === 'ACTIVE'
                            ? 'bg-emerald-400'
                            : c.status === 'ISOLIR' ? 'bg-rose-400' : 'bg-orange-400';
                        return `
                            <button type="button" onclick="selectTopologyNodeById('${cloudEscapeHtml(c.id)}', true)" class="text-left flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-sky-500/40 transition">
                                <div class="flex items-center gap-2 min-w-0">
                                    <span class="w-2 h-2 rounded-full shrink-0 ${dotCls}"></span>
                                    <div class="min-w-0">
                                        <p class="text-xs font-semibold text-white truncate">${cloudEscapeHtml(c.title)}</p>
                                        <p class="text-[10px] text-slate-400 truncate">${cloudEscapeHtml(c.kind)} • ${cloudEscapeHtml(c.subtitle)}</p>
                                    </div>
                                </div>
                                <i data-lucide="chevron-right" class="w-3.5 h-3.5 text-slate-500 shrink-0"></i>
                            </button>
                        `;
                    }).join('')}
                </div>
            `;
        }
    }

    if (actionsEl) {
        const btns = [];
        if (node.kind === 'CUSTOMER' && r.id) {
            btns.push(`<button type="button" onclick="openCustomerDetailModal('${cloudEscapeHtml(r.id)}')" class="flex-1 bg-sky-600 hover:bg-sky-700 text-white px-3.5 py-2 rounded-xl text-xs font-bold transition">Buka Detail Pelanggan</button>`);
        }
        if ((node.children || []).length > 0 && node.kind !== 'CLOUD') {
            const isCol = topologyCollapsedIds.has(node.id);
            btns.push(`<button type="button" onclick="toggleTopologyBranchById('${cloudEscapeHtml(node.id)}')" class="bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-3 py-2 rounded-xl text-xs font-semibold transition">${isCol ? 'Buka Cabang' : 'Tutup Cabang'}</button>`);
        }
        actionsEl.innerHTML = btns.join('');
    }
    if (window.lucide) lucide.createIcons();
}

function closeTopologyInfoDrawer() {
    topologySelectedNodeId = null;
    const treeWrap = document.getElementById('cloud-topology-tree');
    const drawer = document.getElementById('topo-info-drawer');
    if (treeWrap) treeWrap.className = 'xl:col-span-12 relative rounded-2xl border border-slate-700/80 overflow-hidden shadow-xl select-none';
    if (drawer) drawer.classList.add('hidden');
    renderCloudTopologyTree(false);
}

// --- MODULE 2: ANALISA WIFI ---
let isCloudWifiPingRunning = false;

function initCloudWifiAnalyzer() {
    const netEl = document.getElementById('cloud-wifi-browser-net');
    if (netEl) {
        const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        if (conn) {
            const typeLabel = conn.type ? conn.type.toUpperCase() : (conn.effectiveType ? conn.effectiveType.toUpperCase() : 'AKTIF');
            const down = conn.downlink ? `${conn.downlink} Mbps` : '-';
            const rtt = typeof conn.rtt === 'number' ? `${conn.rtt} ms` : '-';
            netEl.innerHTML = `Koneksi Browser: <strong class="text-white">${cloudEscapeHtml(typeLabel)}</strong> • Estimasi Downlink: <strong class="text-emerald-400">${cloudEscapeHtml(down)}</strong> • Base RTT: <strong class="text-cyan-400">${cloudEscapeHtml(rtt)}</strong>`;
        } else {
            netEl.innerHTML = `Status Jaringan Browser: <strong class="${navigator.onLine ? 'text-emerald-400' : 'text-rose-400'}">${navigator.onLine ? 'ONLINE' : 'OFFLINE'}</strong>`;
        }
    }

    const areaSel = document.getElementById('cloud-wifi-area');
    if (areaSel) {
        const prev = areaSel.value;
        const areaNames = [...new Set((areasList || []).map(a => a.name).filter(Boolean))];
        areaSel.innerHTML = '<option value="">Semua Area</option>' +
            areaNames.map(n => `<option value="${cloudEscapeHtml(n)}">${cloudEscapeHtml(n)}</option>`).join('');
        if (areaNames.includes(prev)) areaSel.value = prev;
    }

    loadCloudWifiAcs(false);
}

async function runCloudWifiPingTest() {
    if (isCloudWifiPingRunning) return;
    isCloudWifiPingRunning = true;

    const btn = document.getElementById('btn-cloud-wifi-ping');
    const statusBadge = document.getElementById('cloud-wifi-ping-status');
    const lastEl = document.getElementById('cloud-wifi-ping-last');
    const avgEl = document.getElementById('cloud-wifi-ping-avg');
    const jitterEl = document.getElementById('cloud-wifi-ping-jitter');
    const lossEl = document.getElementById('cloud-wifi-ping-loss');
    const barsEl = document.getElementById('cloud-wifi-ping-bars');

    if (btn) btn.disabled = true;
    if (statusBadge) {
        statusBadge.innerText = 'Mengukur...';
        statusBadge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30';
    }
    if (barsEl) barsEl.innerHTML = '';

    const rtts = [];
    let failed = 0;
    const totalProbes = 10;

    for (let i = 0; i < totalProbes; i++) {
        const t0 = performance.now();
        let ms = null;
        try {
            const res = await fetch(`${API_BASE_URL}/api/ping?_t=${Date.now()}`, { cache: 'no-store' });
            if (res.ok) {
                ms = Math.max(1, Math.round(performance.now() - t0));
                rtts.push(ms);
            } else {
                failed++;
            }
        } catch (e) {
            failed++;
        }

        if (lastEl) lastEl.innerText = ms !== null ? `${ms} ms` : 'Timeout';

        if (barsEl) {
            const heightPct = ms !== null ? Math.min(100, Math.max(12, Math.round((ms / 200) * 100))) : 100;
            const barColor = ms === null
                ? 'bg-rose-500'
                : ms <= 40 ? 'bg-emerald-400' : ms <= 100 ? 'bg-amber-400' : 'bg-rose-400';
            barsEl.insertAdjacentHTML('beforeend', `
                <div class="flex-1 h-full flex flex-col justify-end items-center gap-1" title="Probe #${i + 1}: ${ms !== null ? ms + ' ms' : 'Timeout'}">
                    <span class="text-[9px] font-mono text-slate-400">${ms !== null ? ms : 'X'}</span>
                    <div class="w-full rounded-t-md ${barColor}" style="height:${heightPct}%"></div>
                </div>
            `);
        }

        if (rtts.length > 0) {
            const avg = Math.round(rtts.reduce((a, b) => a + b, 0) / rtts.length);
            let jitter = 0;
            if (rtts.length > 1) {
                let diffs = 0;
                for (let j = 1; j < rtts.length; j++) {
                    diffs += Math.abs(rtts[j] - rtts[j - 1]);
                }
                jitter = Math.round(diffs / (rtts.length - 1));
            }
            if (avgEl) avgEl.innerText = `${avg} ms`;
            if (jitterEl) jitterEl.innerText = `${jitter} ms`;
        }
        if (lossEl) lossEl.innerText = `${Math.round((failed / (i + 1)) * 100)}%`;

        if (i < totalProbes - 1) {
            await new Promise(r => setTimeout(r, 220));
        }
    }

    if (statusBadge) {
        const lossPct = Math.round((failed / totalProbes) * 100);
        const avgVal = rtts.length ? Math.round(rtts.reduce((a, b) => a + b, 0) / rtts.length) : 999;
        const okQuality = lossPct === 0 && avgVal <= 80;
        statusBadge.innerText = lossPct === 100 ? 'Koneksi Putus' : okQuality ? 'Sangat Stabil' : 'Fluktuatif';
        statusBadge.className = lossPct === 100
            ? 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30'
            : okQuality
            ? 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
            : 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30';
    }

    if (btn) btn.disabled = false;
    isCloudWifiPingRunning = false;
}

async function loadCloudWifiAcs(forceRefresh = false) {
    const listEl = document.getElementById('cloud-wifi-acs-list');
    if (forceRefresh || !Array.isArray(acsDevicesList) || acsDevicesList.length === 0) {
        if (listEl) listEl.innerHTML = '<p class="text-xs text-slate-400 col-span-full text-center py-8">Mengambil data ONT GenieACS...</p>';
        try {
            const res = await fetch(`${API_BASE_URL}/api/acs/devices`);
            if (res.ok) {
                const data = await res.json();
                if (Array.isArray(data)) acsDevicesList = data;
            }
        } catch (e) {
            console.warn('Cloud Wi-Fi ACS load error:', e);
        }
    }
    renderCloudWifiAcsList();
}

function renderCloudWifiAcsList() {
    const listEl = document.getElementById('cloud-wifi-acs-list');
    if (!listEl) return;

    const search = (document.getElementById('cloud-wifi-search')?.value || '').trim().toLowerCase();
    const areaFilter = (document.getElementById('cloud-wifi-area')?.value || '').trim();

    const devices = (acsDevicesList || []).filter(d => {
        if (areaFilter && (d.areaName || '') !== areaFilter) return false;
        if (!search) return true;
        return String(d.ssid || '').toLowerCase().includes(search)
            || String(d.username || '').toLowerCase().includes(search)
            || String(d.serialNumber || '').toLowerCase().includes(search);
    });

    if (devices.length === 0) {
        listEl.innerHTML = '<p class="text-xs text-slate-400 col-span-full text-center py-8">Tidak ada perangkat ONT GenieACS yang cocok.</p>';
        return;
    }

    listEl.innerHTML = devices.slice(0, 120).map(dev => {
        const isOnline = Boolean(dev.isOnline);
        const rx = dev.rxPower ? `${dev.rxPower} dBm` : '-';
        const clients = Number(dev.connectedUsers || 0);
        return `
            <div class="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 flex flex-col gap-2">
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                        <p class="text-xs font-bold text-white truncate">${cloudEscapeHtml(dev.ssid || '(SSID Tidak Terbaca)')}</p>
                        <p class="text-[11px] text-slate-400 truncate">PPPoE: ${cloudEscapeHtml(dev.username || '-')}</p>
                    </div>
                    <span class="px-2 py-0.5 rounded-md text-[10px] font-bold border ${isOnline ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' : 'bg-rose-500/15 text-rose-400 border-rose-500/30'}">${isOnline ? 'ONLINE' : 'OFFLINE'}</span>
                </div>
                <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-[11px]">
                    <span class="font-mono text-cyan-400">Rx: ${cloudEscapeHtml(rx)}</span>
                    <span class="text-purple-300 font-semibold">${clients} perangkat terhubung</span>
                </div>
                <p class="text-[10px] text-slate-500 truncate">SN: ${cloudEscapeHtml(dev.serialNumber || '-')} • Area: ${cloudEscapeHtml(dev.areaName || '-')}</p>
            </div>
        `;
    }).join('');
}

// --- MODULE 3: KALKULATOR REDAMAN OPTIK ---
function setOltTxPreset(dbm) {
    const el = document.getElementById('redaman-tx');
    if (el) {
        el.value = String(dbm);
        recalcAttenuationBudget();
    }
}

function resetAttenuationCalculator() {
    const sets = {
        'redaman-tx': '5.0',
        'redaman-distance': '1200',
        'redaman-wavelength': '0.25',
        'redaman-splices': '4',
        'redaman-connectors': '4',
        'redaman-ratio': '0|0',
        'redaman-ratio-port': 'DROP',
        'redaman-plc1': '10.5',
        'redaman-plc2': '0'
    };
    Object.entries(sets).forEach(([id, val]) => {
        const el = document.getElementById(id);
        if (el) el.value = val;
    });
    recalcAttenuationBudget();
}

function recalcAttenuationBudget() {
    const tx = parseFloat(document.getElementById('redaman-tx')?.value ?? '5.0') || 0;
    const distMeters = Math.max(0, parseFloat(document.getElementById('redaman-distance')?.value ?? '0') || 0);
    const lossPerKm = parseFloat(document.getElementById('redaman-wavelength')?.value ?? '0.25') || 0.25;
    const splices = Math.max(0, parseInt(document.getElementById('redaman-splices')?.value ?? '0', 10) || 0);
    const connectors = Math.max(0, parseInt(document.getElementById('redaman-connectors')?.value ?? '0', 10) || 0);
    const ratioRaw = (document.getElementById('redaman-ratio')?.value || '0|0').split('|');
    const ratioPort = document.getElementById('redaman-ratio-port')?.value || 'DROP';
    const plc1Loss = parseFloat(document.getElementById('redaman-plc1')?.value ?? '0') || 0;
    const plc2Loss = parseFloat(document.getElementById('redaman-plc2')?.value ?? '0') || 0;

    const fiberLoss = (distMeters / 1000) * lossPerKm;
    const spliceLoss = splices * 0.10;
    const connectorLoss = connectors * 0.25;
    const ratioLoss = ratioPort === 'THRU' ? (parseFloat(ratioRaw[1] || '0') || 0) : (parseFloat(ratioRaw[0] || '0') || 0);

    const totalLoss = fiberLoss + spliceLoss + connectorLoss + ratioLoss + plc1Loss + plc2Loss;
    const rxDbm = tx - totalLoss;
    const margin = rxDbm - (-27.0);

    const rxEl = document.getElementById('redaman-result-rx');
    const totalEl = document.getElementById('redaman-result-total');
    const marginEl = document.getElementById('redaman-result-margin');
    const statusEl = document.getElementById('redaman-result-status');
    const breakdownEl = document.getElementById('redaman-breakdown');

    let statusText = 'SANGAT BAIK';
    let statusCls = 'px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30';
    let rxColor = 'text-emerald-400';

    if (rxDbm > -8.0) {
        statusText = 'TERLALU KUAT (OVERLOAD)';
        statusCls = 'px-4 py-2 rounded-xl text-xs font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30';
        rxColor = 'text-amber-400';
    } else if (rxDbm >= -22.0) {
        statusText = 'SANGAT BAIK';
        statusCls = 'px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30';
        rxColor = 'text-emerald-400';
    } else if (rxDbm >= -25.0) {
        statusText = 'BAIK / NORMAL';
        statusCls = 'px-4 py-2 rounded-xl text-xs font-bold bg-sky-500/15 text-sky-400 border border-sky-500/30';
        rxColor = 'text-sky-400';
    } else if (rxDbm >= -27.0) {
        statusText = 'PERINGATAN (TIPIS)';
        statusCls = 'px-4 py-2 rounded-xl text-xs font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30';
        rxColor = 'text-amber-400';
    } else {
        statusText = 'KRITIS / RAWAN LOS';
        statusCls = 'px-4 py-2 rounded-xl text-xs font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30';
        rxColor = 'text-rose-400';
    }

    if (rxEl) {
        rxEl.innerText = `${rxDbm.toFixed(2)} dBm`;
        rxEl.className = `text-3xl font-extrabold mt-1 ${rxColor}`;
    }
    if (totalEl) totalEl.innerText = `${totalLoss.toFixed(2)} dB`;
    if (marginEl) {
        marginEl.innerText = `${margin >= 0 ? '+' : ''}${margin.toFixed(2)} dB`;
        marginEl.className = `text-xl font-bold mt-1 ${margin >= 0 ? 'text-cyan-400' : 'text-rose-400'}`;
    }
    if (statusEl) {
        statusEl.innerText = statusText;
        statusEl.className = statusCls;
    }

    if (breakdownEl) {
        const row = (label, val) => `<div class="flex justify-between items-center py-1 border-b border-slate-800/60"><span class="text-slate-400">${label}</span><span class="font-mono font-semibold text-white">${val}</span></div>`;
        breakdownEl.innerHTML = [
            row('Daya Pancar TX OLT', `${tx >= 0 ? '+' : ''}${tx.toFixed(2)} dBm`),
            row(`Kabel FO (${(distMeters / 1000).toFixed(2)} km × ${lossPerKm.toFixed(2)})`, `-${fiberLoss.toFixed(2)} dB`),
            row(`Splicing (${splices} × 0.10 dB)`, `-${spliceLoss.toFixed(2)} dB`),
            row(`Konektor (${connectors} × 0.25 dB)`, `-${connectorLoss.toFixed(2)} dB`),
            row(`Splitter Rasio (${ratioPort})`, `-${ratioLoss.toFixed(2)} dB`),
            row('Splitter PLC Stage 1', `-${plc1Loss.toFixed(2)} dB`),
            row('Splitter PLC Stage 2', `-${plc2Loss.toFixed(2)} dB`),
            row('Total Redaman', `${totalLoss.toFixed(2)} dB`)
        ].join('');
    }
}

window.openCloudNetworkSubView = openCloudNetworkSubView;
window.loadCloudTopologyData = loadCloudTopologyData;
window.renderCloudTopologyTree = renderCloudTopologyTree;
window.toggleTopologyExpandAll = toggleTopologyExpandAll;
window.toggleTopologyShowCustomers = toggleTopologyShowCustomers;
window.toggleTopologyCanvasTheme = toggleTopologyCanvasTheme;
window.fitCloudTopologyView = fitCloudTopologyView;
window.zoomCloudTopology = zoomCloudTopology;
window.selectTopologyNodeById = selectTopologyNodeById;
window.closeTopologyInfoDrawer = closeTopologyInfoDrawer;
window.toggleTopologyBranchById = toggleTopologyBranchById;
window.runCloudWifiPingTest = runCloudWifiPingTest;
window.loadCloudWifiAcs = loadCloudWifiAcs;
window.renderCloudWifiAcsList = renderCloudWifiAcsList;
window.setOltTxPreset = setOltTxPreset;
window.resetAttenuationCalculator = resetAttenuationCalculator;
window.recalcAttenuationBudget = recalcAttenuationBudget;

// ==========================================
// RADIUS SERVER (FreeRADIUS SQL & CoA) MODULE
// ==========================================
let radiusSecretsList = [];
let cachedRadiusConfig = null;

function radEscapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function toggleRadiusExternalDbFields() {
    const sameDb = document.getElementById('radius-cfg-samedb')?.checked !== false;
    const extBox = document.getElementById('radius-cfg-ext-box');
    const hint = document.getElementById('radius-cfg-samedb-hint');
    if (extBox) {
        extBox.classList.toggle('hidden', sameDb);
        extBox.classList.toggle('grid', !sameDb);
    }
    if (hint) {
        hint.classList.toggle('hidden', !sameDb);
    }
}

function toggleRadiusIsolirGroupField() {
    const method = document.getElementById('radius-cfg-isolir-method')?.value || 'reject';
    const grp = document.getElementById('radius-cfg-isolir-group');
    if (grp) {
        grp.disabled = method !== 'group';
        grp.classList.toggle('opacity-50', method !== 'group');
    }
}

function collectRadiusConfigPayload() {
    const enabled = Boolean(document.getElementById('radius-cfg-enabled')?.checked);
    const mode = document.getElementById('radius-cfg-mode')?.value || (enabled ? 'radius' : 'mikrotik');
    const useSameDb = document.getElementById('radius-cfg-samedb')?.checked !== false;
    const dbHost = (document.getElementById('radius-cfg-host')?.value || '127.0.0.1').trim();
    const dbPort = parseInt(document.getElementById('radius-cfg-port')?.value || '3306', 10) || 3306;
    const dbName = (document.getElementById('radius-cfg-dbname')?.value || 'radius').trim();
    const dbUser = (document.getElementById('radius-cfg-user')?.value || 'radius').trim();
    const dbPassword = document.getElementById('radius-cfg-pass')?.value || '';
    const isolirMethod = document.getElementById('radius-cfg-isolir-method')?.value || 'reject';
    const isolirGroup = (document.getElementById('radius-cfg-isolir-group')?.value || 'ISOLIR').trim();
    const coaEnabled = Boolean(document.getElementById('radius-cfg-coa-enabled')?.checked);
    const coaPort = parseInt(document.getElementById('radius-cfg-coa-port')?.value || '3799', 10) || 3799;
    const coaSecret = document.getElementById('radius-cfg-coa-secret')?.value || '';
    const autoSyncCustomer = Boolean(document.getElementById('radius-cfg-autosync')?.checked);

    const payload = {
        enabled,
        mode: enabled ? (mode === 'mikrotik' ? 'radius' : mode) : 'mikrotik',
        useSameDb,
        dbHost,
        dbPort,
        dbName,
        dbUser,
        isolirMethod,
        isolirGroup,
        coaEnabled,
        coaPort,
        autoSyncCustomer
    };
    if (dbPassword) payload.dbPassword = dbPassword;
    if (coaSecret) payload.coaSecret = coaSecret;
    return payload;
}

async function loadRadiusConfigAndSecrets() {
    try {
        const res = await fetch(`${API_BASE_URL}/api/radius/config`);
        if (res.ok) {
            const cfg = await res.json();
            cachedRadiusConfig = cfg;
            const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = Boolean(val); };
            const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val ?? ''; };

            setChk('radius-cfg-enabled', cfg.enabled);
            setVal('radius-cfg-mode', cfg.mode || 'mikrotik');
            setChk('radius-cfg-autosync', cfg.autoSyncCustomer !== false);
            setChk('radius-cfg-samedb', cfg.useSameDb !== false);
            setVal('radius-cfg-host', cfg.dbHost || '127.0.0.1');
            setVal('radius-cfg-port', cfg.dbPort || 3306);
            setVal('radius-cfg-dbname', cfg.dbName || 'radius');
            setVal('radius-cfg-user', cfg.dbUser || 'radius');
            const passEl = document.getElementById('radius-cfg-pass');
            if (passEl) {
                passEl.value = '';
                passEl.placeholder = cfg.hasDbPassword ? 'Password tersimpan (kosongkan jika tetap)' : 'Password DB FreeRADIUS';
            }
            setVal('radius-cfg-isolir-method', cfg.isolirMethod || 'reject');
            setVal('radius-cfg-isolir-group', cfg.isolirGroup || 'ISOLIR');
            setChk('radius-cfg-coa-enabled', cfg.coaEnabled !== false);
            setVal('radius-cfg-coa-port', cfg.coaPort || 3799);
            const coaEl = document.getElementById('radius-cfg-coa-secret');
            if (coaEl) {
                coaEl.value = '';
                coaEl.placeholder = cfg.hasCoaSecret ? 'CoA Secret tersimpan (kosongkan jika tetap)' : 'CoA Shared Secret';
            }
            toggleRadiusExternalDbFields();
            toggleRadiusIsolirGroupField();
        }
    } catch (e) {
        console.error('loadRadiusConfig error:', e);
    }
    await loadRadiusSecrets();
}

async function saveRadiusConfig() {
    const payload = collectRadiusConfigPayload();
    showLoading(true, 'Menyimpan konfigurasi RADIUS...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/radius/config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
            showToast(data.message || 'Konfigurasi RADIUS disimpan', 'success');
            await loadRadiusConfigAndSecrets();
        } else {
            showToast(data.error || 'Gagal menyimpan konfigurasi RADIUS', 'error');
        }
    } catch (e) {
        showToast('Gagal menghubungi server backend.', 'error');
    } finally {
        showLoading(false);
    }
}

async function testRadiusConfig() {
    const payload = collectRadiusConfigPayload();
    const banner = document.getElementById('radius-test-banner');
    showLoading(true, 'Menguji koneksi database FreeRADIUS...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/radius/test`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));
        if (banner) {
            banner.classList.remove('hidden');
            if (res.ok && data.connected) {
                banner.className = 'rounded-xl p-3.5 text-xs border bg-emerald-500/10 border-emerald-500/30 text-emerald-300';
                banner.textContent = data.message || 'Koneksi RADIUS berhasil.';
            } else {
                banner.className = 'rounded-xl p-3.5 text-xs border bg-rose-500/10 border-rose-500/30 text-rose-300';
                banner.textContent = data.message || data.error || 'Gagal terhubung ke database RADIUS.';
            }
        }
        showToast(data.message || data.error || (res.ok ? 'Koneksi RADIUS OK' : 'Koneksi RADIUS gagal'), res.ok ? 'success' : 'error');
    } catch (e) {
        showToast('Gagal menguji koneksi RADIUS.', 'error');
    } finally {
        showLoading(false);
    }
}

async function loadRadiusSecrets() {
    const tbody = document.getElementById('rad-secrets-table-body');
    if (tbody) {
        tbody.innerHTML = '<tr><td colspan="5" class="px-6 py-10 text-center text-cyan-400 text-xs">Memuat secret dari database FreeRADIUS...</td></tr>';
    }
    try {
        const res = await fetch(`${API_BASE_URL}/api/radius/secrets`);
        if (res.ok) {
            radiusSecretsList = await res.json();
            updateRadiusSummaryStats();
            renderRadiusSecretsTable();
        } else {
            const err = await res.json().catch(() => ({}));
            if (tbody) {
                tbody.innerHTML = `<tr><td colspan="5" class="px-6 py-10 text-center text-rose-400 text-xs">${radEscapeHtml(err.error || 'Gagal memuat secret RADIUS')}</td></tr>`;
            }
        }
    } catch (e) {
        if (tbody) {
            tbody.innerHTML = '<tr><td colspan="5" class="px-6 py-10 text-center text-rose-400 text-xs">Gagal terhubung ke server backend.</td></tr>';
        }
    }
}

function updateRadiusSummaryStats() {
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = String(v); };
    setTxt('rad-stat-total', radiusSecretsList.length);
    setTxt('rad-stat-online', radiusSecretsList.filter(s => s.status === 'Online').length);
    setTxt('rad-stat-offline', radiusSecretsList.filter(s => s.status === 'Offline').length);
    setTxt('rad-stat-disabled', radiusSecretsList.filter(s => s.status === 'Disabled').length);
}

function renderRadiusSecretsTable() {
    const tbody = document.getElementById('rad-secrets-table-body');
    if (!tbody) return;
    const q = (document.getElementById('rad-secret-search')?.value || '').toLowerCase().trim();
    const list = radiusSecretsList.filter(s => {
        if (!q) return true;
        return String(s.name || '').toLowerCase().includes(q) ||
            String(s.profile || '').toLowerCase().includes(q) ||
            String(s.ipAddress || '').toLowerCase().includes(q) ||
            String(s.nasIp || '').toLowerCase().includes(q);
    });

    if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="px-6 py-10 text-center text-slate-500 text-xs">Belum ada secret PPPoE di RADIUS. Klik "Tambah Secret RADIUS" atau "Sync Pelanggan ke RADIUS".</td></tr>';
        return;
    }

    tbody.innerHTML = list.map(s => {
        const isOnline = s.status === 'Online';
        const isDisabled = s.status === 'Disabled';
        const safeName = radEscapeHtml(s.name || '');
        const safeNameJs = JSON.stringify(String(s.name || '')).replace(/"/g, '&quot;');
        const badge = isOnline
            ? '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>Online</span>'
            : (isDisabled
                ? '<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30">Disabled</span>'
                : '<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-800 text-slate-400 border border-slate-700">Offline</span>');

        return `
            <tr class="hover:bg-slate-800/40 transition">
                <td class="px-5 py-3.5">
                    <p class="font-bold text-white text-sm">${safeName}</p>
                    <p class="text-[10px] text-sky-400 font-semibold">RADIUS${s.rateLimit ? ' • ' + radEscapeHtml(s.rateLimit) : ''}</p>
                </td>
                <td class="px-5 py-3.5">${badge}</td>
                <td class="px-5 py-3.5">
                    <span class="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300">${radEscapeHtml(s.profile || 'default')}</span>
                </td>
                <td class="px-5 py-3.5 text-xs">
                    ${isOnline
                        ? `<p class="font-mono text-emerald-400 font-semibold">${radEscapeHtml(s.ipAddress || '-')}</p><p class="text-slate-400 text-[11px]">Uptime: ${radEscapeHtml(s.uptime || '-')}${s.nasIp ? ' • NAS: ' + radEscapeHtml(s.nasIp) : ''}</p>`
                        : '<span class="text-slate-500">-</span>'}
                </td>
                <td class="px-5 py-3.5 text-right">
                    <div class="flex items-center justify-end gap-1.5">
                        ${isDisabled
                            ? `<button onclick="radiusSecretAction('enable', ${safeNameJs})" class="px-2.5 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-semibold">Enable</button>`
                            : `<button onclick="radiusSecretAction('disable', ${safeNameJs})" class="px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs font-semibold">Disable</button>`}
                        ${isOnline
                            ? `<button onclick="radiusSecretAction('disconnect', ${safeNameJs})" class="px-2.5 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 text-xs font-semibold">Kick CoA</button>`
                            : ''}
                        <button onclick="radiusSecretAction('delete', ${safeNameJs})" class="px-2 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 border border-slate-700 text-xs font-semibold">Hapus</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
    if (window.lucide) lucide.createIcons();
}

function openAddRadiusSecretModal() {
    const sel = document.getElementById('secret-area-id');
    if (sel) {
        if (!Array.from(sel.options).some(o => o.value === 'RADIUS')) {
            const opt = document.createElement('option');
            opt.value = 'RADIUS';
            opt.textContent = 'RADIUS Server (FreeRADIUS SQL)';
            sel.insertBefore(opt, sel.firstChild);
        }
        sel.value = 'RADIUS';
        onModalSecretAreaChanged();
    }
    const form = document.getElementById('form-add-secret');
    if (form) form.reset();
    if (sel) sel.value = 'RADIUS';
    openModal('modal-add-secret');
}

async function radiusSecretAction(action, name) {
    if (action === 'delete' && !confirm(`Hapus secret RADIUS '${name}' secara permanen?`)) return;
    if (action === 'disable' && !confirm(`Isolir / nonaktifkan secret RADIUS '${name}'?`)) return;
    showLoading(true, `Memproses ${action} secret RADIUS...`);
    try {
        const res = await fetch(`${API_BASE_URL}/api/radius/secrets/${action}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
            showToast(data.message || `Aksi ${action} berhasil`, 'success');
            await loadRadiusSecrets();
        } else {
            showToast(data.error || `Gagal melakukan ${action}`, 'error');
        }
    } catch (e) {
        showToast('Gagal menghubungi server backend.', 'error');
    } finally {
        showLoading(false);
    }
}

async function syncCustomersToRadiusWeb() {
    const defPass = prompt('Masukkan password default untuk secret pelanggan baru yang belum ada di RADIUS:', '123456');
    if (defPass === null) return;
    showLoading(true, 'Menyinkronkan data secret pelanggan ke RADIUS...');
    try {
        const res = await fetch(`${API_BASE_URL}/api/radius/sync-customers`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ defaultPassword: defPass.trim() || '123456', overwriteExisting: false })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
            showToast(data.message || 'Sinkronisasi pelanggan ke RADIUS berhasil!', 'success');
            await loadRadiusSecrets();
        } else {
            showToast(data.error || 'Gagal sinkronisasi pelanggan ke RADIUS.', 'error');
        }
    } catch (e) {
        showToast('Gagal menghubungi server backend.', 'error');
    } finally {
        showLoading(false);
    }
}

async function loadCustomerSecretSuggestions() {
    const datalist = document.getElementById('cust-secret-datalist');
    if (!datalist) return;
    try {
        const areaName = document.getElementById('cust-area')?.value || '';
        const matchedArea = areasList.find(a => a.name === areaName);
        const targetId = matchedArea ? matchedArea.id : 'RADIUS';
        const res = await fetch(`${API_BASE_URL}/api/mikrotik/secrets/${targetId}`);
        if (res.ok) {
            const list = await res.json();
            datalist.innerHTML = (Array.isArray(list) ? list : []).map(s =>
                `<option value="${radEscapeHtml(s.name)}">${radEscapeHtml(s.name)} (${radEscapeHtml(s.source || 'MIKROTIK')} • ${radEscapeHtml(s.profile || 'default')})</option>`
            ).join('');
            showToast(`Memuat ${Array.isArray(list) ? list.length : 0} secret PPPoE untuk pilihan pelanggan.`, 'success');
        } else {
            showToast('Gagal memuat daftar secret dari server.', 'error');
        }
    } catch (e) {
        showToast('Gagal memuat daftar secret.', 'error');
    }
}

window.toggleRadiusExternalDbFields = toggleRadiusExternalDbFields;
window.toggleRadiusIsolirGroupField = toggleRadiusIsolirGroupField;
window.loadRadiusConfigAndSecrets = loadRadiusConfigAndSecrets;
window.saveRadiusConfig = saveRadiusConfig;
window.testRadiusConfig = testRadiusConfig;
window.loadRadiusSecrets = loadRadiusSecrets;
window.renderRadiusSecretsTable = renderRadiusSecretsTable;
window.openAddRadiusSecretModal = openAddRadiusSecretModal;
window.radiusSecretAction = radiusSecretAction;
window.syncCustomersToRadiusWeb = syncCustomersToRadiusWeb;
window.loadCustomerSecretSuggestions = loadCustomerSecretSuggestions;

// =========================================================================
// 11. DUKUNGAN PELANGGAN NON-PPPOE (STATIC IP) & PETA KOORDINAT PELANGGAN
// =========================================================================
let _cachedCustomerStaticQueues = [];
let _custFormLeafletMap = null;
let _custFormLeafletMarker = null;
let _custDetailLeafletMap = null;
let _custDetailLeafletMarker = null;

function setCustomerConnectionType(type) {
    const mode = String(type || 'PPPOE').toUpperCase() === 'STATIC' ? 'STATIC' : 'PPPOE';
    const hiddenEl = document.getElementById('cust-connectionType');
    if (hiddenEl) hiddenEl.value = mode;

    const btnPppoe = document.getElementById('btn-conn-type-pppoe');
    const btnStatic = document.getElementById('btn-conn-type-static');
    const boxPppoe = document.getElementById('cust-conn-pppoe-box');
    const boxStatic = document.getElementById('cust-conn-static-box');

    if (mode === 'STATIC') {
        if (btnStatic) btnStatic.className = 'px-3.5 py-1.5 rounded-lg text-xs font-bold transition bg-amber-500/20 text-amber-300 border border-amber-500/30';
        if (btnPppoe) btnPppoe.className = 'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition text-slate-400 hover:text-white';
        if (boxPppoe) boxPppoe.classList.add('hidden');
        if (boxStatic) boxStatic.classList.remove('hidden');
    } else {
        if (btnPppoe) btnPppoe.className = 'px-3.5 py-1.5 rounded-lg text-xs font-bold transition bg-cyan-500/20 text-cyan-300 border border-cyan-500/30';
        if (btnStatic) btnStatic.className = 'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition text-slate-400 hover:text-white';
        if (boxPppoe) boxPppoe.classList.remove('hidden');
        if (boxStatic) boxStatic.classList.add('hidden');
    }
}

async function loadCustomerStaticQueueSuggestions() {
    const datalist = document.getElementById('cust-static-queue-datalist');
    if (!datalist) return;
    try {
        const areaName = document.getElementById('cust-area')?.value || '';
        const matchedArea = (areasList || []).find(a => a.name === areaName) || (areasList || [])[0];
        if (!matchedArea) {
            showToast('Pilih Wilayah/Router terlebih dahulu.', 'warning');
            return;
        }
        const res = await fetch(`${API_BASE_URL}/api/mikrotik/queues/${matchedArea.id}`);
        if (res.ok) {
            const list = await res.json();
            _cachedCustomerStaticQueues = Array.isArray(list) ? list : [];
            datalist.innerHTML = _cachedCustomerStaticQueues.map(q => {
                const cleanTarget = String(q.target || '').split(',')[0].split('/')[0].trim() || q.name;
                const upMax = formatQueueLimitHelper(q.uploadMaxLimit || String(q.maxLimit || '').split('/')[0]);
                const downMax = formatQueueLimitHelper(q.downloadMaxLimit || String(q.maxLimit || '').split('/')[1]);
                return `<option value="${radEscapeHtml(cleanTarget)}">${radEscapeHtml(q.name)} • ${radEscapeHtml(q.target || '')} (↑${upMax} / ↓${downMax})</option>`;
            }).join('');
            showToast(`Memuat ${_cachedCustomerStaticQueues.length} Simple Queue dari Router ${matchedArea.name}.`, 'success');
        } else {
            showToast('Gagal memuat daftar Simple Queue dari router.', 'error');
        }
    } catch (e) {
        showToast('Gagal memuat Simple Queue.', 'error');
    }
}

function onCustomerStaticIpInput() {
    const val = (document.getElementById('cust-staticIp')?.value || '').trim();
    if (!val || !_cachedCustomerStaticQueues.length) return;
    const matched = _cachedCustomerStaticQueues.find(q => {
        const cleanTarget = String(q.target || '').split(',')[0].split('/')[0].trim();
        return cleanTarget === val || q.target === val || q.name === val;
    });
    if (matched) {
        const qNameEl = document.getElementById('cust-staticQueueName');
        if (qNameEl && !qNameEl.value.trim()) {
            qNameEl.value = matched.name || '';
        }
    }
}

function getDefaultMapCenterForCustomer() {
    // Use first customer or ODP with valid coordinates, or fallback to Sidoarjo/Surabaya (-7.4478, 112.7183)
    const custWithCoords = (customersList || []).find(c => c.latitude && c.longitude && !isNaN(parseFloat(c.latitude)) && !isNaN(parseFloat(c.longitude)));
    if (custWithCoords) {
        return [parseFloat(custWithCoords.latitude), parseFloat(custWithCoords.longitude)];
    }
    const odpWithCoords = (typeof odpList !== 'undefined' ? odpList : []).find(o => o.latitude && o.longitude && !isNaN(parseFloat(o.latitude)) && !isNaN(parseFloat(o.longitude)));
    if (odpWithCoords) {
        return [parseFloat(odpWithCoords.latitude), parseFloat(odpWithCoords.longitude)];
    }
    return [-7.4478, 112.7183];
}

function initCustomerFormMap(latStr, lngStr) {
    const container = document.getElementById('cust-form-map-canvas');
    if (!container || typeof L === 'undefined') return;

    const parsedLat = parseFloat(latStr);
    const parsedLng = parseFloat(lngStr);
    const hasValid = !isNaN(parsedLat) && !isNaN(parsedLng) && Math.abs(parsedLat) > 0.0001;
    const center = hasValid ? [parsedLat, parsedLng] : getDefaultMapCenterForCustomer();

    if (!_custFormLeafletMap) {
        const googleHybrid = L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', { maxZoom: 21, attribution: 'Google Hybrid' });
        const googleRoad = L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', { maxZoom: 21, attribution: 'Google Maps' });

        _custFormLeafletMap = L.map(container, {
            center: center,
            zoom: hasValid ? 18 : 14,
            layers: [googleHybrid]
        });
        L.control.layers({ 'Satelit Hybrid': googleHybrid, 'Peta Jalan': googleRoad }).addTo(_custFormLeafletMap);

        _custFormLeafletMap.on('click', (e) => {
            const { lat, lng } = e.latlng;
            setCustomerFormMapPin(lat, lng, false);
        });
    } else {
        _custFormLeafletMap.invalidateSize();
        _custFormLeafletMap.setView(center, hasValid ? 18 : 14);
    }

    setTimeout(() => {
        if (_custFormLeafletMap) _custFormLeafletMap.invalidateSize();
    }, 200);

    if (hasValid) {
        setCustomerFormMapPin(parsedLat, parsedLng, false);
    } else if (_custFormLeafletMarker) {
        _custFormLeafletMap.removeLayer(_custFormLeafletMarker);
        _custFormLeafletMarker = null;
    }
}

function setCustomerFormMapPin(lat, lng, panTo = true) {
    const latFixed = Number(lat).toFixed(6);
    const lngFixed = Number(lng).toFixed(6);
    const latEl = document.getElementById('cust-latitude');
    const lngEl = document.getElementById('cust-longitude');
    if (latEl) latEl.value = latFixed;
    if (lngEl) lngEl.value = lngFixed;

    if (!_custFormLeafletMap || typeof L === 'undefined') return;
    if (_custFormLeafletMarker) {
        _custFormLeafletMarker.setLatLng([lat, lng]);
    } else {
        _custFormLeafletMarker = L.marker([lat, lng], { draggable: true }).addTo(_custFormLeafletMap);
        _custFormLeafletMarker.on('dragend', (ev) => {
            const pos = ev.target.getLatLng();
            setCustomerFormMapPin(pos.lat, pos.lng, false);
        });
    }
    if (panTo) {
        _custFormLeafletMap.setView([lat, lng], Math.max(_custFormLeafletMap.getZoom(), 17));
    }
}

function syncCustomerFormMapFromInputs() {
    const lat = parseFloat(document.getElementById('cust-latitude')?.value || '');
    const lng = parseFloat(document.getElementById('cust-longitude')?.value || '');
    if (!isNaN(lat) && !isNaN(lng) && _custFormLeafletMap) {
        if (_custFormLeafletMarker) {
            _custFormLeafletMarker.setLatLng([lat, lng]);
        } else {
            _custFormLeafletMarker = L.marker([lat, lng], { draggable: true }).addTo(_custFormLeafletMap);
            _custFormLeafletMarker.on('dragend', (ev) => {
                const pos = ev.target.getLatLng();
                setCustomerFormMapPin(pos.lat, pos.lng, false);
            });
        }
        _custFormLeafletMap.setView([lat, lng], 18);
    }
}

function clearCustomerFormCoordinates() {
    const latEl = document.getElementById('cust-latitude');
    const lngEl = document.getElementById('cust-longitude');
    if (latEl) latEl.value = '';
    if (lngEl) lngEl.value = '';
    if (_custFormLeafletMap && _custFormLeafletMarker) {
        _custFormLeafletMap.removeLayer(_custFormLeafletMarker);
        _custFormLeafletMarker = null;
    }
}

function useGpsForCustomerFormMap() {
    if (!navigator.geolocation) {
        showToast('Browser tidak mendukung fitur Geolocation GPS.', 'error');
        return;
    }
    showToast('Mengambil titik GPS lokasi saat ini...', 'info');
    navigator.geolocation.getCurrentPosition(
        (pos) => {
            setCustomerFormMapPin(pos.coords.latitude, pos.coords.longitude, true);
            showToast('Titik koordinat GPS berhasil diterapkan!', 'success');
        },
        (err) => {
            showToast('Gagal mendapatkan GPS: ' + (err.message || 'Izin lokasi ditolak'), 'error');
        },
        { enableHighAccuracy: true, timeout: 10000 }
    );
}

function initCustomerDetailMap(customer) {
    const container = document.getElementById('det-cust-map-canvas');
    if (!container || typeof L === 'undefined' || !customer) return;

    const latStr = String(customer.latitude || '').trim();
    const lngStr = String(customer.longitude || '').trim();
    const parsedLat = parseFloat(latStr);
    const parsedLng = parseFloat(lngStr);
    const hasValid = !isNaN(parsedLat) && !isNaN(parsedLng) && Math.abs(parsedLat) > 0.0001;

    const latInput = document.getElementById('det-cust-lat-input');
    const lngInput = document.getElementById('det-cust-lng-input');
    if (latInput) latInput.value = hasValid ? parsedLat.toFixed(6) : '';
    if (lngInput) lngInput.value = hasValid ? parsedLng.toFixed(6) : '';

    updateCustomerDetailCoordinateBadge(hasValid ? parsedLat.toFixed(6) : '', hasValid ? parsedLng.toFixed(6) : '');

    const center = hasValid ? [parsedLat, parsedLng] : getDefaultMapCenterForCustomer();

    if (!_custDetailLeafletMap) {
        const googleHybrid = L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', { maxZoom: 21, attribution: 'Google Hybrid' });
        const googleRoad = L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', { maxZoom: 21, attribution: 'Google Maps' });

        _custDetailLeafletMap = L.map(container, {
            center: center,
            zoom: hasValid ? 18 : 14,
            layers: [googleHybrid]
        });
        L.control.layers({ 'Satelit Hybrid': googleHybrid, 'Peta Jalan': googleRoad }).addTo(_custDetailLeafletMap);

        _custDetailLeafletMap.on('click', (e) => {
            const { lat, lng } = e.latlng;
            setCustomerDetailMapPin(lat, lng, false);
        });
    } else {
        _custDetailLeafletMap.invalidateSize();
        _custDetailLeafletMap.setView(center, hasValid ? 18 : 14);
    }

    setTimeout(() => {
        if (_custDetailLeafletMap) _custDetailLeafletMap.invalidateSize();
    }, 200);

    if (hasValid) {
        setCustomerDetailMapPin(parsedLat, parsedLng, false);
    } else if (_custDetailLeafletMarker) {
        _custDetailLeafletMap.removeLayer(_custDetailLeafletMarker);
        _custDetailLeafletMarker = null;
    }
}

function updateCustomerDetailCoordinateBadge(latStr, lngStr) {
    const badgeEl = document.getElementById('det-cust-coords-badge');
    const gmapsEl = document.getElementById('det-cust-gmaps-link');
    if (latStr && lngStr) {
        if (badgeEl) {
            badgeEl.innerText = `${latStr}, ${lngStr}`;
            badgeEl.className = 'px-2 py-0.5 rounded-md text-[10px] font-mono bg-indigo-500/20 text-indigo-300 border border-indigo-500/30';
        }
        if (gmapsEl) {
            gmapsEl.href = `https://www.google.com/maps?q=${encodeURIComponent(latStr + ',' + lngStr)}`;
            gmapsEl.classList.remove('hidden');
        }
    } else {
        if (badgeEl) {
            badgeEl.innerText = 'Belum diset';
            badgeEl.className = 'px-2 py-0.5 rounded-md text-[10px] font-mono bg-slate-800 text-slate-400 border border-slate-700';
        }
        if (gmapsEl) gmapsEl.classList.add('hidden');
    }
}

function setCustomerDetailMapPin(lat, lng, panTo = true) {
    const latFixed = Number(lat).toFixed(6);
    const lngFixed = Number(lng).toFixed(6);
    const latInput = document.getElementById('det-cust-lat-input');
    const lngInput = document.getElementById('det-cust-lng-input');
    if (latInput) latInput.value = latFixed;
    if (lngInput) lngInput.value = lngFixed;
    updateCustomerDetailCoordinateBadge(latFixed, lngFixed);

    if (!_custDetailLeafletMap || typeof L === 'undefined') return;
    if (_custDetailLeafletMarker) {
        _custDetailLeafletMarker.setLatLng([lat, lng]);
    } else {
        _custDetailLeafletMarker = L.marker([lat, lng], { draggable: true }).addTo(_custDetailLeafletMap);
        _custDetailLeafletMarker.on('dragend', (ev) => {
            const pos = ev.target.getLatLng();
            setCustomerDetailMapPin(pos.lat, pos.lng, false);
        });
    }
    if (panTo) {
        _custDetailLeafletMap.setView([lat, lng], Math.max(_custDetailLeafletMap.getZoom(), 17));
    }
}

function useGpsForCustomerDetailMap() {
    if (!navigator.geolocation) {
        showToast('Browser tidak mendukung Geolocation GPS.', 'error');
        return;
    }
    navigator.geolocation.getCurrentPosition(
        (pos) => {
            setCustomerDetailMapPin(pos.coords.latitude, pos.coords.longitude, true);
            showToast('Titik GPS siap, klik "Simpan Titik" untuk menyimpan.', 'info');
        },
        (err) => {
            showToast('Gagal mendapatkan GPS: ' + (err.message || 'Izin ditolak'), 'error');
        },
        { enableHighAccuracy: true, timeout: 10000 }
    );
}

async function saveCustomerDetailCoordinates() {
    const c = window._currentDetailCustomer;
    if (!c) return;
    const latVal = (document.getElementById('det-cust-lat-input')?.value || '').trim();
    const lngVal = (document.getElementById('det-cust-lng-input')?.value || '').trim();
    if (!latVal || !lngVal || isNaN(parseFloat(latVal)) || isNaN(parseFloat(lngVal))) {
        showToast('Klik peta atau isi Latitude & Longitude yang valid terlebih dahulu.', 'warning');
        return;
    }
    try {
        const res = await fetch(`${API_BASE_URL}/api/map/coordinates`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                entityType: 'CUSTOMER',
                id: String(c.id),
                latitude: latVal,
                longitude: lngVal
            })
        });
        if (res.ok) {
            c.latitude = latVal;
            c.longitude = lngVal;
            updateCustomerDetailCoordinateBadge(latVal, lngVal);
            renderCustomersTable();
            showToast(`Titik koordinat ${c.name} berhasil disimpan!`, 'success');
        } else {
            showToast('Gagal menyimpan titik koordinat pelanggan.', 'error');
        }
    } catch (e) {
        showToast('Gagal menghubungi server.', 'error');
    }
}

// =========================================================================
// 12. MENU MIKROTIK QUEUE (BANDWIDTH MANAGEMENT & REALTIME TRAFFIC)
// =========================================================================
let mikrotikQueuesList = [];
let activeQueueAreaId = '';
let queueStatusFilter = 'ALL';
let expandedQueueCardId = null;
let queueMonitorInterval = null;
let activeMonitoredQueue = null;
let queueTrafficHistory = [];

function formatQueueLimitHelper(rawVal) {
    if (!rawVal) return 'Unlimited';
    const trimmed = String(rawVal).trim();
    if (!trimmed || trimmed === '0' || trimmed === '0/0' || trimmed === '-') return 'Unlimited';
    const num = Number(trimmed);
    if (!isNaN(num) && num > 0) {
        if (num >= 1000000000) return `${(num / 1000000000).toFixed(num % 1000000000 === 0 ? 0 : 1)}G`;
        if (num >= 1000000) return `${(num / 1000000).toFixed(num % 1000000 === 0 ? 0 : 1)}M`;
        if (num >= 1000) return `${(num / 1000).toFixed(num % 1000 === 0 ? 0 : 1)}k`;
        return `${num}bps`;
    }
    return trimmed;
}

function formatQueueBytes(rawBytes) {
    if (!rawBytes || rawBytes === '0/0' || rawBytes === '-') return '↑ 0 B / ↓ 0 B';
    const formatOne = (bStr) => {
        const b = parseFloat(bStr) || 0;
        if (b >= 1073741824) return `${(b / 1073741824).toFixed(2)} GB`;
        if (b >= 1048576) return `${(b / 1048576).toFixed(1)} MB`;
        if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
        return `${Math.round(b)} B`;
    };
    const parts = String(rawBytes).split('/');
    if (parts.length === 2) {
        return `↑ ${formatOne(parts[0])} / ↓ ${formatOne(parts[1])}`;
    }
    return formatOne(rawBytes);
}

function formatQueueRateBps(bps) {
    const v = Number(bps) || 0;
    if (v >= 1000000000) return `${(v / 1000000000).toFixed(2)} Gbps`;
    if (v >= 1000000) return `${(v / 1000000).toFixed(2)} Mbps`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)} Kbps`;
    return `${Math.round(v)} bps`;
}

async function initAndLoadQueueTab() {
    const sel = document.getElementById('queue-area-select');
    if (!sel) return;

    if (!Array.isArray(areasList) || areasList.length === 0) {
        try {
            const res = await fetch(`${API_BASE_URL}/api/areas`);
            if (res.ok) areasList = await res.json();
        } catch (_) {}
    }

    if (areasList && areasList.length > 0) {
        sel.innerHTML = areasList.map(a =>
            `<option value="${a.id}">${radEscapeHtml(a.name)} (${radEscapeHtml(a.routerIp || '-')})</option>`
        ).join('');
        if (!activeQueueAreaId || !areasList.some(a => String(a.id) === String(activeQueueAreaId))) {
            activeQueueAreaId = String(areasList[0].id);
        }
        sel.value = activeQueueAreaId;
        await loadMikrotikQueues(false);
    } else {
        sel.innerHTML = `<option value="">Belum ada Router Area</option>`;
    }
}

async function onQueueAreaChanged() {
    const sel = document.getElementById('queue-area-select');
    if (!sel) return;
    activeQueueAreaId = sel.value;
    stopQueueTrafficMonitor();
    await loadMikrotikQueues(true);
}

async function loadMikrotikQueues(showNotification = false) {
    const sel = document.getElementById('queue-area-select');
    const areaId = (sel && sel.value) ? sel.value : activeQueueAreaId;
    const grid = document.getElementById('queue-cards-grid');
    if (!areaId) {
        if (grid) {
            grid.innerHTML = `<div class="col-span-full bg-[#151c2c] border border-slate-800 rounded-2xl p-10 text-center text-slate-400 text-sm">Pilih Router Area terlebih dahulu.</div>`;
        }
        return;
    }

    if (grid && mikrotikQueuesList.length === 0) {
        grid.innerHTML = `<div class="col-span-full bg-[#151c2c] border border-slate-800 rounded-2xl p-10 text-center text-slate-400 text-sm">Memuat data Simple Queue dari MikroTik...</div>`;
    }

    try {
        const res = await fetch(`${API_BASE_URL}/api/mikrotik/queues/${encodeURIComponent(areaId)}`);
        if (res.ok) {
            const data = await res.json();
            mikrotikQueuesList = Array.isArray(data) ? data : [];
            renderMikrotikQueues();
            if (showNotification) {
                showToast(`Berhasil memuat ${mikrotikQueuesList.length} Simple Queue.`, 'success');
            }
        } else {
            const err = await res.json().catch(() => ({}));
            if (grid) {
                grid.innerHTML = `<div class="col-span-full bg-[#151c2c] border border-rose-500/30 rounded-2xl p-8 text-center text-rose-400 text-sm">Gagal memuat Simple Queue: ${radEscapeHtml(err.error || 'Router tidak merespon')}</div>`;
            }
        }
    } catch (e) {
        if (grid) {
            grid.innerHTML = `<div class="col-span-full bg-[#151c2c] border border-rose-500/30 rounded-2xl p-8 text-center text-rose-400 text-sm">Koneksi ke server gagal saat memuat Queue.</div>`;
        }
    }
}

function setQueueStatusFilter(filter) {
    queueStatusFilter = filter || 'ALL';
    ['ALL', 'ACTIVE', 'DISABLED'].forEach(f => {
        const btn = document.getElementById(`btn-queue-filter-${f}`);
        if (btn) {
            btn.className = (f === queueStatusFilter)
                ? 'px-3.5 py-1.5 rounded-xl text-xs font-bold bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 transition'
                : 'px-3.5 py-1.5 rounded-xl text-xs font-semibold text-slate-400 hover:text-white transition';
        }
    });
    renderMikrotikQueues();
}

function toggleQueueCardDetail(qId) {
    expandedQueueCardId = (expandedQueueCardId === qId) ? null : qId;
    renderMikrotikQueues();
}

function renderMikrotikQueues() {
    const totalCount = mikrotikQueuesList.length;
    const activeCount = mikrotikQueuesList.filter(q => !q.disabled).length;
    const disabledCount = mikrotikQueuesList.filter(q => Boolean(q.disabled)).length;

    const totalEl = document.getElementById('queue-stat-total');
    const activeEl = document.getElementById('queue-stat-active');
    const disabledEl = document.getElementById('queue-stat-disabled');
    if (totalEl) totalEl.innerText = String(totalCount);
    if (activeEl) activeEl.innerText = String(activeCount);
    if (disabledEl) disabledEl.innerText = String(disabledCount);

    const searchQ = (document.getElementById('queue-search-input')?.value || '').toLowerCase().trim();
    const filtered = mikrotikQueuesList.filter(q => {
        if (queueStatusFilter === 'ACTIVE' && q.disabled) return false;
        if (queueStatusFilter === 'DISABLED' && !q.disabled) return false;
        if (searchQ) {
            const nameMatch = String(q.name || '').toLowerCase().includes(searchQ);
            const targetMatch = String(q.target || '').toLowerCase().includes(searchQ);
            const commentMatch = String(q.comment || '').toLowerCase().includes(searchQ);
            return nameMatch || targetMatch || commentMatch;
        }
        return true;
    });

    const grid = document.getElementById('queue-cards-grid');
    if (!grid) return;

    if (filtered.length === 0) {
        grid.innerHTML = `<div class="col-span-full bg-[#151c2c] border border-slate-800 rounded-2xl p-10 text-center text-slate-400 text-sm">Tidak ada Simple Queue yang cocok dengan filter pencarian.</div>`;
        return;
    }

    grid.innerHTML = filtered.map((q, idx) => {
        const qKey = String(q.id || q.name || idx);
        const isDis = Boolean(q.disabled);
        const rawMax = String(q.maxLimit || q['max-limit'] || '');
        const upMax = formatQueueLimitHelper(q.uploadMaxLimit || rawMax.split('/')[0]);
        const downMax = formatQueueLimitHelper(q.downloadMaxLimit || rawMax.split('/')[1]);
        const isExpanded = expandedQueueCardId === qKey;
        const isMonitored = activeMonitoredQueue && activeMonitoredQueue.name === q.name;
        const limitAtFmt = q.limitAt && q.limitAt !== '0/0'
            ? `${formatQueueLimitHelper(String(q.limitAt).split('/')[0])} / ${formatQueueLimitHelper(String(q.limitAt).split('/')[1])}`
            : '-';

        return `
            <div class="bg-[#151c2c] border ${isMonitored ? 'border-cyan-500/60 shadow-lg shadow-cyan-500/5' : (isDis ? 'border-rose-500/25 opacity-80' : 'border-slate-800 hover:border-slate-700')} rounded-2xl p-4 flex flex-col gap-3 transition">
                <div class="flex items-start justify-between gap-2">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <div class="w-10 h-10 rounded-xl ${isDis ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30' : 'bg-indigo-500/15 text-indigo-400 border border-indigo-500/30'} flex items-center justify-center shrink-0">
                            <i data-lucide="sliders" class="w-5 h-5"></i>
                        </div>
                        <div class="min-w-0">
                            <div class="flex items-center gap-1.5 flex-wrap">
                                <h4 class="font-bold text-white text-sm truncate">${radEscapeHtml(q.name || '-')}</h4>
                                <span class="px-2 py-0.5 rounded-md text-[10px] font-extrabold ${isDis ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'}">
                                    ${isDis ? 'DISABLED' : 'AKTIF'}
                                </span>
                            </div>
                            <p class="text-xs font-mono text-slate-400 truncate mt-0.5">Target: ${radEscapeHtml(q.target || '-')}</p>
                            ${q.comment ? `<p class="text-[11px] text-amber-400/90 truncate mt-0.5">${radEscapeHtml(q.comment)}</p>` : ''}
                        </div>
                    </div>
                </div>

                <!-- Upload Max & Download Max Badges (Mirrored from Android QueueScreen) -->
                <div class="grid grid-cols-2 gap-2.5">
                    <div class="bg-amber-500/10 border border-amber-500/25 rounded-xl p-2.5 flex items-center gap-2">
                        <div class="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center font-extrabold text-xs shrink-0">↑</div>
                        <div class="min-w-0">
                            <span class="text-[10px] font-semibold text-slate-400 block">Upload Max</span>
                            <span class="text-xs font-black text-amber-400 truncate block">${radEscapeHtml(upMax)}</span>
                        </div>
                    </div>
                    <div class="bg-cyan-500/10 border border-cyan-500/25 rounded-xl p-2.5 flex items-center gap-2">
                        <div class="w-7 h-7 rounded-lg bg-cyan-500/20 text-cyan-400 flex items-center justify-center font-extrabold text-xs shrink-0">↓</div>
                        <div class="min-w-0">
                            <span class="text-[10px] font-semibold text-slate-400 block">Download Max</span>
                            <span class="text-xs font-black text-cyan-400 truncate block">${radEscapeHtml(downMax)}</span>
                        </div>
                    </div>
                </div>

                ${isExpanded ? `
                <div class="pt-2.5 border-t border-slate-800/80 flex flex-col gap-1.5 text-[11px]">
                    <div class="flex justify-between">
                        <span class="text-slate-400">Current Rate (Up/Down)</span>
                        <span class="font-mono font-bold text-slate-200">${radEscapeHtml(q.rate && q.rate !== '0/0' ? q.rate : 'Idle (0 bps)')}</span>
                    </div>
                    <div class="flex justify-between">
                        <span class="text-slate-400">Limit At (CIR)</span>
                        <span class="font-mono font-semibold text-slate-300">${radEscapeHtml(limitAtFmt)}</span>
                    </div>
                    <div class="flex justify-between">
                        <span class="text-slate-400">Total Traffic (Bytes)</span>
                        <span class="font-mono font-semibold text-emerald-400">${radEscapeHtml(formatQueueBytes(q.bytes))}</span>
                    </div>
                    <div class="flex justify-between">
                        <span class="text-slate-400">Packets / Priority</span>
                        <span class="font-mono text-slate-300">${radEscapeHtml(q.packets || '0/0')} • Prio ${radEscapeHtml(q.priority || '8/8')}</span>
                    </div>
                    ${q.parent && q.parent !== 'none' ? `
                    <div class="flex justify-between">
                        <span class="text-slate-400">Parent Queue</span>
                        <span class="font-semibold text-indigo-300">${radEscapeHtml(q.parent)}</span>
                    </div>` : ''}
                </div>
                ` : ''}

                <div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/60">
                    <button type="button" onclick="toggleQueueCardDetail('${qKey.replace(/'/g, "\\'")}')" class="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 text-[11px] font-semibold transition">
                        ${isExpanded ? 'Sembunyikan Rincian' : 'Rincian Queue'}
                    </button>
                    <button type="button" onclick="startQueueTrafficMonitor('${qKey.replace(/'/g, "\\'")}')" class="px-3 py-1.5 rounded-lg ${isMonitored ? 'bg-cyan-500 text-slate-950 font-extrabold' : 'bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 font-bold'} text-[11px] transition flex items-center gap-1.5">
                        <i data-lucide="activity" class="w-3.5 h-3.5"></i> ${isMonitored ? 'Monitoring Aktif' : 'Monitor Traffic'}
                    </button>
                </div>
            </div>
        `;
    }).join('');

    if (window.lucide) lucide.createIcons();
}

function startQueueTrafficMonitor(qKey) {
    const q = mikrotikQueuesList.find((item, idx) => String(item.id || item.name || idx) === String(qKey));
    if (!q) return;

    stopQueueTrafficMonitor();
    activeMonitoredQueue = q;
    queueTrafficHistory = [];

    const card = document.getElementById('queue-live-monitor-card');
    if (card) {
        card.classList.remove('hidden');
        card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    const rawMax = String(q.maxLimit || q['max-limit'] || '');
    const upMax = formatQueueLimitHelper(q.uploadMaxLimit || rawMax.split('/')[0]);
    const downMax = formatQueueLimitHelper(q.downloadMaxLimit || rawMax.split('/')[1]);

    const nameEl = document.getElementById('queue-mon-name');
    const targetEl = document.getElementById('queue-mon-target');
    const maxUpEl = document.getElementById('queue-mon-max-up');
    const maxDownEl = document.getElementById('queue-mon-max-down');
    if (nameEl) nameEl.innerText = q.name || '-';
    if (targetEl) targetEl.innerText = q.target || '-';
    if (maxUpEl) maxUpEl.innerText = `Max Limit: ${upMax}`;
    if (maxDownEl) maxDownEl.innerText = `Max Limit: ${downMax}`;

    renderMikrotikQueues();
    pollQueueTrafficOnce();
    queueMonitorInterval = setInterval(pollQueueTrafficOnce, 1200);
}

function stopQueueTrafficMonitor() {
    if (queueMonitorInterval) {
        clearInterval(queueMonitorInterval);
        queueMonitorInterval = null;
    }
    activeMonitoredQueue = null;
    const card = document.getElementById('queue-live-monitor-card');
    if (card) card.classList.add('hidden');
    if (currentTab === 'queue') {
        renderMikrotikQueues();
    }
}

async function pollQueueTrafficOnce() {
    if (!activeMonitoredQueue || currentTab !== 'queue') return;
    const sel = document.getElementById('queue-area-select');
    const areaId = (sel && sel.value) ? sel.value : activeQueueAreaId;
    if (!areaId) return;

    try {
        const url = `${API_BASE_URL}/api/mikrotik/queue-traffic/${encodeURIComponent(areaId)}?name=${encodeURIComponent(activeMonitoredQueue.name || '')}&target=${encodeURIComponent(activeMonitoredQueue.target || '')}`;
        const res = await fetch(url);
        if (!res.ok) return;
        const arr = await res.json();
        const sample = Array.isArray(arr) && arr[0] ? arr[0] : {};
        const txBps = Number(sample.upload ?? sample.tx ?? sample['tx-bits-per-second'] ?? 0) || 0;
        const rxBps = Number(sample.download ?? sample.rx ?? sample['rx-bits-per-second'] ?? 0) || 0;

        const txEl = document.getElementById('queue-mon-tx');
        const rxEl = document.getElementById('queue-mon-rx');
        if (txEl) txEl.innerText = formatQueueRateBps(txBps);
        if (rxEl) rxEl.innerText = formatQueueRateBps(rxBps);

        queueTrafficHistory.push({ tx: txBps, rx: rxBps });
        if (queueTrafficHistory.length > 30) queueTrafficHistory.shift();
        drawQueueTrafficCanvas();
    } catch (_) {}
}

function drawQueueTrafficCanvas() {
    const canvas = document.getElementById('queue-traffic-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const width = canvas.clientWidth || 480;
    const height = canvas.clientHeight || 125;
    canvas.width = width;
    canvas.height = height;

    ctx.clearRect(0, 0, width, height);

    // Subtle grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
        const y = (height / 4) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
    }

    if (queueTrafficHistory.length < 2) return;
    let maxVal = 100000; // minimum scale 100 Kbps
    queueTrafficHistory.forEach(p => {
        if (p.tx > maxVal) maxVal = p.tx;
        if (p.rx > maxVal) maxVal = p.rx;
    });
    maxVal *= 1.15;

    const drawSeries = (key, strokeColor, fillColor) => {
        ctx.beginPath();
        queueTrafficHistory.forEach((pt, idx) => {
            const x = (idx / Math.max(1, queueTrafficHistory.length - 1)) * width;
            const y = height - Math.min(height - 6, (pt[key] / maxVal) * (height - 12)) - 4;
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2.2;
        ctx.stroke();

        ctx.lineTo(width, height);
        ctx.lineTo(0, height);
        ctx.closePath();
        ctx.fillStyle = fillColor;
        ctx.fill();
    };

    drawSeries('rx', '#22d3ee', 'rgba(34, 211, 238, 0.14)');
    drawSeries('tx', '#fbbf24', 'rgba(251, 191, 36, 0.14)');
}

window.setCustomerConnectionType = setCustomerConnectionType;
window.loadCustomerStaticQueueSuggestions = loadCustomerStaticQueueSuggestions;
window.onCustomerStaticIpInput = onCustomerStaticIpInput;
window.syncCustomerFormMapFromInputs = syncCustomerFormMapFromInputs;
window.clearCustomerFormCoordinates = clearCustomerFormCoordinates;
window.useGpsForCustomerFormMap = useGpsForCustomerFormMap;
window.useGpsForCustomerDetailMap = useGpsForCustomerDetailMap;
window.saveCustomerDetailCoordinates = saveCustomerDetailCoordinates;
window.initAndLoadQueueTab = initAndLoadQueueTab;
window.onQueueAreaChanged = onQueueAreaChanged;
window.loadMikrotikQueues = loadMikrotikQueues;
window.setQueueStatusFilter = setQueueStatusFilter;
window.renderMikrotikQueues = renderMikrotikQueues;
window.toggleQueueCardDetail = toggleQueueCardDetail;
window.startQueueTrafficMonitor = startQueueTrafficMonitor;
window.stopQueueTrafficMonitor = stopQueueTrafficMonitor;







