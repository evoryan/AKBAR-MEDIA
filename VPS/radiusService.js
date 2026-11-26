const mysql = require('mysql2/promise');
const dgram = require('dgram');
const crypto = require('crypto');

// Cache pool koneksi ke database FreeRADIUS eksternal (per konfigurasi)
const externalRadiusPools = new Map();

const VALID_MODES = new Set(['mikrotik', 'radius', 'both']);
const VALID_ISOLIR_METHODS = new Set(['reject', 'group']);

const RADIUS_SETTING_KEYS = [
    'radius_enabled',
    'radius_mode',
    'radius_use_same_db',
    'radius_db_host',
    'radius_db_port',
    'radius_db_user',
    'radius_db_password',
    'radius_db_name',
    'radius_isolir_method',
    'radius_isolir_group',
    'radius_coa_enabled',
    'radius_coa_port',
    'radius_coa_secret',
    'radius_auto_sync_customer'
];

function parsePort(value, fallback) {
    const parsed = parseInt(String(value || '').trim(), 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
        return fallback;
    }
    return parsed;
}

function parseBool(value, fallback = false) {
    if (typeof value === 'boolean') return value;
    if (value === undefined || value === null || value === '') return fallback;
    const norm = String(value).trim().toLowerCase();
    return norm === 'true' || norm === '1' || norm === 'yes';
}

function formatDurationSeconds(totalSeconds) {
    const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const days = Math.floor(sec / 86400);
    const hours = Math.floor((sec % 86400) / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    const remSec = sec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    if (days > 0) return `${days}d ${pad(hours)}:${pad(mins)}:${pad(remSec)}`;
    return `${pad(hours)}:${pad(mins)}:${pad(remSec)}`;
}

async function ensureAppSettingsTable(tenantPool) {
    await tenantPool.query(`CREATE TABLE IF NOT EXISTS app_settings (
        setting_key VARCHAR(100) PRIMARY KEY,
        setting_value TEXT,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )`).catch(() => {});
}

async function ensureRadiusMetaTable(tenantPool) {
    await tenantPool.query(`CREATE TABLE IF NOT EXISTS radius_secret_meta (
        username VARCHAR(128) PRIMARY KEY,
        prev_profile VARCHAR(100) DEFAULT 'default',
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )`).catch(() => {});
}

async function ensureRadiusTables(rPool) {
    await rPool.query(`CREATE TABLE IF NOT EXISTS radcheck (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(64) NOT NULL DEFAULT '',
        attribute VARCHAR(64) NOT NULL DEFAULT '',
        op CHAR(2) NOT NULL DEFAULT ':=',
        value VARCHAR(253) NOT NULL DEFAULT '',
        KEY username (username(32))
    )`);

    await rPool.query(`CREATE TABLE IF NOT EXISTS radreply (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(64) NOT NULL DEFAULT '',
        attribute VARCHAR(64) NOT NULL DEFAULT '',
        op CHAR(2) NOT NULL DEFAULT '=',
        value VARCHAR(253) NOT NULL DEFAULT '',
        KEY username (username(32))
    )`);

    await rPool.query(`CREATE TABLE IF NOT EXISTS radusergroup (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(64) NOT NULL DEFAULT '',
        groupname VARCHAR(64) NOT NULL DEFAULT '',
        priority INT NOT NULL DEFAULT 1,
        KEY username (username(32))
    )`);

    await rPool.query(`CREATE TABLE IF NOT EXISTS radgroupcheck (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        groupname VARCHAR(64) NOT NULL DEFAULT '',
        attribute VARCHAR(64) NOT NULL DEFAULT '',
        op CHAR(2) NOT NULL DEFAULT ':=',
        value VARCHAR(253) NOT NULL DEFAULT '',
        KEY groupname (groupname(32))
    )`);

    await rPool.query(`CREATE TABLE IF NOT EXISTS radgroupreply (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        groupname VARCHAR(64) NOT NULL DEFAULT '',
        attribute VARCHAR(64) NOT NULL DEFAULT '',
        op CHAR(2) NOT NULL DEFAULT '=',
        value VARCHAR(253) NOT NULL DEFAULT '',
        KEY groupname (groupname(32))
    )`);

    await rPool.query(`CREATE TABLE IF NOT EXISTS radacct (
        radacctid BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        acctsessionid VARCHAR(64) NOT NULL DEFAULT '',
        acctuniqueid VARCHAR(32) NOT NULL DEFAULT '',
        username VARCHAR(64) NOT NULL DEFAULT '',
        realm VARCHAR(64) DEFAULT '',
        nasipaddress VARCHAR(15) NOT NULL DEFAULT '',
        nasportid VARCHAR(32) DEFAULT NULL,
        nasporttype VARCHAR(32) DEFAULT NULL,
        acctstarttime DATETIME NULL DEFAULT NULL,
        acctupdatetime DATETIME NULL DEFAULT NULL,
        acctstoptime DATETIME NULL DEFAULT NULL,
        acctinterval INT DEFAULT NULL,
        acctsessiontime INT UNSIGNED DEFAULT NULL,
        acctauthentic VARCHAR(32) DEFAULT NULL,
        connectinfo_start VARCHAR(50) DEFAULT NULL,
        connectinfo_stop VARCHAR(50) DEFAULT NULL,
        acctinputoctets BIGINT DEFAULT NULL,
        acctoutputoctets BIGINT DEFAULT NULL,
        calledstationid VARCHAR(50) NOT NULL DEFAULT '',
        callingstationid VARCHAR(50) NOT NULL DEFAULT '',
        acctterminatecause VARCHAR(32) NOT NULL DEFAULT '',
        servicetype VARCHAR(32) DEFAULT NULL,
        framedprotocol VARCHAR(32) DEFAULT NULL,
        framedipaddress VARCHAR(15) NOT NULL DEFAULT '',
        KEY username (username),
        KEY acctstoptime (acctstoptime),
        KEY nasipaddress (nasipaddress)
    )`);

    await rPool.query(`CREATE TABLE IF NOT EXISTS nas (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        nasname VARCHAR(128) NOT NULL,
        shortname VARCHAR(32) DEFAULT NULL,
        type VARCHAR(30) DEFAULT 'other',
        ports INT DEFAULT NULL,
        secret VARCHAR(60) NOT NULL DEFAULT 'secret',
        server VARCHAR(64) DEFAULT NULL,
        community VARCHAR(50) DEFAULT NULL,
        description VARCHAR(200) DEFAULT 'RADIUS Client',
        KEY nasname (nasname)
    )`);
}

async function getRadiusConfig(tenantPool, { includeSecrets = false } = {}) {
    await ensureAppSettingsTable(tenantPool);
    const placeholders = RADIUS_SETTING_KEYS.map(() => '?').join(',');
    const [rows] = await tenantPool.query(
        `SELECT setting_key, setting_value FROM app_settings WHERE setting_key IN (${placeholders})`,
        RADIUS_SETTING_KEYS
    ).catch(() => [[]]);

    const map = {};
    for (const r of rows || []) {
        map[r.setting_key] = r.setting_value;
    }

    const enabled = parseBool(map.radius_enabled, false);
    const rawMode = String(map.radius_mode || (enabled ? 'radius' : 'mikrotik')).trim().toLowerCase();
    const mode = VALID_MODES.has(rawMode) ? rawMode : (enabled ? 'radius' : 'mikrotik');
    const useSameDb = parseBool(map.radius_use_same_db, true);
    const dbHost = String(map.radius_db_host || process.env.RADIUS_DB_HOST || '127.0.0.1').trim();
    const dbPort = parsePort(map.radius_db_port || process.env.RADIUS_DB_PORT, 3306);
    const dbUser = String(map.radius_db_user || process.env.RADIUS_DB_USER || 'radius').trim();
    const dbPasswordRaw = map.radius_db_password !== undefined ? String(map.radius_db_password) : String(process.env.RADIUS_DB_PASSWORD || '');
    const dbName = String(map.radius_db_name || process.env.RADIUS_DB_NAME || 'radius').trim();

    const rawIsolir = String(map.radius_isolir_method || 'reject').trim().toLowerCase();
    const isolirMethod = VALID_ISOLIR_METHODS.has(rawIsolir) ? rawIsolir : 'reject';
    const isolirGroup = String(map.radius_isolir_group || 'ISOLIR').trim() || 'ISOLIR';

    const coaEnabled = parseBool(map.radius_coa_enabled, true);
    const coaPort = parsePort(map.radius_coa_port || process.env.RADIUS_COA_PORT, 3799);
    const coaSecretRaw = map.radius_coa_secret !== undefined ? String(map.radius_coa_secret) : String(process.env.RADIUS_COA_SECRET || '');
    const autoSyncCustomer = parseBool(map.radius_auto_sync_customer, true);

    const base = {
        enabled,
        mode,
        useSameDb,
        dbHost,
        dbPort,
        dbUser,
        dbName,
        isolirMethod,
        isolirGroup,
        coaEnabled,
        coaPort,
        autoSyncCustomer,
        hasDbPassword: dbPasswordRaw.length > 0,
        hasCoaSecret: coaSecretRaw.length > 0
    };

    if (includeSecrets) {
        return {
            ...base,
            dbPassword: dbPasswordRaw,
            coaSecret: coaSecretRaw
        };
    }

    return {
        ...base,
        dbPassword: '',
        coaSecret: ''
    };
}

async function saveRadiusConfig(tenantPool, body = {}) {
    await ensureAppSettingsTable(tenantPool);
    const existing = await getRadiusConfig(tenantPool, { includeSecrets: true });

    const enabled = body.enabled !== undefined ? parseBool(body.enabled, existing.enabled) : existing.enabled;
    const rawMode = body.mode !== undefined ? String(body.mode).trim().toLowerCase() : existing.mode;
    const mode = VALID_MODES.has(rawMode) ? rawMode : (enabled ? 'radius' : 'mikrotik');
    const useSameDb = body.useSameDb !== undefined ? parseBool(body.useSameDb, existing.useSameDb) : existing.useSameDb;

    const dbHost = body.dbHost !== undefined ? String(body.dbHost).trim() : existing.dbHost;
    const dbPort = body.dbPort !== undefined ? parsePort(body.dbPort, 3306) : existing.dbPort;
    const dbUser = body.dbUser !== undefined ? String(body.dbUser).trim() : existing.dbUser;
    const dbName = body.dbName !== undefined ? String(body.dbName).trim() : existing.dbName;

    // Preserve stored secret if client sends empty string or mask placeholder
    let dbPassword = existing.dbPassword;
    if (body.dbPassword !== undefined && body.dbPassword !== null) {
        const incomingPass = String(body.dbPassword);
        if (incomingPass.length > 0 && incomingPass !== '********') {
            dbPassword = incomingPass;
        } else if (body.clearDbPassword === true) {
            dbPassword = '';
        }
    }

    const rawIsolir = body.isolirMethod !== undefined ? String(body.isolirMethod).trim().toLowerCase() : existing.isolirMethod;
    const isolirMethod = VALID_ISOLIR_METHODS.has(rawIsolir) ? rawIsolir : 'reject';
    const isolirGroup = body.isolirGroup !== undefined ? (String(body.isolirGroup).trim() || 'ISOLIR') : existing.isolirGroup;

    const coaEnabled = body.coaEnabled !== undefined ? parseBool(body.coaEnabled, existing.coaEnabled) : existing.coaEnabled;
    const coaPort = body.coaPort !== undefined ? parsePort(body.coaPort, 3799) : existing.coaPort;
    let coaSecret = existing.coaSecret;
    if (body.coaSecret !== undefined && body.coaSecret !== null) {
        const incomingCoa = String(body.coaSecret);
        if (incomingCoa.length > 0 && incomingCoa !== '********') {
            coaSecret = incomingCoa;
        } else if (body.clearCoaSecret === true) {
            coaSecret = '';
        }
    }

    const autoSyncCustomer = body.autoSyncCustomer !== undefined
        ? parseBool(body.autoSyncCustomer, existing.autoSyncCustomer)
        : existing.autoSyncCustomer;

    const entries = {
        radius_enabled: enabled ? 'true' : 'false',
        radius_mode: mode,
        radius_use_same_db: useSameDb ? 'true' : 'false',
        radius_db_host: dbHost,
        radius_db_port: String(dbPort),
        radius_db_user: dbUser,
        radius_db_password: dbPassword,
        radius_db_name: dbName,
        radius_isolir_method: isolirMethod,
        radius_isolir_group: isolirGroup,
        radius_coa_enabled: coaEnabled ? 'true' : 'false',
        radius_coa_port: String(coaPort),
        radius_coa_secret: coaSecret,
        radius_auto_sync_customer: autoSyncCustomer ? 'true' : 'false'
    };

    for (const [k, v] of Object.entries(entries)) {
        await tenantPool.query(
            `INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?)
             ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
            [k, v]
        );
    }

    // Jika pakai same DB dan RADIUS aktif, pastikan tabel standar FreeRADIUS tersedia
    if (enabled && useSameDb) {
        await ensureRadiusTables(tenantPool).catch((err) => {
            console.error('[RADIUS] Gagal auto-create tabel FreeRADIUS lokal:', err.message);
        });
    }

    // Bersihkan pool lama agar perubahan kredensial langsung berlaku
    clearExternalPoolCache();

    return getRadiusConfig(tenantPool, { includeSecrets: false });
}

function clearExternalPoolCache() {
    for (const [, entry] of externalRadiusPools.entries()) {
        try { entry.pool.end().catch(() => {}); } catch (_) {}
    }
    externalRadiusPools.clear();
}

async function getRadiusPool(tenantPool, overrideConfig = null) {
    const stored = await getRadiusConfig(tenantPool, { includeSecrets: true });
    const cfg = overrideConfig ? {
        ...stored,
        ...overrideConfig,
        useSameDb: overrideConfig.useSameDb !== undefined ? parseBool(overrideConfig.useSameDb, stored.useSameDb) : stored.useSameDb,
        dbHost: overrideConfig.dbHost !== undefined ? String(overrideConfig.dbHost).trim() : stored.dbHost,
        dbPort: overrideConfig.dbPort !== undefined ? parsePort(overrideConfig.dbPort, stored.dbPort) : stored.dbPort,
        dbUser: overrideConfig.dbUser !== undefined ? String(overrideConfig.dbUser).trim() : stored.dbUser,
        dbName: overrideConfig.dbName !== undefined ? String(overrideConfig.dbName).trim() : stored.dbName,
        dbPassword: (overrideConfig.dbPassword && overrideConfig.dbPassword !== '********')
            ? String(overrideConfig.dbPassword)
            : stored.dbPassword
    } : stored;

    if (cfg.useSameDb) {
        await ensureRadiusTables(tenantPool).catch(() => {});
        return { pool: tenantPool, config: cfg, isTemporary: false };
    }

    if (!cfg.dbHost || !cfg.dbUser || !cfg.dbName) {
        throw new Error('Konfigurasi host, user, dan nama database FreeRADIUS belum lengkap.');
    }

    if (overrideConfig) {
        const tempPool = mysql.createPool({
            host: cfg.dbHost,
            port: cfg.dbPort,
            user: cfg.dbUser,
            password: cfg.dbPassword,
            database: cfg.dbName,
            waitForConnections: true,
            connectionLimit: 3,
            connectTimeout: 5000
        });
        return { pool: tempPool, config: cfg, isTemporary: true };
    }

    const fingerprint = crypto
        .createHash('sha256')
        .update(`${cfg.dbHost}|${cfg.dbPort}|${cfg.dbUser}|${cfg.dbName}|${cfg.dbPassword}`)
        .digest('hex');

    if (!externalRadiusPools.has(fingerprint)) {
        const extPool = mysql.createPool({
            host: cfg.dbHost,
            port: cfg.dbPort,
            user: cfg.dbUser,
            password: cfg.dbPassword,
            database: cfg.dbName,
            waitForConnections: true,
            connectionLimit: 8,
            queueLimit: 0,
            connectTimeout: 5000
        });
        externalRadiusPools.set(fingerprint, { pool: extPool, createdAt: Date.now() });
    }

    return { pool: externalRadiusPools.get(fingerprint).pool, config: cfg, isTemporary: false };
}

async function testRadiusConnection(tenantPool, overrideConfig = null) {
    let ctx = null;
    try {
        ctx = await getRadiusPool(tenantPool, overrideConfig);
        const rPool = ctx.pool;

        await rPool.query('SELECT 1 AS ok');

        if (ctx.config.useSameDb) {
            await ensureRadiusTables(rPool);
        }

        const expectedTables = ['radcheck', 'radreply', 'radusergroup', 'radgroupreply', 'radacct'];
        const placeholders = expectedTables.map(() => '?').join(',');
        const [tableRows] = await rPool.query(
            `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${placeholders})`,
            expectedTables
        );
        const tablesFound = (tableRows || []).map(r => r.TABLE_NAME || r.table_name);
        const missingTables = expectedTables.filter(t => !tablesFound.includes(t));

        let totalSecrets = 0;
        let activeSessions = 0;
        let disabledSecrets = 0;

        if (tablesFound.includes('radcheck')) {
            const [cRows] = await rPool.query(
                `SELECT COUNT(DISTINCT username) AS total FROM radcheck WHERE attribute IN ('Cleartext-Password', 'User-Password', 'NT-Password', 'MD5-Password')`
            ).catch(() => [[{ total: 0 }]]);
            totalSecrets = Number(cRows[0]?.total || 0);

            const [dRows] = await rPool.query(
                `SELECT COUNT(DISTINCT username) AS total FROM radcheck WHERE attribute = 'Auth-Type' AND LOWER(value) = 'reject'`
            ).catch(() => [[{ total: 0 }]]);
            disabledSecrets = Number(dRows[0]?.total || 0);
        }

        if (tablesFound.includes('radacct')) {
            const [aRows] = await rPool.query(
                `SELECT COUNT(DISTINCT username) AS total FROM radacct WHERE acctstoptime IS NULL`
            ).catch(() => [[{ total: 0 }]]);
            activeSessions = Number(aRows[0]?.total || 0);
        }

        const targetLabel = ctx.config.useSameDb
            ? 'Database Server Lokal (Same DB)'
            : `${ctx.config.dbHost}:${ctx.config.dbPort}/${ctx.config.dbName}`;

        return {
            connected: true,
            target: targetLabel,
            tablesFound,
            missingTables,
            totalSecrets,
            activeSessions,
            disabledSecrets,
            message: missingTables.length === 0
                ? `Koneksi RADIUS berhasil (${targetLabel}). Ditemukan ${totalSecrets} secret & ${activeSessions} sesi online.`
                : `Terkoneksi ke ${targetLabel}, namun tabel FreeRADIUS berikut belum ditemukan: ${missingTables.join(', ')}`
        };
    } catch (err) {
        return {
            connected: false,
            error: err.message || 'Gagal menghubungi database RADIUS',
            message: `Gagal koneksi RADIUS: ${err.message || 'Timeout / kredensial salah'}`
        };
    } finally {
        if (ctx && ctx.isTemporary) {
            try { await ctx.pool.end(); } catch (_) {}
        }
    }
}

async function listRadiusProfiles(tenantPool) {
    const profileSet = new Set();
    try {
        const { pool: rPool } = await getRadiusPool(tenantPool);
        const [g1] = await rPool.query('SELECT DISTINCT groupname FROM radgroupreply WHERE groupname IS NOT NULL AND groupname != ""').catch(() => [[]]);
        const [g2] = await rPool.query('SELECT DISTINCT groupname FROM radgroupcheck WHERE groupname IS NOT NULL AND groupname != ""').catch(() => [[]]);
        const [g3] = await rPool.query('SELECT DISTINCT groupname FROM radusergroup WHERE groupname IS NOT NULL AND groupname != ""').catch(() => [[]]);
        for (const row of [...(g1 || []), ...(g2 || []), ...(g3 || [])]) {
            if (row.groupname) profileSet.add(String(row.groupname).trim());
        }
    } catch (err) {
        console.warn('[RADIUS] Gagal baca group FreeRADIUS:', err.message);
    }

    // Sertakan nama paket layanan tenant sebagai opsi profil
    try {
        const [pkgs] = await tenantPool.query('SELECT name FROM packages WHERE name IS NOT NULL AND name != ""').catch(() => [[]]);
        for (const p of pkgs || []) {
            if (p.name) profileSet.add(String(p.name).trim());
        }
    } catch (_) {}

    if (profileSet.size === 0) {
        ['default', '10M', '20M', '50M', '100M'].forEach(p => profileSet.add(p));
    }

    return Array.from(profileSet).sort((a, b) => a.localeCompare(b)).map((name) => ({
        id: `radius:${name}`,
        name
    }));
}

async function listRadiusSecrets(tenantPool) {
    const { pool: rPool, config } = await getRadiusPool(tenantPool);

    const [checkRows] = await rPool.query(
        'SELECT id, username, attribute, op, value FROM radcheck ORDER BY id ASC'
    );
    const [groupRows] = await rPool.query(
        'SELECT username, groupname, priority FROM radusergroup ORDER BY priority ASC, id ASC'
    ).catch(() => [[]]);
    const [replyRows] = await rPool.query(
        'SELECT username, attribute, value FROM radreply'
    ).catch(() => [[]]);
    const [acctRows] = await rPool.query(
        `SELECT username, framedipaddress, nasipaddress, callingstationid, acctstarttime, acctsessiontime,
                TIMESTAMPDIFF(SECOND, acctstarttime, NOW()) AS elapsed_sec
         FROM radacct
         WHERE acctstoptime IS NULL
         ORDER BY radacctid DESC`
    ).catch(() => [[]]);

    const userMap = new Map();

    for (const row of checkRows || []) {
        const uname = String(row.username || '').trim();
        if (!uname) continue;
        if (!userMap.has(uname)) {
            userMap.set(uname, {
                id: `rad_${row.id}`,
                name: uname,
                profile: 'default',
                disabled: false,
                ipAddress: '',
                uptime: '',
                nasIp: '',
                macAddress: '',
                rateLimit: '',
                source: 'RADIUS'
            });
        }
        const entry = userMap.get(uname);
        const attr = String(row.attribute || '').toLowerCase();
        const val = String(row.value || '').trim().toLowerCase();
        if (attr === 'auth-type' && val === 'reject') {
            entry.disabled = true;
        }
    }

    const isolirGroupLower = String(config.isolirGroup || 'ISOLIR').trim().toLowerCase();
    for (const g of groupRows || []) {
        const uname = String(g.username || '').trim();
        if (!uname) continue;
        if (!userMap.has(uname)) {
            userMap.set(uname, {
                id: `rad_g_${uname}`,
                name: uname,
                profile: String(g.groupname || 'default').trim(),
                disabled: false,
                ipAddress: '',
                uptime: '',
                nasIp: '',
                macAddress: '',
                rateLimit: '',
                source: 'RADIUS'
            });
        } else if (userMap.get(uname).profile === 'default' && g.groupname) {
            userMap.get(uname).profile = String(g.groupname).trim();
        }
        if (config.isolirMethod === 'group' && String(g.groupname || '').trim().toLowerCase() === isolirGroupLower) {
            userMap.get(uname).disabled = true;
        }
    }

    for (const rep of replyRows || []) {
        const uname = String(rep.username || '').trim();
        const entry = userMap.get(uname);
        if (!entry) continue;
        const attr = String(rep.attribute || '').toLowerCase();
        if (attr === 'mikrotik-rate-limit' && rep.value) {
            entry.rateLimit = String(rep.value).trim();
        } else if (attr === 'framed-ip-address' && rep.value && !entry.ipAddress) {
            entry.ipAddress = String(rep.value).trim();
        }
    }

    const activeMap = new Map();
    for (const acct of acctRows || []) {
        const uname = String(acct.username || '').trim();
        if (!uname || activeMap.has(uname)) continue;
        activeMap.set(uname, acct);
    }

    const result = [];
    for (const entry of userMap.values()) {
        const active = activeMap.get(entry.name);
        let status = 'Offline';
        if (entry.disabled) {
            status = 'Disabled';
        } else if (active) {
            status = 'Online';
        }

        const elapsed = active ? (active.elapsed_sec ?? active.acctsessiontime ?? 0) : 0;
        result.push({
            id: entry.id,
            name: entry.name,
            profile: entry.profile || 'default',
            status,
            ipAddress: active?.framedipaddress || entry.ipAddress || '',
            uptime: active ? formatDurationSeconds(elapsed) : '',
            source: 'RADIUS',
            nasIp: active?.nasipaddress || '',
            macAddress: active?.callingstationid || '',
            rateLimit: entry.rateLimit || ''
        });
    }

    return result.sort((a, b) => a.name.localeCompare(b.name));
}

async function upsertRadiusSecret(tenantPool, { name, password, profile = 'default', rateLimit = '', staticIp = '' }) {
    const cleanName = String(name || '').trim();
    const cleanPass = String(password || '').trim();
    const cleanProfile = String(profile || 'default').trim() || 'default';
    if (!cleanName) throw new Error('Username PPPoE wajib diisi');
    if (!cleanPass) throw new Error('Password PPPoE wajib diisi');

    const { pool: rPool } = await getRadiusPool(tenantPool);

    // Upsert Cleartext-Password di radcheck
    const [existingPass] = await rPool.query(
        `SELECT id FROM radcheck WHERE username = ? AND attribute = 'Cleartext-Password' LIMIT 1`,
        [cleanName]
    );
    if (existingPass && existingPass.length > 0) {
        await rPool.query(
            `UPDATE radcheck SET op = ':=', value = ? WHERE id = ?`,
            [cleanPass, existingPass[0].id]
        );
    } else {
        await rPool.query(
            `INSERT INTO radcheck (username, attribute, op, value) VALUES (?, 'Cleartext-Password', ':=', ?)`,
            [cleanName, cleanPass]
        );
    }

    // Upsert groupname di radusergroup
    const [existingGroup] = await rPool.query(
        `SELECT id FROM radusergroup WHERE username = ? LIMIT 1`,
        [cleanName]
    ).catch(() => [[]]);
    if (existingGroup && existingGroup.length > 0) {
        await rPool.query(
            `UPDATE radusergroup SET groupname = ?, priority = 1 WHERE username = ?`,
            [cleanProfile, cleanName]
        );
    } else {
        await rPool.query(
            `INSERT INTO radusergroup (username, groupname, priority) VALUES (?, ?, 1)`,
            [cleanName, cleanProfile]
        );
    }

    // Opsional: Mikrotik-Rate-Limit di radreply
    const cleanRate = String(rateLimit || '').trim();
    if (cleanRate) {
        await rPool.query(
            `DELETE FROM radreply WHERE username = ? AND attribute = 'Mikrotik-Rate-Limit'`,
            [cleanName]
        );
        await rPool.query(
            `INSERT INTO radreply (username, attribute, op, value) VALUES (?, 'Mikrotik-Rate-Limit', '=', ?)`,
            [cleanName, cleanRate]
        );
    }

    // Opsional: Framed-IP-Address di radreply
    const cleanIp = String(staticIp || '').trim();
    if (cleanIp) {
        await rPool.query(
            `DELETE FROM radreply WHERE username = ? AND attribute = 'Framed-IP-Address'`,
            [cleanName]
        );
        await rPool.query(
            `INSERT INTO radreply (username, attribute, op, value) VALUES (?, 'Framed-IP-Address', '=', ?)`,
            [cleanName, cleanIp]
        );
    }

    // Simpan profil terbaru di meta untuk restore isolir
    await ensureRadiusMetaTable(tenantPool);
    await tenantPool.query(
        `INSERT INTO radius_secret_meta (username, prev_profile) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE prev_profile = VALUES(prev_profile)`,
        [cleanName, cleanProfile]
    ).catch(() => {});

    return { success: true, name: cleanName, profile: cleanProfile };
}

function buildRadiusAttr(type, valueBuffer) {
    const len = 2 + valueBuffer.length;
    const out = Buffer.alloc(len);
    out[0] = type;
    out[1] = len;
    valueBuffer.copy(out, 2);
    return out;
}

function ipStringToBuffer(ipStr) {
    const parts = String(ipStr || '').trim().split('.');
    if (parts.length !== 4) return null;
    const nums = parts.map(p => Number(p));
    if (nums.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    return Buffer.from(nums);
}

/**
 * RFC 5176 RADIUS Disconnect-Request (Code 40) via UDP CoA port (default 3799)
 */
function sendCoADisconnect({ nasIp, port = 3799, secret, username, framedIp = '', timeoutMs = 2500 }) {
    return new Promise((resolve) => {
        const cleanNas = String(nasIp || '').split(':')[0].trim();
        const cleanUser = String(username || '').trim();
        const cleanSecret = String(secret || '');
        if (!cleanNas || !cleanUser || !cleanSecret) {
            return resolve({ sent: false, ack: false, nasIp: cleanNas, error: 'Parameter CoA tidak lengkap (NAS IP / CoA Secret kosong)' });
        }

        const attrs = [buildRadiusAttr(1, Buffer.from(cleanUser, 'utf8'))]; // User-Name
        const ipBuf = ipStringToBuffer(framedIp);
        if (ipBuf) {
            attrs.push(buildRadiusAttr(8, ipBuf)); // Framed-IP-Address
        }
        const attrBuf = Buffer.concat(attrs);
        const totalLen = 20 + attrBuf.length;

        const packet = Buffer.alloc(totalLen);
        packet[0] = 40; // Disconnect-Request
        packet[1] = crypto.randomBytes(1)[0]; // Identifier
        packet.writeUInt16BE(totalLen, 2);
        // Bytes 4..19 remain 0x00 while computing Request Authenticator
        attrBuf.copy(packet, 20);

        const hash = crypto.createHash('md5')
            .update(packet)
            .update(Buffer.from(cleanSecret, 'utf8'))
            .digest();
        hash.copy(packet, 4);

        const socket = dgram.createSocket('udp4');
        let settled = false;
        const finish = (resObj) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try { socket.close(); } catch (_) {}
            resolve(resObj);
        };

        const timer = setTimeout(() => {
            finish({ sent: true, ack: false, nasIp: cleanNas, error: 'CoA timeout (tidak ada balasan dari NAS)' });
        }, timeoutMs);

        socket.on('error', (err) => {
            finish({ sent: false, ack: false, nasIp: cleanNas, error: err.message });
        });

        socket.on('message', (msg) => {
            const respCode = msg && msg.length > 0 ? msg[0] : 0;
            // 41 = Disconnect-ACK, 42 = Disconnect-NAK
            if (respCode === 41) {
                finish({ sent: true, ack: true, nasIp: cleanNas, code: respCode });
            } else {
                finish({ sent: true, ack: false, nasIp: cleanNas, code: respCode, error: `NAS menolak Disconnect (Code ${respCode})` });
            }
        });

        socket.send(packet, 0, packet.length, parsePort(port, 3799), cleanNas, (err) => {
            if (err) {
                finish({ sent: false, ack: false, nasIp: cleanNas, error: err.message });
            }
        });
    });
}

async function disconnectRadiusSecret(tenantPool, name) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Username PPPoE wajib diisi');

    const { pool: rPool, config } = await getRadiusPool(tenantPool);
    const [activeRows] = await rPool.query(
        `SELECT radacctid, nasipaddress, framedipaddress FROM radacct WHERE username = ? AND acctstoptime IS NULL ORDER BY radacctid DESC LIMIT 5`,
        [cleanName]
    ).catch(() => [[]]);

    const results = [];
    if (config.coaEnabled && config.coaSecret) {
        for (const sess of activeRows || []) {
            if (sess.nasipaddress) {
                const res = await sendCoADisconnect({
                    nasIp: sess.nasipaddress,
                    port: config.coaPort,
                    secret: config.coaSecret,
                    username: cleanName,
                    framedIp: sess.framedipaddress || ''
                });
                results.push(res);
            }
        }
    }

    // Jika tidak ada sesi di radacct atau CoA belum ACK, coba kirim ke router IP area yang punya IP
    const anyAck = results.some(r => r.ack);
    if (!anyAck && config.coaEnabled && config.coaSecret && (!activeRows || activeRows.length === 0)) {
        const [areas] = await tenantPool.query(
            'SELECT routerIp FROM areas WHERE routerIp IS NOT NULL AND routerIp != ""'
        ).catch(() => [[]]);
        const uniqueIps = Array.from(new Set((areas || []).map(a => String(a.routerIp).split(':')[0].trim()).filter(Boolean)));
        for (const ip of uniqueIps.slice(0, 3)) {
            const res = await sendCoADisconnect({
                nasIp: ip,
                port: config.coaPort,
                secret: config.coaSecret,
                username: cleanName
            });
            results.push(res);
            if (res.ack) break;
        }
    }

    return {
        success: true,
        activeFound: (activeRows || []).length,
        coaAck: results.some(r => r.ack),
        coaResults: results
    };
}

async function disableRadiusSecret(tenantPool, name) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Username PPPoE wajib diisi');

    const { pool: rPool, config } = await getRadiusPool(tenantPool);

    // Cek apakah username ada di radcheck atau radusergroup
    const [checkRows] = await rPool.query('SELECT id FROM radcheck WHERE username = ? LIMIT 1', [cleanName]);
    if (!checkRows || checkRows.length === 0) {
        return { found: false, disabled: false, coaAck: false };
    }

    if (config.isolirMethod === 'group') {
        const isolirGroup = config.isolirGroup || 'ISOLIR';
        const [curGroupRows] = await rPool.query(
            'SELECT groupname FROM radusergroup WHERE username = ? ORDER BY priority ASC LIMIT 1',
            [cleanName]
        ).catch(() => [[]]);
        const curGroup = curGroupRows && curGroupRows[0]?.groupname ? String(curGroupRows[0].groupname).trim() : 'default';

        if (curGroup.toLowerCase() !== isolirGroup.toLowerCase()) {
            await ensureRadiusMetaTable(tenantPool);
            await tenantPool.query(
                `INSERT INTO radius_secret_meta (username, prev_profile) VALUES (?, ?)
                 ON DUPLICATE KEY UPDATE prev_profile = VALUES(prev_profile)`,
                [cleanName, curGroup]
            ).catch(() => {});
        }

        if (curGroupRows && curGroupRows.length > 0) {
            await rPool.query('UPDATE radusergroup SET groupname = ? WHERE username = ?', [isolirGroup, cleanName]);
        } else {
            await rPool.query('INSERT INTO radusergroup (username, groupname, priority) VALUES (?, ?, 1)', [cleanName, isolirGroup]);
        }
    } else {
        // Default: Auth-Type := Reject
        await rPool.query(`DELETE FROM radcheck WHERE username = ? AND attribute = 'Auth-Type'`, [cleanName]);
        await rPool.query(
            `INSERT INTO radcheck (username, attribute, op, value) VALUES (?, 'Auth-Type', ':=', 'Reject')`,
            [cleanName]
        );
    }

    const disc = await disconnectRadiusSecret(tenantPool, cleanName).catch(() => ({ coaAck: false }));
    return { found: true, disabled: true, method: config.isolirMethod, coaAck: Boolean(disc.coaAck) };
}

async function enableRadiusSecret(tenantPool, name) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Username PPPoE wajib diisi');

    const { pool: rPool, config } = await getRadiusPool(tenantPool);
    const [checkRows] = await rPool.query('SELECT id FROM radcheck WHERE username = ? LIMIT 1', [cleanName]);
    if (!checkRows || checkRows.length === 0) {
        return { found: false, enabled: false };
    }

    // Selalu hapus Auth-Type := Reject jika ada
    await rPool.query(`DELETE FROM radcheck WHERE username = ? AND attribute = 'Auth-Type' AND LOWER(value) = 'reject'`, [cleanName]);

    // Jika sedang di group isolir, pulihkan prev_profile
    const isolirGroupLower = String(config.isolirGroup || 'ISOLIR').trim().toLowerCase();
    const [curGroupRows] = await rPool.query(
        'SELECT groupname FROM radusergroup WHERE username = ? ORDER BY priority ASC LIMIT 1',
        [cleanName]
    ).catch(() => [[]]);
    const curGroup = curGroupRows && curGroupRows[0]?.groupname ? String(curGroupRows[0].groupname).trim() : '';

    if (curGroup.toLowerCase() === isolirGroupLower) {
        await ensureRadiusMetaTable(tenantPool);
        const [metaRows] = await tenantPool.query(
            'SELECT prev_profile FROM radius_secret_meta WHERE username = ? LIMIT 1',
            [cleanName]
        ).catch(() => [[]]);
        let restoreProfile = metaRows && metaRows[0]?.prev_profile ? String(metaRows[0].prev_profile).trim() : '';
        if (!restoreProfile || restoreProfile.toLowerCase() === isolirGroupLower) {
            const [custRows] = await tenantPool.query(
                'SELECT package_name FROM customers WHERE pppoe_secret = ? OR username = ? LIMIT 1',
                [cleanName, cleanName]
            ).catch(() => [[]]);
            restoreProfile = (custRows && custRows[0]?.package_name) ? String(custRows[0].package_name).trim() : 'default';
        }
        await rPool.query('UPDATE radusergroup SET groupname = ? WHERE username = ?', [restoreProfile, cleanName]);
        // Kick sesi isolir agar langsung reconnect ke profil normal
        await disconnectRadiusSecret(tenantPool, cleanName).catch(() => {});
    }

    return { found: true, enabled: true };
}

async function deleteRadiusSecret(tenantPool, name) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Username PPPoE wajib diisi');

    const { pool: rPool } = await getRadiusPool(tenantPool);
    await disconnectRadiusSecret(tenantPool, cleanName).catch(() => {});

    const [delCheck] = await rPool.query('DELETE FROM radcheck WHERE username = ?', [cleanName]);
    await rPool.query('DELETE FROM radreply WHERE username = ?', [cleanName]).catch(() => {});
    await rPool.query('DELETE FROM radusergroup WHERE username = ?', [cleanName]).catch(() => {});
    await tenantPool.query('DELETE FROM radius_secret_meta WHERE username = ?', [cleanName]).catch(() => {});

    return { deleted: (delCheck?.affectedRows || 0) > 0 };
}

async function getRadiusOfflineSecrets(tenantPool) {
    const secrets = await listRadiusSecrets(tenantPool);
    const { pool: rPool } = await getRadiusPool(tenantPool);
    const offlineSecrets = secrets.filter(s => s.status === 'Offline');
    if (offlineSecrets.length === 0) return [];

    // Ambil waktu terakhir logout dari radacct
    const [lastStops] = await rPool.query(
        `SELECT username, MAX(acctstoptime) AS last_stop FROM radacct WHERE acctstoptime IS NOT NULL GROUP BY username`
    ).catch(() => [[]]);
    const stopMap = new Map();
    for (const row of lastStops || []) {
        if (row.username && row.last_stop) {
            stopMap.set(String(row.username).trim(), String(row.last_stop));
        }
    }

    // Map area pelanggan berdasarkan pppoe_secret
    const [custRows] = await tenantPool.query(
        'SELECT pppoe_secret, username, area FROM customers'
    ).catch(() => [[]]);
    const areaMap = new Map();
    for (const c of custRows || []) {
        const key = String(c.pppoe_secret || c.username || '').trim().toLowerCase();
        if (key && c.area) areaMap.set(key, c.area);
    }

    return offlineSecrets.map(s => ({
        name: s.name,
        lastLogoff: stopMap.get(s.name) || 'RADIUS',
        area: areaMap.get(s.name.toLowerCase()) || 'RADIUS',
        source: 'RADIUS'
    }));
}

async function syncCustomersToRadius(tenantPool, { defaultPassword = '123456', overwriteExisting = false } = {}) {
    const cleanDefaultPass = String(defaultPassword || '123456').trim() || '123456';
    const { pool: rPool } = await getRadiusPool(tenantPool);

    const [customers] = await tenantPool.query(
        'SELECT id, name, username, pppoe_secret, package_name, status FROM customers'
    );
    const [existingRows] = await rPool.query(
        `SELECT DISTINCT username FROM radcheck WHERE attribute IN ('Cleartext-Password', 'User-Password')`
    ).catch(() => [[]]);
    const existingSet = new Set((existingRows || []).map(r => String(r.username || '').trim().toLowerCase()));

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let isolated = 0;

    for (const c of customers || []) {
        const secretName = String(c.pppoe_secret || c.username || '').trim();
        if (!secretName) {
            skipped++;
            continue;
        }
        const profile = String(c.package_name || 'default').trim() || 'default';
        const alreadyExists = existingSet.has(secretName.toLowerCase());

        if (!alreadyExists || overwriteExisting) {
            await upsertRadiusSecret(tenantPool, {
                name: secretName,
                password: cleanDefaultPass,
                profile
            });
            if (alreadyExists) updated++;
            else created++;
        } else {
            // Tetap pastikan radusergroup terisi jika belum ada
            const [gRows] = await rPool.query('SELECT id FROM radusergroup WHERE username = ? LIMIT 1', [secretName]).catch(() => [[]]);
            if (!gRows || gRows.length === 0) {
                await rPool.query('INSERT INTO radusergroup (username, groupname, priority) VALUES (?, ?, 1)', [secretName, profile]);
            }
            skipped++;
        }

        if (String(c.status || '').toUpperCase() === 'ISOLIR') {
            await disableRadiusSecret(tenantPool, secretName).catch(() => {});
            isolated++;
        }
    }

    return {
        success: true,
        totalCustomers: (customers || []).length,
        created,
        updated,
        skipped,
        isolated,
        message: `Sinkronisasi RADIUS selesai: ${created} baru, ${updated} diperbarui, ${skipped} dilewati, ${isolated} status isolir.`
    };
}

module.exports = {
    RADIUS_SETTING_KEYS,
    getRadiusConfig,
    saveRadiusConfig,
    getRadiusPool,
    ensureRadiusTables,
    testRadiusConnection,
    listRadiusProfiles,
    listRadiusSecrets,
    upsertRadiusSecret,
    disableRadiusSecret,
    enableRadiusSecret,
    deleteRadiusSecret,
    disconnectRadiusSecret,
    sendCoADisconnect,
    getRadiusOfflineSecrets,
    syncCustomersToRadius
};
