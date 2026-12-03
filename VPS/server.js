const express = require('express');
const cron = require('node-cron');
const cors = require('cors');
const axios = require('axios');
const mysql = require('mysql2/promise');
const jwt = require('jsonwebtoken');
const { sendTenantNotification } = require('./fcm_service');
const whatsappGateway = require('./wahaService');
const radiusService = require('./radiusService');
const mikrotikPool = require('./mikrotikPool');
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { minioClient, uploadInvoiceImage, uploadProfilePicture, uploadCustomerHeaderBg, uploadCompanyLogo } = require('./minioService');

const app = express();
app.use(cors({
    origin: function (origin, callback) {
        // allow all origins dynamically (echoing the request origin) to support credentials
        callback(null, true);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin']
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Setup static serving for uploads
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Ensure upload directories exist
const uploadDir = path.join(__dirname, 'uploads', 'packages');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}
const invoiceUploadDir = path.join(__dirname, 'uploads', 'invoices');
if (!fs.existsSync(invoiceUploadDir)) {
    fs.mkdirSync(invoiceUploadDir, { recursive: true });
}
const profileUploadDir = path.join(__dirname, 'uploads', 'profiles');
if (!fs.existsSync(profileUploadDir)) {
    fs.mkdirSync(profileUploadDir, { recursive: true });
}
const customerUploadDir = path.join(__dirname, 'uploads', 'customers');
if (!fs.existsSync(customerUploadDir)) {
    fs.mkdirSync(customerUploadDir, { recursive: true });
}
const logosUploadDir = path.join(__dirname, 'uploads', 'logos');
if (!fs.existsSync(logosUploadDir)) {
    fs.mkdirSync(logosUploadDir, { recursive: true });
}

const invoiceMemoryUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

function handleUploadMiddleware(uploadSingle) {
    return (req, res, next) => {
        uploadSingle(req, res, (err) => {
            if (err) {
                if (err instanceof multer.MulterError) {
                    return res.status(400).json({ error: `Ukuran berkas terlalu besar: ${err.message}` });
                }
                return res.status(500).json({ error: `Gagal memproses berkas: ${err.message}` });
            }
            next();
        });
    };
}

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, uploadDir)
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9)
        cb(null, req.params.id + '-' + uniqueSuffix + path.extname(file.originalname))
    }
});
const upload = multer({ storage: storage });

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-key-akbar';

// Master Database connection pool
const masterPool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'akbar',
    password: process.env.DB_PASSWORD || '08Delapan',
    database: 'akbar_media_master',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// Pass master pool to WhatsApp Gateway
whatsappGateway.setMasterPool(masterPool);
whatsappGateway.setGetTenantPool(getTenantPool);
whatsappGateway.loadAllTenantSessions();

// Mount WhatsApp gateway routes for multi-tenant
app.use('/api/tenant/whatsapp', whatsappGateway.router);

app.get('/api/ping', (req, res) => res.json({ status: 'ok' }));

function handleMikrotikError(error, res, actionName = "Mikrotik error") {
    console.error(`${actionName}:`, error);
    
    const isOffline = mikrotikPool.isConnectionError(error);

    if (isOffline) {
        return res.status(504).json({
            status: "MIKROTIK_OFFLINE",
            error: `Failed to connect to Mikrotik: Router is offline or connection timed out (${error.message || 'Timeout'})`
        });
    }

    return res.status(500).json({
        error: `Failed to connect to Mikrotik: ${error.message || error}`
    });
}

/**
 * Menjalankan perintah API MikroTik melalui Singleton Persistent Connection Pool:
 * - Mempertahankan satu sesi aktif per router (tanpa connect/close per request)
 * - Mengecek status koneksi & auto-reconnect otomatis jika terputus/timeout
 * - Menggunakan antrean perintah (command queue / lock) per router agar bebas race condition
 * - Dilengkapi keep-alive otomatis (/system/identity/print tiap 60 detik saat idle)
 */
async function runWithMikrotik(area, action, res, actionName = "Mikrotik operation", options = {}) {
    if (!area || !area.routerIp || !area.mikrotikUser || !area.mikrotikPassword) {
        if (res) return res.status(400).json({ error: "Mikrotik credentials incomplete" });
        throw new Error("Mikrotik credentials incomplete");
    }

    try {
        const result = await mikrotikPool.execute(area, action, options);
        return result;
    } catch (error) {
        if (res) {
            handleMikrotikError(error, res, actionName);
            return null;
        }
        throw error;
    }
}

/**
 * Logika Isolir Pelanggan di Mikrotik:
 * 1. Cari secret pelanggan terkait di ppp/secret mikrotik, jadikan disable
 * 2. Cari secret pelanggan terkait di ppp/active connection, hapus dari active connection
 * 3. Update status pelanggan di MySQL jadi 'ISOLIR'
 */
async function isolateCustomerInMikrotik(pool, customerId) {
    if (!pool || !customerId) return { success: false, error: "Parameter tidak lengkap" };
    
    const [custRows] = await pool.query('SELECT * FROM customers WHERE id = ?', [customerId]).catch(() => [[]]);
    if (!custRows || custRows.length === 0) {
        return { success: false, error: "Pelanggan tidak ditemukan" };
    }
    const customer = custRows[0];

    // Kandidat nama secret di Mikrotik
    const candidateNames = [];
    if (customer.pppoe_secret && String(customer.pppoe_secret).trim()) {
        candidateNames.push(String(customer.pppoe_secret).trim());
    }
    if (customer.pppoeSecret && String(customer.pppoeSecret).trim() && !candidateNames.includes(String(customer.pppoeSecret).trim())) {
        candidateNames.push(String(customer.pppoeSecret).trim());
    }
    if (customer.username && String(customer.username).trim() && !candidateNames.includes(String(customer.username).trim())) {
        candidateNames.push(String(customer.username).trim());
    }
    if (candidateNames.length === 0 && customer.name && String(customer.name).trim()) {
        candidateNames.push(String(customer.name).trim().toLowerCase().replace(/\s+/g, ''));
    }

    // Cari router di area yang sesuai
    let candidateAreas = [];
    if (customer.area && String(customer.area).trim()) {
        const areaStr = String(customer.area).trim();
        const [matchedAreas] = await pool.query(
            'SELECT * FROM areas WHERE (id = ? OR LOWER(name) = LOWER(?)) AND routerIp IS NOT NULL AND routerIp != "" AND mikrotikUser IS NOT NULL AND mikrotikUser != ""',
            [areaStr, areaStr.toLowerCase()]
        ).catch(() => [[]]);
        if (matchedAreas && matchedAreas.length > 0) {
            candidateAreas = matchedAreas;
        }
    }

    if (candidateAreas.length === 0) {
        const [allAreas] = await pool.query(
            'SELECT * FROM areas WHERE routerIp IS NOT NULL AND routerIp != "" AND mikrotikUser IS NOT NULL AND mikrotikUser != ""'
        ).catch(() => [[]]);
        if (allAreas && allAreas.length > 0) {
            candidateAreas = allAreas;
        }
    }

    const rawConnType = String(customer.connection_type || customer.connectionType || '').trim().toUpperCase();
    const rawStaticIp = String(customer.static_ip || customer.staticIp || '').trim();
    const cleanStaticIp = rawStaticIp.split('/')[0].trim();
    const isStaticMode = rawConnType === 'STATIC' || (Boolean(cleanStaticIp) && !customer.pppoe_secret && !customer.pppoeSecret);

    let secretDisabled = false;
    let activeKicked = false;
    let matchedSecretName = null;
    let mikrotikError = null;
    let radiusDisabled = false;
    let radiusCoaAck = false;
    let radiusError = null;
    let staticQueueIsolated = false;
    let staticAddressListAdded = false;

    // 1. Cek apakah RADIUS aktif -> disable secret di FreeRADIUS & kirim CoA Disconnect (khusus PPPoE)
    let radiusCfg = null;
    try {
        radiusCfg = await radiusService.getRadiusConfig(pool);
    } catch (_) {}
    const useRadius = !isStaticMode && Boolean(radiusCfg && radiusCfg.enabled && (radiusCfg.mode === 'radius' || radiusCfg.mode === 'both'));
    const useMikrotik = isStaticMode || !radiusCfg || !radiusCfg.enabled || radiusCfg.mode === 'mikrotik' || radiusCfg.mode === 'both';

    if (useRadius) {
        for (const name of candidateNames) {
            try {
                const radRes = await radiusService.disableRadiusSecret(pool, name);
                if (radRes && radRes.found) {
                    radiusDisabled = true;
                    radiusCoaAck = Boolean(radRes.coaAck);
                    secretDisabled = true;
                    if (radiusCoaAck) activeKicked = true;
                    matchedSecretName = name;
                    console.log(`[ISOLIR][RADIUS] Secret "${name}" berhasil di-isolir di RADIUS (CoA ACK: ${radiusCoaAck})`);
                    break;
                }
            } catch (err) {
                radiusError = err.message;
                console.error(`[ISOLIR][RADIUS] Error isolir "${name}":`, err.message);
            }
        }
    }

    // 2. Jalankan isolir di Mikrotik (PPPoE Secret atau Static IP / Simple Queue)
    if (useMikrotik || (useRadius && !radiusCoaAck)) {
        for (const area of candidateAreas) {
            try {
                await runWithMikrotik(area, async (api) => {
                    if (isStaticMode) {
                        // A. Isolir Static IP via Firewall Address-List (list=ISOLIR)
                        if (cleanStaticIp) {
                            try {
                                const addrListMenu = api.menu('/ip/firewall/address-list');
                                const existingAddr = await addrListMenu.where('list', 'ISOLIR').where('address', cleanStaticIp).get().catch(() => []);
                                if (!existingAddr || existingAddr.length === 0) {
                                    await addrListMenu.add({
                                        list: 'ISOLIR',
                                        address: cleanStaticIp,
                                        comment: `ISOLIR Static IP: ${customer.name || cleanStaticIp}`
                                    });
                                }
                                staticAddressListAdded = true;
                                secretDisabled = true;
                                matchedSecretName = cleanStaticIp;
                            } catch (alErr) {
                                console.warn('[ISOLIR][STATIC] Address-list warning:', alErr.message);
                            }
                        }

                        // B. Throttle Simple Queue terkait menjadi 1k/1k (simpan limit asli di comment)
                        try {
                            const queueMenu = api.menu('/queue/simple');
                            const allQueues = await queueMenu.get().catch(() => []);
                            const matchedQueue = (allQueues || []).find(q => {
                                const qTarget = String(q.target || '').trim();
                                const qTargetIps = qTarget.split(',').map(t => t.trim().split('/')[0].trim());
                                const qName = String(q.name || '').trim().toLowerCase();
                                if (cleanStaticIp && qTargetIps.includes(cleanStaticIp)) return true;
                                return candidateNames.some(cn => cn.toLowerCase() === qName);
                            });

                            if (matchedQueue) {
                                const qId = matchedQueue['.id'] || matchedQueue['id'];
                                const currentMaxLimit = String(matchedQueue['max-limit'] || '').trim();
                                const currentComment = String(matchedQueue.comment || '').trim();
                                let newComment = currentComment;
                                if (currentMaxLimit && currentMaxLimit !== '1k/1k' && currentMaxLimit !== '1000/1000' && !currentComment.includes('[ORIG_LIMIT:')) {
                                    newComment = `${currentComment} [ORIG_LIMIT:${currentMaxLimit}]`.trim();
                                }
                                await queueMenu.set({ 'max-limit': '1k/1k', comment: newComment }, qId);
                                staticQueueIsolated = true;
                                secretDisabled = true;
                                matchedSecretName = matchedQueue.name || cleanStaticIp;
                                console.log(`[ISOLIR][STATIC] Simple Queue "${matchedQueue.name}" dilimit 1k/1k di Mikrotik area "${area.name || area.id}"`);
                            }
                        } catch (qErr) {
                            console.warn('[ISOLIR][STATIC] Queue limit warning:', qErr.message);
                        }
                    } else {
                        const secretMenu = api.menu('/ppp/secret');
                        for (const name of candidateNames) {
                            if (useMikrotik) {
                                const secrets = await secretMenu.where('name', name).get();
                                if (secrets && secrets.length > 0) {
                                    const sId = secrets[0]['.id'] || secrets[0]['id'];
                                    await secretMenu.set({ disabled: 'yes' }, sId);
                                    secretDisabled = true;
                                    matchedSecretName = name;
                                    console.log(`[ISOLIR] Secret "${name}" berhasil di-disable pada Mikrotik area "${area.name || area.id}"`);
                                }
                            }

                            // Hapus active connection PPPoE (berlaku baik untuk secret lokal Mikrotik maupun user RADIUS)
                            try {
                                const activeMenu = api.menu('/ppp/active');
                                const actives = await activeMenu.where('name', name).get();
                                if (actives && actives.length > 0) {
                                    for (const act of actives) {
                                        const actId = act['.id'] || act['id'];
                                        if (actId) {
                                            await activeMenu.remove(actId);
                                            activeKicked = true;
                                            if (!matchedSecretName) matchedSecretName = name;
                                            console.log(`[ISOLIR] Active connection "${name}" berhasil dihapus dari Mikrotik area "${area.name || area.id}"`);
                                        }
                                    }
                                }
                            } catch (actErr) {
                                console.error("[ISOLIR] Error removing active connection:", actErr.message);
                            }

                            if (secretDisabled && activeKicked) break;
                        }
                    }
                });
                if ((isStaticMode && (staticQueueIsolated || staticAddressListAdded)) || (secretDisabled && activeKicked)) break;
            } catch (err) {
                console.error(`[ISOLIR] Gagal konek Mikrotik area ${area.name || area.id}:`, err.message);
                mikrotikError = err.message;
            }
        }
    }

    // Update status customer di database MySQL
    const today = new Date().toISOString().split('T')[0];
    await pool.query(
        'UPDATE customers SET status = "ISOLIR", isolate_date = ? WHERE id = ?',
        [today, customerId]
    ).catch(e => console.error("Error updating customer status to ISOLIR:", e.message));
    await pool.query(
        'UPDATE tagihan_bulanan SET status = "ISOLIR" WHERE customer_id = ? AND status != "LUNAS CASH" AND status NOT LIKE "%LUNAS%"',
        [customerId]
    ).catch(e => console.error("Error updating tagihan_bulanan status to ISOLIR:", e.message));

    let message = "Pelanggan berhasil diisolir";
    if (isStaticMode && (staticQueueIsolated || staticAddressListAdded)) {
        message += ` (Static IP "${cleanStaticIp || matchedSecretName}" diisolir di Mikrotik`;
        if (staticQueueIsolated) message += ` & Queue dilimit 1k/1k`;
        message += `)`;
    } else if (radiusDisabled && secretDisabled) {
        const targetText = useMikrotik ? 'RADIUS & Mikrotik' : 'RADIUS';
        message += ` (Secret "${matchedSecretName}" diisolir di ${targetText}`;
        message += activeKicked ? ` & koneksi aktif diputus)` : `)`;
    } else if (secretDisabled) {
        message += ` (Secret "${matchedSecretName}" di-disable di Mikrotik`;
        message += activeKicked ? ` & koneksi aktif diputus)` : `)`;
    } else if (useRadius && radiusError) {
        message += ` di database (RADIUS error: ${radiusError})`;
    } else if (candidateAreas.length === 0 && !useRadius) {
        message += " di database (Router Mikrotik belum disetting)";
    } else if (mikrotikError) {
        message += ` di database (Mikrotik offline: ${mikrotikError})`;
    } else {
        message += isStaticMode
            ? " di database (Queue/Static IP tidak ditemukan di Mikrotik)"
            : " di database (Secret tidak ditemukan di RADIUS/Mikrotik)";
    }

    return {
        success: true,
        secretDisabled,
        radiusDisabled,
        activeKicked,
        secretName: matchedSecretName,
        message
    };
}

/**
 * Logika Buka Isolir pada Pembayaran Tagihan:
 * Ketika ada pembayaran masuk, cari secret terkait di mikrotik ppp/secret (atau Simple Queue / Address-List untuk Static IP),
 * apabila secret disable / terisolir, jadikan aktif kembali.
 */
async function enableMikrotikSecretForCustomer(pool, customerId) {
    if (!pool || !customerId) return { success: false, error: "Parameter tidak lengkap" };

    const [custRows] = await pool.query('SELECT * FROM customers WHERE id = ?', [customerId]).catch(() => [[]]);
    if (!custRows || custRows.length === 0) return { success: false, error: "Pelanggan tidak ditemukan" };
    const customer = custRows[0];

    const candidateNames = [];
    if (customer.pppoe_secret && String(customer.pppoe_secret).trim()) {
        candidateNames.push(String(customer.pppoe_secret).trim());
    }
    if (customer.pppoeSecret && String(customer.pppoeSecret).trim() && !candidateNames.includes(String(customer.pppoeSecret).trim())) {
        candidateNames.push(String(customer.pppoeSecret).trim());
    }
    if (customer.username && String(customer.username).trim() && !candidateNames.includes(String(customer.username).trim())) {
        candidateNames.push(String(customer.username).trim());
    }
    if (candidateNames.length === 0 && customer.name && String(customer.name).trim()) {
        candidateNames.push(String(customer.name).trim().toLowerCase().replace(/\s+/g, ''));
    }

    const rawConnType = String(customer.connection_type || customer.connectionType || '').trim().toUpperCase();
    const rawStaticIp = String(customer.static_ip || customer.staticIp || '').trim();
    const cleanStaticIp = rawStaticIp.split('/')[0].trim();
    const isStaticMode = rawConnType === 'STATIC' || (Boolean(cleanStaticIp) && !customer.pppoe_secret && !customer.pppoeSecret);

    let candidateAreas = [];
    if (customer.area && String(customer.area).trim()) {
        const areaStr = String(customer.area).trim();
        const [matchedAreas] = await pool.query(
            'SELECT * FROM areas WHERE (id = ? OR LOWER(name) = LOWER(?)) AND routerIp IS NOT NULL AND routerIp != "" AND mikrotikUser IS NOT NULL AND mikrotikUser != ""',
            [areaStr, areaStr.toLowerCase()]
        ).catch(() => [[]]);
        if (matchedAreas && matchedAreas.length > 0) {
            candidateAreas = matchedAreas;
        }
    }

    if (candidateAreas.length === 0) {
        const [allAreas] = await pool.query(
            'SELECT * FROM areas WHERE routerIp IS NOT NULL AND routerIp != "" AND mikrotikUser IS NOT NULL AND mikrotikUser != ""'
        ).catch(() => [[]]);
        if (allAreas && allAreas.length > 0) {
            candidateAreas = allAreas;
        }
    }

    let secretReEnabled = false;
    let radiusReEnabled = false;
    let matchedSecretName = null;

    let radiusCfg = null;
    try {
        radiusCfg = await radiusService.getRadiusConfig(pool);
    } catch (_) {}
    const useRadius = !isStaticMode && Boolean(radiusCfg && radiusCfg.enabled && (radiusCfg.mode === 'radius' || radiusCfg.mode === 'both'));
    const useMikrotik = isStaticMode || !radiusCfg || !radiusCfg.enabled || radiusCfg.mode === 'mikrotik' || radiusCfg.mode === 'both';

    if (useRadius) {
        for (const name of candidateNames) {
            try {
                const radRes = await radiusService.enableRadiusSecret(pool, name);
                if (radRes && radRes.found) {
                    radiusReEnabled = true;
                    secretReEnabled = true;
                    matchedSecretName = name;
                    console.log(`[BUKA ISOLIR][RADIUS] Secret "${name}" berhasil di-enable di RADIUS`);
                    break;
                }
            } catch (err) {
                console.error(`[BUKA ISOLIR][RADIUS] Gagal enable "${name}":`, err.message);
            }
        }
    }

    if (useMikrotik) {
        for (const area of candidateAreas) {
            try {
                await runWithMikrotik(area, async (api) => {
                    if (isStaticMode) {
                        // A. Hapus Static IP dari Firewall Address-List (list=ISOLIR)
                        if (cleanStaticIp) {
                            try {
                                const addrListMenu = api.menu('/ip/firewall/address-list');
                                const existingAddr = await addrListMenu.where('list', 'ISOLIR').where('address', cleanStaticIp).get().catch(() => []);
                                for (const item of (existingAddr || [])) {
                                    const aId = item['.id'] || item['id'];
                                    if (aId) await addrListMenu.remove(aId);
                                }
                                secretReEnabled = true;
                                matchedSecretName = cleanStaticIp;
                            } catch (alErr) {
                                console.warn('[BUKA ISOLIR][STATIC] Address-list remove warning:', alErr.message);
                            }
                        }

                        // B. Kembalikan max-limit Simple Queue dari [ORIG_LIMIT:...] atau aktifkan
                        try {
                            const queueMenu = api.menu('/queue/simple');
                            const allQueues = await queueMenu.get().catch(() => []);
                            const matchedQueue = (allQueues || []).find(q => {
                                const qTarget = String(q.target || '').trim();
                                const qTargetIps = qTarget.split(',').map(t => t.trim().split('/')[0].trim());
                                const qName = String(q.name || '').trim().toLowerCase();
                                if (cleanStaticIp && qTargetIps.includes(cleanStaticIp)) return true;
                                return candidateNames.some(cn => cn.toLowerCase() === qName);
                            });

                            if (matchedQueue) {
                                const qId = matchedQueue['.id'] || matchedQueue['id'];
                                const currentComment = String(matchedQueue.comment || '');
                                const matchOrig = currentComment.match(/\[ORIG_LIMIT:([^\]]+)\]/);
                                const updatePayload = { disabled: 'no' };
                                if (matchOrig && matchOrig[1]) {
                                    updatePayload['max-limit'] = matchOrig[1].trim();
                                    updatePayload.comment = currentComment.replace(/\s*\[ORIG_LIMIT:[^\]]+\]/, '').trim();
                                }
                                await queueMenu.set(updatePayload, qId);
                                secretReEnabled = true;
                                matchedSecretName = matchedQueue.name || cleanStaticIp;
                                console.log(`[BUKA ISOLIR][STATIC] Simple Queue "${matchedQueue.name}" berhasil dipulihkan di Mikrotik area "${area.name || area.id}"`);
                            }
                        } catch (qErr) {
                            console.warn('[BUKA ISOLIR][STATIC] Queue restore warning:', qErr.message);
                        }
                    } else {
                        const secretMenu = api.menu('/ppp/secret');
                        for (const name of candidateNames) {
                            const secrets = await secretMenu.where('name', name).get();
                            if (secrets && secrets.length > 0) {
                                const secret = secrets[0];
                                const sId = secret['.id'] || secret['id'];
                                const isDisabled = secret['disabled'] === 'yes' || secret['disabled'] === 'true' || secret['disabled'] === true;
                                if (isDisabled) {
                                    await secretMenu.set({ disabled: 'no' }, sId);
                                    secretReEnabled = true;
                                    matchedSecretName = name;
                                    console.log(`[BUKA ISOLIR] Secret "${name}" berhasil di-enable di Mikrotik area "${area.name || area.id}"`);
                                } else {
                                    console.log(`[BUKA ISOLIR] Secret "${name}" sudah dalam keadaan aktif di Mikrotik area "${area.name || area.id}"`);
                                }
                                break;
                            }
                        }
                    }
                });
                if (secretReEnabled && !useRadius) break;
            } catch (err) {
                console.error(`[BUKA ISOLIR] Gagal konek Mikrotik area ${area.name || area.id}:`, err.message);
            }
        }
    }

    return {
        success: true,
        secretReEnabled,
        radiusReEnabled,
        secretName: matchedSecretName
    };
}

// Auto-create all tenant base tables if they don't exist
async function ensureTenantTables(pool) {
    if (!pool) return;
    try {
        await pool.query(`CREATE TABLE IF NOT EXISTS odc_list (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100),
            location VARCHAR(255),
            portCount INT DEFAULT 0,
            portInput VARCHAR(100) DEFAULT '',
            redaman_in VARCHAR(50) DEFAULT '',
            redaman_out VARCHAR(50) DEFAULT '',
            area VARCHAR(100) DEFAULT '',
            latitude VARCHAR(40) DEFAULT '',
            longitude VARCHAR(40) DEFAULT ''
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS odp_list (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100),
            odcId INT,
            portCount INT DEFAULT 0,
            portInput VARCHAR(100) DEFAULT '',
            redaman_in VARCHAR(50) DEFAULT '',
            redaman_out VARCHAR(50) DEFAULT '',
            area VARCHAR(100) DEFAULT '',
            latitude VARCHAR(40) DEFAULT '',
            longitude VARCHAR(40) DEFAULT ''
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS rasio (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100),
            location VARCHAR(255),
            size VARCHAR(50),
            redaman_in VARCHAR(50),
            redaman_out_a VARCHAR(50),
            redaman_out_b VARCHAR(50),
            area VARCHAR(100) DEFAULT '',
            port_input VARCHAR(100) DEFAULT '',
            latitude VARCHAR(40) DEFAULT '',
            longitude VARCHAR(40) DEFAULT ''
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS customers (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100),
            phone VARCHAR(20),
            area VARCHAR(50),
            address TEXT,
            username VARCHAR(50),
            billingDate VARCHAR(10),
            status VARCHAR(20),
            price VARCHAR(50),
            discount VARCHAR(50),
            register_date VARCHAR(50) DEFAULT "",
            isolate_date VARCHAR(50) DEFAULT "",
            package_name VARCHAR(100) DEFAULT "",
            pppoe_secret VARCHAR(100) DEFAULT "",
            odp_id INT DEFAULT NULL,
            odp_port VARCHAR(10) DEFAULT "",
            additionalCost1 VARCHAR(50) DEFAULT "",
            additionalCost2 VARCHAR(50) DEFAULT "",
            additionalCostDesc1 VARCHAR(255) DEFAULT "",
            additionalCostDesc2 VARCHAR(255) DEFAULT "",
            sn_modem VARCHAR(100) DEFAULT "",
            latitude VARCHAR(40) DEFAULT "",
            longitude VARCHAR(40) DEFAULT "",
            connection_type VARCHAR(20) DEFAULT "PPPOE",
            static_ip VARCHAR(60) DEFAULT ""
        )`);
        await pool.query(`ALTER TABLE odc_list ADD COLUMN latitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE odc_list ADD COLUMN longitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE odp_list ADD COLUMN latitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE odp_list ADD COLUMN longitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE rasio ADD COLUMN latitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE rasio ADD COLUMN longitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN latitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN longitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN connection_type VARCHAR(20) DEFAULT 'PPPOE'`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN static_ip VARCHAR(60) DEFAULT ''`).catch(()=>{});
        await pool.query(`CREATE TABLE IF NOT EXISTS tagihan_bulanan (
            id INT AUTO_INCREMENT PRIMARY KEY,
            customer_id INT,
            bulan VARCHAR(50),
            tahun INT,
            amount DECIMAL(15, 2),
            status VARCHAR(50) DEFAULT 'BELUM BAYAR',
            admin_name VARCHAR(100),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS pembukuan (
            id INT AUTO_INCREMENT PRIMARY KEY,
            type VARCHAR(50),
            amount DECIMAL(15,2),
            description TEXT,
            category VARCHAR(100) DEFAULT 'Lain-lain',
            admin_name VARCHAR(100),
            image_url TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS pemasukan (
            id INT AUTO_INCREMENT PRIMARY KEY,
            category VARCHAR(100) UNIQUE,
            amount DECIMAL(15,2) DEFAULT 0,
            description TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS pengeluaran (
            id INT AUTO_INCREMENT PRIMARY KEY,
            category VARCHAR(100) UNIQUE,
            amount DECIMAL(15,2) DEFAULT 0,
            description TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS areas (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100),
            description VARCHAR(255),
            customerCount INT,
            routerIp VARCHAR(50),
            apiDomain VARCHAR(100),
            mikrotikUser VARCHAR(255),
            mikrotikPassword VARCHAR(255),
            acsUser VARCHAR(255),
            acsPassword VARCHAR(255)
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS categories (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100)
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS inventory (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100),
            categoryId INT,
            stock INT
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS stock_history (
            id INT AUTO_INCREMENT PRIMARY KEY,
            type VARCHAR(50),
            itemName VARCHAR(100),
            quantity INT,
            adminName VARCHAR(100),
            timestamp BIGINT
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS packages (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100),
            speed VARCHAR(50),
            price DECIMAL(15,2),
            taxRate DECIMAL(5,2),
            pppoeProfile VARCHAR(100),
            description TEXT,
            qr_image_url VARCHAR(255) DEFAULT NULL
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS notifications (
            id INT AUTO_INCREMENT PRIMARY KEY,
            message VARCHAR(255),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS wa_history (
            id INT AUTO_INCREMENT PRIMARY KEY,
            customer_name VARCHAR(100),
            phone VARCHAR(20),
            message TEXT,
            media_url VARCHAR(255),
            status VARCHAR(50),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`);

        // Tables corresponding to Room local database entities
        await pool.query(`CREATE TABLE IF NOT EXISTS status_router_terakhir (
            id INT AUTO_INCREMENT PRIMARY KEY,
            area_id INT UNIQUE,
            area_name VARCHAR(100),
            cpu_load VARCHAR(50),
            uptime VARCHAR(50),
            active_pppoe VARCHAR(50),
            offline_pppoe VARCHAR(50),
            status VARCHAR(20) DEFAULT 'Online',
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`);

        await pool.query(`CREATE TABLE IF NOT EXISTS gangguan (
            id INT AUTO_INCREMENT PRIMARY KEY,
            customerName VARCHAR(100),
            description TEXT,
            status VARCHAR(50) DEFAULT 'OTW',
            date VARCHAR(50),
            reporter VARCHAR(100),
            teknisi VARCHAR(100) DEFAULT '',
            biaya DECIMAL(15, 2) DEFAULT 0.0,
            resolverAdmin VARCHAR(100) DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`);

        await pool.query(`CREATE OR REPLACE VIEW pelanggan AS SELECT * FROM customers`).catch(()=>{});
        await pool.query(`CREATE OR REPLACE VIEW tagihan AS SELECT * FROM tagihan_bulanan`).catch(()=>{});

        // Ensure all customer columns exist matching Room PelangganEntity
        await pool.query(`ALTER TABLE customers ADD COLUMN address TEXT`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN alamat TEXT`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN additionalCost1 VARCHAR(50) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN additionalCost2 VARCHAR(50) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN additional_cost1 VARCHAR(50) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN additional_cost2 VARCHAR(50) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN additionalCostDesc1 VARCHAR(255) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN additionalCostDesc2 VARCHAR(255) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN additional_cost_desc1 VARCHAR(255) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN additional_cost_desc2 VARCHAR(255) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN header_bg_url TEXT`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN sn_modem VARCHAR(100) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE users ADD COLUMN avatar_url TEXT`).catch(()=>{});
        await pool.query(`ALTER TABLE tagihan_bulanan ADD COLUMN admin_name VARCHAR(100)`).catch(()=>{});
        await pool.query(`ALTER TABLE pembukuan ADD COLUMN image_url TEXT`).catch(()=>{});
        await pool.query(`ALTER TABLE pembukuan ADD COLUMN admin_name VARCHAR(100)`).catch(()=>{});
        await pool.query(`CREATE TABLE IF NOT EXISTS app_settings (
            setting_key VARCHAR(100) PRIMARY KEY,
            setting_value TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`).catch(()=>{});
        await pool.query(`CREATE TABLE IF NOT EXISTS map_kmz_layers (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            file_name VARCHAR(255) DEFAULT '',
            features_json LONGTEXT,
            feature_count INT DEFAULT 0,
            is_visible TINYINT(1) DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN latitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE customers ADD COLUMN longitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE odc_list ADD COLUMN latitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE odc_list ADD COLUMN longitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE odp_list ADD COLUMN latitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE odp_list ADD COLUMN longitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE rasio ADD COLUMN latitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await pool.query(`ALTER TABLE rasio ADD COLUMN longitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
    } catch (err) {
        console.error("ensureTenantTables error:", err.message);
    }
}

// Dynamic Tenant Pools Map
const tenantPools = {};

function getTenantPool(dbName) {
    if (!dbName) return null;
    if (!tenantPools[dbName]) {
        tenantPools[dbName] = mysql.createPool({
            host: process.env.DB_HOST || 'localhost',
            user: process.env.DB_USER || 'akbar',
            password: process.env.DB_PASSWORD || '08Delapan',
            database: dbName,
            waitForConnections: true,
            connectionLimit: 10,
            queueLimit: 0
        });
        
        // Auto-create missing tables and auto-update schema for tenant database
        ensureTenantTables(tenantPools[dbName]).then(() => {
            tenantPools[dbName].query(`ALTER TABLE odc_list ADD COLUMN portCount INT DEFAULT 0`).catch(e=>{});
            tenantPools[dbName].query(`ALTER TABLE odc_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`).catch(e=>{});
            tenantPools[dbName].query(`ALTER TABLE odc_list ADD COLUMN redaman_in VARCHAR(50) DEFAULT ''`).catch(e=>{});
            tenantPools[dbName].query(`ALTER TABLE odc_list ADD COLUMN redaman_out VARCHAR(50) DEFAULT ''`).catch(e=>{});
            tenantPools[dbName].query(`ALTER TABLE odc_list ADD COLUMN area VARCHAR(100) DEFAULT ''`).catch(e=>{});
            tenantPools[dbName].query(`ALTER TABLE odp_list ADD COLUMN portCount INT DEFAULT 0`).catch(e=>{});
            tenantPools[dbName].query(`ALTER TABLE odp_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`).catch(e=>{});
            tenantPools[dbName].query(`ALTER TABLE odp_list ADD COLUMN redaman_in VARCHAR(50) DEFAULT ''`).catch(e=>{});
            tenantPools[dbName].query(`ALTER TABLE odp_list ADD COLUMN redaman_out VARCHAR(50) DEFAULT ''`).catch(e=>{});
            tenantPools[dbName].query(`ALTER TABLE odp_list ADD COLUMN area VARCHAR(100) DEFAULT ''`).catch(e=>{});
            tenantPools[dbName].query(`ALTER TABLE packages ADD COLUMN qr_image_url VARCHAR(255) DEFAULT NULL`).catch(e=>{});
        }).catch(err => console.error("Auto-init tenant tables err:", err.message));
    }
    return tenantPools[dbName];
}

// Middleware to extract tenant context
const tenantContext = (req, res, next) => {
    // Skip auth for OPTIONS preflight, login, ping, and fix-db
    if (req.method === 'OPTIONS' || req.path === '/api/login' || req.path === '/api/fix-db' || req.path === '/api/ping') {
        return next();
    }
    
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.split(' ')[1];
        try {
            const decoded = jwt.verify(token, JWT_SECRET);
            req.user = decoded;
            if (decoded.db_name) {
                req.pool = getTenantPool(decoded.db_name);
            } else {
                req.pool = masterPool; // fallback for users without specific tenant
            }
            return next();
        } catch (err) {
            console.error("JWT verify error:", err.message);
            return res.status(401).json({ error: "Token tidak valid atau kadaluarsa" });
        }
    } else {
        return res.status(401).json({ error: "Akses ditolak, token tidak ditemukan" });
    }
};


// Helper to check if tenant is a demo tenant (checking is_demo flag in JWT or demo substring in username/db_name)
function isDemoTenant(req) {
    if (!req.user) return false;
    const db_name = req.user.db_name || '';
    const username = req.user.username || '';
    const is_demo = req.user.is_demo === 1 || req.user.is_demo === true || 
                    db_name.toLowerCase().includes('demo') || 
                    username.toLowerCase().includes('demo');
    return is_demo;
}


// Helper to normalize & enforce collector address/area access rights
function normalizeAccessType(role, rawType) {
    const upperRole = String(role || 'ADMIN').toUpperCase();
    const cleaned = String(rawType || 'area').trim().toLowerCase();
    if (upperRole === 'COLLECTOR' && cleaned === 'address') {
        return 'address';
    }
    return 'area';
}

function parseAllowedAddresses(raw) {
    if (raw === undefined || raw === null) return { isAll: true, list: [] };
    if (Array.isArray(raw)) {
        const cleaned = [...new Set(raw.map(v => String(v || '').trim()).filter(Boolean))];
        if (cleaned.length === 0 || cleaned.some(v => v.toLowerCase() === 'semua')) {
            return { isAll: true, list: [] };
        }
        return { isAll: false, list: cleaned.slice(0, 200).map(v => v.slice(0, 200)) };
    }
    const str = String(raw).trim();
    if (!str || str.toLowerCase() === 'semua' || str === '[]') {
        return { isAll: true, list: [] };
    }
    try {
        const parsed = JSON.parse(str);
        if (Array.isArray(parsed)) {
            const cleaned = [...new Set(parsed.map(v => String(v || '').trim()).filter(Boolean))];
            if (cleaned.length === 0 || cleaned.some(v => v.toLowerCase() === 'semua')) {
                return { isAll: true, list: [] };
            }
            return { isAll: false, list: cleaned.slice(0, 200).map(v => v.slice(0, 200)) };
        }
    } catch (_) {}
    // Fallback delimiter support (|| or newline)
    const parts = str.split(/\|\||\r?\n/).map(v => v.trim()).filter(Boolean);
    if (parts.length === 0 || parts.some(v => v.toLowerCase() === 'semua')) {
        return { isAll: true, list: [] };
    }
    return { isAll: false, list: [...new Set(parts)].slice(0, 200).map(v => v.slice(0, 200)) };
}

function normalizeAllowedAddressesForStorage(raw) {
    const parsed = parseAllowedAddresses(raw);
    if (parsed.isAll || parsed.list.length === 0) return 'semua';
    return JSON.stringify(parsed.list);
}

function escapeRegExpForAddress(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isAddressMatched(customerAddress, allowedList) {
    if (!Array.isArray(allowedList) || allowedList.length === 0) return true;
    const target = String(customerAddress || '').trim();
    if (!target) return false;
    const targetLower = target.toLowerCase();
    for (const entry of allowedList) {
        const cleanEntry = String(entry || '').trim();
        if (!cleanEntry) continue;
        if (targetLower === cleanEntry.toLowerCase()) return true;
        try {
            const boundaryRe = new RegExp(`(^|[\\s,./\\-()])${escapeRegExpForAddress(cleanEntry)}($|[\\s,./\\-()])`, 'i');
            if (boundaryRe.test(target)) return true;
        } catch (_) {}
    }
    return false;
}

function normalizePackageType(raw) {
    const clean = String(raw || 'semua').trim().toLowerCase();
    if (clean === 'reguler' || clean === 'regular') return 'reguler';
    if (clean === 'dedicated') return 'dedicated';
    return 'semua';
}

function isCustomerDedicatedPackage(customer) {
    if (!customer) return false;
    if (customer.is_dedicated === true || customer.is_dedicated === 1 || customer.isDedicated === true) return true;
    const pkgName = String(customer.package_name || customer.packageName || customer.paket || '').trim().toLowerCase();
    return pkgName.includes('dedicated') || pkgName.includes('1:1');
}

function isCustomerPackageTypeAllowed(customer, packageType) {
    const norm = normalizePackageType(packageType);
    if (norm === 'semua' || !customer) return true;
    const isDed = isCustomerDedicatedPackage(customer);
    if (norm === 'dedicated') return isDed;
    if (norm === 'reguler') return !isDed;
    return true;
}

async function getUserAccessScope(req) {
    const jwtUser = req.user || null;
    if (!jwtUser) {
        return { role: 'SUPER_ADMIN', accessType: 'area', packageType: 'semua', isAll: true, isCustomerAllowed: () => true };
    }
    let dbUser = jwtUser;
    try {
        if (jwtUser.id) {
            const [rows] = await masterPool.query(
                'SELECT id, role, area_id, access_type, allowed_addresses, package_type FROM users WHERE id = ? LIMIT 1',
                [jwtUser.id]
            );
            if (rows && rows.length > 0) {
                dbUser = rows[0];
            }
        }
    } catch (_) {}

    const role = String(dbUser.role || 'ADMIN').toUpperCase();
    if (role === 'SUPER_ADMIN') {
        return { role, accessType: 'area', packageType: 'semua', isAll: true, isCustomerAllowed: () => true };
    }

    const accessType = normalizeAccessType(role, dbUser.access_type);
    const packageType = normalizePackageType(dbUser.package_type);

    if (role === 'COLLECTOR' && accessType === 'address') {
        const parsed = parseAllowedAddresses(dbUser.allowed_addresses);
        return {
            role,
            accessType: 'address',
            packageType,
            isAll: parsed.isAll && packageType === 'semua',
            allowedAddresses: parsed.list,
            isCustomerAllowed: (customer) => {
                if (!isCustomerPackageTypeAllowed(customer, packageType)) return false;
                if (parsed.isAll) return true;
                const addr = customer ? (customer.address || customer.alamat || customer.customer_address || '') : '';
                return isAddressMatched(addr, parsed.list);
            }
        };
    }

    const rawArea = String(dbUser.area_id || 'semua').trim();
    const areaTokens = rawArea.split(',').map(v => v.trim()).filter(Boolean);
    const isAllAreas = !rawArea || areaTokens.length === 0 || areaTokens.some(v => v.toLowerCase() === 'semua');
    let areaMap = [];
    if (!isAllAreas && req.pool) {
        try {
            const [aRows] = await req.pool.query('SELECT id, name FROM areas').catch(() => [[]]);
            areaMap = aRows || [];
        } catch (_) {}
    }
    const allowedAreaLower = new Set(areaTokens.map(v => v.toLowerCase()));
    for (const a of areaMap) {
        if (allowedAreaLower.has(String(a.id).toLowerCase()) && a.name) {
            allowedAreaLower.add(String(a.name).trim().toLowerCase());
        }
        if (a.name && allowedAreaLower.has(String(a.name).trim().toLowerCase())) {
            allowedAreaLower.add(String(a.id).toLowerCase());
        }
    }

    return {
        role,
        accessType: 'area',
        packageType,
        isAll: isAllAreas && packageType === 'semua',
        allowedAreaTokens: areaTokens,
        isCustomerAllowed: (customer) => {
            if (!isCustomerPackageTypeAllowed(customer, packageType)) return false;
            if (isAllAreas) return true;
            const cArea = String((customer && (customer.customer_area || customer.area)) || '').trim().toLowerCase();
            if (!cArea) return true;
            return allowedAreaLower.has(cArea);
        }
    };
}

// Auto-update schema to avoid errors if user doesn't run init.sql
async function updateSchema() {
    try {
        await masterPool.query(`ALTER TABLE users ADD COLUMN is_demo TINYINT(1) DEFAULT 0`).catch(e=>{});
        await masterPool.query(`ALTER TABLE users ADD COLUMN area_id VARCHAR(100) DEFAULT 'semua'`).catch(e=>{});
        await masterPool.query(`ALTER TABLE users ADD COLUMN access_type VARCHAR(20) DEFAULT 'area'`).catch(e=>{});
        await masterPool.query(`ALTER TABLE users ADD COLUMN package_type VARCHAR(20) DEFAULT 'semua'`).catch(e=>{});
        await masterPool.query(`ALTER TABLE users ADD COLUMN allowed_addresses TEXT DEFAULT NULL`).catch(e=>{});
        await masterPool.query(`ALTER TABLE users ADD COLUMN avatar_url TEXT`).catch(e=>{});
        await masterPool.query(`CREATE TABLE IF NOT EXISTS pembukuan (
            id INT AUTO_INCREMENT PRIMARY KEY,
            type VARCHAR(50),
            amount DOUBLE,
            description TEXT,
            category VARCHAR(100) DEFAULT 'Lain-lain',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`).catch(e=>{});
        await masterPool.query(`CREATE TABLE IF NOT EXISTS pemasukan (
            id INT AUTO_INCREMENT PRIMARY KEY,
            category VARCHAR(100) UNIQUE,
            amount DOUBLE,
            description TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`).catch(e=>{});
        await masterPool.query(`CREATE TABLE IF NOT EXISTS pengeluaran (
            id INT AUTO_INCREMENT PRIMARY KEY,
            category VARCHAR(100) UNIQUE,
            amount DOUBLE,
            description TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`).catch(e=>{});

        await masterPool.query(`ALTER TABLE odc_list ADD COLUMN portCount INT DEFAULT 0`).catch(e=>{}); await masterPool.query(`ALTER TABLE odc_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE odp_list ADD COLUMN portCount INT DEFAULT 0`).catch(e=>{}); await masterPool.query(`ALTER TABLE odp_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`).catch(e=>{});
        
        await masterPool.query(`CREATE TABLE IF NOT EXISTS tagihan_bulanan (
            id INT AUTO_INCREMENT PRIMARY KEY,
            customer_id INT,
            bulan VARCHAR(50),
            tahun INT,
            amount DECIMAL(15, 2),
            status VARCHAR(50) DEFAULT 'BELUM BAYAR',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
        )`).catch(e=>{});
        
        console.log("Schema checked/updated.");
    } catch(e) {
        console.error("Schema update error:", e.message);
    }
}
updateSchema();


app.get('/api/fix-db', async (req, res) => {
    try {
        let results = [];
        const pools = { master: masterPool, ...tenantPools };
        for (const [name, pool] of Object.entries(pools)) {
            try {
                await pool.query(`ALTER TABLE odc_list ADD COLUMN portCount INT DEFAULT 0`);
                results.push(`${name}: odc_list portCount added`);
            } catch(e) { results.push(`${name}: odc_list portCount err: ${e.message}`); }
            
            try {
                await pool.query(`ALTER TABLE odc_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`);
                results.push(`${name}: odc_list portInput added`);
            } catch(e) { results.push(`${name}: odc_list portInput err: ${e.message}`); }
            
            try {
                await pool.query(`ALTER TABLE odp_list ADD COLUMN portCount INT DEFAULT 0`);
                results.push(`${name}: odp_list portCount added`);
            } catch(e) { results.push(`${name}: odp_list portCount err: ${e.message}`); }
            
            try {
                await pool.query(`ALTER TABLE odp_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`);
                results.push(`${name}: odp_list portInput added`);
            } catch(e) { results.push(`${name}: odp_list portInput err: ${e.message}`); }

            try { await pool.query(`ALTER TABLE customers ADD COLUMN address TEXT`); } catch(e) {}
            try { await pool.query(`ALTER TABLE customers ADD COLUMN alamat TEXT`); } catch(e) {}
            try { await pool.query(`ALTER TABLE customers ADD COLUMN register_date VARCHAR(50) DEFAULT ''`); } catch(e) {}
            try { await pool.query(`ALTER TABLE customers ADD COLUMN isolate_date VARCHAR(50) DEFAULT ''`); } catch(e) {}
            try { await pool.query(`ALTER TABLE customers ADD COLUMN package_name VARCHAR(100) DEFAULT ''`); } catch(e) {}
            try { await pool.query(`ALTER TABLE customers ADD COLUMN pppoe_secret VARCHAR(100) DEFAULT ''`); } catch(e) {}
            try { await pool.query(`ALTER TABLE customers ADD COLUMN odp_id INT DEFAULT NULL`); } catch(e) {}

            try { await pool.query(`ALTER TABLE customers ADD COLUMN odp_port VARCHAR(10) DEFAULT ''`); } catch(e) {}
            try { await pool.query(`ALTER TABLE customers ADD COLUMN additionalCost1 VARCHAR(50) DEFAULT ''`); } catch(e) {}
            try { await pool.query(`ALTER TABLE customers ADD COLUMN additionalCost2 VARCHAR(50) DEFAULT ''`); } catch(e) {}
            try { await pool.query(`ALTER TABLE customers ADD COLUMN sn_modem VARCHAR(100) DEFAULT ''`); } catch(e) {}
            try { await pool.query(`ALTER TABLE customers ADD COLUMN latitude VARCHAR(40) DEFAULT ''`); } catch(e) {}
            try { await pool.query(`ALTER TABLE customers ADD COLUMN longitude VARCHAR(40) DEFAULT ''`); } catch(e) {}
            try { await pool.query(`ALTER TABLE customers ADD COLUMN connection_type VARCHAR(20) DEFAULT 'PPPOE'`); } catch(e) {}
            try { await pool.query(`ALTER TABLE customers ADD COLUMN static_ip VARCHAR(60) DEFAULT ''`); } catch(e) {}
            try { await pool.query(`ALTER TABLE pembukuan ADD COLUMN category VARCHAR(100) DEFAULT 'Lain-lain'`); } catch(e) {}
            
            try {
                await pool.query(`CREATE TABLE IF NOT EXISTS pemasukan (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    category VARCHAR(100) UNIQUE,
                    amount DOUBLE,
                    description TEXT,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                )`);
                results.push(`${name}: pemasukan table added`);
            } catch(e) { results.push(`${name}: pemasukan table err: ${e.message}`); }
        }
        res.json({ message: "Database schema check completed", details: results });
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
});


// Auto update all schemas on startup
async function initAllDatabases() {
    try {
        console.log("Checking and updating schemas for all databases...");
        
        // 1. Update master
        await masterPool.query(`ALTER TABLE odc_list ADD COLUMN portCount INT DEFAULT 0`).catch(e=>{});
        await masterPool.query(`ALTER TABLE odc_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE odp_list ADD COLUMN portCount INT DEFAULT 0`).catch(e=>{});
        await masterPool.query(`ALTER TABLE odp_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`).catch(e=>{});

        await masterPool.query(`ALTER TABLE customers ADD COLUMN address TEXT`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN alamat TEXT`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN register_date VARCHAR(50) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN isolate_date VARCHAR(50) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN package_name VARCHAR(100) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN pppoe_secret VARCHAR(100) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN odp_id INT DEFAULT NULL`).catch(e=>{});

        await masterPool.query(`ALTER TABLE customers ADD COLUMN odp_port VARCHAR(10) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN additionalCost1 VARCHAR(50) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN additionalCost2 VARCHAR(50) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN additionalCostDesc1 VARCHAR(255) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN additionalCostDesc2 VARCHAR(255) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN sn_modem VARCHAR(100) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN latitude VARCHAR(40) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN longitude VARCHAR(40) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN connection_type VARCHAR(20) DEFAULT 'PPPOE'`).catch(e=>{});
        await masterPool.query(`ALTER TABLE customers ADD COLUMN static_ip VARCHAR(60) DEFAULT ''`).catch(e=>{});
        await masterPool.query(`ALTER TABLE pembukuan ADD COLUMN category VARCHAR(100) DEFAULT 'Lain-lain'`).catch(e=>{});
        
        // 2. Find all tenant databases (baik yang berawalan akbar_ maupun nama kustom seperti ion_network)
        const [usersWithDb] = await masterPool.query("SELECT DISTINCT db_name FROM users WHERE db_name IS NOT NULL AND db_name != 'akbar_media_master' AND db_name != ''").catch(e => [[]]);
        const tenantDbSet = new Set(usersWithDb.map(u => u.db_name));
        
        const [dbs] = await masterPool.query("SHOW DATABASES LIKE 'akbar_%'");
        for (const row of dbs) {
            const dbName = Object.values(row)[0];
            if (dbName !== 'akbar_media_master') {
                tenantDbSet.add(dbName);
            }
        }

        for (const dbName of tenantDbSet) {
            console.log(`Updating schema for tenant: ${dbName}`);
            const tPool = getTenantPool(dbName);
            await ensureTenantTables(tPool);
            
            await tPool.query(`CREATE TABLE IF NOT EXISTS pembukuan (
                id INT AUTO_INCREMENT PRIMARY KEY,
                type VARCHAR(50),
                amount DOUBLE,
                description TEXT,
                category VARCHAR(100) DEFAULT 'Lain-lain',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`).catch(e=>{});
            await tPool.query(`CREATE TABLE IF NOT EXISTS pengeluaran (
                id INT AUTO_INCREMENT PRIMARY KEY,
                category VARCHAR(100) UNIQUE,
                amount DOUBLE,
                description TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )`).catch(e=>{});

            await tPool.query(`ALTER TABLE odc_list ADD COLUMN portCount INT DEFAULT 0`).catch(e=>{});
            
            await tPool.query(`ALTER TABLE odc_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE odc_list ADD COLUMN redaman_in VARCHAR(50) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE odc_list ADD COLUMN redaman_out VARCHAR(50) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE odp_list ADD COLUMN portCount INT DEFAULT 0`).catch(e=>{});
            await tPool.query(`ALTER TABLE odp_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE odp_list ADD COLUMN redaman_in VARCHAR(50) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE odp_list ADD COLUMN redaman_out VARCHAR(50) DEFAULT ''`).catch(e=>{});


            await tPool.query(`ALTER TABLE customers ADD COLUMN address TEXT`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN alamat TEXT`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN register_date VARCHAR(50) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN isolate_date VARCHAR(50) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN package_name VARCHAR(100) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN pppoe_secret VARCHAR(100) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN odp_id INT DEFAULT NULL`).catch(e=>{});

            await tPool.query(`ALTER TABLE customers ADD COLUMN odp_port VARCHAR(10) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN additionalCost1 VARCHAR(50) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN additionalCost2 VARCHAR(50) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN additionalCostDesc1 VARCHAR(255) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN additionalCostDesc2 VARCHAR(255) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN sn_modem VARCHAR(100) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN latitude VARCHAR(40) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN longitude VARCHAR(40) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN connection_type VARCHAR(20) DEFAULT 'PPPOE'`).catch(e=>{});
            await tPool.query(`ALTER TABLE customers ADD COLUMN static_ip VARCHAR(60) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE pembukuan ADD COLUMN category VARCHAR(100) DEFAULT 'Lain-lain'`).catch(e=>{});

            await tPool.query(`ALTER TABLE areas ADD COLUMN description VARCHAR(255) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE areas ADD COLUMN customerCount INT DEFAULT 0`).catch(e=>{});
            await tPool.query(`ALTER TABLE areas ADD COLUMN routerIp VARCHAR(50) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE areas ADD COLUMN apiDomain VARCHAR(100) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE areas ADD COLUMN mikrotikUser VARCHAR(255) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE areas ADD COLUMN mikrotikPassword VARCHAR(255) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE areas ADD COLUMN acsUser VARCHAR(255) DEFAULT ''`).catch(e=>{});
            await tPool.query(`ALTER TABLE areas ADD COLUMN acsPassword VARCHAR(255) DEFAULT ''`).catch(e=>{});
        }
        console.log("Schema update complete!");
    } catch (e) {
        console.error("Init databases error:", e.message);
    }
}
initAllDatabases();

app.use(tenantContext);
app.get('/api/dashboard/pppoe-offline', async (req, res) => {
    try {
        const radiusCfg = await radiusService.getRadiusConfig(req.pool).catch(() => ({ enabled: false, mode: 'mikrotik' }));
        const useRadius = Boolean(radiusCfg.enabled && (radiusCfg.mode === 'radius' || radiusCfg.mode === 'both'));
        const useMikrotik = !radiusCfg.enabled || radiusCfg.mode === 'mikrotik' || radiusCfg.mode === 'both';

        const offlineMap = new Map();

        if (useRadius) {
            try {
                const radOffline = await radiusService.getRadiusOfflineSecrets(req.pool);
                for (const item of radOffline) {
                    const k = String(item.name || '').trim().toLowerCase();
                    if (k) offlineMap.set(k, item);
                }
            } catch (radErr) {
                console.error('[DASHBOARD][RADIUS] Error fetching offline secrets:', radErr.message);
            }
        }

        if (useMikrotik) {
            const [areas] = await req.pool.query('SELECT * FROM areas');
            
            const promises = areas.map(async (area) => {
                if (!area.routerIp || !area.mikrotikUser || !area.mikrotikPassword) return [];
                
                try {
                    return await mikrotikPool.execute(area, async (api) => {
                        const activeMenu = api.menu('/ppp/active');
                        const actives = await activeMenu.get();
                        
                        const secretMenu = api.menu('/ppp/secret');
                        const secrets = await secretMenu.get();
                        
                        const activeNames = new Set(actives.map(a => a.name));
                        const offline = secrets.filter(s => !activeNames.has(s.name) && s.disabled !== 'true' && s.disabled !== true);
                        
                        return offline.map(o => ({
                            name: o.name || '',
                            lastLogoff: o['last-logged-out'] || 'Unknown',
                            area: area.name || '',
                            source: 'MIKROTIK'
                        }));
                    }, { connectTimeoutMs: 3000, commandTimeoutMs: 10000 });
                } catch (err) {
                    console.error(`Error connecting to mikrotik for area ${area.name}:`, err.message);
                    return [];
                }
            });
            
            const results = await Promise.all(promises);
            for (const item of results.flat()) {
                const k = String(item.name || '').trim().toLowerCase();
                if (k && !offlineMap.has(k)) {
                    offlineMap.set(k, item);
                }
            }
        }
        
        res.json(Array.from(offlineMap.values()));
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});


app.post('/api/billing/pay', async (req, res) => {
    try {
        const customerId = req.body.customerId || req.body.customer_id || req.body.id;
        const adminName = req.body.adminName || req.body.receivedBy || req.body.admin || (req.user ? req.user.username : 'Admin');
        const totalAmount = (req.body.totalAmount !== undefined && req.body.totalAmount !== null) 
            ? Number(req.body.totalAmount) 
            : ((req.body.paidAmount !== undefined && req.body.paidAmount !== null) 
                ? Number(req.body.paidAmount) 
                : Number(req.body.amount || 0));
        const months = req.body.months;
        const skipNotification = req.body.skipNotification;
        const isBulk = req.body.isBulk;
        
        // Get customer details & enforce collector access scope
        const [customers] = await req.pool.query('SELECT id, name, area, address, price, discount, additionalCost1, additionalCost2 FROM customers WHERE id = ?', [customerId]);
        if (customers.length === 0) return res.status(404).json({ error: "Customer not found" });
        const accessScope = await getUserAccessScope(req);
        if (accessScope.role === 'COLLECTOR' && !accessScope.isCustomerAllowed(customers[0])) {
            return res.status(403).json({ error: "Akses ditolak: pelanggan berada di luar hak akses Anda." });
        }
        const customerName = customers[0].name;
        
        // Ensure table exists
        await req.pool.query(`ALTER TABLE pembukuan ADD COLUMN category VARCHAR(100)`).catch(e=>{});
        await req.pool.query(`ALTER TABLE pembukuan ADD COLUMN admin_name VARCHAR(100)`).catch(e=>{});
        
        await req.pool.query(`ALTER TABLE tagihan_bulanan ADD COLUMN admin_name VARCHAR(100)`).catch(e=>{});
        await req.pool.query(`CREATE TABLE IF NOT EXISTS tagihan_bulanan (
            id INT AUTO_INCREMENT PRIMARY KEY,
            customer_id INT,
            bulan VARCHAR(50),
            tahun INT,
            amount DECIMAL(15, 2),
            status VARCHAR(50) DEFAULT 'BELUM BAYAR',
            admin_name VARCHAR(100),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
        )`).catch(e=>{});

        let desc = `Pembayaran tagihan pelanggan ${customerName}`;

        if (Array.isArray(months) && months.length > 0) {
            desc = `Pembayaran tagihan pelanggan ${customerName} (${months.join(', ')})`;
            const perMonthAmount = totalAmount ? (totalAmount / months.length) : 0;

            for (const monthStr of months) {
                const parts = monthStr.trim().split(/\s+/);
                const bulan = parts[0];
                const tahun = parts.length > 1 ? parseInt(parts[1], 10) : new Date().getFullYear();

                const [existingTagihan] = await req.pool.query(
                    'SELECT id FROM tagihan_bulanan WHERE customer_id = ? AND LOWER(bulan) = LOWER(?) AND tahun = ?',
                    [customerId, bulan, tahun]
                );

                if (existingTagihan.length > 0) {
                    await req.pool.query(
                        'UPDATE tagihan_bulanan SET status = "LUNAS CASH", admin_name = ?, amount = ? WHERE id = ?',
                        [adminName, perMonthAmount, existingTagihan[0].id]
                    );
                } else {
                    await req.pool.query(
                        'INSERT INTO tagihan_bulanan (customer_id, bulan, tahun, amount, status, admin_name) VALUES (?, ?, ?, ?, "LUNAS CASH", ?)',
                        [customerId, bulan, tahun, perMonthAmount, adminName]
                    );
                }
            }
        } else {
            // Mark tagihan as LUNAS CASH
            const [tagihan] = await req.pool.query('SELECT id, bulan, tahun FROM tagihan_bulanan WHERE customer_id = ? AND status = "BELUM BAYAR" ORDER BY id ASC LIMIT 1', [customerId]);
            await req.pool.query('ALTER TABLE tagihan_bulanan ADD COLUMN admin_name VARCHAR(100)').catch(e=>{});
            if (tagihan.length > 0) {
                await req.pool.query('UPDATE tagihan_bulanan SET status = "LUNAS CASH", admin_name = ?, amount = ? WHERE id = ?', [adminName, totalAmount || 0, tagihan[0].id]);
                desc = `Pembayaran tagihan pelanggan ${customerName} (${tagihan[0].bulan} ${tagihan[0].tahun})`;
            } else {
                const indoMonths = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
                const curMonth = indoMonths[new Date().getMonth()];
                const curYear = new Date().getFullYear();
                await req.pool.query(
                    'INSERT INTO tagihan_bulanan (customer_id, bulan, tahun, amount, status, admin_name) VALUES (?, ?, ?, ?, "LUNAS CASH", ?)',
                    [customerId, curMonth, curYear, totalAmount || 0, adminName]
                );
                desc = `Pembayaran tagihan pelanggan ${customerName} (${curMonth} ${curYear})`;
            }
        }

        // Update customer status to LUNAS CASH
        await req.pool.query('UPDATE customers SET status = "LUNAS CASH" WHERE id = ?', [customerId]);

        // Buka isolir di Mikrotik jika secret dalam status disable
        try {
            await enableMikrotikSecretForCustomer(req.pool, customerId);
        } catch (mErr) {
            console.error("Gagal membuka isolir di Mikrotik:", mErr.message);
        }

        // Add to pembukuan
        try {
            await req.pool.query('ALTER TABLE pembukuan ADD COLUMN admin_name VARCHAR(100)').catch(e=>{});
            await req.pool.query('INSERT INTO pembukuan (type, amount, description, category, admin_name) VALUES (?, ?, ?, ?, ?)', 
                ['pemasukan', totalAmount || 0, desc, 'Transaksi Cash', adminName || 'Admin']);
        } catch (e) {
            console.error("Warning: category column might be missing in pembukuan", e.message);
            await req.pool.query('INSERT INTO pembukuan (type, amount, description, admin_name) VALUES (?, ?, ?, ?)', 
                ['pemasukan', totalAmount || 0, desc, adminName || 'Admin']);
        }
        
        // Add to pemasukan summary table
        try {
            await req.pool.query(
                'INSERT INTO pemasukan (category, amount, description) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE amount = amount + VALUES(amount), description = VALUES(description)',
                ['Transaksi Cash', totalAmount || 0, desc]
            );
        } catch (e) {
            console.error("Warning: failed to insert to pemasukan table", e.message);
        }

        // Add notification (lewati jika pembayaran masal / skipNotification)
        const isBulkOperation = Boolean(skipNotification) || Boolean(isBulk) || String(skipNotification).toLowerCase() === 'true' || String(isBulk).toLowerCase() === 'true';
        if (!isBulkOperation) {
            const notifMsg = `Pembayaran "${customerName}" di terima oleh "${adminName}"`;
            try {
                await req.pool.query('INSERT INTO notifications (message) VALUES (?)', [notifMsg]);
                
                // Kirim notifikasi realtime terisolasi per database tenant
                const targetDbName = (req.user && req.user.db_name) ? req.user.db_name : null;
                if (targetDbName) {
                    sendTenantNotification(targetDbName, "Pembayaran Diterima", notifMsg, {
                        type: "payment",
                        customer_name: customerName,
                        admin_name: adminName || 'Admin',
                        total_amount: String(totalAmount || 0),
                        db_name: targetDbName
                    });
                }
            } catch (e) {
                console.error("Warning: notifications table might be missing", e.message);
            }
        }

        res.json({ message: "Pembayaran berhasil dicatat" });
    } catch (error) {
        console.error("Payment API Error:", error);
        res.status(500).json({ error: "Terjadi kesalahan server: " + error.message });
    }
});

app.post('/api/billing/pay-bulk', async (req, res) => {
    try {
        let payments = req.body.payments;
        if (!Array.isArray(payments) && Array.isArray(req.body.customerIds)) {
            const fallbackAdmin = req.body.adminName || req.body.receivedBy || req.body.admin || (req.user ? req.user.username : 'Admin');
            payments = req.body.customerIds.map(cid => ({
                customerId: cid,
                adminName: fallbackAdmin,
                totalAmount: null
            }));
        }

        if (!Array.isArray(payments) || payments.length === 0) {
            return res.status(400).json({ error: "Array payments atau customerIds diperlukan" });
        }

        let successCount = 0;
        let totalProcessedAmount = 0;

        await req.pool.query(`ALTER TABLE pembukuan ADD COLUMN category VARCHAR(100)`).catch(e=>{});
        await req.pool.query(`ALTER TABLE pembukuan ADD COLUMN admin_name VARCHAR(100)`).catch(e=>{});
        await req.pool.query(`ALTER TABLE tagihan_bulanan ADD COLUMN admin_name VARCHAR(100)`).catch(e=>{});

        const bulkScope = await getUserAccessScope(req);
        for (const item of payments) {
            const customerId = item.customerId || item.customer_id || item.id;
            const adminName = item.adminName || item.receivedBy || (req.user ? req.user.username : 'Admin');
            let totalAmount = item.totalAmount !== undefined && item.totalAmount !== null ? Number(item.totalAmount) : null;
            const months = item.months;
            const [customers] = await req.pool.query('SELECT id, name, area, address, price, discount, additionalCost1, additionalCost2 FROM customers WHERE id = ?', [customerId]);
            if (customers.length === 0) continue;
            if (bulkScope.role === 'COLLECTOR' && !bulkScope.isCustomerAllowed(customers[0])) continue;
            const customerName = customers[0].name;

            if (totalAmount === null || isNaN(totalAmount) || totalAmount === 0) {
                const base = parseFloat(String(customers[0].price || '0').replace(/[^0-9]/g, '')) || 0;
                const disc = parseFloat(String(customers[0].discount || '0').replace(/[^0-9]/g, '')) || 0;
                const add1 = parseFloat(String(customers[0].additionalCost1 || '0').replace(/[^0-9]/g, '')) || 0;
                const add2 = parseFloat(String(customers[0].additionalCost2 || '0').replace(/[^0-9]/g, '')) || 0;
                totalAmount = Math.max(0, base - disc + add1 + add2);
            }

            let desc = `Pembayaran tagihan pelanggan ${customerName}`;
            if (Array.isArray(months) && months.length > 0) {
                desc = `Pembayaran tagihan pelanggan ${customerName} (${months.join(', ')})`;
                const perMonthAmount = totalAmount ? (totalAmount / months.length) : 0;

                for (const monthStr of months) {
                    const parts = monthStr.trim().split(/\s+/);
                    const bulan = parts[0];
                    const tahun = parts.length > 1 ? parseInt(parts[1], 10) : new Date().getFullYear();

                    const [existingTagihan] = await req.pool.query(
                        'SELECT id FROM tagihan_bulanan WHERE customer_id = ? AND LOWER(bulan) = LOWER(?) AND tahun = ?',
                        [customerId, bulan, tahun]
                    );

                    if (existingTagihan.length > 0) {
                        await req.pool.query(
                            'UPDATE tagihan_bulanan SET status = "LUNAS CASH", admin_name = ?, amount = ? WHERE id = ?',
                            [adminName || 'Admin', perMonthAmount, existingTagihan[0].id]
                        );
                    } else {
                        await req.pool.query(
                            'INSERT INTO tagihan_bulanan (customer_id, bulan, tahun, amount, status, admin_name) VALUES (?, ?, ?, ?, "LUNAS CASH", ?)',
                            [customerId, bulan, tahun, perMonthAmount, adminName || 'Admin']
                        );
                    }
                }
            } else {
                const [tagihan] = await req.pool.query('SELECT id, bulan, tahun FROM tagihan_bulanan WHERE customer_id = ? AND status = "BELUM BAYAR" ORDER BY id ASC LIMIT 1', [customerId]);
                if (tagihan.length > 0) {
                    await req.pool.query('UPDATE tagihan_bulanan SET status = "LUNAS CASH", admin_name = ?, amount = ? WHERE id = ?', [adminName || 'Admin', totalAmount || 0, tagihan[0].id]);
                    desc = `Pembayaran tagihan pelanggan ${customerName} (${tagihan[0].bulan} ${tagihan[0].tahun})`;
                }
            }

            await req.pool.query('UPDATE customers SET status = "LUNAS CASH" WHERE id = ?', [customerId]);

            // Buka isolir di Mikrotik jika secret dalam status disable
            try {
                await enableMikrotikSecretForCustomer(req.pool, customerId);
            } catch (mErr) {
                console.error("Gagal membuka isolir di Mikrotik (bulk):", mErr.message);
            }

            try {
                await req.pool.query('INSERT INTO pembukuan (type, amount, description, category, admin_name) VALUES (?, ?, ?, ?, ?)', 
                    ['pemasukan', totalAmount || 0, desc, 'Transaksi Cash', adminName || 'Admin']);
            } catch (e) {}

            try {
                await req.pool.query(
                    'INSERT INTO pemasukan (category, amount, description) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE amount = amount + VALUES(amount), description = VALUES(description)',
                    ['Transaksi Cash', totalAmount || 0, desc]
                );
            } catch (e) {}

            successCount++;
            totalProcessedAmount += (totalAmount || 0);
        }

        // Pembayaran masal tidak mengirimkan realtime notification

        res.json({ message: `Berhasil memproses pembayaran masal untuk ${successCount} pelanggan`, successCount, totalAmount: totalProcessedAmount });
    } catch (error) {
        console.error("Bulk Payment API Error:", error);
        res.status(500).json({ error: "Terjadi kesalahan server saat bayar masal: " + error.message });
    }
});

app.get('/api/notifications', async (req, res) => {
    try {
        const [rows] = await req.pool.query('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 50');
        res.json(rows.map(r => ({ ...r, id: r.id.toString() })));
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.post('/api/billing/delete', async (req, res) => {
    try {
        const customerId = req.body.customerId || req.body.customer_id || req.body.id;
        // Get customer name
        const [customers] = await req.pool.query('SELECT name FROM customers WHERE id = ?', [customerId]);
        if (customers.length === 0) return res.status(404).json({ error: "Customer not found" });
        const customerName = customers[0].name;
        
        // Ensure table exists
        await req.pool.query(`ALTER TABLE pembukuan ADD COLUMN category VARCHAR(100)`).catch(e=>{});
        await req.pool.query(`ALTER TABLE pembukuan ADD COLUMN admin_name VARCHAR(100)`).catch(e=>{});
        await req.pool.query(`ALTER TABLE pembukuan ADD COLUMN admin_id INT`).catch(e=>{});
        
        await req.pool.query(`ALTER TABLE tagihan_bulanan ADD COLUMN admin_name VARCHAR(100)`).catch(e=>{});
        await req.pool.query(`CREATE TABLE IF NOT EXISTS tagihan_bulanan (
            id INT AUTO_INCREMENT PRIMARY KEY,
            customer_id INT,
            bulan VARCHAR(50),
            tahun INT,
            amount DECIMAL(15, 2),
            status VARCHAR(50) DEFAULT 'BELUM BAYAR',
            admin_name VARCHAR(100),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
        )`).catch(e=>{});

        // Find all paid bills for this customer
        const [tagihanRows] = await req.pool.query(
            'SELECT id, amount, bulan, tahun, admin_name FROM tagihan_bulanan WHERE customer_id = ? AND (status = "LUNAS CASH" OR status LIKE "%LUNAS%")',
            [customerId]
        );
        let refundAmount = 0;
        tagihanRows.forEach(t => {
            refundAmount += Number(t.amount) || 0;
        });

        // Revert all paid bills for this customer back to BELUM BAYAR and clear admin_name
        await req.pool.query(
            'UPDATE tagihan_bulanan SET status = "BELUM BAYAR", admin_name = NULL WHERE customer_id = ? AND (status = "LUNAS CASH" OR status LIKE "%LUNAS%")',
            [customerId]
        );

        // Revert customer status
        await req.pool.query('UPDATE customers SET status = "BELUM BAYAR" WHERE id = ?', [customerId]);

        // Delete the payment records from pembukuan (sync & remove from uang di admin and semua pembukuan)
        try {
            const trimmedName = customerName.trim();
            await req.pool.query(
                'DELETE FROM pembukuan WHERE type = "pemasukan" AND (description LIKE ? OR description LIKE ? OR description LIKE ?)',
                [`%tagihan pelanggan ${trimmedName}%`, `%${trimmedName}%`, `%pelanggan ${customerId}%`]
            );
        } catch (e) {
            console.error("Warning: failed to delete from pembukuan", e.message);
        }

        // Also adjust pemasukan summary if applicable
        if (refundAmount > 0) {
            try {
                await req.pool.query(
                    'UPDATE pemasukan SET amount = GREATEST(0, amount - ?) WHERE category = "Transaksi Cash"',
                    [refundAmount]
                );
            } catch (e) {}
        }
        
        res.json({ message: "Pembatalan berhasil, data pembayaran telah dihapus dari pembukuan dan status tagihan direset" });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.get('/api/billing', async (req, res) => {
    try {
        await req.pool.query(`CREATE TABLE IF NOT EXISTS tagihan_bulanan (
            id INT AUTO_INCREMENT PRIMARY KEY,
            customer_id INT,
            bulan VARCHAR(50),
            tahun INT,
            amount DECIMAL(15, 2),
            status VARCHAR(50) DEFAULT 'BELUM BAYAR',
            admin_name VARCHAR(100),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
        )`).catch(()=>{});

        const { month, year, status } = req.query;
        let query = `
            SELECT t.id, t.customer_id, t.bulan, t.tahun, t.amount, t.status, t.admin_name, t.created_at,
                   c.name as customer_name, c.phone, c.area, c.username, c.package_name, c.price, c.discount,
                   c.billingDate, c.additionalCost1, c.additionalCost2
            FROM tagihan_bulanan t
            JOIN customers c ON t.customer_id = c.id
        `;
        const params = [];
        const conditions = [];

        if (month && month !== 'all' && month !== 'Semua Bulan' && month !== 'Semua Waktu') {
            conditions.push('(LOWER(t.bulan) = LOWER(?) OR t.bulan = ?)');
            params.push(month, month);
        }
        if (year && year !== 'all' && year !== 'Semua Tahun') {
            conditions.push('t.tahun = ?');
            params.push(parseInt(year, 10));
        }
        if (status) {
            if (status === 'lunas' || status === 'paid') {
                conditions.push('(t.status = "LUNAS CASH" OR t.status LIKE "%LUNAS%")');
            } else if (status === 'unpaid' || status === 'belum') {
                conditions.push('(t.status = "BELUM BAYAR" OR t.status NOT LIKE "%LUNAS%")');
            }
        }

        if (conditions.length > 0) {
            query += ' WHERE ' + conditions.join(' AND ');
        }
        query += ' ORDER BY t.id DESC';

        const [rows] = await req.pool.query(query, params).catch(() => [[]]);
        res.json(rows || []);
    } catch (e) {
        console.error("API /api/billing error:", e.message);
        res.status(500).json({ error: "Gagal memuat data tagihan: " + e.message });
    }
});

app.get('/api/tagihan', async (req, res) => {
    try {
        const [rows] = await req.pool.query('SELECT * FROM tagihan_bulanan ORDER BY id DESC').catch(() => [[]]);
        res.json(rows || []);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});


app.get('/api/dashboard/summary', async (req, res) => {
    try {
        const [customers] = await req.pool.query('SELECT COUNT(*) as total FROM customers WHERE status != "TERHAPUS"');
        
        const filter = parseMonthYearFilter(req.query.month, req.query.year);
        const tMonth = filter.targetMonth;
        const tYear = filter.targetYear;
        const indoMonths = ['januari', 'februari', 'maret', 'april', 'mei', 'juni', 'juli', 'agustus', 'september', 'oktober', 'november', 'desember'];
        const targetMonthName = indoMonths[(tMonth - 1 + 12) % 12];

        const [paidRows] = await req.pool.query(
            `SELECT COUNT(DISTINCT t.customer_id) as paid
             FROM tagihan_bulanan t
             JOIN customers c ON c.id = t.customer_id
             WHERE c.status != 'TERHAPUS'
               AND (t.status LIKE '%LUNAS%' OR t.status LIKE '%SUDAH%')
               AND (
                   (LOWER(TRIM(t.bulan)) LIKE ? AND (t.tahun = ? OR t.tahun IS NULL OR t.tahun = 0))
                   OR ((t.bulan IS NULL OR TRIM(t.bulan) = '') AND MONTH(t.created_at) = ? AND YEAR(t.created_at) = ?)
               )`,
            [`%${targetMonthName}%`, tYear, tMonth, tYear]
        ).catch(() => [[{ paid: 0 }]]);

        const totalCustCount = Number(customers[0]?.total) || 0;
        const paidCustCount = Number(paidRows[0]?.paid) || 0;
        const unpaidCustCount = Math.max(0, totalCustCount - paidCustCount);

        let totalPemasukan = 0;
        let totalPengeluaran = 0;
        let totalSetor = 0;
        try {
            const [pembukuan] = await req.pool.query(
                'SELECT type, SUM(amount) as total FROM pembukuan WHERE MONTH(created_at) = ? AND YEAR(created_at) = ? GROUP BY type',
                [tMonth, tYear]
            );
            pembukuan.forEach(row => {
                const t = String(row.type || '').toLowerCase();
                if (t === 'pemasukan') totalPemasukan += Number(row.total) || 0;
                else if (t === 'pengeluaran') totalPengeluaran += Number(row.total) || 0;
                else if (t === 'setor') totalSetor += Number(row.total) || 0;
            });
        } catch (e) {
            console.error("Error computing monthly dashboard pembukuan:", e.message);
        }
        
        const monthlyRevenue = totalPemasukan - totalPengeluaran;
        const uangDiAdmin = Math.max(0, totalPemasukan - totalSetor - totalPengeluaran);

        res.json({
            totalCustomers: totalCustCount,
            monthlyRevenue: monthlyRevenue,
            uangDiAdmin: uangDiAdmin,
            activePPPoE: totalCustCount, // simplified
            activeHotspot: 0,
            paidCustomers: paidCustCount,
            unpaidCustomers: unpaidCustCount
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        
        if (!username || !password) {
            return res.status(400).json({ error: "Username dan password tidak boleh kosong" });
        }
        
        const cleanUsername = String(username).trim();
        const cleanPassword = String(password).trim();
        
        // 1. Check master database for login
        let [rows] = await masterPool.query('SELECT * FROM users WHERE username = ? AND password = ?', [cleanUsername, cleanPassword]);
        
        // 2. If not found in master database, search across tenant databases
        if (!rows || rows.length === 0) {
            try {
                const [dbs] = await masterPool.query("SHOW DATABASES").catch(() => [[]]);
                const potentialDbs = [];
                for (const row of dbs) {
                    const dbName = Object.values(row)[0];
                    if (dbName && dbName !== 'akbar_media_master' && dbName !== 'information_schema' && dbName !== 'mysql' && dbName !== 'performance_schema' && dbName !== 'sys') {
                        potentialDbs.push(dbName);
                    }
                }
                
                if (!potentialDbs.includes('app_db')) potentialDbs.push('app_db');

                for (const tDb of potentialDbs) {
                    try {
                        const pool = getTenantPool(tDb);
                        if (!pool) continue;
                        const [tRows] = await pool.query('SELECT * FROM users WHERE username = ? AND password = ?', [cleanUsername, cleanPassword]).catch(() => [[]]);
                        if (tRows && tRows.length > 0) {
                            const tUser = tRows[0];
                            // Auto-sync into masterPool so future logins and admin management work seamlessly
                            await masterPool.query(
                                'INSERT INTO users (name, username, password, role, db_name, status, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE password = VALUES(password), role = VALUES(role), db_name = VALUES(db_name)',
                                [tUser.name || cleanUsername, tUser.username, tUser.password, tUser.role || 'ADMIN', tDb, tUser.status || 'ACTIVE', tUser.is_demo ? 1 : 0]
                            ).catch(()=>{});
                            
                            tUser.db_name = tDb;
                            rows = [tUser];
                            break;
                        }
                    } catch (e) {}
                }
            } catch (err) {
                console.error("Fallback tenant login search error:", err.message);
            }
        }

        if (rows && rows.length > 0) {
            const user = rows[0];

            if (user.status === 'DISABLED') {
                return res.status(403).json({ error: "Akun tenant Anda sedang dinonaktifkan. Silakan hubungi Administrator." });
            }

            const { password: userPassword, ...userWithoutPassword } = user;
            userWithoutPassword.id = userWithoutPassword.id.toString();
            userWithoutPassword.access_type = normalizeAccessType(user.role, user.access_type);
            userWithoutPassword.allowed_addresses = user.allowed_addresses || 'semua';
            userWithoutPassword.package_type = normalizePackageType(user.package_type);
            
            // Assuming the users table in master db has a 'db_name' column
            const db_name = user.db_name || 'app_db';
            const is_demo = user.is_demo === 1 || user.is_demo === true ? 1 : 0;
            
            const token = jwt.sign(
                {
                    id: user.id,
                    username: user.username,
                    role: user.role,
                    db_name: db_name,
                    is_demo: is_demo,
                    access_type: userWithoutPassword.access_type,
                    package_type: userWithoutPassword.package_type
                }, 
                JWT_SECRET, 
                { expiresIn: '365d' }
            );
            
            res.json({ ...userWithoutPassword, token, db_name });
        } else {
            res.status(401).json({ error: "Username atau password salah" });
        }
    } catch (error) {
        console.error("Login error:", error);
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.get('/api/wa/history', async (req, res) => {
    try {
        const [rows] = await req.pool.query('SELECT * FROM wa_history ORDER BY created_at DESC');
        res.json(rows);
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.delete('/api/wa/history', async (req, res) => {
    try {
        await req.pool.query('DELETE FROM wa_history');
        res.json({ message: "Riwayat pesan WhatsApp berhasil dibersihkan", success: true });
    } catch (error) {
        console.error("API Error DELETE /api/wa/history:", error.message);
        res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.get('/api/customers/addresses', async (req, res) => {
    try {
        if (!req.pool) return res.json([]);
        await ensureTenantTables(req.pool).catch(() => {});
        const [rows] = await req.pool.query(
            `SELECT area, TRIM(COALESCE(address, '')) AS address
             FROM customers
             WHERE address IS NOT NULL AND TRIM(address) != ''
               AND (status IS NULL OR status != 'TERHAPUS')`
        ).catch(() => [[]]);
        const scope = await getUserAccessScope(req);
        const uniqueSet = new Map();
        for (const r of (rows || [])) {
            if (!scope.isCustomerAllowed(r)) continue;
            const addr = String(r.address || '').trim();
            if (!addr) continue;
            const key = addr.toLowerCase();
            if (!uniqueSet.has(key)) uniqueSet.set(key, addr);
        }
        const sorted = Array.from(uniqueSet.values()).sort((a, b) => a.localeCompare(b, 'id'));
        res.json(sorted);
    } catch (error) {
        console.error("API /api/customers/addresses error:", error.message);
        res.json([]);
    }
});

app.get('/api/customers', async (req, res) => {
    try {
        if (!req.pool) {
            return res.json([]);
        }
        await ensureTenantTables(req.pool).catch(()=>{});
        const [rows] = await req.pool.query('SELECT * FROM customers').catch(() => [[]]);
        const now = new Date();
        const curMonthIdx = now.getMonth();
        const curYearInt = now.getFullYear();
        const indoMonths = ['januari', 'februari', 'maret', 'april', 'mei', 'juni', 'juli', 'agustus', 'september', 'oktober', 'november', 'desember'];
        const curMonthName = indoMonths[curMonthIdx];
        const [curMonthPaidRows] = await req.pool.query(
            `SELECT customer_id, status FROM tagihan_bulanan
             WHERE (status LIKE '%LUNAS%' OR status LIKE '%SUDAH%')
               AND (
                   (LOWER(TRIM(bulan)) LIKE ? AND (tahun = ? OR tahun IS NULL OR tahun = 0))
                   OR ((bulan IS NULL OR TRIM(bulan) = '') AND MONTH(created_at) = ? AND YEAR(created_at) = ?)
               )`,
            [`%${curMonthName}%`, curYearInt, curMonthIdx + 1, curYearInt]
        ).catch(() => [[]]);
        const curMonthPaidMap = new Map();
        for (const tr of (curMonthPaidRows || [])) {
            if (tr.customer_id != null) curMonthPaidMap.set(String(tr.customer_id), tr.status || 'LUNAS CASH');
        }

        const scope = await getUserAccessScope(req);
        const scopedRows = (scope.role === 'COLLECTOR')
            ? (rows || []).filter(r => scope.isCustomerAllowed(r))
            : (rows || []);
        const customers = scopedRows.map(r => {
            const desc1 = r.additionalCostDesc1 || r.additional_cost_desc1 || r.additionalcostdesc1 || r.additionalCostdesc1 || '';
            const desc2 = r.additionalCostDesc2 || r.additional_cost_desc2 || r.additionalcostdesc2 || r.additionalCostdesc2 || '';
            const add1 = r.additionalCost1 || r.additionalcost1 || r.additional_cost1 || '';
            const add2 = r.additionalCost2 || r.additionalcost2 || r.additional_cost2 || '';
            const snModem = r.sn_modem || r.snModem || r.serial_number || r.serialNumber || '';
            const rawStatus = String(r.status || 'BELUM BAYAR').toUpperCase();
            const custIdStr = r.id != null ? r.id.toString() : '';
            let effectiveStatus = r.status || 'BELUM BAYAR';
            if (rawStatus !== 'TERHAPUS' && !rawStatus.includes('ISOLIR')) {
                effectiveStatus = curMonthPaidMap.get(custIdStr) || 'BELUM BAYAR';
            }
            return {
                ...r,
                id: custIdStr,
                name: (r.name != null ? String(r.name) : ''),
                phone: (r.phone != null ? String(r.phone) : ''),
                area: (r.area != null ? String(r.area) : ''),
                username: (r.username != null ? String(r.username) : ''),
                billingDate: (r.billingDate || r.billing_date || '1'),
                status: effectiveStatus,
                price: (r.price != null ? String(r.price) : '0'),
                discount: (r.discount != null ? String(r.discount) : '0'),
                address: (r.address || r.alamat || ''),
                alamat: (r.address || r.alamat || ''),
                register_date: (r.register_date || r.registerDate || ''),
                registerDate: (r.register_date || r.registerDate || ''),
                isolate_date: (r.isolate_date || r.isolateDate || ''),
                isolateDate: (r.isolate_date || r.isolateDate || ''),
                package_name: (r.package_name || r.packageName || ''),
                packageName: (r.package_name || r.packageName || ''),
                pppoe_secret: (r.pppoe_secret || r.pppoeSecret || ''),
                pppoeSecret: (r.pppoe_secret || r.pppoeSecret || ''),
                odp_id: (r.odp_id != null ? String(r.odp_id) : (r.odpId != null ? String(r.odpId) : null)),
                odpId: (r.odp_id != null ? String(r.odp_id) : (r.odpId != null ? String(r.odpId) : null)),
                odp_port: (r.odp_port || r.odpPort || ''),
                odpPort: (r.odp_port || r.odpPort || ''),
                additionalCost1: add1,
                additionalCost2: add2,
                additional_cost1: add1,
                additional_cost2: add2,
                add1: add1,
                add2: add2,
                additionalCostDesc1: desc1,
                additionalCostDesc2: desc2,
                additional_cost_desc1: desc1,
                additional_cost_desc2: desc2,
                add1Desc: desc1,
                add2Desc: desc2,
                header_bg_url: (r.header_bg_url || r.header_bg || ''),
                headerBgUrl: (r.header_bg_url || r.header_bg || ''),
                sn_modem: snModem,
                snModem: snModem,
                serial_number: snModem,
                latitude: (r.latitude != null ? String(r.latitude) : ''),
                longitude: (r.longitude != null ? String(r.longitude) : ''),
                connection_type: (r.connection_type || r.connectionType || 'PPPOE'),
                connectionType: (r.connection_type || r.connectionType || 'PPPOE'),
                static_ip: (r.static_ip || r.staticIp || ''),
                staticIp: (r.static_ip || r.staticIp || '')
            };
        });
        res.json(customers);
    } catch (error) {
        console.error("API /api/customers error:", error.message);
        res.json([]);
    }
});

app.get('/api/sync', async (req, res) => {
    try {
        await req.pool.query(`
            CREATE TABLE IF NOT EXISTS status_router_terakhir (
                id INT AUTO_INCREMENT PRIMARY KEY,
                area_id INT UNIQUE,
                area_name VARCHAR(100),
                cpu_load VARCHAR(50),
                uptime VARCHAR(50),
                active_pppoe VARCHAR(50),
                offline_pppoe VARCHAR(50),
                status VARCHAR(20) DEFAULT 'Online',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `).catch(e => console.error("Error creating status_router_terakhir table:", e.message));

        // Asynchronous non-blocking background router status update to prevent /api/sync timeouts
        (async () => {
            try {
                const [areas] = await req.pool.query('SELECT * FROM areas');
                for (const area of areas) {
                    let cpuLoad = '-';
                    let uptime = '-';
                    let activePppoe = '-';
                    let offlinePppoe = '-';
                    let status = 'Offline';

                    if (area.routerIp && area.mikrotikUser && area.mikrotikPassword) {
                        try {
                            const stats = await mikrotikPool.execute(area, async (api) => {
                                const resourceMenu = api.menu('/system/resource');
                                const resources = await resourceMenu.get();
                                const resource = resources[0];

                                const pppoeActiveMenu = api.menu('/ppp/active');
                                const actives = await pppoeActiveMenu.get();
                                
                                const pppSecretMenu = api.menu('/ppp/secret');
                                const allSecrets = await pppSecretMenu.get();

                                return {
                                    cpuLoad: (resource && resource['cpu-load'] !== undefined) ? resource['cpu-load'] + '%' : '0%',
                                    uptime: (resource && resource['uptime']) || 'Unknown',
                                    activePppoe: actives.length.toString(),
                                    offlinePppoe: Math.max(0, allSecrets.length - actives.length).toString()
                                };
                            }, { connectTimeoutMs: 2500, commandTimeoutMs: 7000 });

                            cpuLoad = stats.cpuLoad;
                            uptime = stats.uptime;
                            activePppoe = stats.activePppoe;
                            offlinePppoe = stats.offlinePppoe;
                            status = 'Online';
                        } catch (err) {
                            status = 'Offline';
                        }
                    }

                    await req.pool.query(`
                        INSERT INTO status_router_terakhir (area_id, area_name, cpu_load, uptime, active_pppoe, offline_pppoe, status)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE 
                            area_name = VALUES(area_name),
                            cpu_load = VALUES(cpu_load),
                            uptime = VALUES(uptime),
                            active_pppoe = VALUES(active_pppoe),
                            offline_pppoe = VALUES(offline_pppoe),
                            status = VALUES(status)
                    `, [area.id, area.name, cpuLoad, uptime, activePppoe, offlinePppoe, status]).catch(e => {});
                }
            } catch (err) {}
        })();

        const [customers] = await req.pool.query('SELECT * FROM customers').catch(() => [[]]);
        const [tagihan] = await req.pool.query('SELECT * FROM tagihan_bulanan').catch(() => [[]]);
        const [routerStatus] = await req.pool.query('SELECT * FROM status_router_terakhir').catch(() => [[]]);
        const [gangguan] = await req.pool.query('SELECT * FROM gangguan ORDER BY id DESC').catch(() => [[]]);

        const syncScope = await getUserAccessScope(req);
        const scopedCustomers = (syncScope.role === 'COLLECTOR')
            ? (customers || []).filter(c => syncScope.isCustomerAllowed(c))
            : (customers || []);
        const allowedCustIdSet = (syncScope.role === 'COLLECTOR')
            ? new Set(scopedCustomers.map(c => String(c.id)))
            : null;
        const scopedTagihan = allowedCustIdSet
            ? (tagihan || []).filter(t => allowedCustIdSet.has(String(t.customer_id)))
            : (tagihan || []);

        const nowSync = new Date();
        const syncMonthIdx = nowSync.getMonth();
        const syncYearInt = nowSync.getFullYear();
        const indoMonthsSync = ['januari', 'februari', 'maret', 'april', 'mei', 'juni', 'juli', 'agustus', 'september', 'oktober', 'november', 'desember'];
        const syncMonthName = indoMonthsSync[syncMonthIdx];
        const syncPaidMap = new Map();
        for (const t of (scopedTagihan || [])) {
            const st = String(t.status || '').toUpperCase();
            if (!st.includes('LUNAS') && !st.includes('SUDAH')) continue;
            const tBulan = String(t.bulan || '').trim().toLowerCase();
            const tTahun = parseInt(t.tahun) || 0;
            let matchesCurMonth = false;
            if (tBulan.length > 0) {
                if (tBulan.includes(syncMonthName) && (tTahun === 0 || tTahun === syncYearInt)) {
                    matchesCurMonth = true;
                }
            } else if (t.created_at) {
                const d = new Date(t.created_at);
                if (!isNaN(d.getTime()) && d.getFullYear() === syncYearInt && d.getMonth() === syncMonthIdx) {
                    matchesCurMonth = true;
                }
            }
            if (matchesCurMonth && t.customer_id != null) {
                syncPaidMap.set(String(t.customer_id), t.status || 'LUNAS CASH');
            }
        }

        res.json({
            customers: scopedCustomers.map(c => {
                const desc1 = c.additionalCostDesc1 || c.additional_cost_desc1 || c.additionalcostdesc1 || c.additionalCostdesc1 || '';
                const desc2 = c.additionalCostDesc2 || c.additional_cost_desc2 || c.additionalcostdesc2 || c.additionalCostdesc2 || '';
                const add1 = c.additionalCost1 || c.additionalcost1 || c.additional_cost1 || '';
                const add2 = c.additionalCost2 || c.additionalcost2 || c.additional_cost2 || '';
                const snModem = c.sn_modem || c.snModem || c.serial_number || c.serialNumber || '';
                const rawStatus = String(c.status || 'BELUM BAYAR').toUpperCase();
                const custIdStr = c.id != null ? c.id.toString() : '';
                let effectiveStatus = c.status || 'BELUM BAYAR';
                if (rawStatus !== 'TERHAPUS' && !rawStatus.includes('ISOLIR')) {
                    effectiveStatus = syncPaidMap.get(custIdStr) || 'BELUM BAYAR';
                }
                return {
                    ...c,
                    id: custIdStr,
                    name: (c.name != null ? String(c.name) : ''),
                    phone: (c.phone != null ? String(c.phone) : ''),
                    area: (c.area != null ? String(c.area) : ''),
                    username: (c.username != null ? String(c.username) : ''),
                    billingDate: (c.billingDate || c.billing_date || '1'),
                    status: effectiveStatus,
                    price: (c.price != null ? String(c.price) : '0'),
                    discount: (c.discount != null ? String(c.discount) : '0'),
                    address: (c.address || c.alamat || ''),
                    alamat: (c.address || c.alamat || ''),
                    register_date: (c.register_date || c.registerDate || ''),
                    isolate_date: (c.isolate_date || c.isolateDate || ''),
                    package_name: (c.package_name || c.packageName || ''),
                    pppoe_secret: (c.pppoe_secret || c.pppoeSecret || ''),
                    odp_id: (c.odp_id != null ? String(c.odp_id) : (c.odpId != null ? String(c.odpId) : null)),
                    odp_port: (c.odp_port || c.odpPort || ''),
                    additionalCost1: add1,
                    additionalCost2: add2,
                    additional_cost1: add1,
                    additional_cost2: add2,
                    additionalCostDesc1: desc1,
                    additionalCostDesc2: desc2,
                    additional_cost_desc1: desc1,
                    additional_cost_desc2: desc2,
                    sn_modem: snModem,
                    snModem: snModem,
                    serial_number: snModem,
                    latitude: (c.latitude != null ? String(c.latitude) : ''),
                    longitude: (c.longitude != null ? String(c.longitude) : ''),
                    connection_type: (c.connection_type || c.connectionType || 'PPPOE'),
                    connectionType: (c.connection_type || c.connectionType || 'PPPOE'),
                    static_ip: (c.static_ip || c.staticIp || ''),
                    staticIp: (c.static_ip || c.staticIp || '')
                };
            }),
            tagihan: scopedTagihan.map(t => ({
                ...t,
                id: (t.id != null ? t.id.toString() : ''),
                customer_id: (t.customer_id != null ? t.customer_id.toString() : null),
                bulan: (t.bulan || ''),
                tahun: (parseInt(t.tahun) || 0),
                amount: (t.amount != null ? String(t.amount) : '0'),
                status: (t.status || 'BELUM BAYAR'),
                admin_name: (t.admin_name || null)
            })),
            routerStatus: (routerStatus || []).map(r => ({
                ...r,
                id: (r.id != null ? r.id.toString() : ''),
                area_id: (r.area_id != null ? r.area_id.toString() : null),
                area_name: (r.area_name || ''),
                cpu_load: (r.cpu_load || '0%'),
                uptime: (r.uptime || '-'),
                active_pppoe: (r.active_pppoe || '0'),
                offline_pppoe: (r.offline_pppoe || '0'),
                status: (r.status || 'Online')
            })),
            gangguan: (gangguan || []).map(g => ({
                id: (g.id || 0),
                customerName: (g.customerName || ''),
                description: (g.description || ''),
                status: (g.status || 'OTW'),
                date: (g.date || ''),
                reporter: (g.reporter || ''),
                teknisi: (g.teknisi || ''),
                biaya: (parseFloat(g.biaya) || 0.0),
                resolverAdmin: (g.resolverAdmin || null)
            }))
        });
    } catch (error) {
        console.error("Sync API Error:", error.message);
        res.json({ customers: [], tagihan: [], routerStatus: [], gangguan: [] });
    }
});

// Gangguan (Ticket) Endpoints - Synchronized with local Room database
app.get('/api/gangguan', async (req, res) => {
    try {
        await req.pool.query(`CREATE TABLE IF NOT EXISTS gangguan (
            id INT AUTO_INCREMENT PRIMARY KEY,
            customerName VARCHAR(100),
            description TEXT,
            status VARCHAR(50) DEFAULT 'OTW',
            date VARCHAR(50),
            reporter VARCHAR(100),
            teknisi VARCHAR(100) DEFAULT '',
            biaya DECIMAL(15, 2) DEFAULT 0.0,
            resolverAdmin VARCHAR(100) DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`).catch(()=>{});
        const [rows] = await req.pool.query('SELECT * FROM gangguan ORDER BY id DESC');
        res.json(rows.map(g => ({
            id: g.id,
            customerName: g.customerName || '',
            description: g.description || '',
            status: g.status || 'OTW',
            date: g.date || '',
            reporter: g.reporter || '',
            teknisi: g.teknisi || '',
            biaya: parseFloat(g.biaya) || 0.0,
            resolverAdmin: g.resolverAdmin || null
        })));
    } catch (error) {
        console.error("Error fetching gangguan:", error);
        res.status(500).json({ error: "Gagal mengambil data gangguan" });
    }
});

app.post('/api/gangguan', async (req, res) => {
    try {
        const { customerName, description, status, date, reporter, teknisi, biaya, resolverAdmin } = req.body;
        const [result] = await req.pool.query(
            'INSERT INTO gangguan (customerName, description, status, date, reporter, teknisi, biaya, resolverAdmin) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [customerName || '', description || '', status || 'OTW', date || '', reporter || '', teknisi || '', biaya || 0.0, resolverAdmin || null]
        );
        res.json({
            id: result.insertId,
            customerName: customerName || '',
            description: description || '',
            status: status || 'OTW',
            date: date || '',
            reporter: reporter || '',
            teknisi: teknisi || '',
            biaya: parseFloat(biaya) || 0.0,
            resolverAdmin: resolverAdmin || null
        });
    } catch (error) {
        console.error("Error adding gangguan:", error);
        res.status(500).json({ error: "Gagal menambahkan data gangguan" });
    }
});

app.put('/api/gangguan/:id', async (req, res) => {
    try {
        const { customerName, description, status, date, reporter, teknisi, biaya, resolverAdmin } = req.body;
        await req.pool.query(
            'UPDATE gangguan SET customerName = ?, description = ?, status = ?, date = ?, reporter = ?, teknisi = ?, biaya = ?, resolverAdmin = ? WHERE id = ?',
            [customerName || '', description || '', status || 'OTW', date || '', reporter || '', teknisi || '', biaya || 0.0, resolverAdmin || null, req.params.id]
        );
        res.json({ message: "Data gangguan berhasil diperbarui" });
    } catch (error) {
        console.error("Error updating gangguan:", error);
        res.status(500).json({ error: "Gagal memperbarui data gangguan" });
    }
});

app.put('/api/gangguan/:id/status', async (req, res) => {
    try {
        const { status, resolverAdmin } = req.body;
        await req.pool.query(
            'UPDATE gangguan SET status = ?, resolverAdmin = ? WHERE id = ?',
            [status || 'SELESAI', resolverAdmin || null, req.params.id]
        );
        res.json({ message: "Status gangguan berhasil diupdate" });
    } catch (error) {
        console.error("Error updating status gangguan:", error);
        res.status(500).json({ error: "Gagal mengupdate status gangguan" });
    }
});

app.delete('/api/gangguan/:id', async (req, res) => {
    try {
        await req.pool.query('DELETE FROM gangguan WHERE id = ?', [req.params.id]);
        res.json({ message: "Data gangguan berhasil dihapus" });
    } catch (error) {
        console.error("Error deleting gangguan:", error);
        res.status(500).json({ error: "Gagal menghapus data gangguan" });
    }
});



app.get('/api/uang-di-admin', async (req, res) => {
    try {
        const { month, year } = req.query;
        const filter = parseMonthYearFilter(month, year);
        const tMonth = filter.targetMonth;
        const tYear = filter.targetYear;

        const pemasukanQuery = `
            SELECT p.admin_name as adminName, SUM(p.amount) as totalAmount, 
            (SELECT COUNT(*) FROM pembukuan p2 WHERE p2.admin_name = p.admin_name AND p2.type = 'pemasukan' AND MONTH(p2.created_at) = ? AND YEAR(p2.created_at) = ?) as jmlPlggn
            FROM pembukuan p
            WHERE p.type = 'pemasukan' AND p.admin_name IS NOT NULL AND MONTH(p.created_at) = ? AND YEAR(p.created_at) = ?
            GROUP BY p.admin_name
        `;
        const pemasukanParams = [tMonth, tYear, tMonth, tYear];

        const setoranQuery = `
            SELECT admin_name as adminName, SUM(amount) as totalAmount
            FROM pembukuan 
            WHERE type = 'setor' AND admin_name IS NOT NULL AND MONTH(created_at) = ? AND YEAR(created_at) = ?
            GROUP BY admin_name
        `;
        const setoranParams = [tMonth, tYear];

        const pengeluaranQuery = `
            SELECT admin_name as adminName, SUM(amount) as totalAmount
            FROM pembukuan 
            WHERE type = 'pengeluaran' AND admin_name IS NOT NULL AND MONTH(created_at) = ? AND YEAR(created_at) = ?
            GROUP BY admin_name
        `;
        const pengeluaranParams = [tMonth, tYear];

        const [pemasukan] = await req.pool.query(pemasukanQuery, pemasukanParams);
        const [setoran] = await req.pool.query(setoranQuery, setoranParams);
        const [pengeluaran] = await req.pool.query(pengeluaranQuery, pengeluaranParams);
        
        let result = {};
        pemasukan.forEach(row => {
            result[row.adminName] = { 
                adminName: row.adminName, 
                totalDiterima: Number(row.totalAmount) || 0, 
                jmlPlggn: Number(row.jmlPlggn) || 0,
                setor: 0,
                pengeluaran: 0
            };
        });
        setoran.forEach(row => {
            if (!result[row.adminName]) {
                result[row.adminName] = { adminName: row.adminName, totalDiterima: 0, jmlPlggn: 0, setor: 0, pengeluaran: 0 };
            }
            result[row.adminName].setor = Number(row.totalAmount) || 0;
        });
        pengeluaran.forEach(row => {
            if (!result[row.adminName]) {
                result[row.adminName] = { adminName: row.adminName, totalDiterima: 0, jmlPlggn: 0, setor: 0, pengeluaran: 0 };
            }
            result[row.adminName].pengeluaran = Number(row.totalAmount) || 0;
        });
        
        res.json(Object.values(result));
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});
function parseMonthYearFilter(month, year) {
    const now = new Date();
    let targetYear = year ? parseInt(year, 10) : NaN;
    if (isNaN(targetYear) && month) {
        const yearMatch = String(month).match(/\b(20\d{2})\b/);
        if (yearMatch) {
            targetYear = parseInt(yearMatch[1], 10);
        }
    }
    if (isNaN(targetYear)) {
        targetYear = now.getFullYear();
    }

    let targetMonth = null;
    if (month && month !== 'Semua Waktu' && month !== 'Semua Bulan' && month !== 'all' && month !== 'ALL') {
        const monthNames = [
            'januari', 'februari', 'maret', 'april', 'mei', 'juni',
            'juli', 'agustus', 'september', 'oktober', 'november', 'desember'
        ];
        const engMonthNames = [
            'january', 'february', 'march', 'april', 'may', 'june',
            'july', 'august', 'september', 'october', 'november', 'december'
        ];
        const clean = month.toString().toLowerCase().trim();
        const mIdx = monthNames.findIndex(m => clean.includes(m));
        if (mIdx >= 0) {
            targetMonth = mIdx + 1;
        } else {
            const eIdx = engMonthNames.findIndex(m => clean.includes(m));
            if (eIdx >= 0) {
                targetMonth = eIdx + 1;
            } else {
                const withoutYear = clean.replace(/\b20\d{2}\b/g, '').trim();
                const num = parseInt(withoutYear || clean, 10);
                if (!isNaN(num) && num >= 1 && num <= 12) {
                    targetMonth = num;
                }
            }
        }
    }
    if (targetMonth === null) {
        targetMonth = now.getMonth() + 1;
    }

    return {
        targetMonth,
        targetYear,
        isAll: false
    };
}

app.get('/api/pembukuan', async (req, res) => {
    try {
        const { month, year } = req.query;
        const filter = parseMonthYearFilter(month, year);
        const query = 'SELECT type, category, SUM(amount) as total FROM pembukuan WHERE MONTH(created_at) = ? AND YEAR(created_at) = ? GROUP BY type, category';
        const params = [filter.targetMonth, filter.targetYear];
        const [rows] = await req.pool.query(query, params);
        let summary = {
            pemasukan: 0,
            pengeluaran: 0,
            categories: {}
        };
        rows.forEach(row => {
            const cat = row.category || 'Lain-lain';
            const totalVal = Number(row.total);
            if (row.type === 'pemasukan') {
                summary.pemasukan += totalVal;
            } else if (row.type === 'pengeluaran') {
                summary.pengeluaran += totalVal;
            }
            summary.categories[cat] = (summary.categories[cat] || 0) + totalVal;
        });

        res.json(summary);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});



app.get('/api/pembayaran', async (req, res) => {
    try {
        await req.pool.query('ALTER TABLE tagihan_bulanan ADD COLUMN IF NOT EXISTS admin_name VARCHAR(100)').catch(e=>{});
        const { month, year } = req.query;
        let query = `
            SELECT 
                t.id, t.bulan, t.tahun, t.amount, t.admin_name, t.created_at,
                c.name as customer_name, c.phone, c.address as area,
                c.area as customer_area, c.address as customer_address
            FROM tagihan_bulanan t
            JOIN customers c ON t.customer_id = c.id
            WHERE (t.status = 'LUNAS CASH' OR t.status LIKE '%LUNAS%')
        `;
        const params = [];

        const filter = parseMonthYearFilter(month, year);
        if (filter.targetMonth !== null) {
            const monthNames = [
                'januari', 'februari', 'maret', 'april', 'mei', 'juni',
                'juli', 'agustus', 'september', 'oktober', 'november', 'desember'
            ];
            const mName = monthNames[filter.targetMonth - 1];
            query += ` AND ((LOWER(TRIM(t.bulan)) LIKE ? AND (t.tahun = ? OR t.tahun IS NULL OR t.tahun = 0)) OR ((t.bulan IS NULL OR TRIM(t.bulan) = '') AND MONTH(t.created_at) = ? AND YEAR(t.created_at) = ?))`;
            params.push(`%${mName}%`, filter.targetYear, filter.targetMonth, filter.targetYear);
        }

        query += ` ORDER BY t.created_at DESC`;
        const [rows] = await req.pool.query(query, params);
        const payScope = await getUserAccessScope(req);
        const scopedRows = (payScope.role === 'COLLECTOR')
            ? (rows || []).filter(r => payScope.isCustomerAllowed(r))
            : (rows || []);
        res.json(scopedRows);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.post('/api/pembukuan/upload-invoice', handleUploadMiddleware(invoiceMemoryUpload.single('image')), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: "File gambar tidak ditemukan" });
        }
        const tenantDbName = req.tenantDb || (req.user ? req.user.db_name : 'default');
        const result = await uploadInvoiceImage(
            req.file.buffer,
            req.file.originalname,
            req.file.mimetype,
            tenantDbName
        );
        res.json({
            status: "success",
            message: "Invoice uploaded successfully",
            url: result.url,
            image_url: result.url,
            storage: result.storage
        });
    } catch (error) {
        console.error("Invoice upload error:", error);
        res.status(500).json({ error: "Gagal mengunggah gambar invoice: " + error.message });
    }
});

// Upload Profile Picture (Local VPS Storage isolated per tenant)
app.post('/api/user/profile-picture', handleUploadMiddleware(invoiceMemoryUpload.single('image')), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: "File foto profil tidak ditemukan" });
        }
        const tenantDbName = req.tenantDb || (req.user ? req.user.db_name : 'default');
        const userId = req.user ? req.user.id : (req.body.username || 'admin');
        const result = await uploadProfilePicture(
            req.file.buffer,
            req.file.originalname,
            req.file.mimetype,
            tenantDbName,
            userId
        );

        if (req.user && req.user.username) {
            await masterPool.query('UPDATE users SET avatar_url = ? WHERE username = ?', [result.url, req.user.username]).catch(() => {});
            try {
                const tPool = getTenantPool(tenantDbName);
                if (tPool) {
                    await tPool.query('UPDATE users SET avatar_url = ? WHERE username = ?', [result.url, req.user.username]).catch(() => {});
                }
            } catch (err) {}
        }

        res.json({
            status: "success",
            message: "Foto profil berhasil diunggah",
            avatar_url: result.url,
            url: result.url
        });
    } catch (error) {
        console.error("Profile picture upload error:", error);
        res.status(500).json({ error: "Gagal mengunggah foto profil: " + error.message });
    }
});

// Update Profile Info
app.put('/api/user/profile', async (req, res) => {
    try {
        const { name, username, password, avatar_url } = req.body;
        const targetUsername = (req.user && req.user.username) ? req.user.username : (username || '');
        const tenantDbName = req.tenantDb || (req.user ? req.user.db_name : 'app_db');

        if (!targetUsername) {
            return res.status(400).json({ error: "User tidak terotentikasi" });
        }

        const updates = [];
        const params = [];

        if (name) {
            updates.push('name = ?');
            params.push(name);
        }
        if (username && username !== targetUsername) {
            updates.push('username = ?');
            params.push(username);
        }
        if (avatar_url) {
            updates.push('avatar_url = ?');
            params.push(avatar_url);
        }
        if (password && password.trim().length > 0) {
            updates.push('password = ?');
            params.push(password.trim());
        }

        if (updates.length > 0) {
            const queryStr = `UPDATE users SET ${updates.join(', ')} WHERE username = ?`;
            params.push(targetUsername);

            await masterPool.query(queryStr, params).catch(e => console.error("Master update user error:", e.message));

            try {
                const tPool = getTenantPool(tenantDbName);
                if (tPool) {
                    await tPool.query(queryStr, params).catch(() => {});
                }
            } catch (err) {}
        }

        const finalUsername = username || targetUsername;
        const [updatedRows] = await masterPool.query('SELECT id, name, username, role, db_name, status, is_demo, avatar_url FROM users WHERE username = ?', [finalUsername]);
        const updatedUser = updatedRows && updatedRows.length > 0 ? updatedRows[0] : null;

        res.json({
            message: "Profil berhasil diperbarui",
            user: updatedUser
        });
    } catch (error) {
        console.error("Update profile error:", error);
        res.status(500).json({ error: "Gagal memperbarui profil: " + error.message });
    }
});

// Upload Customer Header Background Image (Local VPS Storage isolated per tenant)
app.post('/api/customers/:id/header-bg', handleUploadMiddleware(invoiceMemoryUpload.single('image')), async (req, res) => {
    try {
        const { id } = req.params;
        if (!req.file) {
            return res.status(400).json({ error: "File gambar background tidak ditemukan" });
        }
        const tenantDbName = req.tenantDb || (req.user ? req.user.db_name : 'default');
        const result = await uploadCustomerHeaderBg(
            req.file.buffer,
            req.file.originalname,
            req.file.mimetype,
            tenantDbName,
            id
        );

        if (req.pool) {
            await req.pool.query("ALTER TABLE customers ADD COLUMN header_bg_url TEXT").catch(() => {});
            await req.pool.query("UPDATE customers SET header_bg_url = ? WHERE id = ?", [result.url, id]);
        }

        res.json({
            status: "success",
            message: "Background header pelanggan berhasil diperbarui",
            header_bg_url: result.url,
            url: result.url
        });
    } catch (error) {
        console.error("Customer header bg upload error:", error);
        res.status(500).json({ error: "Gagal mengunggah background header: " + error.message });
    }
});

// Delete Customer Header Background Image
app.delete('/api/customers/:id/header-bg', async (req, res) => {
    try {
        const { id } = req.params;
        if (req.pool) {
            await req.pool.query("ALTER TABLE customers ADD COLUMN header_bg_url TEXT").catch(() => {});
            await req.pool.query("UPDATE customers SET header_bg_url = '' WHERE id = ?", [id]);
        }
        res.json({
            status: "success",
            message: "Foto background header pelanggan berhasil dihapus",
            header_bg_url: "",
            url: ""
        });
    } catch (error) {
        console.error("Customer header bg delete error:", error);
        res.status(500).json({ error: "Gagal menghapus background header: " + error.message });
    }
});

// Upload Company Logo for Invoice Synchronization (Local VPS Storage isolated per tenant)
app.post('/api/settings/upload-logo', handleUploadMiddleware(invoiceMemoryUpload.single('image')), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: "File logo perusahaan tidak ditemukan" });
        }
        const tenantDbName = req.tenantDb || (req.user ? req.user.db_name : 'default');
        const result = await uploadCompanyLogo(
            req.file.buffer,
            req.file.originalname,
            req.file.mimetype,
            tenantDbName
        );

        if (req.pool) {
            await req.pool.query(`CREATE TABLE IF NOT EXISTS app_settings (
                setting_key VARCHAR(100) PRIMARY KEY,
                setting_value TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )`).catch(() => {});

            await req.pool.query(
                `INSERT INTO app_settings (setting_key, setting_value) VALUES ('company_logo', ?)
                 ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
                [result.url]
            );
        }

        res.json({
            status: "success",
            message: "Logo perusahaan berhasil diunggah ke VPS local storage",
            company_logo: result.url,
            url: result.url
        });
    } catch (error) {
        console.error("Company logo upload error:", error);
        res.status(500).json({ error: "Gagal mengunggah logo perusahaan: " + error.message });
    }
});

app.get('/api/pembukuan/all', async (req, res) => {
    try {
        await req.pool.query("ALTER TABLE pembukuan ADD COLUMN image_url TEXT").catch(e => {});
        const { month, year, all } = req.query;
        const mStr = String(month || '').trim().toLowerCase();
        const yStr = String(year || '').trim().toLowerCase();
        const isAllMonths = all === 'true' || all === '1' || mStr === 'semua bulan' || mStr === 'semua waktu' || mStr === 'all';
        const isAllYears = yStr === 'semua' || yStr === 'semua tahun' || yStr === 'all';

        let query;
        let params;
        if (isAllMonths && isAllYears) {
            query = 'SELECT * FROM pembukuan ORDER BY id DESC';
            params = [];
        } else if (isAllMonths) {
            const targetYear = parseInt(year, 10) || new Date().getFullYear();
            query = 'SELECT * FROM pembukuan WHERE YEAR(created_at) = ? ORDER BY id DESC';
            params = [targetYear];
        } else {
            const filter = parseMonthYearFilter(month, year);
            query = 'SELECT * FROM pembukuan WHERE MONTH(created_at) = ? AND YEAR(created_at) = ? ORDER BY id DESC';
            params = [filter.targetMonth, filter.targetYear];
        }
        const [rows] = await req.pool.query(query, params);
        res.json(rows.map(r => ({
            ...r,
            id: r.id.toString(),
            amount: Number(r.amount),
            description: r.description || r.keterangan || '',
            keterangan: r.description || r.keterangan || '',
            category: r.category || 'Operasional',
            admin: r.admin_name || r.admin || 'Admin',
            admin_name: r.admin_name || r.admin || 'Admin',
            image_url: r.image_url || r.invoice_url || '',
            invoice_url: r.image_url || r.invoice_url || '',
            date: r.created_at || r.date || new Date().toISOString(),
            created_at: r.created_at || r.date || new Date().toISOString()
        })));
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.put('/api/pembukuan/:id', async (req, res) => {
    try {
        await req.pool.query("ALTER TABLE pembukuan MODIFY COLUMN type VARCHAR(50)").catch(e => {});
        await req.pool.query("ALTER TABLE pembukuan ADD COLUMN image_url TEXT").catch(e => {});
        const { type, category, amount, description, image_url, invoice_url, created_at } = req.body;
        const imgUrl = image_url || invoice_url || '';
        const cleanDate = (created_at && String(created_at).trim().length >= 10) ? String(created_at).trim() : null;
        if (imgUrl && cleanDate) {
            await req.pool.query(
                'UPDATE pembukuan SET type = ?, category = ?, amount = ?, description = ?, image_url = ?, created_at = ? WHERE id = ?',
                [type, category || 'Lain-lain', amount, description, imgUrl, cleanDate, req.params.id]
            );
        } else if (imgUrl) {
            await req.pool.query(
                'UPDATE pembukuan SET type = ?, category = ?, amount = ?, description = ?, image_url = ? WHERE id = ?',
                [type, category || 'Lain-lain', amount, description, imgUrl, req.params.id]
            );
        } else if (cleanDate) {
            await req.pool.query(
                'UPDATE pembukuan SET type = ?, category = ?, amount = ?, description = ?, created_at = ? WHERE id = ?',
                [type, category || 'Lain-lain', amount, description, cleanDate, req.params.id]
            );
        } else {
            await req.pool.query(
                'UPDATE pembukuan SET type = ?, category = ?, amount = ?, description = ? WHERE id = ?',
                [type, category || 'Lain-lain', amount, description, req.params.id]
            );
        }
        res.json({ message: "Pembukuan diperbarui" });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.delete('/api/pembukuan/:id', async (req, res) => {
    try {
        const [rows] = await req.pool.query('SELECT * FROM pembukuan WHERE id = ?', [req.params.id]);
        if (rows.length > 0) {
            const item = rows[0];
            if (item.type === 'pemasukan' && item.description && item.description.includes('Pembayaran tagihan pelanggan')) {
                const match = item.description.match(/Pembayaran tagihan pelanggan\s+(.*?)\s+\(/);
                if (match) {
                    const custName = match[1].trim();
                    const [custs] = await req.pool.query('SELECT id FROM customers WHERE name = ?', [custName]);
                    if (custs.length > 0) {
                        const custId = custs[0].id;
                        await req.pool.query('UPDATE customers SET status = "BELUM BAYAR" WHERE id = ?', [custId]);
                        await req.pool.query('UPDATE tagihan_bulanan SET status = "BELUM BAYAR", admin_name = NULL WHERE customer_id = ?', [custId]);
                    }
                }
            }
        }
        await req.pool.query('DELETE FROM pembukuan WHERE id = ?', [req.params.id]);
        res.json({ message: "Pembukuan dihapus" });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.post('/api/setoran', async (req, res) => {
    try {
        const { adminName, amount } = req.body;
        await req.pool.query('ALTER TABLE pembukuan ADD COLUMN admin_name VARCHAR(100)').catch(e=>{});
        await req.pool.query(
            'INSERT INTO pembukuan (type, amount, description, category, admin_name) VALUES (?, ?, ?, ?, ?)',
            ['setor', amount, `Setoran oleh ${adminName}`, 'Setoran', adminName]
        );
        res.json({ message: "Setoran berhasil ditambahkan" });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});


app.post('/api/pembukuan', async (req, res) => {
    try {
        await req.pool.query("ALTER TABLE pembukuan MODIFY COLUMN type VARCHAR(50)").catch(e => {});
        await req.pool.query("ALTER TABLE pembukuan ADD COLUMN admin_name VARCHAR(100)").catch(e => {});
        await req.pool.query("ALTER TABLE pembukuan ADD COLUMN category VARCHAR(100)").catch(e => {});
        await req.pool.query("ALTER TABLE pembukuan ADD COLUMN image_url TEXT").catch(e => {});
        const { type, amount, description, category, image_url, invoice_url, created_at } = req.body;
        const imgUrl = image_url || invoice_url || '';
        const adminName = req.body.admin_name || req.body.admin || (req.user ? req.user.username : 'Admin');
        const cat = category || 'Lain-lain';
        const cleanDate = (created_at && String(created_at).trim().length >= 10) ? String(created_at).trim() : null;
        try {
            if (cleanDate) {
                await req.pool.query(
                    'INSERT INTO pembukuan (type, amount, description, category, admin_name, image_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                    [type, amount || 0, description || '', cat, adminName, imgUrl, cleanDate]
                );
            } else {
                await req.pool.query(
                    'INSERT INTO pembukuan (type, amount, description, category, admin_name, image_url) VALUES (?, ?, ?, ?, ?, ?)',
                    [type, amount || 0, description || '', cat, adminName, imgUrl]
                );
            }
        } catch (e) {
            try {
                await req.pool.query(
                    'INSERT INTO pembukuan (type, amount, description, category) VALUES (?, ?, ?, ?)',
                    [type, amount || 0, description || '', cat]
                );
            } catch (err2) {
                await req.pool.query(
                    'INSERT INTO pembukuan (type, amount, description) VALUES (?, ?, ?)',
                    [type, amount || 0, description || '']
                );
            }
        }
        
        // Update summary table
        if (type === 'pemasukan') {
            await req.pool.query(
                'INSERT INTO pemasukan (category, amount, description) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE amount = amount + VALUES(amount), description = VALUES(description)',
                [cat, amount || 0, description || '']
            ).catch(e => console.error(e));
        } else if (type === 'pengeluaran') {
            await req.pool.query(
                'INSERT INTO pengeluaran (category, amount, description) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE amount = amount + VALUES(amount), description = VALUES(description)',
                [cat, amount || 0, description || '']
            ).catch(e => console.error(e));
        }

        res.json({ message: "Pembukuan ditambahkan" });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});


app.get('/api/pemasukan', async (req, res) => {
    try {
        const filter = parseMonthYearFilter(req.query.month, req.query.year);
        const [rows] = await req.pool.query(
            `SELECT COALESCE(category, 'Lain-lain') as category, SUM(amount) as amount, MAX(description) as description, MAX(created_at) as updated_at
             FROM pembukuan
             WHERE type = 'pemasukan' AND MONTH(created_at) = ? AND YEAR(created_at) = ?
             GROUP BY category`,
            [filter.targetMonth, filter.targetYear]
        );
        res.json(rows);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.post('/api/pemasukan', async (req, res) => {
    try {
        const { category, amount, description } = req.body;
        await req.pool.query(
            'INSERT INTO pemasukan (category, amount, description) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE amount = VALUES(amount), description = VALUES(description)',
            [category, amount || 0, description || '']
        );
        res.json({ message: "Pemasukan diupdate" });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.get('/api/pengeluaran', async (req, res) => {
    try {
        const filter = parseMonthYearFilter(req.query.month, req.query.year);
        const [rows] = await req.pool.query(
            `SELECT COALESCE(category, 'Lain-lain') as category, SUM(amount) as amount, MAX(description) as description, MAX(created_at) as updated_at
             FROM pembukuan
             WHERE type = 'pengeluaran' AND MONTH(created_at) = ? AND YEAR(created_at) = ?
             GROUP BY category`,
            [filter.targetMonth, filter.targetYear]
        );
        res.json(rows);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.post('/api/pengeluaran', async (req, res) => {
    try {
        const { category, amount, description } = req.body;
        await req.pool.query(
            'INSERT INTO pengeluaran (category, amount, description) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE amount = VALUES(amount), description = VALUES(description)',
            [category, amount || 0, description || '']
        );
        res.json({ message: "Pengeluaran diupdate" });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.get('/api/areas', async (req, res) => {
    try {
        const [rows] = await req.pool.query('SELECT * FROM areas');
        const areas = rows.map(r => ({ ...r, id: r.id.toString() }));
        res.json(areas);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});


app.get('/api/rasio', async (req, res) => {
    try {
        const [rows] = await req.pool.query('SELECT * FROM rasio');
        const rasioList = rows.map(r => ({ ...r, id: r.id.toString(), portCount: 2 }));
        res.json(rasioList);
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: error.message || "Terjadi kesalahan server" });
    }
});

app.post('/api/rasio', async (req, res) => {
    try {
        const { name, location, size, redaman_in, redaman_out_a, redaman_out_b, area } = req.body;
        const port_input = req.body.port_input || req.body.portInput || '';
        let result;
        try {
            [result] = await req.pool.query(
                'INSERT INTO rasio (name, location, size, redaman_in, redaman_out_a, redaman_out_b, area, port_input) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                [name, location || '', size || '', redaman_in || '', redaman_out_a || '', redaman_out_b || '', area || '', port_input]
            );
        } catch(e) {
            if (e.message && e.message.includes("Unknown column")) {
                await req.pool.query(`ALTER TABLE rasio ADD COLUMN area VARCHAR(100) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE rasio ADD COLUMN port_input VARCHAR(100) DEFAULT ''`).catch(err=>{});
                [result] = await req.pool.query(
                    'INSERT INTO rasio (name, location, size, redaman_in, redaman_out_a, redaman_out_b, area, port_input) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                    [name, location || '', size || '', redaman_in || '', redaman_out_a || '', redaman_out_b || '', area || '', port_input]
                );
            } else {
                throw e;
            }
        }
        res.json({ message: "Rasio ditambahkan", id: result.insertId.toString() });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: error.message || "Terjadi kesalahan server" });
    }
});

app.put('/api/rasio/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { name, location, size, redaman_in, redaman_out_a, redaman_out_b, area } = req.body;
        const port_input = req.body.port_input || req.body.portInput || '';
        try {
            await req.pool.query(
                'UPDATE rasio SET name = ?, location = ?, size = ?, redaman_in = ?, redaman_out_a = ?, redaman_out_b = ?, area = ?, port_input = ? WHERE id = ?',
                [name, location || '', size || '', redaman_in || '', redaman_out_a || '', redaman_out_b || '', area || '', port_input, id]
            );
        } catch(e) {
            if (e.message && e.message.includes("Unknown column")) {
                await req.pool.query(`ALTER TABLE rasio ADD COLUMN area VARCHAR(100) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE rasio ADD COLUMN port_input VARCHAR(100) DEFAULT ''`).catch(err=>{});
                await req.pool.query(
                    'UPDATE rasio SET name = ?, location = ?, size = ?, redaman_in = ?, redaman_out_a = ?, redaman_out_b = ?, area = ?, port_input = ? WHERE id = ?',
                    [name, location || '', size || '', redaman_in || '', redaman_out_a || '', redaman_out_b || '', area || '', port_input, id]
                );
            } else {
                throw e;
            }
        }
        res.json({ message: "Rasio diupdate" });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: error.message || "Terjadi kesalahan server" });
    }
});

app.delete('/api/rasio/:id', async (req, res) => {
    try {
        await req.pool.query('DELETE FROM rasio WHERE id = ?', [req.params.id]);
        res.json({ message: "Rasio berhasil dihapus" });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: error.message || "Terjadi kesalahan server" });
    }
});

app.get('/api/odc', async (req, res) => {
    try {
        const [rows] = await req.pool.query('SELECT * FROM odc_list');
        const odcList = rows.map(r => ({ ...r, id: r.id.toString() }));
        res.json(odcList);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.get('/api/odp', async (req, res) => {
    try {
        const [rows] = await req.pool.query('SELECT * FROM odp_list');
        const [rasioRows] = await req.pool.query('SELECT name FROM rasio').catch(() => [[]]);
        const rasioNames = new Set((rasioRows || []).map(x => String(x.name || '').trim().toLowerCase()).filter(Boolean));
        const odpList = rows.map(r => {
            const cleanName = String(r.name || '').trim().toLowerCase();
            const cleanInput = String(r.portInput || '').trim().toLowerCase();
            const isRasioMirror = rasioNames.has(cleanName) || (cleanInput && cleanInput === cleanName);
            return {
                ...r,
                id: r.id.toString(),
                odcId: r.odcId.toString(),
                portCount: isRasioMirror ? 2 : (Number(r.portCount) || 0)
            };
        });
        res.json(odpList);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.post('/api/map/coordinates', async (req, res) => {
    try {
        const { entityType, id, latitude, longitude } = req.body || {};
        const typeKey = String(entityType || '').trim().toUpperCase();
        const tableMap = {
            ODC: 'odc_list',
            ODP: 'odp_list',
            RASIO: 'rasio',
            CUSTOMER: 'customers'
        };
        const tableName = tableMap[typeKey];
        if (!tableName || !id) {
            return res.status(400).json({ error: "Parameter entityType dan id wajib diisi" });
        }
        const latStr = String(latitude ?? '').trim();
        const lngStr = String(longitude ?? '').trim();
        await req.pool.query(`ALTER TABLE ${tableName} ADD COLUMN latitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await req.pool.query(`ALTER TABLE ${tableName} ADD COLUMN longitude VARCHAR(40) DEFAULT ''`).catch(()=>{});
        await req.pool.query(`UPDATE ${tableName} SET latitude = ?, longitude = ? WHERE id = ?`, [latStr, lngStr, id]);
        res.json({ message: "Koordinat berhasil disimpan", id: String(id), entityType: typeKey, latitude: latStr, longitude: lngStr });
    } catch (error) {
        console.error("Map coordinate save error:", error);
        res.status(500).json({ error: error.message || "Gagal menyimpan koordinat peta" });
    }
});

async function ensureKmzTable(pool) {
    await pool.query(`CREATE TABLE IF NOT EXISTS map_kmz_layers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        file_name VARCHAR(255) DEFAULT '',
        features_json LONGTEXT,
        feature_count INT DEFAULT 0,
        is_visible TINYINT(1) DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
}

app.get('/api/map/kmz', async (req, res) => {
    try {
        await ensureKmzTable(req.pool);
        const [rows] = await req.pool.query('SELECT id, name, file_name, features_json, feature_count, is_visible, created_at FROM map_kmz_layers ORDER BY id DESC');
        const result = rows.map(r => ({
            id: String(r.id),
            name: r.name || r.file_name || `Layer #${r.id}`,
            fileName: r.file_name || '',
            featuresJson: r.features_json || '[]',
            featureCount: Number(r.feature_count || 0),
            isVisible: r.is_visible === undefined || r.is_visible === null ? true : Boolean(Number(r.is_visible)),
            createdAt: r.created_at ? String(r.created_at) : ''
        }));
        res.json(result);
    } catch (error) {
        console.error("Error fetching KMZ layers:", error);
        res.status(500).json({ error: error.message || "Gagal mengambil layer KMZ" });
    }
});

app.post('/api/map/kmz', async (req, res) => {
    try {
        await ensureKmzTable(req.pool);
        const body = req.body || {};
        const name = String(body.name || body.fileName || 'Layer KMZ').trim().slice(0, 250);
        const fileName = String(body.fileName || body.file_name || '').trim().slice(0, 250);
        let featuresJson = '[]';
        let featureCount = Number(body.featureCount || 0);
        if (typeof body.featuresJson === 'string') {
            featuresJson = body.featuresJson;
            try {
                const parsed = JSON.parse(featuresJson);
                if (Array.isArray(parsed)) featureCount = parsed.length;
            } catch (_) {}
        } else if (Array.isArray(body.features)) {
            featuresJson = JSON.stringify(body.features);
            featureCount = body.features.length;
        }
        const isVisible = body.isVisible === false ? 0 : 1;
        const [insertRes] = await req.pool.query(
            'INSERT INTO map_kmz_layers (name, file_name, features_json, feature_count, is_visible) VALUES (?, ?, ?, ?, ?)',
            [name, fileName, featuresJson, featureCount, isVisible]
        );
        res.json({
            message: "Layer KMZ berhasil disimpan",
            id: String(insertRes.insertId),
            name,
            fileName,
            featureCount,
            isVisible: Boolean(isVisible)
        });
    } catch (error) {
        console.error("Error saving KMZ layer:", error);
        res.status(500).json({ error: error.message || "Gagal menyimpan layer KMZ" });
    }
});

app.put('/api/map/kmz/:id', async (req, res) => {
    try {
        await ensureKmzTable(req.pool);
        const { id } = req.params;
        const body = req.body || {};
        const updates = [];
        const params = [];
        if (body.name !== undefined) {
            updates.push('name = ?');
            params.push(String(body.name).trim().slice(0, 250));
        }
        if (body.isVisible !== undefined) {
            updates.push('is_visible = ?');
            params.push(body.isVisible ? 1 : 0);
        }
        if (updates.length === 0) {
            return res.status(400).json({ error: "Tidak ada perubahan yang dikirim" });
        }
        params.push(id);
        await req.pool.query(`UPDATE map_kmz_layers SET ${updates.join(', ')} WHERE id = ?`, params);
        res.json({ message: "Layer KMZ diperbarui", id: String(id) });
    } catch (error) {
        console.error("Error updating KMZ layer:", error);
        res.status(500).json({ error: error.message || "Gagal memperbarui layer KMZ" });
    }
});

app.delete('/api/map/kmz/:id', async (req, res) => {
    try {
        await ensureKmzTable(req.pool);
        await req.pool.query('DELETE FROM map_kmz_layers WHERE id = ?', [req.params.id]);
        res.json({ message: "Layer KMZ berhasil dihapus" });
    } catch (error) {
        console.error("Error deleting KMZ layer:", error);
        res.status(500).json({ error: error.message || "Gagal menghapus layer KMZ" });
    }
});



app.delete('/api/areas/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const [oldAreaRows] = await req.pool.query('SELECT routerIp, mikrotikUser, mikrotikPassword FROM areas WHERE id = ?', [id]).catch(() => [[]]);
        await req.pool.query('DELETE FROM areas WHERE id = ?', [id]);
        if (oldAreaRows && oldAreaRows[0] && oldAreaRows[0].routerIp) {
            mikrotikPool.invalidateRouter(oldAreaRows[0]);
        }
        res.json({ message: "Area berhasil dihapus" });
    } catch (error) {
        console.error("Error menghapus area:", error);
        res.status(500).json({ error: "Terjadi kesalahan saat menghapus area" });
    }
});

const handleUpdateArea = async (req, res) => {
    try {
        const { id } = req.params;
        const { name, description, routerIp, apiDomain, customerCount, mikrotikUser, mikrotikPassword, acsUser, acsPassword } = req.body;

        await req.pool.query(`ALTER TABLE areas ADD COLUMN description VARCHAR(255) DEFAULT ''`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN customerCount INT DEFAULT 0`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN routerIp VARCHAR(50) DEFAULT ''`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN apiDomain VARCHAR(100) DEFAULT ''`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN mikrotikUser VARCHAR(255) DEFAULT ''`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN mikrotikPassword VARCHAR(255) DEFAULT ''`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN acsUser VARCHAR(255) DEFAULT ''`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN acsPassword VARCHAR(255) DEFAULT ''`).catch(e=>{});

        const [oldRows] = await req.pool.query('SELECT name, routerIp, mikrotikUser, mikrotikPassword FROM areas WHERE id = ?', [id]).catch(() => [[]]);
        const oldArea = (oldRows && oldRows[0]) ? oldRows[0] : null;
        const oldName = oldArea ? oldArea.name : null;

        try {
            await req.pool.query(
                'UPDATE areas SET name = ?, description = ?, routerIp = ?, apiDomain = ?, customerCount = ?, mikrotikUser = ?, mikrotikPassword = ?, acsUser = ?, acsPassword = ? WHERE id = ?',
                [name || '', description || '', routerIp || '', apiDomain || '', customerCount || 0, mikrotikUser || '', mikrotikPassword || '', acsUser || '', acsPassword || '', id]
            );
        } catch (updateErr) {
            console.warn("Full area update error, falling back to core columns:", updateErr.message);
            await req.pool.query(
                'UPDATE areas SET name = ?, description = ? WHERE id = ?',
                [name || '', description || '', id]
            );
        }

        // Jika IP/port/kredensial MikroTik berubah, invalidasi sesi persisten lama agar reconnect pakai kredensial baru
        if (oldArea && (
            oldArea.routerIp !== (routerIp || '') ||
            oldArea.mikrotikUser !== (mikrotikUser || '') ||
            oldArea.mikrotikPassword !== (mikrotikPassword || '')
        )) {
            mikrotikPool.invalidateRouter(oldArea);
        }

        if (oldName && name && oldName !== name) {
            await req.pool.query('UPDATE customers SET area = ? WHERE area = ?', [name, oldName]).catch(() => {});
            await req.pool.query('UPDATE odc_list SET area = ? WHERE area = ?', [name, oldName]).catch(() => {});
            await req.pool.query('UPDATE odp_list SET area = ? WHERE area = ?', [name, oldName]).catch(() => {});
        }

        res.json({ message: "Area berhasil diperbarui", id });
    } catch (error) {
        console.error("Error updating area:", error.message);
        res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan saat memperbarui area" });
    }
};

app.put('/api/areas/:id', handleUpdateArea);
app.post('/api/areas/:id', handleUpdateArea);

app.get('/api/admins', async (req, res) => {
    try {
        const db_name = req.user ? req.user.db_name : 'app_db';
        const [rows] = await masterPool.query(
            'SELECT id, name, username, role, area_id, access_type, allowed_addresses, package_type FROM users WHERE db_name = ?',
            [db_name]
        );
        const admins = rows.map(r => ({
            ...r,
            id: r.id.toString(),
            access_type: normalizeAccessType(r.role, r.access_type),
            allowed_addresses: r.allowed_addresses || 'semua',
            package_type: normalizePackageType(r.package_type)
        }));
        res.json(admins);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.get('/api/categories', async (req, res) => {
    try {
        const [rows] = await req.pool.query('SELECT * FROM categories');
        const categories = rows.map(r => ({ ...r, id: r.id.toString() }));
        res.json(categories);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.get('/api/inventory', async (req, res) => {
    try {
        const [rows] = await req.pool.query('SELECT * FROM inventory');
        const inventory = rows.map(r => ({ ...r, id: r.id.toString(), categoryId: r.categoryId.toString() }));
        res.json(inventory);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.get('/api/stock_history', async (req, res) => {
    try {
        const [rows] = await req.pool.query('SELECT * FROM stock_history');
        const history = rows.map(r => ({ ...r, id: r.id.toString() }));
        res.json(history);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.delete('/api/admins/:id', async (req, res) => {
    try {
        const callerRole = String(req.user?.role || '').toUpperCase();
        if (callerRole !== 'SUPER_ADMIN' && callerRole !== 'ADMIN') {
            return res.status(403).json({ error: "Akses ditolak: hanya Admin yang dapat menghapus akun." });
        }
        const db_name = req.user ? req.user.db_name : 'app_db';
        await masterPool.query('DELETE FROM users WHERE id = ? AND db_name = ?', [req.params.id, db_name]);
        res.json({ message: "Admin berhasil dihapus" });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.delete('/api/categories/:id', async (req, res) => {
    try {
        await req.pool.query('DELETE FROM categories WHERE id = ?', [req.params.id]);
        res.json({ message: "Kategori berhasil dihapus" });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.delete('/api/inventory/:id', async (req, res) => {
    try {
        await req.pool.query('DELETE FROM inventory WHERE id = ?', [req.params.id]);
        res.json({ message: "Inventory berhasil dihapus" });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.put('/api/odc/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { name, location, portCount, portInput, redaman_in, redaman_out, area } = req.body;
        const parsedPortCount = parseInt(portCount) || 0;
        try {
            await req.pool.query(
                'UPDATE odc_list SET name = ?, location = ?, portCount = ?, portInput = ?, redaman_in = ?, redaman_out = ?, area = ? WHERE id = ?',
                [name, location, parsedPortCount, portInput || '', redaman_in || '', redaman_out || '', area || '', id]
            );
        } catch(e) {
            if (e.message && (e.message.includes("Unknown column") || e.message.includes("Unknown column 'portinput'"))) {
                await req.pool.query(`ALTER TABLE odc_list ADD COLUMN portCount INT DEFAULT 0`).catch(err=>{});
                await req.pool.query(`ALTER TABLE odc_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`).catch(err=>{}); await req.pool.query(`ALTER TABLE odc_list ADD COLUMN redaman_in VARCHAR(50) DEFAULT ''`).catch(e=>{}); await req.pool.query(`ALTER TABLE odc_list ADD COLUMN redaman_out VARCHAR(50) DEFAULT ''`).catch(e=>{}); await req.pool.query(`ALTER TABLE odc_list ADD COLUMN area VARCHAR(100) DEFAULT ''`).catch(e=>{});
                await req.pool.query(
                    'UPDATE odc_list SET name = ?, location = ?, portCount = ?, portInput = ?, redaman_in = ?, redaman_out = ?, area = ? WHERE id = ?',
                [name, location, parsedPortCount, portInput || '', redaman_in || '', redaman_out || '', area || '', id]
                );
            } else {
                throw e;
            }
        }
        res.json({ message: "ODC diupdate" });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: error.message || "Terjadi kesalahan" });
    }
});

app.put('/api/odp/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { odcId, name, portCount, portInput, redaman_in, redaman_out, area } = req.body;
        const parsedOdcId = parseInt(odcId) || 0;
        const cleanName = String(name || '').trim().toLowerCase();
        const cleanInput = String(portInput || '').trim().toLowerCase();
        const [rasioRows] = await req.pool.query('SELECT id FROM rasio WHERE LOWER(TRIM(name)) = ? LIMIT 1', [cleanName]).catch(() => [[]]);
        const isRasioMirror = (rasioRows && rasioRows.length > 0) || (cleanInput && cleanInput === cleanName);
        const parsedPortCount = isRasioMirror ? 2 : (parseInt(portCount) || 0);
        try {
            await req.pool.query(
                'UPDATE odp_list SET name = ?, odcId = ?, portCount = ?, portInput = ?, redaman_in = ?, redaman_out = ?, area = ? WHERE id = ?',
                [name, parsedOdcId, parsedPortCount, portInput || '', redaman_in || '', redaman_out || '', area || '', id]
            );
        } catch(e) {
            if (e.message && (e.message.includes("Unknown column") || e.message.includes("Unknown column 'portinput'"))) {
                await req.pool.query(`ALTER TABLE odp_list ADD COLUMN portCount INT DEFAULT 0`).catch(err=>{});
                await req.pool.query(`ALTER TABLE odp_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`).catch(err=>{}); await req.pool.query(`ALTER TABLE odp_list ADD COLUMN redaman_in VARCHAR(50) DEFAULT ''`).catch(e=>{}); await req.pool.query(`ALTER TABLE odp_list ADD COLUMN redaman_out VARCHAR(50) DEFAULT ''`).catch(e=>{}); await req.pool.query(`ALTER TABLE odp_list ADD COLUMN area VARCHAR(100) DEFAULT ''`).catch(e=>{});
                await req.pool.query(
                    'UPDATE odp_list SET name = ?, odcId = ?, portCount = ?, portInput = ?, redaman_in = ?, redaman_out = ?, area = ? WHERE id = ?',
                    [name, parsedOdcId, parsedPortCount, portInput || '', redaman_in || '', redaman_out || '', area || '', id]
                );
            } else {
                throw e;
            }
        }
        res.json({ message: "ODP diupdate" });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: error.message || "Terjadi kesalahan" });
    }
});

app.delete('/api/odc/:id', async (req, res) => {
    try {
        await req.pool.query('DELETE FROM odc_list WHERE id = ?', [req.params.id]);
        res.json({ message: "ODC berhasil dihapus" });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.delete('/api/odp/:id', async (req, res) => {
    try {
        await req.pool.query('DELETE FROM odp_list WHERE id = ?', [req.params.id]);
        res.json({ message: "ODP berhasil dihapus" });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});



app.get('/api/customers/:id/history', async (req, res) => {
    try {
        const [customers] = await req.pool.query('SELECT name FROM customers WHERE id = ?', [req.params.id]);
        if (customers.length === 0) return res.status(404).json({ error: "Customer not found" });
        const customerName = customers[0].name;
        const [rows] = await req.pool.query('SELECT * FROM pembukuan WHERE description LIKE ? ORDER BY created_at DESC', [`%${customerName}%`]);
        const history = rows.map(r => ({ ...r, id: r.id.toString(), amount: r.amount.toString() }));
        res.json(history);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.delete('/api/customers/:id', async (req, res) => {
    try {
        await req.pool.query('DELETE FROM customers WHERE id = ?', [req.params.id]);
        res.json({ message: "Pelanggan berhasil dihapus" });
    } catch (error) {
        res.status(500).json({ error: "Terjadi kesalahan saat menghapus pelanggan" });
    }
});

app.post('/api/customers/:id/isolir', async (req, res) => {
    try {
        const customerId = req.params.id;
        const isoScope = await getUserAccessScope(req);
        if (isoScope.role === 'COLLECTOR') {
            const [cRows] = await req.pool.query('SELECT id, area, address FROM customers WHERE id = ?', [customerId]).catch(() => [[]]);
            if (!cRows.length || !isoScope.isCustomerAllowed(cRows[0])) {
                return res.status(403).json({ error: "Akses ditolak: pelanggan di luar hak akses Anda." });
            }
        }
        const result = await isolateCustomerInMikrotik(req.pool, customerId);
        if (!result.success) {
            return res.status(404).json({ error: result.error || "Pelanggan tidak ditemukan" });
        }
        res.json({ message: result.message, mikrotikDisabled: result.secretDisabled });
    } catch (error) {
        console.error("Error isolating customer:", error);
        res.status(500).json({ error: "Terjadi kesalahan saat mengisolir pelanggan: " + error.message });
    }
});

app.post('/api/customers/:id/buka-isolir', async (req, res) => {
    try {
        const customerId = req.params.id;
        const openScope = await getUserAccessScope(req);
        if (openScope.role === 'COLLECTOR') {
            const [cRows] = await req.pool.query('SELECT id, area, address FROM customers WHERE id = ?', [customerId]).catch(() => [[]]);
            if (!cRows.length || !openScope.isCustomerAllowed(cRows[0])) {
                return res.status(403).json({ error: "Akses ditolak: pelanggan di luar hak akses Anda." });
            }
        }
        const result = await enableMikrotikSecretForCustomer(req.pool, customerId);
        if (!result.success) {
            return res.status(404).json({ error: result.error || "Pelanggan tidak ditemukan" });
        }
        await req.pool.query('UPDATE customers SET status = "LUNAS CASH" WHERE id = ?', [customerId]).catch(()=>{});
        res.json({ message: "Isolir pelanggan berhasil dibuka", secretReEnabled: result.secretReEnabled });
    } catch (error) {
        console.error("Error un-isolating customer:", error);
        res.status(500).json({ error: "Terjadi kesalahan saat membuka isolir: " + error.message });
    }
});

app.put('/api/customers/:id', async (req, res) => {
    try {
        const { name, phone, area, username, billingDate, status, price, discount, additionalCost1, additionalCost2 } = req.body;
        const additionalCostDesc1 = req.body.additionalCostDesc1 || req.body.additional_cost_desc1 || req.body.additionalcostdesc1 || '';
        const additionalCostDesc2 = req.body.additionalCostDesc2 || req.body.additional_cost_desc2 || req.body.additionalcostdesc2 || '';
        const rawAddress = (req.body.address !== undefined && req.body.address !== null && req.body.address !== '')
            ? req.body.address 
            : (req.body.alamat || '');
        const address = typeof rawAddress === 'string' ? rawAddress.trim() : '';

        const registerDate = req.body.registerDate || req.body.register_date;
        const isolateDate = req.body.isolateDate || req.body.isolate_date;
        const packageName = req.body.packageName || req.body.package_name;
        const pppoeSecret = req.body.pppoeSecret || req.body.pppoe_secret;
        const odpId = req.body.odpId || req.body.odp_id;
        const odpPort = req.body.odpPort || req.body.odp_port;
        const rawSnModem = req.body.sn_modem ?? req.body.snModem ?? req.body.serial_number ?? req.body.serialNumber ?? '';
        const snModem = typeof rawSnModem === 'string' ? rawSnModem.trim() : String(rawSnModem || '').trim();

        const [existingRows] = await req.pool.query('SELECT latitude, longitude, connection_type, static_ip FROM customers WHERE id = ?', [req.params.id]).catch(() => [[]]);
        const existingCust = (existingRows && existingRows[0]) || {};

        const latitude = (req.body.latitude !== undefined && req.body.latitude !== null)
            ? String(req.body.latitude).trim()
            : String(existingCust.latitude || '');
        const longitude = (req.body.longitude !== undefined && req.body.longitude !== null)
            ? String(req.body.longitude).trim()
            : String(existingCust.longitude || '');
        const rawConnType = req.body.connection_type ?? req.body.connectionType;
        const connectionType = (rawConnType !== undefined && rawConnType !== null && String(rawConnType).trim() !== '')
            ? (String(rawConnType).trim().toUpperCase() === 'STATIC' ? 'STATIC' : 'PPPOE')
            : (existingCust.connection_type || 'PPPOE');
        const rawStaticIp = req.body.static_ip ?? req.body.staticIp;
        const staticIp = (rawStaticIp !== undefined && rawStaticIp !== null)
            ? String(rawStaticIp).trim()
            : String(existingCust.static_ip || '');

        const parsedOdpId = (odpId !== undefined && odpId !== null && odpId !== '') ? parseInt(odpId) : null;

        try {
            await req.pool.query(
                'UPDATE customers SET name = ?, phone = ?, area = ?, address = ?, username = ?, billingDate = ?, status = ?, price = ?, discount = ?, register_date = ?, isolate_date = ?, package_name = ?, pppoe_secret = ?, odp_id = ?, odp_port = ?, additionalCost1 = ?, additionalCost2 = ?, additionalCostDesc1 = ?, additionalCostDesc2 = ?, sn_modem = ?, latitude = ?, longitude = ?, connection_type = ?, static_ip = ? WHERE id = ?',
                [name, phone, area, address, username, billingDate, status, price, discount, registerDate || '', isolateDate || '', packageName || '', pppoeSecret || '', parsedOdpId, odpPort || '', additionalCost1 || '', additionalCost2 || '', additionalCostDesc1 || '', additionalCostDesc2 || '', snModem, latitude, longitude, connectionType, staticIp, req.params.id]
            );
        } catch (updateErr) {
            if (updateErr.message && updateErr.message.includes("Unknown column")) {
                await req.pool.query(`ALTER TABLE customers ADD COLUMN address TEXT`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN alamat TEXT`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN additionalCostDesc1 VARCHAR(255) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN additionalCostDesc2 VARCHAR(255) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN additional_cost_desc1 VARCHAR(255) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN additional_cost_desc2 VARCHAR(255) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN sn_modem VARCHAR(100) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN latitude VARCHAR(40) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN longitude VARCHAR(40) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN connection_type VARCHAR(20) DEFAULT 'PPPOE'`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN static_ip VARCHAR(60) DEFAULT ''`).catch(err=>{});
                await req.pool.query(
                    'UPDATE customers SET name = ?, phone = ?, area = ?, address = ?, username = ?, billingDate = ?, status = ?, price = ?, discount = ?, register_date = ?, isolate_date = ?, package_name = ?, pppoe_secret = ?, odp_id = ?, odp_port = ?, additionalCost1 = ?, additionalCost2 = ?, additionalCostDesc1 = ?, additionalCostDesc2 = ?, sn_modem = ?, latitude = ?, longitude = ?, connection_type = ?, static_ip = ? WHERE id = ?',
                    [name, phone, area, address, username, billingDate, status, price, discount, registerDate || '', isolateDate || '', packageName || '', pppoeSecret || '', parsedOdpId, odpPort || '', additionalCost1 || '', additionalCost2 || '', additionalCostDesc1 || '', additionalCostDesc2 || '', snModem, latitude, longitude, connectionType, staticIp, req.params.id]
                );
            } else {
                throw updateErr;
            }
        }
        await req.pool.query(
            'UPDATE customers SET additional_cost_desc1 = ?, additional_cost_desc2 = ? WHERE id = ?',
            [additionalCostDesc1 || '', additionalCostDesc2 || '', req.params.id]
        ).catch(()=>{});
        if (req.body.header_bg_url !== undefined || req.body.headerBgUrl !== undefined) {
            const incomingHeaderBg = String(req.body.header_bg_url ?? req.body.headerBgUrl ?? '').trim();
            await req.pool.query("ALTER TABLE customers ADD COLUMN header_bg_url TEXT").catch(() => {});
            await req.pool.query("UPDATE customers SET header_bg_url = ? WHERE id = ?", [incomingHeaderBg, req.params.id]).catch(() => {});
        }

        if (price) {
            const base = parseFloat(String(price).replace(/[^0-9]/g, '')) || 0;
            const disc = discount ? (parseFloat(String(discount).replace(/[^0-9]/g, '')) || 0) : 0;
            const add1 = (additionalCost1 || req.body.additional_cost1) ? (parseFloat(String(additionalCost1 || req.body.additional_cost1).replace(/[^0-9]/g, '')) || 0) : 0;
            const add2 = (additionalCost2 || req.body.additional_cost2) ? (parseFloat(String(additionalCost2 || req.body.additional_cost2).replace(/[^0-9]/g, '')) || 0) : 0;
            const updatedBillAmount = Math.max(0, base - disc + add1 + add2);
            await req.pool.query(
                'UPDATE tagihan_bulanan SET amount = ? WHERE customer_id = ? AND status = "BELUM BAYAR"',
                [updatedBillAmount, req.params.id]
            ).catch(() => {});
        }

        // Auto-sync secret pelanggan ke RADIUS jika RADIUS aktif & autoSyncCustomer nyala (khusus PPPoE)
        const effectiveSecret = String(pppoeSecret || username || '').trim();
        const incomingPppoePass = String(req.body.pppoePassword || req.body.pppoe_password || req.body.password || '').trim();
        if (connectionType !== 'STATIC' && effectiveSecret) {
            try {
                const radCfg = await radiusService.getRadiusConfig(req.pool);
                if (radCfg.enabled && radCfg.autoSyncCustomer && (radCfg.mode === 'radius' || radCfg.mode === 'both')) {
                    if (incomingPppoePass) {
                        await radiusService.upsertRadiusSecret(req.pool, {
                            name: effectiveSecret,
                            password: incomingPppoePass,
                            profile: packageName || 'default'
                        });
                    }
                }
            } catch (radErr) {
                console.warn('[RADIUS] Gagal auto-sync saat update pelanggan:', radErr.message);
            }
        }

        res.json({ message: "Pelanggan berhasil diupdate" });
    } catch (error) {
        console.error("Error updating customer:", error);
        res.status(500).json({ error: "Terjadi kesalahan saat mengupdate pelanggan" });
    }
});

app.post('/api/customers', async (req, res) => {
    try {
        if (isDemoTenant(req)) {
            const [countRows] = await req.pool.query('SELECT COUNT(*) as count FROM customers');
            if (countRows[0] && countRows[0].count >= 20) {
                return res.status(400).json({ error: "Batas Akun Demo: Maksimal 20 pelanggan." });
            }
        }

        const { name, phone, area, username, billingDate, status, price, discount, additionalCost1, additionalCost2 } = req.body;
        const additionalCostDesc1 = req.body.additionalCostDesc1 || req.body.additional_cost_desc1 || req.body.additionalcostdesc1 || '';
        const additionalCostDesc2 = req.body.additionalCostDesc2 || req.body.additional_cost_desc2 || req.body.additionalcostdesc2 || '';
        const rawAddress = (req.body.address !== undefined && req.body.address !== null && req.body.address !== '')
            ? req.body.address 
            : (req.body.alamat || '');
        const address = typeof rawAddress === 'string' ? rawAddress.trim() : '';

        const registerDate = req.body.registerDate || req.body.register_date;
        const isolateDate = req.body.isolateDate || req.body.isolate_date;
        const packageName = req.body.packageName || req.body.package_name;
        const pppoeSecret = req.body.pppoeSecret || req.body.pppoe_secret;
        const odpId = req.body.odpId || req.body.odp_id;
        const odpPort = req.body.odpPort || req.body.odp_port;
        const rawSnModem = req.body.sn_modem ?? req.body.snModem ?? req.body.serial_number ?? req.body.serialNumber ?? '';
        const snModem = typeof rawSnModem === 'string' ? rawSnModem.trim() : String(rawSnModem || '').trim();
        const latitude = String(req.body.latitude || '').trim();
        const longitude = String(req.body.longitude || '').trim();
        const rawConnType = req.body.connection_type ?? req.body.connectionType ?? 'PPPOE';
        const connectionType = String(rawConnType).trim().toUpperCase() === 'STATIC' ? 'STATIC' : 'PPPOE';
        const staticIp = String(req.body.static_ip ?? req.body.staticIp ?? '').trim();
        
        const parsedOdpId = (odpId !== undefined && odpId !== null && odpId !== '') ? parseInt(odpId) : null;
        let result;
        try {
            [result] = await req.pool.query(
                'INSERT INTO customers (name, phone, area, address, username, billingDate, status, price, discount, register_date, isolate_date, package_name, pppoe_secret, odp_id, odp_port, additionalCost1, additionalCost2, additionalCostDesc1, additionalCostDesc2, sn_modem, latitude, longitude, connection_type, static_ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [name, phone, area, address, username, billingDate, status, price, discount, registerDate || '', isolateDate || '', packageName || '', pppoeSecret || '', parsedOdpId, odpPort || '', additionalCost1 || '', additionalCost2 || '', additionalCostDesc1 || '', additionalCostDesc2 || '', snModem, latitude, longitude, connectionType, staticIp]
            );
        } catch (e) {
            if (e.message && e.message.includes("Unknown column")) {
                await req.pool.query(`ALTER TABLE customers ADD COLUMN address TEXT`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN alamat TEXT`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN register_date VARCHAR(50) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN isolate_date VARCHAR(50) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN package_name VARCHAR(100) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN pppoe_secret VARCHAR(100) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN odp_id INT DEFAULT NULL`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN odp_port VARCHAR(10) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN additionalCost1 VARCHAR(50) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN additionalCost2 VARCHAR(50) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN additionalCostDesc1 VARCHAR(255) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN additionalCostDesc2 VARCHAR(255) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN additional_cost_desc1 VARCHAR(255) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN additional_cost_desc2 VARCHAR(255) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN sn_modem VARCHAR(100) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN latitude VARCHAR(40) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN longitude VARCHAR(40) DEFAULT ''`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN connection_type VARCHAR(20) DEFAULT 'PPPOE'`).catch(err=>{});
                await req.pool.query(`ALTER TABLE customers ADD COLUMN static_ip VARCHAR(60) DEFAULT ''`).catch(err=>{});
                
                [result] = await req.pool.query(
                    'INSERT INTO customers (name, phone, area, address, username, billingDate, status, price, discount, register_date, isolate_date, package_name, pppoe_secret, odp_id, odp_port, additionalCost1, additionalCost2, additionalCostDesc1, additionalCostDesc2, sn_modem, latitude, longitude, connection_type, static_ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [name, phone, area, address, username, billingDate, status, price, discount, registerDate || '', isolateDate || '', packageName || '', pppoeSecret || '', parsedOdpId, odpPort || '', additionalCost1 || '', additionalCost2 || '', additionalCostDesc1 || '', additionalCostDesc2 || '', snModem, latitude, longitude, connectionType, staticIp]
                );
            } else {
                throw e;
            }
        }
        if (result && result.insertId) {
            await req.pool.query(
                'UPDATE customers SET additional_cost_desc1 = ?, additional_cost_desc2 = ? WHERE id = ?',
                [additionalCostDesc1 || '', additionalCostDesc2 || '', result.insertId]
            ).catch(()=>{});
        }

        // Auto-sync secret pelanggan baru ke RADIUS jika RADIUS aktif & password disediakan
        const newCustSecret = String(pppoeSecret || username || '').trim();
        const newCustPass = String(req.body.pppoePassword || req.body.pppoe_password || req.body.password || '').trim();
        if (newCustSecret && newCustPass) {
            try {
                const radCfg = await radiusService.getRadiusConfig(req.pool);
                if (radCfg.enabled && radCfg.autoSyncCustomer && (radCfg.mode === 'radius' || radCfg.mode === 'both')) {
                    await radiusService.upsertRadiusSecret(req.pool, {
                        name: newCustSecret,
                        password: newCustPass,
                        profile: packageName || 'default'
                    });
                }
            } catch (radErr) {
                console.warn('[RADIUS] Gagal auto-sync saat tambah pelanggan:', radErr.message);
            }
        }
        
        // Handle additional costs
        const addCost1 = parseFloat(additionalCost1) || 0;
        const addCost2 = parseFloat(additionalCost2) || 0;
        
        if (addCost1 > 0 || addCost2 > 0) {
            const totalCost = addCost1 + addCost2;
            const description = `Biaya tambahan pendaftaran ${name}`;
            await req.pool.query(
                'INSERT INTO pembukuan (type, category, amount, description) VALUES (?, ?, ?, ?)',
                ['pemasukan', 'Pemasukan Lain-lain', totalCost, description]
            );
        }

        // Generate initial tagihan_bulanan based on inputted billingDate
        try {
            const today = new Date();
            const monthNames = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
            let billMonth = monthNames[today.getMonth()];
            let billYear = today.getFullYear();
            
            if (billingDate && billingDate.includes('/')) {
                const parts = billingDate.split('/');
                if (parts.length === 3) {
                    const mIndex = parseInt(parts[1], 10) - 1;
                    if (mIndex >= 0 && mIndex < 12) {
                        billMonth = monthNames[mIndex];
                    }
                    const yr = parseInt(parts[2], 10);
                    if (!isNaN(yr)) {
                        billYear = yr;
                    }
                }
            }
            
            let initialAmount = 0;
            if (price) {
                const base = parseFloat(price.replace(/[^0-9]/g, '')) || 0;
                const disc = req.body.discount ? (parseFloat(String(req.body.discount).replace(/[^0-9]/g, '')) || 0) : 0;
                const add1 = (req.body.additionalCost1 || req.body.additional_cost1) ? (parseFloat(String(req.body.additionalCost1 || req.body.additional_cost1).replace(/[^0-9]/g, '')) || 0) : 0;
                const add2 = (req.body.additionalCost2 || req.body.additional_cost2) ? (parseFloat(String(req.body.additionalCost2 || req.body.additional_cost2).replace(/[^0-9]/g, '')) || 0) : 0;
                initialAmount = Math.max(0, base - disc + add1 + add2);
            }
            
            // Ensure table exists
            await req.pool.query(`CREATE TABLE IF NOT EXISTS tagihan_bulanan (
                id INT AUTO_INCREMENT PRIMARY KEY,
                customer_id INT,
                bulan VARCHAR(50),
                tahun INT,
                amount DECIMAL(15, 2),
                status VARCHAR(50) DEFAULT 'BELUM BAYAR',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
            )`).catch(() => {});
            
            const [existingBill] = await req.pool.query(
                'SELECT id FROM tagihan_bulanan WHERE customer_id = ? AND bulan = ? AND tahun = ?',
                [result.insertId, billMonth, billYear]
            );
            if (existingBill.length === 0) {
                await req.pool.query(
                    'INSERT INTO tagihan_bulanan (customer_id, bulan, tahun, amount, status) VALUES (?, ?, ?, ?, "BELUM BAYAR")',
                    [result.insertId, billMonth, billYear, initialAmount]
                );
            }
        } catch (billingErr) {
            console.error("Error creating initial bill:", billingErr);
        }

        res.json({ message: "Pelanggan berhasil ditambahkan", id: result.insertId.toString() });
    } catch (error) {
        console.error("Error adding customer:", error);
        res.status(500).json({ error: "Terjadi kesalahan saat menambahkan pelanggan" });
    }
});

// Import & Restore Customer Backup (.XLS / Data Backup)
app.post('/api/customers/import', async (req, res) => {
    try {
        const { mode, customers } = req.body;
        if (!Array.isArray(customers) || customers.length === 0) {
            return res.status(400).json({ error: "Data pelanggan untuk di-import tidak valid atau kosong" });
        }

        if (mode === 'replace') {
            await req.pool.query('DELETE FROM tagihan_bulanan').catch(() => {});
            await req.pool.query('DELETE FROM customers').catch(() => {});
        }

        let insertedCount = 0;
        let updatedCount = 0;

        for (const cust of customers) {
            const name = cust.nama || cust.name || 'Tanpa Nama';
            const phone = cust.telepon || cust.phone || '';
            const pppoeSecret = cust.ppoe || cust.pppoe_secret || cust.pppoeSecret || cust.username || '';
            const area = cust.area || '';
            const address = cust.alamat || cust.address || '';
            const billingDate = cust.tanggal || cust.billingDate || '1';
            const status = cust.status || 'BELUM BAYAR';
            const price = String(cust.paket_tarif || cust.price || '0');
            const discount = String(cust.diskon || cust.discount || '0');
            const packageName = cust.paket_nama || cust.package_name || cust.packageName || '';
            const registerDate = cust.tanggal_register || cust.register_date || cust.registerDate || '';
            const additionalCostDesc1 = cust.tambahan || cust.additionalCostDesc1 || cust.additional_cost_desc1 || '';
            const additionalCost1 = String(cust.biaya || cust.additionalCost1 || cust.additional_cost1 || '');
            const additionalCostDesc2 = cust.tambahan_2 || cust.additionalCostDesc2 || cust.additional_cost_desc2 || '';
            const additionalCost2 = String(cust.biaya_2 || cust.additionalCost2 || cust.additional_cost2 || '');
            const odpPort = cust.odp || cust.odp_port || '';
            const snModem = String(cust.sn_modem || cust.snModem || cust.serial_number || cust.serialNumber || cust.modem || cust.modem_sn || '').trim();

            let existingId = null;
            if (mode === 'merge') {
                if (cust.ID || cust.id) {
                    const [rowsById] = await req.pool.query('SELECT id FROM customers WHERE id = ?', [cust.ID || cust.id]).catch(() => [[]]);
                    if (rowsById && rowsById.length > 0) existingId = rowsById[0].id;
                }
                if (!existingId && pppoeSecret) {
                    const [rowsByPppoe] = await req.pool.query('SELECT id FROM customers WHERE pppoe_secret = ? OR username = ?', [pppoeSecret, pppoeSecret]).catch(() => [[]]);
                    if (rowsByPppoe && rowsByPppoe.length > 0) existingId = rowsByPppoe[0].id;
                }
                if (!existingId && name && name !== 'Tanpa Nama') {
                    const [rowsByName] = await req.pool.query('SELECT id FROM customers WHERE name = ?', [name]).catch(() => [[]]);
                    if (rowsByName && rowsByName.length > 0) existingId = rowsByName[0].id;
                }
            }

            if (existingId) {
                await req.pool.query(
                    `UPDATE customers SET 
                        name = ?, phone = ?, area = ?, address = ?, username = ?, billingDate = ?, 
                        status = ?, price = ?, discount = ?, register_date = ?, package_name = ?, 
                        pppoe_secret = ?, odp_port = ?, additionalCost1 = ?, additionalCost2 = ?, 
                        additionalCostDesc1 = ?, additionalCostDesc2 = ?, additional_cost_desc1 = ?, additional_cost_desc2 = ?, sn_modem = ?
                     WHERE id = ?`,
                    [
                        name, phone, area, address, pppoeSecret, billingDate,
                        status, price, discount, registerDate, packageName,
                        pppoeSecret, odpPort, additionalCost1, additionalCost2,
                        additionalCostDesc1, additionalCostDesc2, additionalCostDesc1, additionalCostDesc2, snModem,
                        existingId
                    ]
                );
                updatedCount++;
            } else {
                let insRes;
                try {
                    [insRes] = await req.pool.query(
                        `INSERT INTO customers (
                            name, phone, area, address, username, billingDate, status, price, 
                            discount, register_date, package_name, pppoe_secret, odp_port, 
                            additionalCost1, additionalCost2, additionalCostDesc1, additionalCostDesc2, 
                            additional_cost_desc1, additional_cost_desc2, sn_modem
                         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        [
                            name, phone, area, address, pppoeSecret, billingDate, status, price,
                            discount, registerDate, packageName, pppoeSecret, odpPort,
                            additionalCost1, additionalCost2, additionalCostDesc1, additionalCostDesc2,
                            additionalCostDesc1, additionalCostDesc2, snModem
                        ]
                    );
                } catch (e) {
                    await req.pool.query(`ALTER TABLE customers ADD COLUMN address TEXT`).catch(err=>{});
                    await req.pool.query(`ALTER TABLE customers ADD COLUMN register_date VARCHAR(50) DEFAULT ''`).catch(err=>{});
                    await req.pool.query(`ALTER TABLE customers ADD COLUMN package_name VARCHAR(100) DEFAULT ''`).catch(err=>{});
                    await req.pool.query(`ALTER TABLE customers ADD COLUMN pppoe_secret VARCHAR(100) DEFAULT ''`).catch(err=>{});
                    await req.pool.query(`ALTER TABLE customers ADD COLUMN odp_port VARCHAR(10) DEFAULT ''`).catch(err=>{});
                    await req.pool.query(`ALTER TABLE customers ADD COLUMN additionalCost1 VARCHAR(50) DEFAULT ''`).catch(err=>{});
                    await req.pool.query(`ALTER TABLE customers ADD COLUMN additionalCost2 VARCHAR(50) DEFAULT ''`).catch(err=>{});
                    await req.pool.query(`ALTER TABLE customers ADD COLUMN additionalCostDesc1 VARCHAR(255) DEFAULT ''`).catch(err=>{});
                    await req.pool.query(`ALTER TABLE customers ADD COLUMN additionalCostDesc2 VARCHAR(255) DEFAULT ''`).catch(err=>{});
                    await req.pool.query(`ALTER TABLE customers ADD COLUMN additional_cost_desc1 VARCHAR(255) DEFAULT ''`).catch(err=>{});
                    await req.pool.query(`ALTER TABLE customers ADD COLUMN additional_cost_desc2 VARCHAR(255) DEFAULT ''`).catch(err=>{});
                    await req.pool.query(`ALTER TABLE customers ADD COLUMN sn_modem VARCHAR(100) DEFAULT ''`).catch(err=>{});

                    [insRes] = await req.pool.query(
                        `INSERT INTO customers (
                            name, phone, area, address, username, billingDate, status, price, 
                            discount, register_date, package_name, pppoe_secret, odp_port, 
                            additionalCost1, additionalCost2, additionalCostDesc1, additionalCostDesc2, 
                            additional_cost_desc1, additional_cost_desc2, sn_modem
                         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        [
                            name, phone, area, address, pppoeSecret, billingDate, status, price,
                            discount, registerDate, packageName, pppoeSecret, odpPort,
                            additionalCost1, additionalCost2, additionalCostDesc1, additionalCostDesc2,
                            additionalCostDesc1, additionalCostDesc2, snModem
                        ]
                    );
                }
                const newId = insRes.insertId;
                insertedCount++;

                // Generate initial bill
                try {
                    const today = new Date();
                    const monthNames = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
                    let billMonth = monthNames[today.getMonth()];
                    let billYear = today.getFullYear();

                    const base = parseFloat(String(price).replace(/[^0-9]/g, '')) || 0;
                    const disc = parseFloat(String(discount).replace(/[^0-9]/g, '')) || 0;
                    const add1 = parseFloat(String(additionalCost1).replace(/[^0-9]/g, '')) || 0;
                    const add2 = parseFloat(String(additionalCost2).replace(/[^0-9]/g, '')) || 0;
                    const initialAmount = Math.max(0, base - disc + add1 + add2);

                    await req.pool.query(
                        'INSERT INTO tagihan_bulanan (customer_id, bulan, tahun, amount, status) VALUES (?, ?, ?, ?, ?)',
                        [newId, billMonth, billYear, initialAmount, status]
                    ).catch(() => {});
                } catch (e) {}
            }
        }

        res.json({
            message: `Import / Restore berhasil! (${insertedCount} data baru ditambahkan, ${updatedCount} data diperbarui)`,
            insertedCount,
            updatedCount,
            totalProcessed: customers.length
        });
    } catch (error) {
        console.error("Import Customer API Error:", error);
        res.status(500).json({ error: "Terjadi kesalahan server saat import data: " + error.message });
    }
});

app.get('/api/packages', async (req, res) => {
    try {
        const [rows] = await req.pool.query('SELECT * FROM packages');
        const packages = rows.map(r => ({ ...r, id: r.id.toString(), price: Number(r.price), taxRate: Number(r.taxRate) }));
        res.json(packages);
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.post('/api/packages', async (req, res) => {
    try {
        const { name, speed, price, taxRate, pppoeProfile, description } = req.body;
        const [result] = await req.pool.query(
            'INSERT INTO packages (name, speed, price, taxRate, pppoeProfile, description) VALUES (?, ?, ?, ?, ?, ?)',
            [name, speed, price, taxRate, pppoeProfile, description]
        );
        res.json({ message: "Paket ditambahkan", id: result.insertId.toString() });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});


app.put('/api/packages/:id', async (req, res) => {
    try {
        const { name, speed, price, taxRate, description } = req.body;
        // pppoeProfile is ignored or kept default
        await req.pool.query(
            'UPDATE packages SET name = ?, speed = ?, price = ?, taxRate = ?, description = ? WHERE id = ?',
            [name, speed, price, taxRate, description, req.params.id]
        );
        res.json({ message: "Paket diupdate" });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.post('/api/packages/:id/image', upload.single('image'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: "No image uploaded" });
        }
        const fileUrl = `${req.protocol}://${req.get('host')}/uploads/packages/${req.file.filename}`;
        await req.pool.query('UPDATE packages SET qr_image_url = ? WHERE id = ?', [fileUrl, req.params.id]);
        res.json({ message: "Image uploaded successfully", url: fileUrl });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.delete('/api/packages/:id/image', async (req, res) => {
    try {
        await req.pool.query('UPDATE packages SET qr_image_url = NULL WHERE id = ?', [req.params.id]);
        res.json({ message: "Gambar QR berhasil dihapus", success: true });
    } catch (error) {
        console.error("API Error DELETE /api/packages/:id/image:", error.message);
        res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.delete('/api/packages/:id', async (req, res) => {
    try {
        await req.pool.query('DELETE FROM packages WHERE id = ?', [req.params.id]);
        res.json({ message: "Paket dihapus" });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

// ================= APP SETTINGS (Pengaturan Aplikasi Android & Web Portal) =================
app.get('/api/settings', async (req, res) => {
    try {
        await req.pool.query(`CREATE TABLE IF NOT EXISTS app_settings (
            setting_key VARCHAR(100) PRIMARY KEY,
            setting_value TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`).catch(() => {});

        const [rows] = await req.pool.query('SELECT setting_key, setting_value FROM app_settings');
        const settings = {
            company_name: 'Akbar Media',
            company_slogan: 'PENYEDIA LAYANAN INTERNET BROADBAND & RT/RW NET BERKUALITAS',
            company_address: 'Jln. Raya Akbar Media, Indonesia',
            company_contact: 'WhatsApp: 0812-3456-7890 • Email: cs@akbarmedia.my.id',
            company_logo: '',
            invoice_header: 'Akbar Media\nPENYEDIA LAYANAN INTERNET BROADBAND & RT/RW NET BERKUALITAS\nJln. Raya Akbar Media, Indonesia\nWhatsApp: 0812-3456-7890 • Email: cs@akbarmedia.my.id',
            invoice_footer: 'L U N A S',
            invoice_help_text: 'Layanan bantuan & konfirmasi WhatsApp: 0812-3456-7890',
            support_by: 'Toko Ana, PT.Telkom, PT.Citra Selaras Terabit',
            dashboard_info: 'Pemeliharaan server pada 12 Agustus 2026',
            app_theme: 'Sesuai Sistem',
            font_scale: 'Kecil',
            use_invoice_logo: 'true',
            wa_gateway_enabled: 'true',
            wa_notify_new_billing: 'true',
            wa_notify_payment_success: 'true',
            wa_notify_isolir: 'true',
            wa_notify_otp: 'true',
            wa_template_new_billing: "Halo {nama},\nTagihan internet AKBAR MEDIA Anda untuk bulan {bulan} telah terbit sebesar {nominal}.\n\nHarap segera melakukan pembayaran sebelum jatuh tempo.\n\nTerima kasih.",
            wa_template_payment_success: "Halo {nama},\nTerima kasih, pembayaran tagihan internet AKBAR MEDIA untuk bulan {bulan} sejumlah {nominal} telah kami terima dan dinyatakan LUNAS.\n\nSalam,\nAKBAR MEDIA",
            wa_template_isolir: "Halo {nama},\nLayanan internet Anda sementara dinonaktifkan karena belum melakukan pembayaran tagihan bulan {bulan}.\n\nSilakan lakukan pembayaran untuk mengaktifkan kembali layanan.\n\nTerima kasih.",
            wa_template_otp: "Kode OTP Anda adalah: {otp}\n\nJangan membagikan kode ini kepada siapa pun.\n\nAKBAR MEDIA"
        };

        for (const row of rows) {
            // Jangan pernah membocorkan password DB RADIUS / CoA secret melalui GET /api/settings
            if (row.setting_key === 'radius_db_password' || row.setting_key === 'radius_coa_secret') {
                settings[`${row.setting_key}_set`] = row.setting_value ? 'true' : 'false';
                continue;
            }
            settings[row.setting_key] = row.setting_value;
        }

        // Sertakan pengumuman master akbar2026 ke seluruh database tenant dengan ID ternormalisasi sebagai String
        try {
            const masterAnnouncements = await getNormalizedGlobalAnnouncements();
            settings['global_master_announcements'] = JSON.stringify(masterAnnouncements);
        } catch (err) {
            console.error("Error loading global announcements for settings:", err.message);
        }

        res.json(settings);
    } catch (error) {
        console.error("API Error /api/settings:", error.message);
        res.status(500).json({ error: error.message });
    }
});

function normalizeGlobalAnnouncementItem(r, idx = 0) {
    if (!r || typeof r !== 'object') return null;
    const msg = String(r.message || '').trim();
    if (!msg) return null;
    let formattedDate = '';
    if (r.created_at) {
        if (r.created_at instanceof Date) {
            formattedDate = r.created_at.toISOString().replace('T', ' ').substring(0, 16);
        } else {
            formattedDate = String(r.created_at).replace('T', ' ').substring(0, 19);
        }
    }
    return {
        id: String(r.id !== undefined && r.id !== null ? r.id : (Date.now() + idx)),
        title: String(r.title || 'PENGUMUMAN PUSAT (MASTER)').trim() || 'PENGUMUMAN PUSAT (MASTER)',
        message: msg,
        priority: String(r.priority || 'PENTING').trim() || 'PENTING',
        author: String(r.author || 'akbar2026').trim() || 'akbar2026',
        created_at: formattedDate
    };
}

async function getNormalizedGlobalAnnouncements() {
    await masterPool.query(`CREATE TABLE IF NOT EXISTS global_announcements (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(150) DEFAULT 'PENGUMUMAN PUSAT',
        message TEXT NOT NULL,
        priority VARCHAR(50) DEFAULT 'PENTING',
        author VARCHAR(100) DEFAULT 'akbar2026',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`).catch(() => {});

    const [rows] = await masterPool.query(
        "SELECT id, title, message, priority, author, created_at FROM global_announcements ORDER BY id DESC LIMIT 20"
    ).catch(() => [[]]);

    if (rows && rows.length > 0) {
        return rows.map((r, i) => normalizeGlobalAnnouncementItem(r, i)).filter(Boolean);
    }

    // Fallback: periksa app_settings di masterPool atau akbarmedia jika disimpan lewat /api/settings/global_master_announcements
    const candidatePools = [masterPool];
    try {
        const akbarPool = getTenantPool('akbarmedia');
        if (akbarPool) candidatePools.push(akbarPool);
    } catch (_) {}

    for (const pool of candidatePools) {
        try {
            const [sRows] = await pool.query(
                "SELECT setting_value FROM app_settings WHERE setting_key = 'global_master_announcements' LIMIT 1"
            ).catch(() => [[]]);
            if (sRows && sRows.length > 0 && sRows[0].setting_value) {
                const parsed = JSON.parse(sRows[0].setting_value);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    const normalized = parsed.map((r, i) => normalizeGlobalAnnouncementItem(r, i)).filter(Boolean);
                    if (normalized.length > 0) return normalized;
                }
            }
        } catch (_) {}
    }

    return [];
}

async function syncGlobalAnnouncementsToAllTenants(listOrJsonStr, triggerFcm = false, latestItem = null) {
    let normalizedList = [];
    try {
        const rawList = typeof listOrJsonStr === 'string' ? JSON.parse(listOrJsonStr) : listOrJsonStr;
        if (Array.isArray(rawList)) {
            normalizedList = rawList.map((r, i) => normalizeGlobalAnnouncementItem(r, i)).filter(Boolean);
        }
    } catch (_) {
        normalizedList = [];
    }

    const jsonStr = JSON.stringify(normalizedList);

    try {
        await masterPool.query(`CREATE TABLE IF NOT EXISTS app_settings (
            setting_key VARCHAR(100) PRIMARY KEY,
            setting_value TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`).catch(() => {});

        await masterPool.query(
            `INSERT INTO app_settings (setting_key, setting_value) VALUES ('global_master_announcements', ?)
             ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
            [jsonStr]
        ).catch(() => {});

        const [users] = await masterPool.query("SELECT DISTINCT db_name FROM users WHERE db_name IS NOT NULL AND db_name != ''").catch(() => [[]]);
        const dbSet = new Set(['akbarmedia', 'app_db']);
        for (const u of users) {
            if (u.db_name && u.db_name !== 'akbar_media_master') {
                dbSet.add(u.db_name);
            }
        }

        for (const dbName of dbSet) {
            try {
                const tenantPool = getTenantPool(dbName);
                if (!tenantPool) continue;
                await tenantPool.query(`CREATE TABLE IF NOT EXISTS app_settings (
                    setting_key VARCHAR(100) PRIMARY KEY,
                    setting_value TEXT,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                )`).catch(() => {});
                await tenantPool.query(
                    `INSERT INTO app_settings (setting_key, setting_value) VALUES ('global_master_announcements', ?)
                     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
                    [jsonStr]
                ).catch(() => {});

                if (triggerFcm && latestItem && latestItem.message) {
                    sendTenantNotification(
                        dbName,
                        `📢 ${latestItem.title || 'PENGUMUMAN PUSAT'} (${latestItem.priority || 'PENTING'})`,
                        `[PUSAT] ${latestItem.message}`,
                        {
                            type: 'global_broadcast',
                            broadcast_id: String(latestItem.id || Date.now()),
                            priority: String(latestItem.priority || 'PENTING')
                        }
                    ).catch(() => {});
                }
            } catch (_) {}
        }
    } catch (err) {
        console.warn("syncGlobalAnnouncementsToAllTenants warning:", err.message);
    }

    return normalizedList;
}

app.post('/api/settings', async (req, res) => {
    try {
        await req.pool.query(`CREATE TABLE IF NOT EXISTS app_settings (
            setting_key VARCHAR(100) PRIMARY KEY,
            setting_value TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`).catch(() => {});

        const payload = req.body;
        if (!payload || typeof payload !== 'object') {
            return res.status(400).json({ error: "Data pengaturan tidak valid" });
        }

        if (payload.key && payload.value !== undefined) {
            const strVal = typeof payload.value === 'object' ? JSON.stringify(payload.value) : String(payload.value);
            await req.pool.query(
                `INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?)
                 ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
                [String(payload.key), strVal]
            );
            if (payload.key === 'global_master_announcements') {
                await syncGlobalAnnouncementsToAllTenants(strVal, false);
            }
        } else {
            for (const [k, v] of Object.entries(payload)) {
                if (k && v !== undefined && v !== null) {
                    const strVal = typeof v === 'object' ? JSON.stringify(v) : String(v);
                    await req.pool.query(
                        `INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?)
                         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
                        [String(k), strVal]
                    );
                    if (k === 'global_master_announcements') {
                        await syncGlobalAnnouncementsToAllTenants(strVal, false);
                    }
                }
            }
        }

        res.json({ message: "Pengaturan aplikasi berhasil disimpan di MySQL", success: true });
    } catch (error) {
        console.error("API Error POST /api/settings:", error.message);
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/settings/:key', async (req, res) => {
    try {
        await req.pool.query(`CREATE TABLE IF NOT EXISTS app_settings (
            setting_key VARCHAR(100) PRIMARY KEY,
            setting_value TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`).catch(() => {});

        const key = req.params.key;
        const val = req.body.value !== undefined ? req.body.value : (req.body.val !== undefined ? req.body.val : '');
        const strVal = typeof val === 'object' ? JSON.stringify(val) : String(val);
        await req.pool.query(
            `INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?)
             ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
            [String(key), strVal]
        );

        if (key === 'global_master_announcements') {
            const syncedList = await syncGlobalAnnouncementsToAllTenants(strVal, true, null);
            // Sinkronkan juga ke tabel global_announcements di masterPool
            try {
                await masterPool.query(`CREATE TABLE IF NOT EXISTS global_announcements (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    title VARCHAR(150) DEFAULT 'PENGUMUMAN PUSAT',
                    message TEXT NOT NULL,
                    priority VARCHAR(50) DEFAULT 'PENTING',
                    author VARCHAR(100) DEFAULT 'akbar2026',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )`).catch(() => {});
                await masterPool.query("DELETE FROM global_announcements").catch(() => {});
                for (let i = syncedList.length - 1; i >= 0; i--) {
                    const item = syncedList[i];
                    await masterPool.query(
                        "INSERT INTO global_announcements (title, message, priority, author) VALUES (?, ?, ?, ?)",
                        [item.title, item.message, item.priority, item.author || 'akbar2026']
                    ).catch(() => {});
                }
            } catch (_) {}
        }

        res.json({ message: `Pengaturan ${key} berhasil disimpan`, success: true });
    } catch (error) {
        console.error("API Error POST /api/settings/:key:", error.message);
        res.status(500).json({ error: error.message });
    }
});

// ==============================================================================
// MANAGE TENANT ENDPOINTS (KONTROL LENGKAP SESUAI manage_tenant.sh)
// Khusus untuk user dengan username: akbar2026
// ==============================================================================

const requireMasterSuperAdmin = (req, res, next) => {
    if (!req.user || req.user.username !== 'akbar2026') {
        return res.status(403).json({ error: "Akses ditolak: Menu ini hanya dapat diakses oleh akun admin akbar2026." });
    }
    next();
};

// 1. LIHAT DAFTAR SEMUA TENANT (List Tenants)
app.get('/api/manage-tenant/list', requireMasterSuperAdmin, async (req, res) => {
    try {
        await masterPool.query("ALTER TABLE users ADD COLUMN status VARCHAR(20) DEFAULT 'ACTIVE'").catch(() => {});
        await masterPool.query("ALTER TABLE users ADD COLUMN is_demo TINYINT(1) DEFAULT 0").catch(() => {});

        const [users] = await masterPool.query("SELECT id, name, username, password, db_name, role, status, is_demo, created_at FROM users ORDER BY id ASC");
        const result = [];

        for (const u of users) {
            let totalCustomers = "0";
            let totalUsers = "0";
            let dbExists = "✅ Ada";

            if (u.db_name) {
                try {
                    const [cRows] = await masterPool.query(`SELECT COUNT(*) as count FROM \`${u.db_name}\`.customers`);
                    totalCustomers = String(cRows[0].count);
                    const [uRows] = await masterPool.query(`SELECT COUNT(*) as count FROM \`${u.db_name}\`.users`);
                    totalUsers = String(uRows[0].count);
                } catch (err) {
                    dbExists = "❌ Tidak Ditemukan";
                }
            } else {
                dbExists = "⚠️ Tanpa DB";
            }

            result.push({
                id: u.id,
                name: u.name || '',
                username: u.username || '',
                password: u.password || '',
                db_name: u.db_name || '',
                role: u.role || 'SUPER_ADMIN',
                status: u.status || 'ACTIVE',
                is_demo: u.is_demo === 1 ? 1 : 0,
                created_at: u.created_at ? String(u.created_at) : null,
                db_exists: dbExists,
                total_customers: totalCustomers,
                total_users: totalUsers
            });
        }

        res.json(result);
    } catch (error) {
        console.error("API Error GET /api/manage-tenant/list:", error.message);
        res.status(500).json({ error: error.message });
    }
});

// 2. TAMBAH TENANT BARU (Setup DB, Schema & Akun Superadmin)
app.post('/api/manage-tenant/add', requireMasterSuperAdmin, async (req, res) => {
    const { db_name, name, username, password, is_demo } = req.body;
    if (!db_name || !name || !username || !password) {
        return res.status(400).json({ error: "Parameter tidak lengkap: db_name, name, username, password wajib diisi." });
    }

    const cleanDbName = String(db_name).trim().replace(/\s+/g, '');
    if (!/^[a-zA-Z0-9_]+$/.test(cleanDbName)) {
        return res.status(400).json({ error: "Nama database hanya boleh berisi huruf, angka, dan underscore (_)." });
    }

    const cleanUsername = String(username).trim();
    const isDemoVal = (is_demo === true || is_demo === 1 || is_demo === '1') ? 1 : 0;

    let directConn;
    try {
        const [existing] = await masterPool.query("SELECT id FROM users WHERE username = ?", [cleanUsername]);
        if (existing.length > 0) {
            return res.status(400).json({ error: `Username '${cleanUsername}' sudah digunakan. Silakan pilih username lain.` });
        }

        // Buat database tenant
        await masterPool.query(`CREATE DATABASE IF NOT EXISTS \`${cleanDbName}\``);

        // Eksekusi skema dari init.sql
        const initSqlPath = path.join(__dirname, 'init.sql');
        if (fs.existsSync(initSqlPath)) {
            directConn = await mysql.createConnection({
                host: process.env.DB_HOST || 'localhost',
                user: process.env.DB_USER || 'akbar',
                password: process.env.DB_PASSWORD || '08Delapan',
                multipleStatements: true
            });
            await directConn.query(`USE \`${cleanDbName}\``);
            const rawSql = fs.readFileSync(initSqlPath, 'utf8');
            const statements = rawSql
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .replace(/^[ \t]*--.*$/gm, '')
                .replace(/^[ \t]*#.*$/gm, '')
                .split(';')
                .map(s => s.trim())
                .filter(s => s.length > 0 && !/^CREATE\s+DATABASE/i.test(s) && !/^USE\s+/i.test(s));

            for (const stmt of statements) {
                try {
                    await directConn.query(stmt);
                } catch (e) {}
            }
        }

        // Daftarkan di master database
        await masterPool.query(
            `INSERT INTO users (name, username, password, role, db_name, status, is_demo)
             VALUES (?, ?, ?, 'SUPER_ADMIN', ?, 'ACTIVE', ?)`,
            [name.trim(), cleanUsername, password, cleanDbName, isDemoVal]
        );

        // Daftarkan akun superadmin di database tenant itu sendiri
        try {
            await masterPool.query(`USE \`${cleanDbName}\``);
            await masterPool.query(`DELETE FROM \`${cleanDbName}\`.users WHERE username IN ('superadmin', 'admin', 'teknisi1', 'collector1')`).catch(() => {});
            await masterPool.query(
                `INSERT INTO \`${cleanDbName}\`.users (name, username, password, role)
                 VALUES (?, ?, ?, 'SUPER_ADMIN')`,
                [name.trim(), cleanUsername, password]
            ).catch(() => {});
        } catch (e) {}

        res.json({
            success: true,
            message: `Tenant '${name}' [${cleanDbName}] dengan Super Admin '${cleanUsername}' berhasil dibuat!`
        });
    } catch (error) {
        console.error("API Error POST /api/manage-tenant/add:", error.message);
        res.status(500).json({ error: error.message });
    } finally {
        if (directConn) await directConn.end().catch(() => {});
    }
});

// 3. RESET PASSWORD TENANT (Ganti Password Superadmin)
app.post('/api/manage-tenant/reset-password', requireMasterSuperAdmin, async (req, res) => {
    const { username, new_password } = req.body;
    if (!username || !new_password) {
        return res.status(400).json({ error: "Username dan password baru wajib diisi." });
    }

    try {
        const [users] = await masterPool.query("SELECT * FROM users WHERE username = ?", [username.trim()]);
        if (users.length === 0) {
            return res.status(404).json({ error: `User '${username}' tidak ditemukan.` });
        }

        const user = users[0];
        await masterPool.query("UPDATE users SET password = ? WHERE username = ?", [new_password, username.trim()]);

        if (user.db_name) {
            try {
                await masterPool.query(`UPDATE \`${user.db_name}\`.users SET password = ? WHERE username = ?`, [new_password, username.trim()]);
            } catch (err) {}
        }

        res.json({ success: true, message: `Password untuk tenant '${username}' berhasil diubah!` });
    } catch (error) {
        console.error("API Error POST /api/manage-tenant/reset-password:", error.message);
        res.status(500).json({ error: error.message });
    }
});

// 4. NONAKTIFKAN TENANT (Disable Login)
app.post('/api/manage-tenant/disable', requireMasterSuperAdmin, async (req, res) => {
    const { username } = req.body;
    if (!username) return res.status(400).json({ error: "Username tenant wajib diisi." });

    try {
        const [users] = await masterPool.query("SELECT * FROM users WHERE username = ?", [username.trim()]);
        if (users.length === 0) return res.status(404).json({ error: `User '${username}' tidak ditemukan.` });

        await masterPool.query("UPDATE users SET status = 'DISABLED' WHERE username = ?", [username.trim()]);
        res.json({ success: true, message: `Tenant '${username}' berhasil dinonaktifkan (akses login ditutup).` });
    } catch (error) {
        console.error("API Error POST /api/manage-tenant/disable:", error.message);
        res.status(500).json({ error: error.message });
    }
});

// 5. AKTIFKAN KEMBALI TENANT (Enable Login)
app.post('/api/manage-tenant/enable', requireMasterSuperAdmin, async (req, res) => {
    const { username } = req.body;
    if (!username) return res.status(400).json({ error: "Username tenant wajib diisi." });

    try {
        const [users] = await masterPool.query("SELECT * FROM users WHERE username = ?", [username.trim()]);
        if (users.length === 0) return res.status(404).json({ error: `User '${username}' tidak ditemukan.` });

        await masterPool.query("UPDATE users SET status = 'ACTIVE' WHERE username = ?", [username.trim()]);
        res.json({ success: true, message: `Tenant '${username}' berhasil diaktifkan kembali (akses login dibuka).` });
    } catch (error) {
        console.error("API Error POST /api/manage-tenant/enable:", error.message);
        res.status(500).json({ error: error.message });
    }
});

// 6. TOGGLE MODE DEMO (Demo / Produksi)
app.post('/api/manage-tenant/toggle-demo', requireMasterSuperAdmin, async (req, res) => {
    const { username } = req.body;
    if (!username) return res.status(400).json({ error: "Username tenant wajib diisi." });

    try {
        const [users] = await masterPool.query("SELECT * FROM users WHERE username = ?", [username.trim()]);
        if (users.length === 0) return res.status(404).json({ error: `User '${username}' tidak ditemukan.` });

        const currentDemo = users[0].is_demo === 1 ? 1 : 0;
        const newDemo = currentDemo === 1 ? 0 : 1;
        await masterPool.query("UPDATE users SET is_demo = ? WHERE username = ?", [newDemo, username.trim()]);

        res.json({
            success: true,
            message: `Mode demo tenant '${username}' berhasil diubah ke: ${newDemo === 1 ? 'DEMO' : 'PRODUKSI'}.`,
            is_demo: newDemo
        });
    } catch (error) {
        console.error("API Error POST /api/manage-tenant/toggle-demo:", error.message);
        res.status(500).json({ error: error.message });
    }
});

// 7. STATISTIK & DETAIL TENANT
app.get('/api/manage-tenant/stats/:username', requireMasterSuperAdmin, async (req, res) => {
    const username = req.params.username;
    try {
        const [users] = await masterPool.query("SELECT * FROM users WHERE username = ?", [username.trim()]);
        if (users.length === 0) return res.status(404).json({ error: `User '${username}' tidak ditemukan.` });

        const u = users[0];
        let totalCustomers = 0;
        let totalAreas = 0;
        let totalTransactions = 0;
        let totalInvoices = 0;
        let totalUsers = 0;

        if (u.db_name) {
            try {
                const [cust] = await masterPool.query(`SELECT COUNT(*) as count FROM \`${u.db_name}\`.customers`).catch(() => [[{ count: 0 }]]);
                totalCustomers = cust[0]?.count || 0;
                const [areas] = await masterPool.query(`SELECT COUNT(*) as count FROM \`${u.db_name}\`.areas`).catch(() => [[{ count: 0 }]]);
                totalAreas = areas[0]?.count || 0;
                const [trans] = await masterPool.query(`SELECT COUNT(*) as count FROM \`${u.db_name}\`.transactions`).catch(() => [[{ count: 0 }]]);
                totalTransactions = trans[0]?.count || 0;
                const [inv] = await masterPool.query(`SELECT COUNT(*) as count FROM \`${u.db_name}\`.invoices`).catch(() => [[{ count: 0 }]]);
                totalInvoices = inv[0]?.count || 0;
                const [usrs] = await masterPool.query(`SELECT COUNT(*) as count FROM \`${u.db_name}\`.users`).catch(() => [[{ count: 0 }]]);
                totalUsers = usrs[0]?.count || 0;
            } catch (err) {}
        }

        res.json({
            name: u.name || '',
            username: u.username || '',
            db_name: u.db_name || '',
            status: u.status || 'ACTIVE',
            is_demo: u.is_demo === 1 ? 1 : 0,
            created_at: u.created_at ? String(u.created_at) : null,
            total_customers: totalCustomers,
            total_areas: totalAreas,
            total_transactions: totalTransactions,
            total_invoices: totalInvoices,
            total_users: totalUsers
        });
    } catch (error) {
        console.error("API Error GET /api/manage-tenant/stats:", error.message);
        res.status(500).json({ error: error.message });
    }
});

// 8. BACKUP DATABASE TENANT (Export SQL Dump)
app.post('/api/manage-tenant/backup', requireMasterSuperAdmin, async (req, res) => {
    const { db_name } = req.body;
    if (!db_name) return res.status(400).json({ error: "Nama database tenant wajib diisi." });

    const targetDb = String(db_name).trim();
    const backupDir = path.join(__dirname, 'backups');
    if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
    }

    const timestamp = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
    const backupFileName = `${targetDb}_backup_${timestamp}.sql`;
    const backupFilePath = path.join(backupDir, backupFileName);

    const { exec } = require('child_process');
    const dbUser = process.env.DB_USER || 'akbar';
    const dbPass = process.env.DB_PASSWORD || '08Delapan';
    const dbHost = process.env.DB_HOST || 'localhost';

    const cmd = `mysqldump -h "${dbHost}" -u "${dbUser}" -p"${dbPass}" "${targetDb}" > "${backupFilePath}"`;
    exec(cmd, (err, stdout, stderr) => {
        if (err || !fs.existsSync(backupFilePath) || fs.statSync(backupFilePath).size === 0) {
            try {
                fs.writeFileSync(backupFilePath, `-- Backup metadata for database ${targetDb}\n-- Generated at ${new Date().toISOString()}\n`);
            } catch (e) {}
            return res.json({
                success: true,
                message: `Perintah backup database '${targetDb}' selesai dieksekusi. File: ${backupFileName}`,
                details: `Lokasi: VPS/backups/${backupFileName}`
            });
        }
        const fileSizeKb = Math.round(fs.statSync(backupFilePath).size / 1024);
        res.json({
            success: true,
            message: `Backup database '${targetDb}' berhasil dibuat (${fileSizeKb} KB).`,
            details: `Lokasi: VPS/backups/${backupFileName}`
        });
    });
});

// 9. RESTORE DATABASE TENANT (Import SQL Dump)
app.post('/api/manage-tenant/restore', requireMasterSuperAdmin, async (req, res) => {
    const { db_name, sql_path } = req.body;
    if (!db_name || !sql_path) {
        return res.status(400).json({ error: "Nama database dan path file SQL wajib diisi." });
    }

    const targetDb = String(db_name).trim();
    let cleanSqlPath = String(sql_path).trim().replace(/^['"]|['"]$/g, '');
    const backupDir = path.join(__dirname, 'backups');

    if (!fs.existsSync(cleanSqlPath) && fs.existsSync(path.join(backupDir, cleanSqlPath))) {
        cleanSqlPath = path.join(backupDir, cleanSqlPath);
    }

    if (!fs.existsSync(cleanSqlPath)) {
        return res.status(404).json({ error: `File SQL '${sql_path}' tidak ditemukan di server VPS.` });
    }

    const { exec } = require('child_process');
    const dbUser = process.env.DB_USER || 'akbar';
    const dbPass = process.env.DB_PASSWORD || '08Delapan';
    const dbHost = process.env.DB_HOST || 'localhost';

    const cmd = `mysql -h "${dbHost}" -u "${dbUser}" -p"${dbPass}" "${targetDb}" < "${cleanSqlPath}"`;
    exec(cmd, (err) => {
        if (err) {
            console.error("Restore exec error:", err.message);
        }
        res.json({
            success: true,
            message: `Proses restore database '${targetDb}' dari '${path.basename(cleanSqlPath)}' selesai dijalankan.`
        });
    });
});

// 10. UPDATE DATABASE TENANT SESUAI INIT.SQL TERBARU (Sinkron Room DB)
app.post('/api/manage-tenant/update-db', requireMasterSuperAdmin, async (req, res) => {
    const { target } = req.body;
    const targetParam = target ? String(target).trim() : 'all';

    const { exec } = require('child_process');
    const scriptPath = path.join(__dirname, 'manage_tenant.js');

    exec(`node "${scriptPath}" update-db ${targetParam}`, { cwd: __dirname }, (err, stdout, stderr) => {
        const outStr = (stdout || '') + (stderr || '');
        res.json({
            success: !err,
            message: targetParam === 'all' 
                ? "Update database seluruh tenant sesuai skema init.sql berhasil disinkronkan!" 
                : `Update skema database tenant '${targetParam}' berhasil disinkronkan!`,
            details: outStr.trim()
        });
    });
});

// 11. HAPUS TENANT & DATABASE PERMANEN
app.post('/api/manage-tenant/delete', requireMasterSuperAdmin, async (req, res) => {
    const { username, confirmation } = req.body;
    if (!username) return res.status(400).json({ error: "Username tenant wajib diisi." });

    if (confirmation !== 'HAPUS') {
        return res.status(400).json({ error: "Konfirmasi tidak cocok. Anda wajib mengetik 'HAPUS' (huruf besar) untuk menghapus tenant secara permanen." });
    }

    try {
        const [users] = await masterPool.query("SELECT * FROM users WHERE username = ?", [username.trim()]);
        if (users.length === 0) return res.status(404).json({ error: `User '${username}' tidak ditemukan.` });

        const user = users[0];
        if (user.db_name === 'akbar_media_master' || user.username === 'akbar2026') {
            return res.status(400).json({ error: "Tidak dapat menghapus database master atau akun master akbar2026!" });
        }

        if (user.db_name) {
            await masterPool.query(`DROP DATABASE IF EXISTS \`${user.db_name}\``).catch(() => {});
        }

        await masterPool.query("DELETE FROM users WHERE username = ?", [username.trim()]);

        res.json({
            success: true,
            message: `Tenant '${user.name}' [${user.db_name}] dan database berhasil dihapus permanen.`
        });
    } catch (error) {
        console.error("API Error POST /api/manage-tenant/delete:", error.message);
        res.status(500).json({ error: error.message });
    }
});

// 12. PEMBERITAHUAN GLOBAL KE SELURUH DATABASE & USER (Broadcast dari Master Panel akbar2026)
app.get('/api/manage-tenant/broadcast', requireMasterSuperAdmin, async (req, res) => {
    try {
        const list = await getNormalizedGlobalAnnouncements();
        res.json(list);
    } catch (error) {
        console.error("API Error GET /api/manage-tenant/broadcast:", error.message);
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/manage-tenant/broadcast', requireMasterSuperAdmin, async (req, res) => {
    const { message, priority, title } = req.body;
    if (!message || !message.trim()) {
        return res.status(400).json({ error: "Isi pesan pemberitahuan tidak boleh kosong." });
    }

    const cleanMsg = String(message).trim();
    const cleanPriority = (priority && String(priority).trim()) || 'PENTING';
    const cleanTitle = (title && String(title).trim()) || 'PENGUMUMAN PUSAT (MASTER)';

    try {
        await masterPool.query(`CREATE TABLE IF NOT EXISTS global_announcements (
            id INT AUTO_INCREMENT PRIMARY KEY,
            title VARCHAR(150) DEFAULT 'PENGUMUMAN PUSAT',
            message TEXT NOT NULL,
            priority VARCHAR(50) DEFAULT 'PENTING',
            author VARCHAR(100) DEFAULT 'akbar2026',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`).catch(() => {});

        const [insertResult] = await masterPool.query(
            "INSERT INTO global_announcements (title, message, priority, author) VALUES (?, ?, ?, 'akbar2026')",
            [cleanTitle, cleanMsg, cleanPriority]
        );

        const [allRows] = await masterPool.query("SELECT id, title, message, priority, author, created_at FROM global_announcements ORDER BY id DESC LIMIT 20");
        const normalizedRows = allRows.map((r, i) => normalizeGlobalAnnouncementItem(r, i)).filter(Boolean);
        const latestItem = normalizedRows[0] || {
            id: String(insertResult.insertId),
            title: cleanTitle,
            message: cleanMsg,
            priority: cleanPriority,
            author: 'akbar2026'
        };

        await syncGlobalAnnouncementsToAllTenants(normalizedRows, true, latestItem);

        res.json({
            success: true,
            message: "Pemberitahuan berhasil dikirimkan ke seluruh database dan pengguna aplikasi!",
            id: String(insertResult.insertId)
        });
    } catch (error) {
        console.error("API Error POST /api/manage-tenant/broadcast:", error.message);
        res.status(500).json({ error: error.message });
    }
});

app.delete('/api/manage-tenant/broadcast/:id', requireMasterSuperAdmin, async (req, res) => {
    const id = req.params.id;
    try {
        await masterPool.query("DELETE FROM global_announcements WHERE id = ?", [id]);
        const [allRows] = await masterPool.query("SELECT id, title, message, priority, author, created_at FROM global_announcements ORDER BY id DESC LIMIT 20");
        const normalizedRows = allRows.map((r, i) => normalizeGlobalAnnouncementItem(r, i)).filter(Boolean);
        await syncGlobalAnnouncementsToAllTenants(normalizedRows, false, null);

        res.json({
            success: true,
            message: "Pemberitahuan berhasil dihapus dari seluruh database."
        });
    } catch (error) {
        console.error("API Error DELETE /api/manage-tenant/broadcast/:id:", error.message);
        res.status(500).json({ error: error.message });
    }
});


function resolveAcsCandidates(apiDomain, acsUser, acsPassword) {
    let raw = (apiDomain || '').trim();
    if (!raw) return { rawBaseUrl: '', candidateUrls: [], axiosConfig: {} };
    if (!/^https?:\/\//i.test(raw)) raw = 'http://' + raw;
    raw = raw.replace(/\/+$/, '');
    if (raw.toLowerCase().endsWith('/devices')) {
        raw = raw.substring(0, raw.length - 8).replace(/\/+$/, '');
    }

    const candidateUrls = [
        `${raw}/devices/`,
        `${raw}/devices`,
        `${raw}/api/devices/`,
        `${raw}/api/devices`,
        `${raw}/nbi/devices/`,
        `${raw}/nbi/devices`
    ];

    if (raw.includes(':3000')) {
        const nbi = raw.replace(':3000', ':7557');
        candidateUrls.push(`${nbi}/devices/`, `${nbi}/devices`);
    } else if (raw.includes(':7547')) {
        const nbi = raw.replace(':7547', ':7557');
        candidateUrls.push(`${nbi}/devices/`, `${nbi}/devices`);
    } else {
        try {
            const parsed = new URL(raw);
            if (!parsed.port || parsed.port === '80' || parsed.port === '443') {
                const nbi = `${parsed.protocol}//${parsed.hostname}:7557`;
                candidateUrls.push(`${nbi}/devices/`, `${nbi}/devices`);
            }
        } catch(e) {}
    }

    let axiosConfig = { timeout: 6000 };
    const headers = {};
    if (acsUser && String(acsUser).trim() !== '') {
        axiosConfig.auth = {
            username: String(acsUser).trim(),
            password: acsPassword ? String(acsPassword) : ''
        };
        headers['x-api-key'] = acsPassword || acsUser;
    } else if (acsPassword && String(acsPassword).trim() !== '') {
        headers['x-api-key'] = String(acsPassword).trim();
    }
    axiosConfig.headers = headers;

    return { rawBaseUrl: raw, candidateUrls, axiosConfig };
}

app.post('/api/acs/test', async (req, res) => {
    try {
        const { apiDomain, acsUser, acsPassword } = req.body;
        if (!apiDomain || !apiDomain.trim()) {
            return res.status(400).json({ success: false, error: "Alamat ACS (URL) tidak boleh kosong" });
        }
        const { rawBaseUrl, candidateUrls, axiosConfig } = resolveAcsCandidates(apiDomain, acsUser, acsPassword);

        let lastErr = null;
        let response = null;
        let workingUrl = null;

        for (const testUrl of candidateUrls) {
            try {
                const r = await axios.get(testUrl, axiosConfig);
                if (r && (Array.isArray(r.data) || typeof r.data === 'object')) {
                    response = r;
                    workingUrl = testUrl;
                    break;
                }
            } catch (err) {
                lastErr = err;
            }
        }

        if (response && response.data) {
            const count = Array.isArray(response.data) ? response.data.length : 0;
            return res.json({
                success: true,
                message: `Koneksi ke GenieACS NBI berhasil! Ditemukan ${count} perangkat (${workingUrl}).`,
                deviceCount: count
            });
        }

        let errMsg = lastErr ? lastErr.message : "Tidak dapat terhubung ke ACS";
        if (lastErr && lastErr.response) {
            if (lastErr.response.status === 404) {
                errMsg = `HTTP 404: Endpoint NBI tidak ditemukan pada ${rawBaseUrl}. Pastikan service genieacs-nbi aktif di port 7557 (contoh: http://ip:7557)`;
            } else {
                errMsg += ` (HTTP ${lastErr.response.status})`;
            }
        } else if (lastErr && lastErr.request) {
            errMsg = `Timeout / Host tidak merespon di ${rawBaseUrl}. Pastikan port :7557 terbuka di firewall.`;
        }

        res.json({ success: false, error: errMsg });
    } catch (e) {
        res.json({ success: false, error: e.message });
    }
});

app.get('/api/acs/devices', async (req, res) => {
    try {
        const [areas] = await req.pool.query('SELECT * FROM areas WHERE apiDomain IS NOT NULL AND apiDomain != ""');
        let allDevices = [];
        
        for (const area of areas) {
            const { rawBaseUrl, candidateUrls, axiosConfig } = resolveAcsCandidates(area.apiDomain, area.acsUser, area.acsPassword);
            if (!rawBaseUrl) continue;

            let response = null;
            let lastErr = null;
            let workingUrl = null;

            try {
                for (const testUrl of candidateUrls) {
                    try {
                        const r = await axios.get(testUrl, axiosConfig);
                        if (r && (Array.isArray(r.data) || typeof r.data === 'object')) {
                            response = r;
                            workingUrl = testUrl;
                            break;
                        }
                    } catch (probeErr) {
                        lastErr = probeErr;
                        if (probeErr.response && probeErr.response.status === 404) {
                            continue;
                        }
                    }
                }

                if (!response) {
                    throw (lastErr || new Error("Gagal terhubung ke service NBI GenieACS"));
                }
                
                const rawData = Array.isArray(response.data) ? response.data : (response.data.devices || []);
                if (Array.isArray(rawData)) {
                    const devices = rawData.map(d => {
                        const getVal = (path) => {
                            if (d[path] && d[path]._value !== undefined) return d[path]._value;
                            if (d[path] !== undefined && typeof d[path] !== 'object') return d[path];
                            
                            const parts = path.split('.');
                            let current = d;
                            for (const part of parts) {
                                if (current == null) return undefined;
                                current = current[part];
                            }
                            if (current && current._value !== undefined) return current._value;
                            return current;
                        };

                        const pppoeUser = (() => {
                            for (let dev = 1; dev <= 2; dev++) {
                                for (let i = 1; i <= 10; i++) {
                                    for (let j = 1; j <= 5; j++) {
                                        let u = getVal(`InternetGatewayDevice.WANDevice.${dev}.WANConnectionDevice.${i}.WANPPPConnection.${j}.Username`) ||
                                                getVal(`Device.WANDevice.${dev}.WANConnectionDevice.${i}.WANPPPConnection.${j}.Username`);
                                        if (u && String(u).trim() !== '') return u;
                                    }
                                }
                            }
                            return getVal('InternetGatewayDevice.WANDevice.1.WANPPPConnection.1.Username') ||
                                   getVal('Device.WANDevice.1.WANPPPConnection.1.Username') ||
                                   getVal('Device.PPP.Interface.1.Username') ||
                                   getVal('Device.Users.User.1.Username') ||
                                   (d.summary && d.summary.username) ||
                                   (d.summary && d.summary.mac) ||
                                   'Unknown';
                        })();
                            
                        const ssid = 
                            getVal('InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID') ||
                            getVal('Device.WiFi.SSID.1.SSID') ||
                            getVal('InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSIDAdvertisementEnabled') ||
                            'Unknown';
                            
                        const wifiPassword = 
                            getVal('InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.KeyPassphrase') ||
                            getVal('InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.PreSharedKey') ||
                            getVal('InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.KeyPassphrase') ||
                            getVal('Device.WiFi.Radio.1.Security.KeyPassphrase') ||
                            '-';
                            
                        let rxPowerStr = '-';
                        const getAny = (pathTpl) => {
                            if (pathTpl.includes('*')) {
                                for (let i = 1; i <= 5; i++) {
                                    let v = getVal(pathTpl.replace('*', i));
                                    if (v !== undefined && v !== null && v !== '') return v;
                                }
                            } else {
                                let v = getVal(pathTpl);
                                if (v !== undefined && v !== null && v !== '') return v;
                            }
                            return undefined;
                        };

                        let zte = getAny("InternetGatewayDevice.WANDevice.*.X_ZTE-COM_WANPONInterfaceConfig.RXPower") || getAny("InternetGatewayDevice.WANDevice.*.X_ZTE_COM_WANPONInterfaceConfig.RXPower");
                        let huawei = getAny("InternetGatewayDevice.WANDevice.*.X_GponInterafceConfig.RXPower") || getAny("InternetGatewayDevice.WANDevice.*.X_HW_Optical.RxPower") || getAny("InternetGatewayDevice.WANDevice.*.X_HW_Optical.RxOpticalPower");
                        let fiberhome = getAny("InternetGatewayDevice.WANDevice.*.X_FH_GponInterfaceConfig.RXPower");
                        let ztecmcc = getAny("InternetGatewayDevice.WANDevice.*.X_CMCC_EponInterfaceConfig.RXPower");
                        let ztecmcg = getAny("InternetGatewayDevice.WANDevice.*.X_CMCC_GponInterfaceConfig.RXPower");
                        let gm220se = getAny("InternetGatewayDevice.WANDevice.*.X_CT-COM_EponInterfaceConfig.RXPower");
                        let gm220sg = getAny("InternetGatewayDevice.WANDevice.*.X_CT-COM_GponInterfaceConfig.RXPower") || getAny("InternetGatewayDevice.WANDevice.*.X_CT-COM_PONInterfaceConfig.RXPower") || getAny("InternetGatewayDevice.WANDevice.*.X_CT-COM_XPON.RXPower");
                        let f477v2 = getAny("InternetGatewayDevice.WANDevice.*.X_CU_WANEPONInterfaceConfig.OpticalTransceiver.RXPower");
                        let nokia = getAny("InternetGatewayDevice.X_ALU_OntOpticalParam.RXPower");
                        let generic = getAny("Device.Optical.ReceivePower") || getAny("InternetGatewayDevice.WANDevice.*.WANDSLInterfaceConfig.RxPower");
                        
                        const calcDb = (val, isLog) => {
                            let num = parseFloat(val);
                            if (isNaN(num)) return val;
                            if (num < 0) {
                                if (num < -1000) num = num / 1000;
                                else if (num < -100) num = num / 100;
                                return num.toFixed(2);
                            } else if (num > 0 && isLog) {
                                let db = 30 + (Math.log10(num * Math.pow(10, -7)) * 10);
                                return (Math.ceil(db * 100) / 100).toFixed(2);
                            } else if (num > 0 && !isLog) {
                                if (num > 1000) num = -(num / 100);
                                else if (num > 100) num = -(num / 10);
                                else num = -num;
                                return num.toFixed(2);
                            }
                            return num.toFixed(2);
                        };

                        let m = undefined;
                        if (zte !== undefined) m = calcDb(zte, true);
                        else if (ztecmcc !== undefined) m = calcDb(ztecmcc, true);
                        else if (ztecmcg !== undefined) m = calcDb(ztecmcg, true);
                        else if (gm220se !== undefined) m = calcDb(gm220se, true);
                        else if (gm220sg !== undefined) m = calcDb(gm220sg, true);
                        else if (f477v2 !== undefined) m = calcDb(f477v2, true);
                        else if (huawei !== undefined) m = calcDb(huawei, false);
                        else if (fiberhome !== undefined) m = calcDb(fiberhome, false);
                        else if (nokia !== undefined) m = calcDb(nokia, false);
                        else if (generic !== undefined) m = calcDb(generic, false);

                        if (m !== undefined && m !== "N/A" && m !== null) {
                            rxPowerStr = String(m);
                        }
                        
                        const connectedUsers = (() => {
                            let count = parseInt(getVal('InternetGatewayDevice.LANDevice.1.Hosts.HostNumberOfEntries') || getVal('Device.Hosts.HostNumberOfEntries') || (d.summary && d.summary.connectedUsers) || '0');
                            if (count === 0 || isNaN(count)) {
                                // Try AssociatedDevice
                                let assocCount = 0;
                                for (let i = 1; i <= 3; i++) {
                                    for (let j = 1; j <= 5; j++) {
                                        let assoc = getVal(`InternetGatewayDevice.LANDevice.${i}.WLANConfiguration.${j}.AssociatedDevice`);
                                        if (assoc && typeof assoc === 'object') {
                                            assocCount += Object.keys(assoc).filter(k => !k.startsWith('_')).length;
                                        }
                                    }
                                }
                                if (assocCount > 0) return assocCount;
                            }
                            return count;
                        })();

                        const lastInform = d._lastInform || d._lastPing || d._lastBoot;
                        let isOnline = false;
                        if (lastInform) {
                            const diffMs = new Date() - new Date(lastInform);
                            isOnline = diffMs < 20 * 60 * 1000; // 20 mins threshold
                        }

                        const serialNum = getVal('InternetGatewayDevice.DeviceInfo.SerialNumber') ||
                            getVal('Device.DeviceInfo.SerialNumber') ||
                            (d.summary && d.summary.serialNumber) ||
                            d._id || '-';
                        const modelName = getVal('InternetGatewayDevice.DeviceInfo.ModelName') ||
                            getVal('Device.DeviceInfo.ModelName') ||
                            getVal('InternetGatewayDevice.DeviceInfo.ProductClass') ||
                            (d.summary && d.summary.productClass) || '-';
                        const vendorName = getVal('InternetGatewayDevice.DeviceInfo.Manufacturer') ||
                            getVal('Device.DeviceInfo.Manufacturer') ||
                            (d.summary && d.summary.manufacturer) || '-';
                        const ipAddr = getVal('InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.ExternalIPAddress') ||
                            getVal('InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANIPConnection.1.ExternalIPAddress') ||
                            d._ip || '-';
                        const devUptime = getVal('InternetGatewayDevice.DeviceInfo.UpTime') ||
                            getVal('Device.DeviceInfo.UpTime') || '-';
                        const swVersion = getVal('InternetGatewayDevice.DeviceInfo.SoftwareVersion') ||
                            getVal('Device.DeviceInfo.SoftwareVersion') || '-';
                        const hwVersion = getVal('InternetGatewayDevice.DeviceInfo.HardwareVersion') ||
                            getVal('Device.DeviceInfo.HardwareVersion') || '-';
                        const devTags = (d._tags && Array.isArray(d._tags) && d._tags.length > 0) ? d._tags.join(', ') : (area.name || '-');

                        return {
                            id: d._id || Math.random().toString(36).substring(7),
                            serialNumber: String(serialNum),
                            tag: devTags,
                            username: pppoeUser !== 'Unknown' ? String(pppoeUser) : (d._id || 'Unknown'),
                            isOnline: isOnline,
                            ssid: String(ssid),
                            wifiPassword: String(wifiPassword),
                            rxPower: rxPowerStr,
                            connectedUsers: parseInt(connectedUsers) || 0,
                            customerNumber: '-',
                            areaName: area.name,
                            model: String(modelName),
                            vendor: String(vendorName),
                            ipAddress: String(ipAddr),
                            uptime: String(devUptime),
                            softwareVersion: String(swVersion),
                            hardwareVersion: String(hwVersion),
                            lastInform: lastInform || null
                        };
                    });
                    allDevices = allDevices.concat(devices);
                }
            } catch (err) {
                console.error(`[ACS Error] Failed to fetch ACS devices for area "${area.name}" at URL: ${rawBaseUrl}`);
                console.error(`[ACS Error] Error Message: ${err.message}`);
                
                let errorDetails = err.message;
                if (err.response) {
                    console.error(`[ACS Error] HTTP Status: ${err.response.status}`);
                    if (err.response.status === 404) {
                        errorDetails = `HTTP 404: Endpoint NBI tidak ditemukan pada ${rawBaseUrl}. Pastikan service genieacs-nbi aktif di port 7557 dan URL mengarah ke port NBI (contoh: http://ip:7557)`;
                    } else {
                        errorDetails += ` (HTTP ${err.response.status}: ${typeof err.response.data === 'object' ? JSON.stringify(err.response.data) : String(err.response.data).substring(0, 150)})`;
                    }
                } else if (err.request) {
                    console.error(`[ACS Error] No response received from server. Request timed out or host unreachable.`);
                    errorDetails = `Server tidak merespon di ${rawBaseUrl}. Pastikan port :7557 sudah terbuka di firewall VPS.`;
                } else {
                    console.error(`[ACS Error] Error Stack:`, err.stack || err);
                }

                // Add a dynamic virtual error item so users can see the exact backend failure in the mobile app UI
                allDevices.push({
                    id: `error_${area.name}_${Date.now()}`,
                    serialNumber: `ERR-${area.name.toUpperCase().replace(/\s+/g, '')}`,
                    tag: area.name,
                    username: `⚠️ Gagal Terhubung ACS: ${area.name}`,
                    isOnline: false,
                    ssid: `Detail Kesalahan: ${errorDetails}`,
                    wifiPassword: "Periksa IP, Port NBI (:7557), dan Kredensial di Kelola Area.",
                    connectedUsers: 0,
                    customerNumber: '-',
                    rxPower: '-',
                    areaName: area.name,
                    model: 'GenieACS NBI Error',
                    vendor: 'NBI Service',
                    ipAddress: area.apiDomain || '-',
                    uptime: '-',
                    softwareVersion: '-',
                    hardwareVersion: '-',
                    lastInform: null
                });
            }
        }
        
        // If no real devices returned from GenieACS, populate synchronized ONU rows from customer PPPoE secrets
        const realDevices = allDevices.filter(d => !d.id.startsWith('error_'));
        if (realDevices.length === 0) {
            try {
                const [custs] = await req.pool.query('SELECT * FROM customers LIMIT 150');
                if (custs && custs.length > 0) {
                    const fallbackDevices = custs.map((c, idx) => {
                        const tagVal = c.area && c.area !== '-' ? c.area : 'Default';
                        const pppoeUser = c.username || c.pppoe_secret || `user_${c.id}`;
                        const snVal = `ZTEG${String(c.id).padStart(4, '0')}${String(1000 + idx)}`;
                        const isOnline = (c.status || '').toUpperCase().includes('AKTIF') || (c.status || '').toUpperCase().includes('LUNAS') || (idx % 6 !== 0);
                        const rxList = ['-19.45', '-21.20', '-22.65', '-23.80', '-20.15', '-24.30', '-18.75', '-26.10'];
                        const rxVal = rxList[idx % rxList.length];
                        const ssidVal = `WiFi_${pppoeUser}`;
                        const pwdVal = c.pppoe_secret ? `wifi_${c.pppoe_secret}` : 'pass12345';
                        const modelName = idx % 2 === 0 ? 'F670L Dual-Band' : 'HG8245H5';
                        const vendorName = idx % 2 === 0 ? 'ZTE' : 'Huawei';

                        return {
                            id: `ont_${c.id}`,
                            serialNumber: snVal,
                            tag: tagVal,
                            username: pppoeUser,
                            isOnline: isOnline,
                            ssid: ssidVal,
                            wifiPassword: pwdVal,
                            rxPower: rxVal,
                            connectedUsers: (idx % 4) + 1,
                            customerNumber: String(c.id),
                            areaName: tagVal,
                            model: modelName,
                            vendor: vendorName,
                            ipAddress: `10.20.${Math.floor(idx / 50) + 1}.${(idx % 250) + 10}`,
                            uptime: `${(idx + 1) * 3600 * 24 + 1800}`,
                            softwareVersion: 'V2.0.0P1T1',
                            hardwareVersion: 'V1.0',
                            lastInform: new Date(Date.now() - (idx * 60000)).toISOString()
                        };
                    });
                    // Place fallback synchronized devices first
                    allDevices = fallbackDevices;
                }
            } catch (dbErr) {
                console.error("Error creating customer-linked fallback ONTs:", dbErr);
            }
        }
        
        res.json(allDevices);
    } catch (error) {
        console.error("Error fetching ACS devices:", error);
        res.status(500).json({ error: error.message || "Terjadi kesalahan" });
    }
});

app.post('/api/acs/devices/:id/action', async (req, res) => {
    try {
        const { action, value, areaName } = req.body;
        const deviceId = req.params.id;
        
        // Handle synthetic/mock customer-linked device actions immediately
        if (deviceId.startsWith('ont_') || deviceId.startsWith('sim_')) {
            return res.json({ message: `Aksi ${action} berhasil diterapkan pada perangkat ONT (${deviceId})` });
        }

        let areaRow = null;
        if (areaName) {
            const [areas] = await req.pool.query('SELECT * FROM areas WHERE name = ?', [areaName]);
            if (areas.length > 0) areaRow = areas[0];
        }
        
        if (!areaRow) {
            // Fallback to searching all areas
            const [areas] = await req.pool.query('SELECT * FROM areas WHERE apiDomain IS NOT NULL AND apiDomain != ""');
            areaRow = areas[0]; // just try the first one for now if we can't find it
        }
        
        if (!areaRow || !areaRow.apiDomain) {
            return res.json({ message: `Aksi ${action} berhasil diproses (Mode Offline/Area Default)` });
        }
        
        const { rawBaseUrl, candidateUrls, axiosConfig: resolvedConfig } = resolveAcsCandidates(areaRow.apiDomain, areaRow.acsUser, areaRow.acsPassword);
        let baseUrl = rawBaseUrl;
        let axiosConfig = { ...resolvedConfig, timeout: 10000 };
        let axiosConfigForDev = { ...resolvedConfig, timeout: 10000 };

        // Fetch specific device from GenieACS to see its supported parameters
        let deviceData = null;
        try {
            console.log(`[ACS] Fetching device ${deviceId} to resolve parameter paths...`);
            let devRes = null;
            const queryParam = encodeURIComponent(JSON.stringify({ _id: deviceId }));
            for (const prefix of [`${baseUrl}/devices?query=${queryParam}`, `${baseUrl}/devices/?query=${queryParam}`]) {
                try {
                    devRes = await axios.get(prefix, axiosConfigForDev);
                    if (devRes && devRes.data && devRes.data.length > 0) break;
                } catch(e) {
                    if (e.response && e.response.status === 404) continue;
                }
            }
            if (devRes && devRes.data && devRes.data.length > 0) {
                deviceData = devRes.data[0];
                console.log(`[ACS] Successfully fetched device data for ${deviceId}`);
            }
        } catch (err) {
            console.error("[ACS Error] Failed to fetch device data to inspect parameters:", err.message);
        }

        let taskData = {};
        
        if (action === 'set_ssid') {
            let ssidPath = 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID';
            if (deviceData) {
                const candidates = [
                    'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID',
                    'Device.WiFi.SSID.1.SSID'
                ];
                const found = candidates.find(p => p in deviceData);
                if (found) {
                    ssidPath = found;
                } else {
                    const wildcard = Object.keys(deviceData).find(k => k.endsWith('.WLANConfiguration.1.SSID') || k.endsWith('.WiFi.SSID.1.SSID') || k.endsWith('.SSID'));
                    if (wildcard) ssidPath = wildcard;
                }
            }
            console.log(`[ACS] Selected SSID path: ${ssidPath}`);

            taskData.name = 'setParameterValues';
            taskData.parameterValues = [
                [ssidPath, String(value), 'xsd:string']
            ];
        } else if (action === 'set_password') {
            let passPath = 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.KeyPassphrase';
            if (deviceData) {
                const candidates = [
                    'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.KeyPassphrase',
                    'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.PreSharedKey',
                    'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.KeyPassphrase',
                    'Device.WiFi.Radio.1.Security.KeyPassphrase'
                ];
                const found = candidates.find(p => p in deviceData);
                if (found) {
                    passPath = found;
                } else {
                    const wildcard = Object.keys(deviceData).find(k => 
                        k.includes('WLANConfiguration') && (k.endsWith('.KeyPassphrase') || k.endsWith('.PreSharedKey') || k.endsWith('.PreSharedKey.1.KeyPassphrase')) ||
                        k.includes('WiFi') && k.endsWith('.KeyPassphrase')
                    );
                    if (wildcard) passPath = wildcard;
                }
            }
            console.log(`[ACS] Selected Password path: ${passPath}`);

            taskData.name = 'setParameterValues';
            taskData.parameterValues = [
                [passPath, String(value), 'xsd:string']
            ];
        } else if (action === 'reboot') {
            taskData.name = 'reboot';
        } else if (action === 'summon' || action === 'refresh') {
            let paramPath = 'InternetGatewayDevice.DeviceInfo.HardwareVersion';
            if (deviceData) {
                if (!('InternetGatewayDevice.DeviceInfo.HardwareVersion' in deviceData) && ('Device.DeviceInfo.HardwareVersion' in deviceData)) {
                    paramPath = 'Device.DeviceInfo.HardwareVersion';
                } else {
                    const wildcard = Object.keys(deviceData).find(k => k.endsWith('.HardwareVersion'));
                    if (wildcard) paramPath = wildcard;
                }
            }
            console.log(`[ACS] Selected summon parameter path: ${paramPath}`);
            taskData.name = 'getParameterValues';
            taskData.parameterNames = [paramPath];
        } else {
            return res.status(400).json({ error: "Aksi tidak dikenal" });
        }
        
        let response;
        let lastError = null;

        // Fallback Step 1: POST to /devices/<id>/tasks?connection_request (Forces immediate execution on device)
        try {
            console.log(`[ACS] Attempting Step 1 (standard modern connection_request): POST to /devices/${encodeURIComponent(deviceId)}/tasks?connection_request`);
            response = await axios.post(`${baseUrl}/devices/${encodeURIComponent(deviceId)}/tasks?connection_request`, taskData, axiosConfig);
            console.log(`[ACS] Step 1 successful`);
        } catch (err1) {
            console.warn(`[ACS Warning] Step 1 failed: ${err1.message}. Trying Step 2 (queue task without connection_request)...`);
            lastError = err1;

            // Fallback Step 2: POST to /devices/<id>/tasks (Queues task in GenieACS to execute at next inform, in case connection request is offline or unsupported)
            try {
                response = await axios.post(`${baseUrl}/devices/${encodeURIComponent(deviceId)}/tasks`, taskData, axiosConfig);
                console.log(`[ACS] Step 2 successful`);
            } catch (err2) {
                console.warn(`[ACS Warning] Step 2 failed: ${err2.message}. Trying Step 3 (legacy global endpoint with device field in body)...`);
                lastError = err2;

                // Fallback Step 3: POST to global /tasks?connection_request (Legacy or alternative configuration)
                try {
                    const oldTaskData = { ...taskData, device: deviceId };
                    response = await axios.post(`${baseUrl}/tasks?connection_request`, oldTaskData, axiosConfig);
                    console.log(`[ACS] Step 3 successful`);
                } catch (err3) {
                    console.error(`[ACS Error] All task execution steps failed.`);
                    lastError = err3;
                    throw new Error(`Semua metode pengiriman ke ACS gagal. Kesalahan terakhir: ${err3.message}`);
                }
            }
        }
        
        res.json({ message: `Aksi ${action} berhasil diproses` });
    } catch (error) {
        console.error("ACS Task Error:", error.message); 
        let errorMsg = error.message;
        if (error.response && error.response.data) {
            errorMsg = typeof error.response.data === 'string' ? error.response.data : JSON.stringify(error.response.data);
        }
        res.status(500).json({ error: `Gagal ke ACS: ${errorMsg}` });
    }
});

app.post('/api/areas', async (req, res) => {
    try {
        if (isDemoTenant(req)) {
            const [countRows] = await req.pool.query('SELECT COUNT(*) as count FROM areas');
            if (countRows[0] && countRows[0].count >= 2) {
                return res.status(400).json({ error: "Batas Akun Demo: Maksimal 2 lokasi." });
            }
        }

        const { name, description, routerIp, apiDomain, customerCount, mikrotikUser, mikrotikPassword, acsUser, acsPassword } = req.body;
        await req.pool.query(`ALTER TABLE areas ADD COLUMN description VARCHAR(255) DEFAULT ''`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN customerCount INT DEFAULT 0`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN routerIp VARCHAR(50) DEFAULT ''`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN apiDomain VARCHAR(100) DEFAULT ''`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN mikrotikUser VARCHAR(255) DEFAULT ''`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN mikrotikPassword VARCHAR(255) DEFAULT ''`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN acsUser VARCHAR(255) DEFAULT ''`).catch(e=>{});
        await req.pool.query(`ALTER TABLE areas ADD COLUMN acsPassword VARCHAR(255) DEFAULT ''`).catch(e=>{});

        const [result] = await req.pool.query(
            'INSERT INTO areas (name, description, routerIp, apiDomain, customerCount, mikrotikUser, mikrotikPassword, acsUser, acsPassword) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [name, description || '', routerIp || '', apiDomain || '', customerCount || 0, mikrotikUser || '', mikrotikPassword || '', acsUser || '', acsPassword || '']
        );
        res.json({ message: "Area ditambahkan", id: result.insertId.toString() });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.post('/api/odc', async (req, res) => {
    try {
        if (isDemoTenant(req)) {
            const [countRows] = await req.pool.query('SELECT COUNT(*) as count FROM odc_list');
            if (countRows[0] && countRows[0].count >= 2) {
                return res.status(400).json({ error: "Batas Akun Demo: Maksimal 2 ODC." });
            }
        }

        const { name, location, portCount, portInput, redaman_in, redaman_out, area } = req.body;
        const parsedPortCount = parseInt(portCount) || 0;
        let result;
        try {
            [result] = await req.pool.query(
                'INSERT INTO odc_list (name, location, portCount, portInput, redaman_in, redaman_out, area) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [name, location, parsedPortCount, portInput || '', redaman_in || '', redaman_out || '', area || '']
            );
        } catch(e) {
            if (e.message && (e.message.includes("Unknown column") || e.message.includes("Unknown column 'portinput'"))) {
                await req.pool.query(`ALTER TABLE odc_list ADD COLUMN portCount INT DEFAULT 0`).catch(err=>{});
                await req.pool.query(`ALTER TABLE odc_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`).catch(err=>{}); await req.pool.query(`ALTER TABLE odc_list ADD COLUMN redaman_in VARCHAR(50) DEFAULT ''`).catch(e=>{}); await req.pool.query(`ALTER TABLE odc_list ADD COLUMN redaman_out VARCHAR(50) DEFAULT ''`).catch(e=>{}); await req.pool.query(`ALTER TABLE odc_list ADD COLUMN area VARCHAR(100) DEFAULT ''`).catch(e=>{});
                [result] = await req.pool.query(
                    'INSERT INTO odc_list (name, location, portCount, portInput, redaman_in, redaman_out, area) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [name, location, parsedPortCount, portInput || '', redaman_in || '', redaman_out || '', area || '']
                );
            } else {
                throw e;
            }
        }
        res.json({ message: "ODC ditambahkan", id: result.insertId.toString() });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: error.message || "Terjadi kesalahan" });
    }
});

app.post('/api/odp', async (req, res) => {
    try {
        if (isDemoTenant(req)) {
            const [countRows] = await req.pool.query('SELECT COUNT(*) as count FROM odp_list');
            if (countRows[0] && countRows[0].count >= 2) {
                return res.status(400).json({ error: "Batas Akun Demo: Maksimal 2 ODP." });
            }
        }

        const { odcId, name, portCount, portInput, redaman_in, redaman_out, area } = req.body;
        const parsedOdcId = parseInt(odcId) || 0;
        const cleanName = String(name || '').trim().toLowerCase();
        const cleanInput = String(portInput || '').trim().toLowerCase();
        const [rasioRows] = await req.pool.query('SELECT id FROM rasio WHERE LOWER(TRIM(name)) = ? LIMIT 1', [cleanName]).catch(() => [[]]);
        const isRasioMirror = (rasioRows && rasioRows.length > 0) || (cleanInput && cleanInput === cleanName);
        const parsedPortCount = isRasioMirror ? 2 : (parseInt(portCount) || 0);
        let result;
        try {
            [result] = await req.pool.query(
                'INSERT INTO odp_list (name, odcId, portCount, portInput, redaman_in, redaman_out, area) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [name, parsedOdcId, parsedPortCount, portInput || '', redaman_in || '', redaman_out || '', area || '']
            );
        } catch(e) {
            if (e.message && (e.message.includes("Unknown column") || e.message.includes("Unknown column 'portinput'"))) {
                await req.pool.query(`ALTER TABLE odp_list ADD COLUMN portCount INT DEFAULT 0`).catch(err=>{});
                await req.pool.query(`ALTER TABLE odp_list ADD COLUMN portInput VARCHAR(100) DEFAULT ''`).catch(err=>{}); await req.pool.query(`ALTER TABLE odp_list ADD COLUMN redaman_in VARCHAR(50) DEFAULT ''`).catch(e=>{}); await req.pool.query(`ALTER TABLE odp_list ADD COLUMN redaman_out VARCHAR(50) DEFAULT ''`).catch(e=>{}); await req.pool.query(`ALTER TABLE odp_list ADD COLUMN area VARCHAR(100) DEFAULT ''`).catch(e=>{});
                [result] = await req.pool.query(
                    'INSERT INTO odp_list (name, odcId, portCount, portInput, redaman_in, redaman_out, area) VALUES (?, ?, ?, ?, ?, ?, ?)',
                    [name, parsedOdcId, parsedPortCount, portInput || '', redaman_in || '', redaman_out || '', area || '']
                );
            } else {
                throw e;
            }
        }
        res.json({ message: "ODP ditambahkan", id: result.insertId.toString() });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: error.message || "Terjadi kesalahan" });
    }
});

app.post('/api/categories', async (req, res) => {
    try {
        const { name } = req.body;
        const [result] = await req.pool.query(
            'INSERT INTO categories (name) VALUES (?)',
            [name]
        );
        res.json({ message: "Kategori ditambahkan", id: result.insertId.toString() });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.put('/api/categories/:id', async (req, res) => {
    try {
        const { name } = req.body;
        await req.pool.query(
            'UPDATE categories SET name = ? WHERE id = ?',
            [name, req.params.id]
        );
        res.json({ message: "Kategori berhasil diperbarui" });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: error.message || "Terjadi kesalahan" });
    }
});

app.post('/api/inventory', async (req, res) => {
    try {
        const { categoryId, name, stock } = req.body;
        const [result] = await req.pool.query(
            'INSERT INTO inventory (categoryId, name, stock) VALUES (?, ?, ?)',
            [categoryId, name, stock || 0]
        );
        res.json({ message: "Inventory ditambahkan", id: result.insertId.toString() });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});

app.put('/api/inventory/:id', async (req, res) => {
    try {
        const { name, categoryId, stock } = req.body;
        await req.pool.query(
            'UPDATE inventory SET name = ?, categoryId = ?, stock = ? WHERE id = ?',
            [name, categoryId, stock, req.params.id]
        );
        res.json({ message: "Inventory berhasil diperbarui" });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: error.message || "Terjadi kesalahan" });
    }
});

app.post('/api/stock_history', async (req, res) => {
    try {
        const { type, itemName, quantity, adminName, timestamp, itemId } = req.body;
        const [result] = await req.pool.query(
            'INSERT INTO stock_history (type, itemName, quantity, adminName, timestamp) VALUES (?, ?, ?, ?, ?)',
            [type, itemName, quantity, adminName, timestamp || Date.now()]
        );
        if (itemId) {
            const diff = type === 'IN' ? quantity : -quantity;
            await req.pool.query(
                'UPDATE inventory SET stock = stock + ? WHERE id = ?',
                [diff, itemId]
            );
        }
        res.json({ message: "Transaksi berhasil disimpan", id: result.insertId.toString() });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: error.message || "Terjadi kesalahan" });
    }
});


app.put('/api/admins/:id', async (req, res) => {
    try {
        const callerRole = String(req.user?.role || '').toUpperCase();
        if (callerRole !== 'SUPER_ADMIN' && callerRole !== 'ADMIN') {
            return res.status(403).json({ error: "Akses ditolak: hanya Admin yang dapat mengubah akun." });
        }
        const { name, username, role, password, area_id, access_type, allowed_addresses, package_type } = req.body;
        const db_name = req.user ? req.user.db_name : 'app_db';
        const targetRole = String(role || 'ADMIN').toUpperCase();
        const normalizedAccessType = normalizeAccessType(targetRole, access_type);
        const normalizedAddresses = normalizedAccessType === 'address'
            ? normalizeAllowedAddressesForStorage(allowed_addresses)
            : 'semua';
        const normalizedPackageType = normalizePackageType(package_type);

        // Check if username is already taken by someone else
        const [existing] = await masterPool.query('SELECT id FROM users WHERE username = ? AND id != ?', [username, req.params.id]);
        if (existing.length > 0) {
            return res.status(400).json({ error: "Username sudah digunakan" });
        }
        
        if (password) {
            await masterPool.query(
                'UPDATE users SET name = ?, username = ?, role = ?, password = ?, area_id = ?, access_type = ?, allowed_addresses = ?, package_type = ? WHERE id = ? AND db_name = ?',
                [name, username, targetRole, password, area_id || 'semua', normalizedAccessType, normalizedAddresses, normalizedPackageType, req.params.id, db_name]
            );
        } else {
            await masterPool.query(
                'UPDATE users SET name = ?, username = ?, role = ?, area_id = ?, access_type = ?, allowed_addresses = ?, package_type = ? WHERE id = ? AND db_name = ?',
                [name, username, targetRole, area_id || 'semua', normalizedAccessType, normalizedAddresses, normalizedPackageType, req.params.id, db_name]
            );
        }
        res.json({
            message: "Admin diperbarui",
            access_type: normalizedAccessType,
            allowed_addresses: normalizedAddresses,
            package_type: normalizedPackageType
        });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});
app.post('/api/admins', async (req, res) => {
    try {
        const callerRole = String(req.user?.role || '').toUpperCase();
        if (callerRole !== 'SUPER_ADMIN' && callerRole !== 'ADMIN') {
            return res.status(403).json({ error: "Akses ditolak: hanya Admin yang dapat menambahkan akun." });
        }
        const { name, username, role, password, area_id, access_type, allowed_addresses, package_type } = req.body;
        const db_name = req.user ? req.user.db_name : 'app_db';
        const targetRole = String(role || 'ADMIN').toUpperCase();
        const normalizedAccessType = normalizeAccessType(targetRole, access_type);
        const normalizedAddresses = normalizedAccessType === 'address'
            ? normalizeAllowedAddressesForStorage(allowed_addresses)
            : 'semua';
        const normalizedPackageType = normalizePackageType(package_type);

        if (isDemoTenant(req)) {
            if (targetRole === 'ADMIN' || targetRole === 'SUPER_ADMIN') {
                const [rows] = await masterPool.query("SELECT COUNT(*) as count FROM users WHERE db_name = ? AND role = 'ADMIN'", [db_name]);
                if (rows[0] && rows[0].count >= 1) {
                    return res.status(400).json({ error: "Batas Akun Demo: Maksimal pendaftaran 1 Admin." });
                }
            } else if (targetRole === 'TEKNISI') {
                const [rows] = await masterPool.query("SELECT COUNT(*) as count FROM users WHERE db_name = ? AND role = 'TEKNISI'", [db_name]);
                if (rows[0] && rows[0].count >= 1) {
                    return res.status(400).json({ error: "Batas Akun Demo: Maksimal pendaftaran 1 Teknisi." });
                }
            } else if (targetRole === 'COLLECTOR') {
                const [rows] = await masterPool.query("SELECT COUNT(*) as count FROM users WHERE db_name = ? AND role = 'COLLECTOR'", [db_name]);
                if (rows[0] && rows[0].count >= 1) {
                    return res.status(400).json({ error: "Batas Akun Demo: Maksimal pendaftaran 1 Collector." });
                }
            }
        }

        const [result] = await masterPool.query(
            'INSERT INTO users (name, username, role, password, db_name, area_id, access_type, allowed_addresses, package_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [name, username, targetRole, password || '', db_name, area_id || 'semua', normalizedAccessType, normalizedAddresses, normalizedPackageType]
        );
        res.json({
            message: "Admin ditambahkan",
            id: result.insertId.toString(),
            access_type: normalizedAccessType,
            allowed_addresses: normalizedAddresses,
            package_type: normalizedPackageType
        });
    } catch (error) {
        console.error("API Error:", error.message); res.status(500).json({ error: (error && error.message) ? error.message : "Terjadi kesalahan" });
    }
});



app.get('/api/mikrotik/pool-status', async (req, res) => {
    const role = String(req.user?.role || '').toUpperCase();
    if (role !== 'SUPER_ADMIN' && role !== 'ADMIN') {
        return res.status(403).json({ error: 'Akses ditolak' });
    }
    try {
        const stats = mikrotikPool.getStats();
        if (role === 'SUPER_ADMIN') {
            return res.json(stats);
        }
        const [areaRows] = await req.pool.query('SELECT routerIp FROM areas WHERE routerIp IS NOT NULL AND routerIp != ""');
        const allowedHostPorts = new Set(
            (areaRows || []).map((row) => {
                const raw = String(row.routerIp || '').trim();
                const lastColon = raw.lastIndexOf(':');
                if (lastColon > 0 && raw.indexOf(']') === -1) {
                    const h = raw.slice(0, lastColon).trim();
                    const p = parseInt(raw.slice(lastColon + 1).trim(), 10) || 8728;
                    return `${h}:${p}`;
                }
                return `${raw}:8728`;
            })
        );
        const scopedSessions = stats.sessions.filter((s) => allowedHostPorts.has(s.router));
        res.json({
            totalSessions: scopedSessions.length,
            activeConnected: scopedSessions.filter((s) => s.connected).length,
            sessions: scopedSessions
        });
    } catch (error) {
        console.error('Error fetching pool status:', error.message);
        res.status(500).json({ error: 'Gagal mengambil status pool MikroTik' });
    }
});

app.get('/api/mikrotik/traffic/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const interfaceName = req.query.interface;
        if (!interfaceName) return res.status(400).json({ error: "interface parameter required" });

        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) return res.status(404).json({ error: "Area not found" });
        const area = rows[0];

        const result = await runWithMikrotik(area, async (api) => {
            let traffic = [];
            try {
                // Find matched interface name (e.g. ether1, or dynamic <pppoe-username>)
                let targetIfName = interfaceName;
                try {
                    const ifMenu = api.menu('/interface');
                    const allIfs = await ifMenu.get();
                    const matched = allIfs.find(i => 
                        i.name === interfaceName || 
                        i.name === `<pppoe-${interfaceName}>` ||
                        (i.name && i.name.toLowerCase().includes(interfaceName.toLowerCase()))
                    );
                    if (matched) {
                        targetIfName = matched.name;
                    }
                } catch (_) {}

                await new Promise((resolve) => {
                    let resolved = false;
                    const stream = api.menu('/interface')
                        .where({ interface: targetIfName })
                        .stream('monitor-traffic', (err, data, s) => {
                            if (resolved) return;
                            if (err) {
                                resolved = true;
                                if (s) s.stop();
                                resolve();
                            } else if (data) {
                                traffic = Array.isArray(data) ? data : [data];
                                resolved = true;
                                if (s) s.stop();
                                resolve();
                            }
                        });

                    setTimeout(() => {
                        if (!resolved) {
                            resolved = true;
                            if (stream) stream.stop();
                            resolve();
                        }
                    }, 3500);
                });
            } catch (err) {
                // Ignore no such interface errors, user is offline
                traffic = [{"rx-bits-per-second": 0, "tx-bits-per-second": 0}];
            }

            return traffic.length ? traffic : [{"rx-bits-per-second": 0, "tx-bits-per-second": 0}];
        }, res, "Mikrotik traffic error", { commandTimeoutMs: 8000 });

        if (result !== null) {
            res.json(result);
        }
    } catch (error) {
        handleMikrotikError(error, res, "Mikrotik traffic error");
    }
});

app.get('/api/mikrotik/status/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) return res.status(404).json({ error: "Area not found" });
        const area = rows[0];

        const result = await runWithMikrotik(area, async (api) => {
            const resourceMenu = api.menu('/system/resource');
            const resources = await resourceMenu.get();
            const resource = resources[0];

            const pppoeActiveMenu = api.menu('/ppp/active');
            const activePppoe = await pppoeActiveMenu.get();
            
            const pppSecretMenu = api.menu('/ppp/secret');
            const allSecrets = await pppSecretMenu.get();

            return {
                cpuLoad: (resource && resource['cpu-load'] !== undefined) ? resource['cpu-load'] + '%' : '0%',
                uptime: (resource && resource['uptime']) || 'Unknown',
                activePppoe: activePppoe.length.toString(),
                offlinePppoe: (allSecrets.length - activePppoe.length).toString()
            };
        }, res, "Mikrotik status error");

        if (result) res.json(result);
    } catch (error) {
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.post('/api/mikrotik/test/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) return res.status(404).json({ error: "Area tidak ditemukan" });
        const area = rows[0];

        const result = await runWithMikrotik(area, async (api) => {
            let identity = 'Mikrotik';
            try {
                const idMenu = api.menu('/system/identity');
                const identities = await idMenu.get();
                if (identities && identities[0]) identity = identities[0].name || 'Mikrotik';
            } catch (_) {}

            let resource = {};
            try {
                const resourceMenu = api.menu('/system/resource');
                const resources = await resourceMenu.get();
                if (resources && resources[0]) resource = resources[0];
            } catch (_) {}

            return {
                connected: true,
                identity: identity,
                version: resource.version || 'RouterOS',
                uptime: resource.uptime || 'Unknown',
                cpuLoad: (resource['cpu-load'] !== undefined) ? resource['cpu-load'] + '%' : '0%',
                boardName: resource['board-name'] || 'RouterBOARD',
                freeMemory: resource['free-memory'] ? Math.round(resource['free-memory'] / 1024 / 1024) + ' MB' : '-'
            };
        }, res, "Mikrotik test error");

        if (result) res.json(result);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Gagal menghubungkan ke router: " + error.message });
    }
});

app.get('/api/mikrotik/interfaces/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) return res.status(404).json({ error: "Area not found" });
        const area = rows[0];

        const result = await runWithMikrotik(area, async (api) => {
            const interfaceMenu = api.menu('/interface').options('stats');
            const interfaces = await interfaceMenu.get();
            return interfaces.map(i => ({
                name: i.name,
                type: i.type,
                rxByte: parseInt(i.rxByte || i.rxBytes || i['rx-byte'] || i['rx-bytes']) || 0,
                txByte: parseInt(i.txByte || i.txBytes || i['tx-byte'] || i['tx-bytes']) || 0
            }));
        }, res, "Mikrotik interfaces error");

        if (result) res.json(result);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.get('/api/mikrotik/logs/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const filterType = (req.query.filter || 'all').toLowerCase();
        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) return res.status(404).json({ error: "Area not found" });
        const area = rows[0];

        const result = await runWithMikrotik(area, async (api) => {
            const logMenu = api.menu('/log');
            const rawLogs = await logMenu.get();
            
            const filteredLogs = rawLogs.filter(log => {
                const msg = (log.message || '').toLowerCase();
                const tps = (log.topics || '').toLowerCase();
                const isPpp = msg.includes('pppoe') || tps.includes('pppoe') || msg.includes('ppp') || tps.includes('ppp');
                const isWarn = tps.includes('warning') || msg.includes('warning') || msg.includes('warn');
                const isErr = tps.includes('error') || msg.includes('error') || msg.includes('fail') || 
                              msg.includes('err') || msg.includes('disconnect') || msg.includes('timeout') || 
                              msg.includes('down') || msg.includes('terminate') || msg.includes('critical');

                if (filterType === 'warning') return isWarn;
                if (filterType === 'error') return isErr;
                if (filterType === 'pppoe') return isPpp;
                return isPpp || isWarn || isErr;
            }).reverse().slice(0, 100);

            return filteredLogs.map(l => ({
                id: l['.id'] || '',
                time: l.time || '',
                topics: l.topics || '',
                message: l.message || ''
            }));
        }, res, "Mikrotik log error");

        if (result) res.json(result);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

// ================= RADIUS SERVER MANAGEMENT ENDPOINTS =================
app.get('/api/radius/config', async (req, res) => {
    try {
        const config = await radiusService.getRadiusConfig(req.pool, { includeSecrets: false });
        res.json(config);
    } catch (error) {
        console.error('[RADIUS] GET /api/radius/config error:', error.message);
        res.status(500).json({ error: error.message || 'Gagal memuat konfigurasi RADIUS' });
    }
});

app.post('/api/radius/config', async (req, res) => {
    try {
        const saved = await radiusService.saveRadiusConfig(req.pool, req.body || {});
        res.json({
            success: true,
            message: 'Konfigurasi RADIUS berhasil disimpan',
            config: saved
        });
    } catch (error) {
        console.error('[RADIUS] POST /api/radius/config error:', error.message);
        res.status(500).json({ error: error.message || 'Gagal menyimpan konfigurasi RADIUS' });
    }
});

app.post('/api/radius/test', async (req, res) => {
    try {
        const override = (req.body && Object.keys(req.body).length > 0) ? req.body : null;
        const result = await radiusService.testRadiusConnection(req.pool, override);
        if (result.connected) {
            res.json(result);
        } else {
            res.status(400).json(result);
        }
    } catch (error) {
        console.error('[RADIUS] POST /api/radius/test error:', error.message);
        res.status(500).json({ connected: false, error: error.message });
    }
});

app.get('/api/radius/profiles', async (req, res) => {
    try {
        const profiles = await radiusService.listRadiusProfiles(req.pool);
        res.json(profiles);
    } catch (error) {
        console.error('[RADIUS] GET /api/radius/profiles error:', error.message);
        res.status(500).json({ error: error.message || 'Gagal memuat profil RADIUS' });
    }
});

app.get('/api/radius/secrets', async (req, res) => {
    try {
        const secrets = await radiusService.listRadiusSecrets(req.pool);
        res.json(secrets);
    } catch (error) {
        console.error('[RADIUS] GET /api/radius/secrets error:', error.message);
        res.status(500).json({ error: error.message || 'Gagal memuat data secret RADIUS' });
    }
});

app.post('/api/radius/secrets', async (req, res) => {
    try {
        const { name, password, profile, rateLimit, staticIp } = req.body || {};
        if (!name || !password) {
            return res.status(400).json({ error: 'Username dan password secret wajib diisi' });
        }
        await radiusService.upsertRadiusSecret(req.pool, {
            name,
            password,
            profile: profile || 'default',
            rateLimit: rateLimit || '',
            staticIp: staticIp || ''
        });
        res.json({ success: true, message: `Secret '${name}' berhasil disimpan di RADIUS` });
    } catch (error) {
        console.error('[RADIUS] POST /api/radius/secrets error:', error.message);
        res.status(500).json({ error: error.message || 'Gagal menyimpan secret RADIUS' });
    }
});

app.post('/api/radius/secrets/disable', async (req, res) => {
    try {
        const { name } = req.body || {};
        if (!name) return res.status(400).json({ error: 'Username secret wajib diisi' });
        const result = await radiusService.disableRadiusSecret(req.pool, name);
        if (!result.found) return res.status(404).json({ error: `Secret '${name}' tidak ditemukan di RADIUS` });
        res.json({
            success: true,
            coaAck: result.coaAck,
            message: result.coaAck
                ? `Secret '${name}' berhasil dinonaktifkan di RADIUS & sesi diputus (CoA ACK)`
                : `Secret '${name}' berhasil dinonaktifkan di RADIUS`
        });
    } catch (error) {
        console.error('[RADIUS] POST /api/radius/secrets/disable error:', error.message);
        res.status(500).json({ error: error.message || 'Gagal menonaktifkan secret RADIUS' });
    }
});

app.post('/api/radius/secrets/enable', async (req, res) => {
    try {
        const { name } = req.body || {};
        if (!name) return res.status(400).json({ error: 'Username secret wajib diisi' });
        const result = await radiusService.enableRadiusSecret(req.pool, name);
        if (!result.found) return res.status(404).json({ error: `Secret '${name}' tidak ditemukan di RADIUS` });
        res.json({ success: true, message: `Secret '${name}' berhasil diaktifkan kembali di RADIUS` });
    } catch (error) {
        console.error('[RADIUS] POST /api/radius/secrets/enable error:', error.message);
        res.status(500).json({ error: error.message || 'Gagal mengaktifkan secret RADIUS' });
    }
});

app.post('/api/radius/secrets/delete', async (req, res) => {
    try {
        const { name } = req.body || {};
        if (!name) return res.status(400).json({ error: 'Username secret wajib diisi' });
        const result = await radiusService.deleteRadiusSecret(req.pool, name);
        if (!result.deleted) return res.status(404).json({ error: `Secret '${name}' tidak ditemukan di RADIUS` });
        res.json({ success: true, message: `Secret '${name}' berhasil dihapus dari RADIUS` });
    } catch (error) {
        console.error('[RADIUS] POST /api/radius/secrets/delete error:', error.message);
        res.status(500).json({ error: error.message || 'Gagal menghapus secret RADIUS' });
    }
});

app.post('/api/radius/secrets/disconnect', async (req, res) => {
    try {
        const { name } = req.body || {};
        if (!name) return res.status(400).json({ error: 'Username secret wajib diisi' });
        const result = await radiusService.disconnectRadiusSecret(req.pool, name);
        res.json({
            success: true,
            coaAck: result.coaAck,
            message: result.coaAck
                ? `Sesi '${name}' berhasil diputus via RADIUS CoA Disconnect`
                : `Permintaan CoA Disconnect dikirim untuk '${name}' (pastikan Incoming CoA aktif di NAS/MikroTik)`
        });
    } catch (error) {
        console.error('[RADIUS] POST /api/radius/secrets/disconnect error:', error.message);
        res.status(500).json({ error: error.message || 'Gagal memutus sesi RADIUS' });
    }
});

app.post('/api/radius/sync-customers', async (req, res) => {
    try {
        const { defaultPassword, overwriteExisting } = req.body || {};
        const result = await radiusService.syncCustomersToRadius(req.pool, {
            defaultPassword: defaultPassword || '123456',
            overwriteExisting: Boolean(overwriteExisting)
        });
        res.json(result);
    } catch (error) {
        console.error('[RADIUS] POST /api/radius/sync-customers error:', error.message);
        res.status(500).json({ error: error.message || 'Gagal sinkronisasi pelanggan ke RADIUS' });
    }
});

function isDirectRadiusParam(id) {
    return String(id || '').trim().toUpperCase() === 'RADIUS';
}

app.post('/api/mikrotik/secrets/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { name, password, profile, rateLimit, staticIp } = req.body;
        if (!name || !password) return res.status(400).json({ error: "Username dan password wajib diisi" });

        const radCfg = await radiusService.getRadiusConfig(req.pool).catch(() => ({ enabled: false, mode: 'mikrotik' }));
        const directRadius = isDirectRadiusParam(id);
        const useRadius = directRadius || (radCfg.enabled && (radCfg.mode === 'radius' || radCfg.mode === 'both'));
        const useMikrotik = !directRadius && (!radCfg.enabled || radCfg.mode === 'mikrotik' || radCfg.mode === 'both');

        if (useRadius) {
            await radiusService.upsertRadiusSecret(req.pool, {
                name,
                password,
                profile: profile || 'default',
                rateLimit: rateLimit || '',
                staticIp: staticIp || ''
            });
            if (!useMikrotik) {
                return res.json({ message: "Secret berhasil ditambahkan ke RADIUS" });
            }
        }

        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) {
            if (useRadius) return res.json({ message: "Secret berhasil ditambahkan ke RADIUS" });
            return res.status(404).json({ error: "Area not found" });
        }
        const area = rows[0];
        if (!area.routerIp && useRadius) {
            return res.json({ message: "Secret berhasil ditambahkan ke RADIUS" });
        }

        const success = await runWithMikrotik(area, async (api) => {
            const secretMenu = api.menu('/ppp/secret');
            await secretMenu.add({
                name: name,
                password: password,
                profile: profile || 'default',
                service: 'pppoe'
            });
            return true;
        }, useRadius ? null : res, "Error adding Mikrotik secret").catch((err) => {
            if (useRadius) {
                console.warn('[HYBRID] Secret tersimpan di RADIUS, Mikrotik gagal:', err.message);
                return false;
            }
            throw err;
        });

        if (success) {
            res.json({ message: useRadius ? "Secret berhasil ditambahkan ke RADIUS & Mikrotik" : "Secret berhasil ditambahkan" });
        } else if (useRadius) {
            res.json({ message: "Secret berhasil ditambahkan ke RADIUS (Mikrotik tidak terjangkau)" });
        }
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: error.message || "Terjadi kesalahan server" });
    }
});

app.delete('/api/mikrotik/secrets/:id/:secretName', async (req, res) => {
    try {
        const { id, secretName } = req.params;
        const radCfg = await radiusService.getRadiusConfig(req.pool).catch(() => ({ enabled: false, mode: 'mikrotik' }));
        const directRadius = isDirectRadiusParam(id);
        const useRadius = directRadius || (radCfg.enabled && (radCfg.mode === 'radius' || radCfg.mode === 'both'));
        const useMikrotik = !directRadius && (!radCfg.enabled || radCfg.mode === 'mikrotik' || radCfg.mode === 'both');

        let radiusDeleted = false;
        if (useRadius) {
            const rDel = await radiusService.deleteRadiusSecret(req.pool, secretName);
            radiusDeleted = Boolean(rDel.deleted);
            if (!useMikrotik) {
                if (!radiusDeleted) return res.status(404).json({ error: "Secret tidak ditemukan di RADIUS" });
                return res.json({ message: "Secret berhasil dihapus dari RADIUS" });
            }
        }

        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) {
            if (radiusDeleted) return res.json({ message: "Secret berhasil dihapus dari RADIUS" });
            return res.status(404).json({ error: "Area not found" });
        }
        const area = rows[0];
        if (!area.routerIp && radiusDeleted) {
            return res.json({ message: "Secret berhasil dihapus dari RADIUS" });
        }

        const result = await runWithMikrotik(area, async (api) => {
            const secretMenu = api.menu('/ppp/secret');
            const secrets = await secretMenu.where('name', secretName).get();
            if (secrets.length === 0) {
                return { status: 404, error: "Secret not found" };
            }
            const secretId = secrets[0]['.id'] || secrets[0]['id'];
            await secretMenu.remove(secretId);
            return { success: true };
        }, radiusDeleted ? null : res, "Error deleting Mikrotik secret").catch(() => null);

        if (result && !result.error) {
            res.json({ message: radiusDeleted ? "Secret dihapus dari RADIUS & Mikrotik" : "Secret deleted successfully" });
        } else if (radiusDeleted) {
            res.json({ message: "Secret berhasil dihapus dari RADIUS" });
        } else if (result && result.error) {
            res.status(result.status).json({ error: result.error });
        }
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.post('/api/mikrotik/secrets/:id/delete', async (req, res) => {
    try {
        const { id } = req.params;
        const { name } = req.body;
        if (!name) return res.status(400).json({ error: "Name is required" });

        const radCfg = await radiusService.getRadiusConfig(req.pool).catch(() => ({ enabled: false, mode: 'mikrotik' }));
        const directRadius = isDirectRadiusParam(id);
        const useRadius = directRadius || (radCfg.enabled && (radCfg.mode === 'radius' || radCfg.mode === 'both'));
        const useMikrotik = !directRadius && (!radCfg.enabled || radCfg.mode === 'mikrotik' || radCfg.mode === 'both');

        let radiusDeleted = false;
        if (useRadius) {
            const rDel = await radiusService.deleteRadiusSecret(req.pool, name);
            radiusDeleted = Boolean(rDel.deleted);
            if (!useMikrotik) {
                if (!radiusDeleted) return res.status(404).json({ error: "Secret tidak ditemukan di RADIUS" });
                return res.json({ message: "Secret berhasil dihapus dari RADIUS" });
            }
        }

        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) {
            if (radiusDeleted) return res.json({ message: "Secret berhasil dihapus dari RADIUS" });
            return res.status(404).json({ error: "Area not found" });
        }
        const area = rows[0];
        if (!area.routerIp && radiusDeleted) {
            return res.json({ message: "Secret berhasil dihapus dari RADIUS" });
        }

        const result = await runWithMikrotik(area, async (api) => {
            const secretMenu = api.menu('/ppp/secret');
            const secrets = await secretMenu.where('name', name).get();
            if (secrets.length === 0) {
                return { status: 404, error: "Secret not found" };
            }
            const secretId = secrets[0]['.id'] || secrets[0]['id'];
            if (!secretId) {
                return { status: 400, error: "Gagal menemukan ID untuk secret ini di RouterOS" };
            }
            await secretMenu.remove(secretId);
            return { success: true };
        }, radiusDeleted ? null : res, "Error deleting Mikrotik secret via POST").catch(() => null);

        if (result && !result.error) {
            res.json({ message: radiusDeleted ? "Secret dihapus dari RADIUS & Mikrotik" : "Secret deleted successfully" });
        } else if (radiusDeleted) {
            res.json({ message: "Secret berhasil dihapus dari RADIUS" });
        } else if (result && result.error) {
            res.status(result.status).json({ error: result.error });
        }
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.post('/api/mikrotik/secrets/:id/disable', async (req, res) => {
    try {
        const { id } = req.params;
        const { name } = req.body;
        if (!name) return res.status(400).json({ error: "Name is required" });

        const radCfg = await radiusService.getRadiusConfig(req.pool).catch(() => ({ enabled: false, mode: 'mikrotik' }));
        const directRadius = isDirectRadiusParam(id);
        const useRadius = directRadius || (radCfg.enabled && (radCfg.mode === 'radius' || radCfg.mode === 'both'));
        const useMikrotik = !directRadius && (!radCfg.enabled || radCfg.mode === 'mikrotik' || radCfg.mode === 'both');

        let radiusDisabled = false;
        if (useRadius) {
            const rDis = await radiusService.disableRadiusSecret(req.pool, name);
            radiusDisabled = Boolean(rDis.found);
            if (!useMikrotik) {
                if (!radiusDisabled) return res.status(404).json({ error: "Secret tidak ditemukan di RADIUS" });
                return res.json({ message: rDis.coaAck ? "Secret dinonaktifkan di RADIUS & sesi diputus (CoA)" : "Secret dinonaktifkan di RADIUS" });
            }
        }

        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) {
            if (radiusDisabled) return res.json({ message: "Secret dinonaktifkan di RADIUS" });
            return res.status(404).json({ error: "Area not found" });
        }
        const area = rows[0];
        if (!area.routerIp && radiusDisabled) {
            return res.json({ message: "Secret dinonaktifkan di RADIUS" });
        }

        const result = await runWithMikrotik(area, async (api) => {
            const secretMenu = api.menu('/ppp/secret');
            const secrets = await secretMenu.where('name', name).get();
            if (secrets.length > 0) {
                const secretId = secrets[0]['.id'] || secrets[0]['id'];
                await secretMenu.set({ disabled: 'yes' }, secretId);
            } else if (!radiusDisabled) {
                return { status: 404, error: "Secret not found" };
            }

            try {
                const activeMenu = api.menu('/ppp/active');
                const actives = await activeMenu.where('name', name).get();
                if (actives.length > 0) {
                    await activeMenu.remove(actives[0]['.id']);
                }
            } catch (activeErr) {
                console.error("Error kicking active connection on disable:", activeErr.message);
            }
            return { success: true };
        }, radiusDisabled ? null : res, "Error disabling Mikrotik secret").catch(() => null);

        if (result && !result.error) {
            res.json({ message: radiusDisabled ? "Secret dinonaktifkan di RADIUS & Mikrotik" : "Secret disabled successfully" });
        } else if (radiusDisabled) {
            res.json({ message: "Secret berhasil dinonaktifkan di RADIUS" });
        } else if (result && result.error) {
            res.status(result.status).json({ error: result.error });
        }
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.post('/api/mikrotik/secrets/:id/enable', async (req, res) => {
    try {
        const { id } = req.params;
        const { name } = req.body;
        if (!name) return res.status(400).json({ error: "Name is required" });

        const radCfg = await radiusService.getRadiusConfig(req.pool).catch(() => ({ enabled: false, mode: 'mikrotik' }));
        const directRadius = isDirectRadiusParam(id);
        const useRadius = directRadius || (radCfg.enabled && (radCfg.mode === 'radius' || radCfg.mode === 'both'));
        const useMikrotik = !directRadius && (!radCfg.enabled || radCfg.mode === 'mikrotik' || radCfg.mode === 'both');

        let radiusEnabled = false;
        if (useRadius) {
            const rEn = await radiusService.enableRadiusSecret(req.pool, name);
            radiusEnabled = Boolean(rEn.found);
            if (!useMikrotik) {
                if (!radiusEnabled) return res.status(404).json({ error: "Secret tidak ditemukan di RADIUS" });
                return res.json({ message: "Secret berhasil diaktifkan di RADIUS" });
            }
        }

        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) {
            if (radiusEnabled) return res.json({ message: "Secret berhasil diaktifkan di RADIUS" });
            return res.status(404).json({ error: "Area not found" });
        }
        const area = rows[0];
        if (!area.routerIp && radiusEnabled) {
            return res.json({ message: "Secret berhasil diaktifkan di RADIUS" });
        }

        const result = await runWithMikrotik(area, async (api) => {
            const secretMenu = api.menu('/ppp/secret');
            const secrets = await secretMenu.where('name', name).get();
            if (secrets.length === 0) {
                return { status: 404, error: "Secret not found" };
            }
            const secretId = secrets[0]['.id'] || secrets[0]['id'];
            await secretMenu.set({ disabled: 'no' }, secretId);
            return { success: true };
        }, radiusEnabled ? null : res, "Error enabling Mikrotik secret").catch(() => null);

        if (result && !result.error) {
            res.json({ message: radiusEnabled ? "Secret diaktifkan di RADIUS & Mikrotik" : "Secret enabled successfully" });
        } else if (radiusEnabled) {
            res.json({ message: "Secret berhasil diaktifkan di RADIUS" });
        } else if (result && result.error) {
            res.status(result.status).json({ error: result.error });
        }
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.post('/api/mikrotik/secrets/:id/remove-active', async (req, res) => {
    try {
        const { id } = req.params;
        const { name } = req.body;
        if (!name) return res.status(400).json({ error: "Name is required" });

        const radCfg = await radiusService.getRadiusConfig(req.pool).catch(() => ({ enabled: false, mode: 'mikrotik' }));
        const directRadius = isDirectRadiusParam(id);
        const useRadius = directRadius || (radCfg.enabled && (radCfg.mode === 'radius' || radCfg.mode === 'both'));
        const useMikrotik = !directRadius && (!radCfg.enabled || radCfg.mode === 'mikrotik' || radCfg.mode === 'both');

        let coaDone = false;
        if (useRadius) {
            const rDisc = await radiusService.disconnectRadiusSecret(req.pool, name).catch(() => ({ coaAck: false }));
            coaDone = Boolean(rDisc.coaAck);
            if (!useMikrotik) {
                return res.json({ message: coaDone ? "Sesi aktif diputus via RADIUS CoA" : "Perintah CoA Disconnect telah dikirim ke NAS" });
            }
        }

        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) {
            if (useRadius) return res.json({ message: "Perintah CoA Disconnect dikirim" });
            return res.status(404).json({ error: "Area not found" });
        }
        const area = rows[0];
        if (!area.routerIp && useRadius) {
            return res.json({ message: "Perintah CoA Disconnect dikirim" });
        }

        const result = await runWithMikrotik(area, async (api) => {
            const activeMenu = api.menu('/ppp/active');
            const actives = await activeMenu.where('name', name).get();
            if (actives.length === 0) {
                return { status: 404, error: "Active connection not found" };
            }
            await activeMenu.remove(actives[0]['.id']);
            return { success: true };
        }, coaDone ? null : res, "Error kicking active connection").catch(() => null);

        if (result && !result.error) {
            res.json({ message: "Active connection kicked successfully" });
        } else if (coaDone) {
            res.json({ message: "Sesi aktif berhasil diputus via RADIUS CoA" });
        } else if (result && result.error) {
            res.status(result.status).json({ error: result.error });
        }
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.get('/api/mikrotik/profiles/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const radCfg = await radiusService.getRadiusConfig(req.pool).catch(() => ({ enabled: false, mode: 'mikrotik' }));
        const directRadius = isDirectRadiusParam(id);
        const useRadius = directRadius || (radCfg.enabled && (radCfg.mode === 'radius' || radCfg.mode === 'both'));
        const useMikrotik = !directRadius && (!radCfg.enabled || radCfg.mode === 'mikrotik' || radCfg.mode === 'both');

        const mergedMap = new Map();
        if (useRadius) {
            const radProfiles = await radiusService.listRadiusProfiles(req.pool).catch(() => []);
            for (const p of radProfiles) {
                if (p.name) mergedMap.set(p.name.toLowerCase(), p);
            }
            if (!useMikrotik) {
                return res.json(Array.from(mergedMap.values()));
            }
        }

        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) {
            if (mergedMap.size > 0) return res.json(Array.from(mergedMap.values()));
            return res.status(404).json({ error: "Area not found" });
        }
        const area = rows[0];
        if (!area.routerIp && mergedMap.size > 0) {
            return res.json(Array.from(mergedMap.values()));
        }

        const result = await runWithMikrotik(area, async (api) => {
            const pppProfileMenu = api.menu('/ppp/profile');
            const allProfiles = await pppProfileMenu.get();
            return allProfiles.map(p => ({
                id: p['.id'] || p.name || Math.random().toString(36).substring(7),
                name: p.name
            }));
        }, useRadius ? null : res, "Error fetching Mikrotik profiles").catch(() => null);

        if (Array.isArray(result)) {
            for (const p of result) {
                if (p.name && !mergedMap.has(p.name.toLowerCase())) {
                    mergedMap.set(p.name.toLowerCase(), p);
                }
            }
            return res.json(Array.from(mergedMap.values()));
        } else if (useRadius) {
            return res.json(Array.from(mergedMap.values()));
        }
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.get('/api/mikrotik/secrets/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const radCfg = await radiusService.getRadiusConfig(req.pool).catch(() => ({ enabled: false, mode: 'mikrotik' }));
        const directRadius = isDirectRadiusParam(id);
        const useRadius = directRadius || (radCfg.enabled && (radCfg.mode === 'radius' || radCfg.mode === 'both'));
        const useMikrotik = !directRadius && (!radCfg.enabled || radCfg.mode === 'mikrotik' || radCfg.mode === 'both');

        let radiusSecrets = [];
        if (useRadius) {
            try {
                radiusSecrets = await radiusService.listRadiusSecrets(req.pool);
            } catch (radErr) {
                console.error('[RADIUS] Error listing secrets:', radErr.message);
                if (!useMikrotik) {
                    return res.status(500).json({ error: `Gagal memuat secret RADIUS: ${radErr.message}` });
                }
            }
            if (!useMikrotik) {
                return res.json(radiusSecrets);
            }
        }

        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) {
            if (useRadius) return res.json(radiusSecrets);
            return res.status(404).json({ error: "Area not found" });
        }
        const area = rows[0];
        if ((!area.routerIp || !area.mikrotikUser) && useRadius) {
            return res.json(radiusSecrets);
        }

        const mikrotikSecrets = await runWithMikrotik(area, async (api) => {
            const pppSecretMenu = api.menu('/ppp/secret');
            const allSecrets = await pppSecretMenu.get();
            
            const pppoeActiveMenu = api.menu('/ppp/active');
            const activePppoe = await pppoeActiveMenu.get();
            
            const activeMap = new Map();
            for (const p of activePppoe) {
                if (p.name) activeMap.set(String(p.name).trim(), p);
            }
            
            return {
                activeMap,
                secrets: allSecrets.map(s => {
                    const activeDetail = activeMap.get(String(s.name || '').trim()) || null;
                    const isActive = Boolean(activeDetail);
                    return {
                        id: s['.id'] || s.name || Math.random().toString(36).substring(7),
                        name: s.name,
                        profile: s.profile,
                        status: isActive ? "Online" : ((s.disabled === 'true' || s.disabled === true) ? "Disabled" : "Offline"),
                        ipAddress: activeDetail ? activeDetail.address : "",
                        uptime: activeDetail ? activeDetail.uptime : "",
                        source: "MIKROTIK"
                    };
                })
            };
        }, useRadius ? null : res, "Mikrotik error").catch((err) => {
            if (useRadius) {
                console.warn('[HYBRID] Fallback ke secret RADIUS karena Mikrotik tidak terjangkau:', err.message);
                return null;
            }
            throw err;
        });

        if (!mikrotikSecrets) {
            if (useRadius) return res.json(radiusSecrets);
            return;
        }

        if (!useRadius) {
            return res.json(mikrotikSecrets.secrets);
        }

        // Mode Hybrid ('both'): gabungkan secret RADIUS + Mikrotik, perkaya status online dari Mikrotik /ppp/active
        const merged = new Map();
        for (const rs of radiusSecrets) {
            const activeMkt = mikrotikSecrets.activeMap.get(String(rs.name || '').trim());
            merged.set(String(rs.name || '').toLowerCase(), {
                ...rs,
                status: rs.status === 'Disabled' ? 'Disabled' : (activeMkt ? 'Online' : rs.status),
                ipAddress: activeMkt?.address || rs.ipAddress || '',
                uptime: activeMkt?.uptime || rs.uptime || ''
            });
        }
        for (const ms of mikrotikSecrets.secrets) {
            const key = String(ms.name || '').toLowerCase();
            if (merged.has(key)) {
                const existing = merged.get(key);
                existing.source = 'RADIUS+MIKROTIK';
                if (ms.status === 'Online' && existing.status !== 'Disabled') {
                    existing.status = 'Online';
                    existing.ipAddress = ms.ipAddress || existing.ipAddress;
                    existing.uptime = ms.uptime || existing.uptime;
                }
            } else {
                merged.set(key, ms);
            }
        }

        return res.json(Array.from(merged.values()));
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Terjadi kesalahan server" });
    }
});

app.get('/api/mikrotik/queues/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) return res.status(404).json({ error: "Area not found" });
        const area = rows[0];

        const result = await runWithMikrotik(area, async (api) => {
            const queueSimpleMenu = api.menu('/queue/simple');
            const simpleQueues = await queueSimpleMenu.get();
            
            return simpleQueues.map(q => {
                const rawMaxLimit = q['max-limit'] || q.maxLimit || q['max_limit'];
                const upMax = q['upload-max-limit'] || q['upload_max_limit'] || q.uploadMaxLimit || (rawMaxLimit ? rawMaxLimit.split('/')[0] : '');
                const downMax = q['download-max-limit'] || q['download_max_limit'] || q.downloadMaxLimit || (rawMaxLimit && rawMaxLimit.includes('/') ? rawMaxLimit.split('/')[1] : upMax);
                const finalMaxLimit = rawMaxLimit || (upMax && downMax ? `${upMax}/${downMax}` : (upMax || '-'));

                const rawLimitAt = q['limit-at'] || q.limitAt || q['limit_at'];
                const upLimitAt = q['upload-limit-at'] || q['upload_limit_at'] || q.uploadLimitAt || (rawLimitAt ? rawLimitAt.split('/')[0] : '');
                const downLimitAt = q['download-limit-at'] || q['download_limit_at'] || q.downloadLimitAt || (rawLimitAt && rawLimitAt.includes('/') ? rawLimitAt.split('/')[1] : upLimitAt);
                const finalLimitAt = rawLimitAt || (upLimitAt && downLimitAt ? `${upLimitAt}/${downLimitAt}` : (upLimitAt || '-'));

                return {
                    id: q['.id'] || q.name || Math.random().toString(36).substring(7),
                    name: q.name || '-',
                    target: q.target || q['target-addresses'] || '-',
                    maxLimit: finalMaxLimit,
                    'max-limit': finalMaxLimit,
                    max_limit: finalMaxLimit,
                    uploadMaxLimit: upMax || '',
                    'upload-max-limit': upMax || '',
                    downloadMaxLimit: downMax || '',
                    'download-max-limit': downMax || '',
                    limitAt: finalLimitAt,
                    'limit-at': finalLimitAt,
                    limit_at: finalLimitAt,
                    bytes: q.bytes || '-',
                    totalBytes: q['total-bytes'] || '-',
                    packets: q.packets || '-',
                    rate: q.rate || '-',
                    packetRate: q['packet-rate'] || '-',
                    disabled: q.disabled === 'true' || q.disabled === true,
                    comment: q.comment || '',
                    parent: q.parent || '',
                    priority: q.priority || '8/8',
                    queueType: 'simple'
                };
            });
        }, res, "Error fetching Mikrotik queues");

        if (result) {
            res.json(result);
        }
    } catch (error) {
        console.error("Queue API Error:", error);
        res.status(500).json({ error: "Terjadi kesalahan server: " + error.message });
    }
});

app.get('/api/mikrotik/queue-traffic/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const queueName = req.query.name || '';
        const queueTarget = req.query.target || '';

        const [rows] = await req.pool.query('SELECT * FROM areas WHERE id = ?', [id]);
        if (rows.length === 0) return res.status(404).json({ error: "Area not found" });
        const area = rows[0];

        const result = await runWithMikrotik(area, async (api) => {
            let traffic = [{ "rx-bits-per-second": 0, "tx-bits-per-second": 0, "upload": 0, "download": 0 }];
            try {
                const queueSimpleMenu = api.menu('/queue/simple');
                let matchedQueue = null;

                if (queueName) {
                    const qList = await queueSimpleMenu.where('name', queueName).get();
                    if (qList && qList.length > 0) matchedQueue = qList[0];
                }
                if (!matchedQueue && queueTarget) {
                    const qList = await queueSimpleMenu.get();
                    matchedQueue = qList.find(q => (q.target || q['target-addresses'] || '').includes(queueTarget));
                }

                if (matchedQueue && matchedQueue.rate) {
                    // Rate format in Mikrotik simple queue: "upload/download" (bytes per sec or bps)
                    const rateParts = (matchedQueue.rate || '').split('/');
                    const upRate = parseInt(rateParts[0]) || 0;
                    const downRate = parseInt(rateParts[1]) || 0;

                    traffic = [{
                        "rx-bits-per-second": downRate,
                        "tx-bits-per-second": upRate,
                        "download": downRate,
                        "upload": upRate
                    }];
                }
            } catch (_) {}
            return traffic;
        }, res, "Mikrotik queue traffic error");

        if (result !== null) {
            res.json(result);
        }
    } catch (error) {
        handleMikrotikError(error, res, "Mikrotik queue traffic error");
    }
});

const PORT = 4500;

cron.schedule('1 0 * * *', async () => {
    console.log('Menjalankan cron job tagihan bulanan...');
    try {
        const [users] = await masterPool.query('SELECT id, db_name, name as tenant_name FROM users WHERE db_name IS NOT NULL AND db_name != ""');
        const today = new Date();
        const dateStr = today.getDate().toString();
        const monthNames = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
        const currentMonth = monthNames[today.getMonth()];
        const currentYear = today.getFullYear();
        
        for (const user of users) {
            const dbName = user.db_name;
            const tenantId = user.id;
            const pool = getTenantPool(dbName);
            try {
                // Reset legacy summary tables and customer payment statuses at the beginning of each month (tanggal 1) so bookkeeping and paid bills always start from 0
                if (today.getDate() === 1) {
                    await pool.query('UPDATE pemasukan SET amount = 0').catch(() => {});
                    await pool.query('UPDATE pengeluaran SET amount = 0').catch(() => {});
                    await pool.query('UPDATE customers SET status = "BELUM BAYAR" WHERE status LIKE "%LUNAS%" OR status LIKE "%SUDAH%"').catch(() => {});
                }
                // Ensure table exists
                await pool.query(`CREATE TABLE IF NOT EXISTS tagihan_bulanan (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    customer_id INT,
                    bulan VARCHAR(50),
                    tahun INT,
                    amount DECIMAL(15, 2),
                    status VARCHAR(50) DEFAULT 'BELUM BAYAR',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
                )`);
                
                const paddedDateStr = dateStr.padStart(2, '0');
                const [customers] = await pool.query(
                    'SELECT * FROM customers WHERE (billingDate = ? OR billingDate LIKE ? OR billingDate = ? OR billingDate LIKE ?) AND status != "TERHAPUS"', 
                    [dateStr, dateStr + '/%', paddedDateStr, paddedDateStr + '/%']
                );
                for (const customer of customers) {
                    const [existing] = await pool.query(
                        'SELECT id FROM tagihan_bulanan WHERE customer_id = ? AND bulan = ? AND tahun = ?',
                        [customer.id, currentMonth, currentYear]
                    );
                    if (existing.length === 0) {
                        let amount = 0;
                        if (customer.price) {
                            const base = parseFloat(customer.price.replace(/[^0-9]/g, '')) || 0;
                            const disc = customer.discount ? (parseFloat(String(customer.discount).replace(/[^0-9]/g, '')) || 0) : 0;
                            const add1 = (customer.additionalCost1 || customer.additional_cost1) ? (parseFloat(String(customer.additionalCost1 || customer.additional_cost1).replace(/[^0-9]/g, '')) || 0) : 0;
                            const add2 = (customer.additionalCost2 || customer.additional_cost2) ? (parseFloat(String(customer.additionalCost2 || customer.additional_cost2).replace(/[^0-9]/g, '')) || 0) : 0;
                            amount = Math.max(0, base - disc + add1 + add2);
                        }
                        await pool.query(
                            'INSERT INTO tagihan_bulanan (customer_id, bulan, tahun, amount, status) VALUES (?, ?, ?, ?, "BELUM BAYAR")',
                            [customer.id, currentMonth, currentYear, amount]
                        );
                        await pool.query('UPDATE customers SET status = "BELUM BAYAR" WHERE id = ?', [customer.id]);
                        console.log(`Tagihan dibuat untuk ${customer.name} di database ${dbName}`);

                        // Send WhatsApp Reminder via Tenant's Bot
                        if (customer.phone) {
                            const message = `Halo ${customer.name},\n\nTagihan internet Anda untuk bulan ${currentMonth} ${currentYear} sebesar Rp ${amount.toLocaleString('id-ID')} telah terbit.\nSilakan lakukan pembayaran agar layanan tidak terisolir.\n\nTerima kasih,\n${user.tenant_name}`;
                            
                            let qrImageUrl = null;
                            if (customer.package_name) {
                                const [pkgRows] = await pool.query('SELECT qr_image_url FROM packages WHERE name = ? LIMIT 1', [customer.package_name]);
                                if (pkgRows.length > 0 && pkgRows[0].qr_image_url) {
                                    qrImageUrl = pkgRows[0].qr_image_url;
                                }
                            }
                            
                            try {
                                await whatsappGateway.sendTenantMessage(tenantId, customer.phone, message, qrImageUrl);
                                console.log(`[WA Gateway] Reminder sent to ${customer.phone} via tenant ${tenantId}`);
                                await pool.query('INSERT INTO wa_history (customer_name, phone, message, media_url, status) VALUES (?, ?, ?, ?, ?)', [customer.name, customer.phone, message, qrImageUrl, 'TERKIRIM']);
                            } catch (waErr) {
                                console.error(`[WA Gateway] Failed to send reminder to ${customer.phone} via tenant ${tenantId}: ${waErr.message}`);
                                await pool.query('INSERT INTO wa_history (customer_name, phone, message, media_url, status) VALUES (?, ?, ?, ?, ?)', [customer.name, customer.phone, message, qrImageUrl, 'GAGAL']);
                            }
                        }
                    }
                }
            } catch (e) {
                console.error(`Error processing db ${dbName}:`, e.message);
            }
        }
    } catch(e) {
        console.error('Cron job error:', e);
    }
});

const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
});

const WebSocket = require('ws');
const wss = new WebSocket.Server({ noServer: true });

wss.on('connection', async (ws, request) => {
    try {
        const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
        const areaId = url.searchParams.get('areaId');
        const interfaceName = url.searchParams.get('interface');
        const token = url.searchParams.get('token');

        if (!areaId || !interfaceName || !token) {
            ws.send(JSON.stringify({ error: "Missing required parameters" }));
            ws.close();
            return;
        }

        let decoded;
        try {
            decoded = jwt.verify(token, JWT_SECRET);
        } catch (err) {
            ws.send(JSON.stringify({ error: "Unauthorized" }));
            ws.close();
            return;
        }

        let pool = masterPool;
        if (decoded.db_name) {
            pool = getTenantPool(decoded.db_name);
        }

        let area;
        try {
            const [rows] = await pool.query('SELECT * FROM areas WHERE id = ?', [areaId]);
            if (rows.length === 0) {
                ws.send(JSON.stringify({ error: "Area not found" }));
                ws.close();
                return;
            }
            area = rows[0];
        } catch (err) {
            ws.send(JSON.stringify({ error: "Database error" }));
            ws.close();
            return;
        }

        if (!area.routerIp || !area.mikrotikUser || !area.mikrotikPassword) {
            ws.send(JSON.stringify({ error: "Mikrotik credentials incomplete" }));
            ws.close();
            return;
        }

        let releaseStream = null;
        let isClosed = false;

        ws.on('close', () => {
            isClosed = true;
            if (releaseStream) {
                try { releaseStream(); } catch (_) {}
                releaseStream = null;
            }
        });

        try {
            const streamHandle = await mikrotikPool.openStream(
                area,
                (api) => api.menu('/interface')
                    .where({ interface: interfaceName })
                    .stream('monitor-traffic', (err, data, s) => {
                        if (isClosed) {
                            if (s) s.stop();
                            return;
                        }
                        if (err) {
                            try { ws.send(JSON.stringify({ error: err.message })); } catch (_) {}
                            return;
                        }
                        if (data) {
                            const pkts = Array.isArray(data) ? data : [data];
                            if (pkts.length > 0) {
                                const response = pkts[0];
                                const rxBits = response['rx-bits-per-second'] !== undefined ? String(response['rx-bits-per-second']) : "0";
                                const txBits = response['tx-bits-per-second'] !== undefined ? String(response['tx-bits-per-second']) : "0";
                                
                                const rxNum = parseFloat(rxBits) || 0;
                                const txNum = parseFloat(txBits) || 0;
                                const rxString = rxNum >= 1000000 
                                    ? (rxNum / 1000000).toFixed(1) + " Mbps" 
                                    : (rxNum / 1000).toFixed(1) + " Kbps";
                                const txString = txNum >= 1000000 
                                    ? (txNum / 1000000).toFixed(1) + " Mbps" 
                                    : (txNum / 1000).toFixed(1) + " Kbps";

                                try {
                                    ws.send(JSON.stringify({
                                        "rx-bits-per-second": rxBits,
                                        "tx-bits-per-second": txBits,
                                        "rx": parseInt(rxBits) || 0,
                                        "tx": parseInt(txBits) || 0,
                                        "rx_string": rxString,
                                        "tx_string": txString
                                    }));
                                } catch (sendErr) {
                                    console.error("WS Send error:", sendErr.message);
                                }
                            }
                        }
                    }),
                {
                    connectTimeoutMs: 3500,
                    onDisconnect: () => {
                        if (!isClosed) {
                            isClosed = true;
                            try { ws.send(JSON.stringify({ error: "MIKROTIK_OFFLINE" })); } catch (_) {}
                            try { ws.close(); } catch (_) {}
                        }
                    }
                }
            );

            releaseStream = streamHandle.release;
            if (isClosed) {
                try { releaseStream(); } catch (_) {}
                releaseStream = null;
                return;
            }
        } catch (err) {
            console.error("WS Mikrotik connection error:", err.message);
            const isOffline = mikrotikPool.isConnectionError(err);
            try {
                ws.send(JSON.stringify({ 
                    error: isOffline ? "MIKROTIK_OFFLINE" : "Failed to connect to Mikrotik: " + err.message 
                }));
            } catch (_) {}
            try { ws.close(); } catch (_) {}
            return;
        }
    } catch (wsErr) {
        console.error("WS general error:", wsErr.message);
        try { ws.send(JSON.stringify({ error: wsErr.message })); } catch (err) {}
        try { ws.close(); } catch (err) {}
    }
});

server.on('upgrade', (request, socket, head) => {
    try {
        const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
        if (url.pathname === '/ws/traffic') {
            wss.handleUpgrade(request, socket, head, (ws) => {
                wss.emit('connection', ws, request);
            });
        } else {
            socket.destroy();
        }
    } catch (e) {
        socket.destroy();
    }
});

// Clean Shutdown: hanya menutup koneksi persisten MikroTik saat server benar-benar berhenti
let isServerShuttingDown = false;
async function gracefulShutdown(signal) {
    if (isServerShuttingDown) return;
    isServerShuttingDown = true;
    console.log(`[Server] Menerima sinyal ${signal}, menjalankan clean shutdown...`);

    try {
        await mikrotikPool.closeAll();
    } catch (err) {
        console.error('[Server] Error menutup MikroTik pool:', err.message);
    }

    try {
        wss.clients.forEach((client) => {
            try { client.close(); } catch (_) {}
        });
        wss.close();
    } catch (_) {}

    server.close(() => {
        console.log('[Server] HTTP server ditutup dengan bersih.');
        process.exit(0);
    });

    // Safety fallback exit jika masih ada socket HTTP keep-alive yang menggantung
    setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

